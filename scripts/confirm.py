"""Optional longer follow-up at the highest common, contiguous passing rate."""
import argparse
from run import (Path, sp, psycopg, DATA, JAVA, PG, PHASES, phase, validate, negative_tests,
                 socket, snapshot, now, machine, json, hashlib)
N = 1_000_000

def passing_rate(study):
    runs = [r for r in study['runs'] if r['customers']==N]
    if len(runs)!=8 or study['environment']['smoke']:
        raise ValueError('Need the full screening study')
    selected=0
    for i,rate in enumerate([10000,25000,40000,55000,70000,90000]):
        rows=[r['opened'][i] for r in runs]
        if not all(m['rate']==rate and m['p99']<100 and m['ops_s']>=.99*rate for m in rows):
            break
        selected=rate
    if not selected:
        raise ValueError('No shared rate passed')
    return selected

def trial(c,port,lang,rate,pair):
    host=snapshot()
    cmd=([JAVA,'-cp','.local/jdbc.jar:.local/classes','Bench'] if lang=='Java' else ['.local/bench'])+[str(port)]
    start=now()
    p=sp.Popen(cmd,stdin=sp.PIPE,stdout=sp.PIPE,text=True)
    try:
        if p.stdout.readline().strip()!='READY':
            raise RuntimeError('startup')
        for warm,n in [(True,20000),(False,N)]:
            c.execute(Path('sql/schema.sql').read_text())
            c.execute('CHECKPOINT')
            phase(c,p,'load',n,1,False)
            c.execute('ANALYZE customer')
            c.execute('CHECKPOINT')
            if warm:
                for op,count in list(PHASES.items())[1:]:
                    phase(c,p,op,n,count//10,False)
        p.stdin.write('expand\n')
        p.stdin.flush()
        if p.stdout.readline().strip()!='READY':
            raise RuntimeError('expand')
        rows=[]
        for op in list(PHASES)[1:]:
            m=phase(c,p,op,N,50000 if op=='mixed' else 10000,True,16,10000)
            rows.append(m)
            print(op,round(m['p99'],2),end=' ',flush=True)
        probe=phase(c,p,'mixed',N,rate*30,True,16,rate,50000)
        print('30s',round(probe['ops_s']),round(probe['p99'],2),flush=True)
        p.stdin.close()
        if p.wait(timeout=20):
            raise RuntimeError('abnormal exit')
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()
    state=validate(c,N,10000,rate*3)
    state['tests']=negative_tests(c)
    return dict(language=lang,customers=N,pair=pair,start=start,end=now(),isolated=rows,
                probe=probe,final_state=state,host=host,host_end=snapshot())

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--study',type=Path,default=Path('results/retest.json'))
    parser.add_argument('--output',type=Path,default=Path('results/confirmation.json'))
    opts=parser.parse_args()
    if opts.output.exists():
        raise SystemExit('Output already exists. Choose a fresh path.')
    study=json.loads(opts.study.read_text())
    rate=passing_rate(study)
    env=study['environment']
    for file,digest in env['hashes'].items():
        if hashlib.sha256(Path(file).read_bytes()).hexdigest()!=digest:
            raise ValueError(file)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    flags=f"-p {port} -h 127.0.0.1 -k {DATA} -B 512MB -c autovacuum=off -c track_io_timing=on -c max_wal_size=4GB -c checkpoint_timeout=15min -c fsync=on -c full_page_writes=on -c synchronous_commit=on"
    control=[PG/'pg_ctl','-D',DATA,'-w']
    sp.check_call(control+['-l',DATA/'server.log','-o',flags,'start'])
    try:
        with psycopg.connect(host='127.0.0.1',port=port,user='bench',dbname='postgres',sslmode='disable',autocommit=True) as c:
            if Path(c.execute('SHOW data_directory').fetchone()[0])!=DATA:
                raise RuntimeError('Wrong cluster')
            data=dict(start=now(),rate=rate,machine=machine(c),flags=flags,
                      study_sha256=hashlib.sha256(opts.study.read_bytes()).hexdigest(),
                      source_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),runs=[])
            baseline=None
            for i,lang in enumerate(['Java','Go','Go','Java']):
                print(now(),lang,rate,flush=True)
                run=trial(c,port,lang,rate,1+i//2)
                sig=(run['final_state'],[r['checksum'] for r in run['isolated']+[run['probe']]])
                if baseline is not None and sig!=baseline:
                    raise ValueError('Inconsistent results')
                baseline=sig
                data['runs'].append(run)
                temp=opts.output.with_suffix('.tmp')
                temp.write_text(json.dumps(data,indent=2)+'\n')
                temp.replace(opts.output)
    finally:
        sp.check_call(control+['stop','-m','fast'])

if __name__=='__main__':
    main()

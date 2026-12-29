"""Single-host, serial benchmark. No connection to any pre-existing service."""
import argparse, datetime, hashlib, json, os, platform, re, socket, subprocess as sp
import sys, threading, time
from pathlib import Path
import psutil, psycopg, shutil
from disk import disks

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
PG = ROOT / '.local/pg/bin'
DATA = ROOT / '.local/db'
JAVA = '.local/jdk27/Contents/Home/bin/java'
GO = '.local/go/bin/go'
PHASES = dict(load=1, profile=40000, portfolio=12000, report=800, issue=6000,
              settle=6000, transfer=6000, mixed=30000)
MIB = 1024**2

def output(*args):
    return sp.check_output(args, text=True, stderr=sp.STDOUT).strip()

def now():
    return datetime.datetime.now().astimezone().isoformat(timespec='milliseconds')

def stats(c):
    return c.execute("""SELECT blks_read, blks_hit, pg_wal_lsn_diff(pg_current_wal_insert_lsn(),'0/0')::bigint,
                   blk_read_time,blk_write_time FROM pg_stat_database WHERE datname=current_database()""").fetchone()

def cpu(proc):
    t = proc.cpu_times()
    return t.user + t.system

def snapshot():
    m=psutil.virtual_memory()
    free=shutil.disk_usage('.')
    return dict(at=now(),free_mib=m.free/MIB,available_mib=m.available/MIB,
                swap_used_mib=psutil.swap_memory().used/MIB,free_disk_gib=free.free/1024**3,
                load=os.getloadavg(),power=output('pmset','-g','batt').splitlines()[0])

def machine(c):
    keys=['hw.physicalcpu','hw.logicalcpu','hw.perflevel0.physicalcpu','hw.perflevel1.physicalcpu',
          'hw.model','hw.pagesize','hw.l1dcachesize','hw.l2cachesize']
    info=dict(zip(keys,output('sysctl','-n',*keys).splitlines()))
    info.update(build=output('sw_vers','-buildVersion'),kernel=platform.release(),python=platform.python_version(),
                psutil=psutil.__version__,psycopg=psycopg.__version__,java_flags=output(JAVA,'-XX:+PrintCommandLineFlags','-version'),
                disk=[s.strip() for s in output('diskutil','info','/').splitlines()
                      if any(k in s for k in ['Solid State:','Disk Size:','File System Personality:','Protocol:'])],
                settings=dict(c.execute("""SELECT name, current_setting(name) FROM pg_settings WHERE name IN
                ('server_encoding','shared_buffers','synchronous_commit','fsync','full_page_writes','autovacuum',
                 'max_connections','work_mem','wal_level','block_size','track_io_timing','max_wal_size','checkpoint_timeout')""").fetchall()))
    return info

def phase(c,p,op,n,count,measure,workers=4,rate=0,offset=0):
    if measure:
        proc=psutil.Process(p.pid)
        rss=[proc.memory_info().rss]
        stop=threading.Event()
        def sample():
            while not stop.wait(.01):
                rss.append(proc.memory_info().rss)
        sampler=threading.Thread(target=sample,daemon=True)
        sampler.start()
        before=stats(c)
        pg=psutil.Process(int((DATA/'postmaster.pid').read_text().splitlines()[0]))
        pg_procs=[pg]+pg.children()
        pg0=sum(cpu(x) for x in pg_procs)
        psutil.cpu_percent()
        start,d0=disks()
        cpu0=cpu(proc)
    p.stdin.write(f'{op} {n} {count} {workers} {rate} {offset}\n')
    p.stdin.flush()
    if p.stdout.readline().strip()!='DONE':
        raise RuntimeError(f'Failure {op}')
    if measure:
        cpu_sec=cpu(proc)-cpu0
        rss.append(proc.memory_info().rss)
        stop.set()
        sampler.join()
        end,d1=disks()
        host_pct=psutil.cpu_percent()
        pgcpu=sum(cpu(x) for x in pg_procs)-pg0
        mem=psutil.virtual_memory()
    ns,checksum,p50,p95,p99,total,maximum,slow=map(int,p.stdout.readline().split())
    if not measure:
        return
    after=stats(c)
    read,hit,wal,read_ms,write_ms=[y-x for x,y in zip(before,after)]
    seconds=ns/1e9
    ops=n if op=='load' else count
    dr,dw,br,bw=[y-x for x,y in zip(d0,d1)]
    window=end-start
    return dict(phase=op,operations=ops,workers=workers if op!='load' else 1,rate=rate,offset=offset,
                mean_ms=total/count/1e6 if op!='load' else None,max_ms=maximum/1e6 if op!='load' else None,
                late100=slow if op!='load' else None,pg_cpu_s=pgcpu,host_cpu_pct=host_pct,
                free_mib=mem.free/MIB,available_mib=mem.available/MIB,seconds=seconds,ops_s=ops/seconds,checksum=checksum,
                **{k:(v/1e6 if op!='load' else None) for k,v in zip(('p50','p95','p99'),(p50,p95,p99))},
                cpu_s=cpu_sec,cpu_pct=100*cpu_sec/seconds,rss_mib=max(rss)/MIB,rss_samples=len(rss),
                pg_read_blocks=read,pg_hit_blocks=hit,pg_read_ms=read_ms,pg_write_ms=write_ms,wal_mib=wal/MIB,
                io_s=window,read_iops=dr/window,write_iops=dw/window,read_mib_s=br/MIB/window,write_mib_s=bw/MIB/window)

def validate(c,n,k,extra=0):
    check=c.execute("""WITH balances AS (SELECT customer_id,sum(delta) d FROM ledger GROUP BY 1)
      SELECT count(*),sum(balance),sum(revision),count(*) FILTER (WHERE balance<>10000000+coalesce(d,0)),
             sum(hash_record_extended(c,2030))::text
      FROM customer c LEFT JOIN balances b ON c.id=b.customer_id""").fetchone()
    if check[:4]!=(n,n*10000000,k//2+extra,0):
        raise ValueError(check)
    invoices=c.execute("""SELECT count(*),count(*) FILTER(WHERE paid),count(r.invoice_id),
        count(*) FILTER(WHERE i.paid IS DISTINCT FROM (r.cents IS NOT NULL) OR i.cents<>r.cents),
        sum(hash_record_extended(i,2030))::text
        FROM invoice i LEFT JOIN receipt r ON r.invoice_id=i.id""").fetchone()
    if invoices[:4]!=(k+k//2+extra,k,k,0):
        raise ValueError(invoices)
    entries=c.execute("""SELECT count(*),count(DISTINCT tx),sum(delta),sum(hash_record_extended(l,2030))::text
                          FROM ledger l""").fetchone()
    if entries[:3]!=(3*k+2*extra,k+k//2+extra,0) or c.execute('SELECT 1 FROM ledger GROUP BY tx HAVING count(*)<>2 OR sum(delta)<>0 LIMIT 1').fetchone():
        raise ValueError(entries)
    return dict(customers=n,balance_cents=int(check[1]),revisions=int(check[2]),invoices=invoices[0],
                receipts=invoices[2],postings=entries[0],hashes=[check[-1],invoices[-1],entries[-1]])

def negative_tests(c):
    transfer=Path('sql/operations.sql').read_text().split('-- transfer\n')[1].split('-- edit')[0]
    query=re.sub(r'\$\d+','%s',transfer)
    def snapshot():
        return c.execute('SELECT (SELECT count(*) FROM ledger),array_agg(balance ORDER BY id) FROM customer WHERE id IN (2031,2128)').fetchone()
    initial=snapshot()
    for tx,amount,error in [(1,2032,psycopg.errors.UniqueViolation),(999999,999999999,psycopg.errors.CheckViolation)]:
        try:
            c.execute(query,(2031,2128,tx,amount))
        except error:
            if initial!=snapshot():
                raise ValueError('incomplete rollback')
        else:
            raise ValueError('expected rejection')
    if c.execute(query,(2031,-1,999999,100)).fetchall() or initial!=snapshot():
        raise ValueError('missing destination')
    return ['duplicate_rollback','overdraft_rollback','missing_destination']

def trial(c,port,lang,n,pair,small):
    cmd=([JAVA,'-cp','.local/jdbc.jar:.local/classes','Bench'] if lang=='Java' else ['.local/bench'])+[str(port)]
    host=snapshot()
    start=now()
    p=sp.Popen(cmd,stdin=sp.PIPE,stdout=sp.PIPE,text=True)
    try:
        if p.stdout.readline().strip()!='READY':
            raise RuntimeError('startup')
        rows=[]
        for measure,size in [(False,20000),(True,n)]:
            c.execute(Path('sql/schema.sql').read_text())
            c.execute('CHECKPOINT')
            for op,count in PHASES.items():
                count=1 if op=='load' else count//(10 if small or not measure else 1)
                row=phase(c,p,op,size,count,measure)
                if measure:
                    rows.append(row)
                    print(op,round(row['seconds'],3),end=' ',flush=True)
                if op=='load':
                    c.execute('ANALYZE customer')
                    c.execute('CHECKPOINT')
        # Verify the original phases separately, before the stress mix changes state.
        k=600 if small else 6000
        initial=validate(c,n,k)
        initial['tests']=negative_tests(c)
        p.stdin.write('expand\n')
        p.stdin.flush()
        if p.stdout.readline().strip()!='READY':
            raise RuntimeError('expand')
        closed,opened=[],[]
        base=3000 if small else 30000
        offset=base
        for workers in [1,4,8,16,32,64]:
            row=phase(c,p,'mixed',n,base,True,workers,0,offset)
            closed.append(row)
            offset+=base
            print('W%d=%d'%(workers,row['ops_s']),end=' ',flush=True)
        for rate in [10000,25000,40000,55000,70000,90000]:
            count=rate*(8 if rate==10000 else 2)//(20 if small else 1)
            row=phase(c,p,'mixed',n,count,True,16,rate,offset)
            opened.append(row)
            offset+=count
            print('%dk=%.2fms'%(rate//1000,row['p99']),end=' ',flush=True)
        p.stdin.close()
        if p.wait(timeout=20):
            raise RuntimeError('abnormal exit')
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()
    stop=now()
    result=validate(c,n,k,(offset-base)//10)
    result['tests']=negative_tests(c)
    print('OK',flush=True)
    return dict(language=lang,customers=n,pair=pair,start=start,end=stop,metrics=rows,verification=initial,
                closed=closed,opened=opened,final_state=result,host=host,host_end=snapshot())

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--smoke',action='store_true')
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    target=args.output or Path('results/smoke.json' if args.smoke else 'results/runs.json')
    if target.exists():
        sys.exit(f'{target} exists. Use --output with a fresh path.')
    target.parent.mkdir(parents=True,exist_ok=True)
    if not (DATA/'PG_VERSION').exists():
        sp.check_call([PG/'initdb','-D',DATA,'-U','bench','--no-locale','-E','UTF8','-A','trust'])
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
            files=['java/Bench.java','go/main.go','go/go.mod','go/go.sum','sql/schema.sql','sql/operations.sql','scripts/run.py','scripts/build.sh','scripts/disk.py']
            meta=dict(start=now(),machine=machine(c),smoke=args.smoke,os=output('sw_vers','-productVersion'),arch=platform.machine(),
                      chip=output('sysctl','-n','machdep.cpu.brand_string'),cores=os.cpu_count(),memory=psutil.virtual_memory().total,
                      java=output(JAVA,'-version'),go=output(GO,'version'),pgx=output(GO,'version','-m','.local/bench').split('github.com/jackc/pgx/v5')[1].split()[0],
                      jdbc=output('unzip','-p','.local/jdbc.jar','META-INF/MANIFEST.MF').split('Implementation-Version: ')[1].split()[0],
                      postgres=output(PG/'postgres','--version'),flags=flags,workers=4,
                      hashes={f:hashlib.sha256(Path(f).read_bytes()).hexdigest() for f in files})
            data=dict(environment=meta,runs=[])
            for n in ([10000] if args.smoke else [100000,1000000]):
                baseline=None
                for pair in range(1,2 if args.smoke else 5):
                    for lang in (['Java','Go'] if pair%2 else ['Go','Java']):
                        print(now(),n,pair,lang,flush=True)
                        run=trial(c,port,lang,n,pair,args.smoke)
                        sig=(run['verification'],run['final_state'],[r['checksum'] for group in ['metrics','closed','opened'] for r in run[group]])
                        if baseline is not None and baseline!=sig:
                            raise ValueError((baseline,sig))
                        baseline=sig
                        data['runs'].append(run)
                        tmp=target.with_suffix('.tmp')
                        tmp.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
                        tmp.replace(target)
    finally:
        sp.check_call(control+['stop','-m','fast'])

if __name__=='__main__':
    main()

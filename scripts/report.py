"""Audit both suites before emitting the self-contained dashboard and evidence CSV."""
import csv
import json
import hashlib
import math
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
SCREEN=Path(sys.argv[1] if len(sys.argv)>1 else ROOT/'results/retest.json')
FOLLOW=Path(sys.argv[2] if len(sys.argv)>2 else ROOT/'results/confirmation.json')
N=1_000_000
RATES=[10000,25000,40000,55000,70000,90000]
BASE={'load':0,'profile':40000,'portfolio':12000,'report':800,'issue':6000,'settle':6000,'transfer':6000,'mixed':30000}
TESTS=['duplicate_rollback','overdraft_rollback','missing_destination']

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def validate_metric(m):
    assert math.isclose(m['ops_s']*m['seconds'],m['operations'])
    assert m['seconds']>0 and m['io_s']>0 and m['rss_mib']>0
    assert min(m[k] for k in ('cpu_s','pg_cpu_s','wal_mib','read_iops','write_iops'))>=0
    if m['phase']!='load':
        assert 0<m['p50']<=m['p95']<=m['p99']<=m['max_ms']
        assert 0<m['mean_ms']<=m['max_ms']
        assert (m['late100']<=m['operations']//100)==(m['p99']<100)
    else:
        assert m['mean_ms'] is None and m['p99'] is None

def check_state(s,n,issued,paid):
    assert s['tests']==TESTS and s['customers']==n and s['balance_cents']==n*10000000
    assert s['invoices']==issued and s['receipts']==paid and s['postings']==issued*2
    assert s['revisions']==issued-paid and len(s['hashes'])==3

def verify(data,follow):
    assert not data['environment']['smoke'] and len(data['runs'])==16
    assert len(follow['runs'])==4 and follow['study_sha256']==digest(SCREEN)
    assert follow['source_sha256']==digest(ROOT/'scripts/confirm.py')
    assert follow['machine']['settings']==data['environment']['machine']['settings']
    for f,h in data['environment']['hashes'].items():
        assert digest(ROOT/f)==h,f
    end=''
    signatures={}
    rows=[]
    for i,r in enumerate(data['runs']+follow['runs']):
        assert end<=r['start']<r['end']
        end=r['end']
        assert r['language']==['Java','Go','Go','Java'][i%4]
        n=100000 if i<8 else N
        assert r['customers']==n and r['pair']==1+i%8//2
        if i<16:
            assert list(BASE)==[m['phase'] for m in r['metrics']]
            assert [m['operations'] for m in r['metrics']]==[n]+list(BASE.values())[1:]
            assert [m['workers'] for m in r['closed']]==[1,4,8,16,32,64]
            assert all(m['operations']==30000 and m['rate']==0 for m in r['closed'])
            assert [m['rate'] for m in r['opened']]==RATES
            assert all(m['workers']==16 and m['operations']==m['rate']*(8 if m['rate']==10000 else 2) for m in r['opened'])
            offset=30000
            for m in r['closed']+r['opened']:
                assert m['offset']==offset
                offset+=m['operations']
            check_state(r['verification'],n,9000,6000)
            check_state(r['final_state'],n,91000,6000)
            batches={'base':r['metrics'],'sessions':r['closed'],'offered':r['opened']}
        else:
            assert [m['phase'] for m in r['isolated']]==list(BASE)[1:]
            assert all(m['workers']==16 and m['rate']==10000 and m['operations']==(50000 if m['phase']=='mixed' else 10000) for m in r['isolated'])
            assert r['probe']['rate']==follow['rate'] and r['probe']['operations']==follow['rate']*30
            assert r['probe']['offset']==50000 and r['probe']['workers']==16
            check_state(r['final_state'],n,15000+follow['rate']*3,10000)
            batches={'isolated':r['isolated'],'confirmation':[r['probe']]}
        sig=[r.get('verification'),r['final_state']]
        for series,batch in batches.items():
            for m in batch:
                validate_metric(m)
                sig.append(m['checksum'])
                rows.append({**{k:r[k] for k in ('language','customers','pair','start','end')},'series':series,**m})
        assert signatures.setdefault(i//8,sig)==sig
    best=0
    for idx,rate in enumerate(RATES):
        ms=[r['opened'][idx] for r in data['runs'][8:]]
        if not all(m['p99']<100 and m['ops_s']>=.99*rate for m in ms):
            break
        best=rate
    assert follow['rate']==best>0 and len(rows)==352
    return rows

def embed(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')

def main():
    data=json.loads(SCREEN.read_text())
    follow=json.loads(FOLLOW.read_text())
    rows=verify(data,follow)
    with (SCREEN.parent/'observations.csv').open('w') as out:
        writer=csv.DictWriter(out,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    html=(ROOT/'report.html.in').read_text()
    for label,file in [('COST','scripts/cost.js'),('ANALYSIS','scripts/analysis.js'),('SECTIONS','docs/sections.html')]:
        html=html.replace('__'+label+'__',(ROOT/file).read_text())
    html=html.replace('__DATA__',embed(data)).replace('__FOLLOW__',embed(follow))
    html=html.replace('__AWS__',embed(json.loads((ROOT/'results/aws.json').read_text())))
    (ROOT/'index.html').write_text(html)
    print('Verified',len(rows),'measurements,',sum(m['operations'] for m in rows if m['phase']!='load'),'business operations')

if __name__=='__main__':
    if not __debug__:
        raise SystemExit('Run without -O to enable validations')
    main()

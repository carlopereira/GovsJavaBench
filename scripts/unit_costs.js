// node scripts/unit_costs.js [screening.json confirmation.json]
const {estimate,accepted}=require('./cost.js');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const file=process.argv[2]||path.join(root,'results','retest.json');
const data=read(file),follow=read(process.argv[3]||path.join(root,'results','confirmation.json'));
const q=read(path.join(root,'results','aws.json')).quotes;
const rows=[];
function scenario(n,series,phase,groups,rate){
  for(const factor of [.5,.75,1,1.5,2]){
    const est=estimate(groups,q,{rate,factor});
    const pass=groups.map(g=>accepted(g,100));
    const [j,g]=est?.stacks||[];
    const row={customers:n,series,phase,rate,utilization:.7,duty:.5,cpu_factor:factor,limit_ms:100,
      java_pass:pass[0],go_pass:pass[1],java_cpu:j?.cpu,go_cpu:g?.cpu,java_max_gib:j?.mem,go_max_gib:g?.mem,
      java_vcpu:j?.task.cores,go_vcpu:g?.task.cores,java_reserved_gib:j?.task.ram,go_reserved_gib:g?.task.ram,
      db_vcpu:est?.dbSize,db_usd_per_million:est?.dbCost,java_app_usd_per_million:j?.app,go_app_usd_per_million:g?.app,
      java_usd_per_million:j?.total,go_usd_per_million:g?.total,java_usd_per_operation:j&&j.total/1e6,
      go_usd_per_operation:g&&g.total/1e6,delta_usd_per_million:est?.delta,go_vs_java_pct:est&&(est.ratio-1)*100};
    rows.push(row);
    if(factor===1)console.log(n,series,phase,rate,j?.total,g?.total,row.go_vs_java_pct);
  }
}
function groups(runs,metric){
  return ['Java','Go'].map(l=>runs.filter(r=>r.language===l).map(metric));
}
for(const n of [100000,1000000]){
  const runs=data.runs.filter(r=>r.customers===n);
  let valid=true;
  runs[0].opened.forEach((m,i)=>{
    const g=groups(runs,r=>r.opened[i]);
    valid=valid&&g.every(samples=>accepted(samples,100));
    if(valid||!g.every(samples=>accepted(samples,100)))scenario(n,'offered','mixed',g,m.rate);
  });
}
follow.runs[0].isolated.forEach((m,i)=>scenario(1000000,'isolated',m.phase,groups(follow.runs,r=>r.isolated[i]),m.rate));
scenario(1000000,'confirmation','mixed',groups(follow.runs,r=>r.probe),follow.rate);
const columns=Object.keys(rows[0]);
fs.writeFileSync(path.join(path.dirname(file),'costs.csv'),[columns,...rows.map(row=>columns.map(k=>row[k]??''))].map(v=>v.join(',')).join('\n')+'\n');

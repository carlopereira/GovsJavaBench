// Equal traffic. The same functions are used by the report and its offline tests.
function medianCost(values) {
  if(![2,4].includes(values.length))throw Error("Esperados dois ou quatro pares");
  const sorted=values.slice().sort((a,b)=>a-b);
  const mid=sorted.length/2;
  return (sorted[mid-1]+sorted[mid])/2;
}
function accepted(rows,limit) {
  return [2,4].includes(rows.length) && rows.every(r=>r.p99<limit && (!r.rate||r.ops_s>=.99*r.rate));
}
function task(cpu,mem,quotes) {
  for(const [cores,low,high,step] of [[.25,.5,2,.5],[.5,1,4,1],[1,2,8,1],[2,4,16,1],[4,8,30,1],[8,16,60,4],[16,32,120,8]]) {
    if(cores<cpu)continue;
    for(let ram=low;ram<=high;ram+=step){
      if(ram===1.5||ram<mem)continue;
      return {cores,ram,hour:cores*quotes.vcpu.usd+ram*quotes.ram.usd};
    }
  }
  return null;
}
function estimate(groups,q,{rate,util=.7,load=.5,factor=1,limit=100,round=-1}) {
  if(!groups.every(g=>accepted(g,limit)&&g.every(m=>m.rate===rate))||rate<=0||util<=0||load<=0)return null;
  const stat=v=>round<0?medianCost(v):v[round];
  const usage=groups.map(rows=>{
    const cpu=stat(rows.map(m=>m.cpu_s/m.operations))*rate*factor;
    const db=stat(rows.map(m=>m.pg_cpu_s/m.operations))*rate*factor;
    const mem=(round<0?Math.max(...rows.map(m=>m.rss_mib)):rows[round].rss_mib)/1024;
    return {cpu,db,mem,task:task(cpu/util,mem/util,q)};
  });
  const dbSize=[2,4,8,16,32].find(n=>n*util>=Math.max(...usage.map(u=>u.db)));
  if(!dbSize||usage.some(u=>!u.task))return null;
  const dbQuote=q[dbSize===2?'rds':'db'+dbSize];
  const unit=1e6/(3600*rate*load);
  const dbHour=dbQuote.usd+q.storage.usd*100/730;
  const dbCost=dbHour*unit;
  const stacks=usage.map(u=>({...u,app:u.task.hour*unit,total:(u.task.hour+dbHour)*unit}));
  const [j,g]=stacks;
  return {stacks,dbSize,dbHour,dbCost,ratio:g.total/j.total,delta:g.total-j.total,appRatio:g.app/j.app};
}
if(typeof module!=='undefined')module.exports={estimate,accepted,task,medianCost};

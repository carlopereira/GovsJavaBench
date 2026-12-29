const scopeName=()=>size===100000?'100 mil clientes':'1 milhão de clientes';
const lenFmt=n=>fmt(n/1000)+' mil';
const measured=(test,idx)=>langs.map(l=>data.runs.filter(r=>r.customers===size&&r.language===l).map(r=>r[test][idx]));
const separate=idx=>langs.map(l=>follow.runs.filter(r=>r.language===l).map(r=>idx===-1?r.probe:r.isolated[idx]));
const config=()=>({rate:+$('demand').value,util:+$('util').value/100,load:+$('duty').value/100,
                  factor:+$('factor').value,limit:+$('slo').value});
const levels=data.runs[0].opened.map(m=>m.rate);
const sessions=data.runs[0].closed.map(m=>m.workers);
const med=(rows,k)=>medianCost(rows.map(m=>m[k]));
const worst=rows=>Math.max(...rows.map(m=>m.p99));
const shortUsd=v=>'US$ '+fmt(v,5);
const signed=x=>(x>0?'+':'')+fmt(x,1)+'%';
const contrast=ratio=>ratio===1?'Mesmo custo':signed((ratio-1)*100);
const pass=(m,slo)=>m.p99<slo && (!m.rate||m.ops_s>=.99*m.rate);
const status=(rows,slo)=>{
  const n=rows.filter(m=>pass(m,slo)).length;
  return '<span class="'+(n===rows.length?'good':'bad')+'">'+n+'/'+rows.length+'</span>';
};
function steps(slo) {
  const open=levels.map((rate,i)=>measured('opened',i));
  const closed=sessions.map((w,i)=>measured('closed',i));
  const maximum=langs.map((_,l)=>{
    let rate=0;
    for(const [idx,g] of open.entries()){
      if(!accepted(g[l],slo))break;
      rate=levels[idx];
    }
    return rate;
  });
  const best=langs.map((_,l)=>closed.map((g,i)=>({w:sessions[i],rate:med(g[l],'ops_s'),ok:accepted(g[l],slo)}))
        .filter(m=>m.ok).sort((a,b)=>b.rate-a.rate)[0]);
  return {open,closed,maximum,best};
}
function scenarioGraph(id,labels,series,limit,desc){
  const log=limit!==null;
  const max=log?10**Math.ceil(Math.log10(Math.max(limit,...series.flat()))):Math.ceil(Math.max(...series.flat())/20000)*20000;
  const min=log?10**Math.floor(Math.log10(Math.min(...series.flat(),limit))):0;
  const ticks=log?Array.from({length:Math.round(Math.log10(max/min))+1},(_,i)=>min*10**i):[0,max/4,max/2,max*.75,max];
  const x=i=>66+i*85;
  const y=v=>198-168*(log?Math.log10(v/min)/Math.log10(max/min):v/max);
  let svg='<div class="svgPlot"><svg viewBox="0 0 526 240" role="img" aria-label="'+desc+'">';
  for(const value of ticks){
    svg+='<path d="M57 '+y(value)+'H504" stroke="#dbe4e4"/><text text-anchor="end" x="49" y="'+(y(value)+4)+'">'+(log?fmt(value,Math.max(0,-Math.round(Math.log10(value)))):value?fmt(value/1000)+'k':'0')+'</text>';
  }
  labels.forEach((label,i)=>{svg+='<text x="'+x(i)+'" y="221" text-anchor="middle">'+label+'</text>'});
  if(log)svg+='<path d="M57 '+y(limit)+'H504" stroke="#344757" stroke-width="1.8" stroke-dasharray="6 4"/>';
  series.forEach((a,l)=>{
    const color=l?'#007a71':'#c54d19';
    svg+='<polyline stroke-width="2.8" fill="none" stroke="'+color+'" points="'+a.map((v,i)=>x(i)+','+y(v)).join(' ')+'"/>';
    a.forEach((v,i)=>{svg+='<g fill="'+color+'" transform="translate('+x(i)+' '+y(v)+')"><title>'+langs[l]+' · '+labels[i]+' · '+fmt(v,log?3:0)+(log?' ms':' op/s')+'</title>'+(l?'<circle r="4.5"/>':'<rect x="-5" y="-5" width="10" height="10" rx="1"/>')+'</g>'});
  });
  put(id,svg+'</svg></div><div class="split"><div class="key">'+langs.map(badge).join('')+'</div><span class="micro">'+(log?'Mil op/s ofertadas':'Sessões ativas')+'</span></div>');
}
function drawCapacity(){
  const slo=+$('slo').value;
  const {open,closed,maximum,best}=steps(slo);
  document.querySelectorAll('.scaleText').forEach(el=>el.textContent=scopeName());
  scenarioGraph('closedChart',sessions,langs.map((l,i)=>closed.map(g=>med(g[i],'ops_s'))),null,'Vazão mediana por número de sessões');
  scenarioGraph('openChart',levels.map(v=>v/1000),langs.map((l,i)=>open.map(g=>worst(g[i]))),slo,'Pior p99 por taxa de chegada');
  put('closedRead','<b>Maior mediana dentro da meta.</b> '+best.map((m,i)=>langs[i]+(m?' atingiu '+fmt(m.rate)+' op/s com '+m.w+' sessões':' não aprovou nenhum patamar')).join('. ')+'.');
  put('openRead','A linha tracejada marca a meta de '+fmt(slo)+' ms. <b>Maior taxa aprovada sem saltar degraus.</b> '+maximum.map((v,i)=>langs[i]+(v?' chegou a '+lenFmt(v)+' op/s':' não aprovou o primeiro degrau')).join('. ')+'.');
  put('passRule','Aprovação exige p99 abaixo de '+fmt(slo)+' ms e pelo menos 99% da taxa ofertada em cada rodada. O primeiro patamar dura 8 s e os demais, 2 s. Os valores abaixo mostram a vazão mediana, o pior p99 e quantas rodadas cumpriram os dois requisitos. Uma reprovação marca o fim da sequência válida, mesmo se um patamar superior passar isoladamente.');
  const cols=['Java op/s','p99 ms','≥ 100 ms','Passou','Go op/s','p99 ms','≥ 100 ms','Passou'];
  put('openTable',table(['Oferta/s',...cols],open.map((g,i)=>[fmt(levels[i]),...g.flatMap(rows=>[fmt(med(rows,'ops_s')),fmt(worst(rows),2),fmt(rows.reduce((s,m)=>s+m.late100,0)),status(rows,slo)])])));
  put('closedTable',table(['Sessões','Java op/s','p99 máx. · ms','Passou','Go op/s','p99 máx. · ms','Passou'],closed.map((g,i)=>[sessions[i],...g.flatMap(rows=>[fmt(med(rows,'ops_s')),fmt(worst(rows),3),status(rows,slo)])])));
  const confirmation=separate(-1);
  put('confirmTitle',fmt(follow.rate)+' operações/s durante 30 segundos');
  put('confirmRead','Maior taxa comum na triagem original. '+confirmation.map((g,i)=>langs[i]+' cumpriu os dois critérios em '+g.filter(m=>pass(m,100)).length+' de 2 rodadas').join('. ')+'. A tabela usa os dados da base de 1 milhão, mesmo com outro filtro.');
  const longCost=estimate(confirmation,q,{rate:follow.rate});
  if(longCost){
    $('confirmRead').insertAdjacentHTML('beforeend',' Com as premissas iniciais e o consumo destas janelas de 30 s, a estimativa por milhão é '+shortUsd(longCost.stacks[0].total)+' em Java e '+shortUsd(longCost.stacks[1].total)+' em Go. A simulação acima usa as rodadas curtas.');
  }
  put('confirmTable',table(['Stack','Par','Concluídas/s','Média · ms','p95 · ms','p99 · ms','≥ 100 ms','Passou'],follow.runs.map(r=>{
    const m=r.probe;
    return [badge(r.language),r.pair,fmt(m.ops_s),fmt(m.mean_ms,2),fmt(m.p95,2),fmt(m.p99,2),fmt(m.late100),pass(m,100)?'Sim':'Não'];
  })));
  const previous=+$('demand').value;
  const eligible=levels.filter(v=>v<=Math.min(...maximum));
  put('demand',eligible.length?eligible.map(v=>'<option value="'+v+'">'+fmt(v)+'</option>').join(''):'<option value="0">Sem taxa comum</option>');
  if(eligible.includes(previous))$('demand').value=previous;
}
function costPanels(result,opts,groups){
  const {rate,util,load,factor}=opts;
  const {stacks,ratio,delta,appRatio,dbSize,dbHour,dbCost}=result;
  const [j,g]=stacks;
  const dbName='db.m7g.'+({2:'large',4:'xlarge',8:'2xlarge',16:'4xlarge',32:'8xlarge'})[dbSize];
  const totalHour=rate*load*3600/1e6;
  const perPair=[0,1,2,3].map(round=>estimate(groups,q,{...opts,round}));
  const pairs=perPair.filter(Boolean).map(x=>(x.ratio-1)*100);
  let html='<div class="money">'+stacks.map((s,i)=>'<div class="'+langs[i].toLowerCase()+'">'+badge(langs[i])+'<div class="big">'+fmt(s.total,5)+'</div><p>US$ por milhão de operações</p>'+
    '<div class="stacked" aria-label="'+fmt(100*s.app/s.total,1)+'% aplicação"><span style="width:'+100*s.app/s.total+'%;background:currentColor"></span><span style="flex:1;background:#8197a6"></span></div><p>Aplicação '+fmt(100*s.app/s.total,1)+'% · Banco '+fmt(100*dbCost/s.total,1)+'%</p></div>').join('')+
    '<div><b>Go em relação a Java</b><div class="big">'+signed((ratio-1)*100)+'</div><p>'+(delta===0?'Mesma reserva nas duas stacks.':shortUsd(Math.abs(delta))+(delta<0?' a menos':' a mais')+' por milhão em Go.')+'</p><p>Apenas aplicação · '+contrast(appRatio)+'</p></div></div>';
  html+='<p class="fine">O trecho colorido representa a tarefa de aplicação e o cinza representa o RDS. As faixas mostram a composição de cada dólar, não o volume de tráfego.</p>';
  const lines=[
    ['CPU local por operação',...groups.map(ms=>fmt(medianCost(ms.map(m=>m.cpu_s/m.operations*1e6)),2)+' µs')],
    ['Maior RSS observado',...stacks.map(u=>fmt(u.mem*1024,1)+' MiB')],
    ['vCPU necessárias com folga',...stacks.map(u=>fmt(u.cpu/util,3))],
    ['Reserva Fargate',...stacks.map(u=>fmt(u.task.cores,2)+' vCPU · '+fmt(u.task.ram,1)+' GiB')],
    ['Aplicação / milhão',...stacks.map(u=>shortUsd(u.app))],
    [dbName+' + disco / milhão',shortUsd(dbCost),shortUsd(dbCost)],
    ['Total / milhão',...stacks.map(u=>'<b>'+shortUsd(u.total)+'</b>')],
    ['Total / operação',...stacks.map(u=>'US$ '+fmt(u.total/1e6,11))],
    ['Total / bilhão',...stacks.map(u=>usd(u.total*1000))]
  ];
  html+='<div class="scroll">'+table(['Mesmo volume',badge('Java'),badge('Go')],lines)+'</div>';
  html+='<div class="strip"><b>O que explica a diferença?</b> O banco representa '+fmt(100*dbCost/j.total,1)+'% do custo de Java e '+fmt(100*dbCost/g.total,1)+'% do custo de Go. '+(ratio===1?'As duas aplicações cabem na mesma faixa de reserva. A diferença de memória não altera o valor por operação.':'A reserva de CPU e memória da tarefa muda o custo total em '+shortUsd(Math.abs(delta))+' por milhão. A parcela do banco é igual nas duas alternativas.')+'</div>';
  if(pairs.length)html+='<p class="fine"><b>Variação entre pares.</b> Recalculando as reservas de cada par isoladamente, a diferença de Go sobre Java vai de '+signed(Math.min(...pairs))+' a '+signed(Math.max(...pairs))+' em '+pairs.length+' pares. Essa faixa descreve as rodadas, sem representar um intervalo de confiança.</p>';
  if(rate===follow.rate&&size===1000000&&!separate(-1).every(rows=>accepted(rows,100)))html+='<div class="strip"><b>Atenção.</b> Esta taxa passou na triagem, mas falhou em pelo menos uma rodada de 30 s. Não use este custo para dimensionar tráfego contínuo.</div>';
  put('estimate',html);
  put('arithmetic','<b>Conta deste cenário.</b> '+fmt(totalHour,2)+' milhões de operações/h. O RDS custa US$ '+fmt(dbHour,4)+'/h. '+stacks.map((u,i)=>langs[i]+' = ('+fmt(u.task.hour,5)+' + '+fmt(dbHour,4)+') ÷ '+fmt(totalHour,2)+' = '+shortUsd(u.total)+' por milhão').join('. ')+'.');
}
function costs(){
  const opts=config(),{rate,load,limit}=opts;
  const groups=rate?measured('opened',levels.indexOf(rate)):null;
  const result=groups&&estimate(groups,q,opts);
  put('costScope',scopeName()+' · p99 abaixo de '+fmt(limit)+' ms · '+fmt(rate*load)+' op/s em média');
  if(result)costPanels(result,opts,groups);
  else{
    put('estimate','<div class="strip">'+(rate?'A demanda ultrapassa as classes de CPU ou memória do modelo.':'Nenhuma taxa comum passou na triagem. Ajuste o limite de p99 para comparar.')+'</div>');
    put('arithmetic','');
  }
  const row=(name,c)=>[name,...(c?[...c.stacks.map(u=>shortUsd(u.total)),contrast(c.ratio)]:['—','—','—'])];
  const columns=['Java / milhão','Go / milhão','Go vs. Java'];
  put('sensitivity',table(['Fator de CPU',...columns],[.5,.75,1,1.5,2].map(f=>row(fmt(f,2)+'×',groups&&estimate(groups,q,{...opts,factor:f})))));
  put('typeCosts',table(['Operação',...columns],follow.runs[0].isolated.map((m,i)=>row(labels[m.phase],estimate(separate(i),q,{...opts,rate:m.rate})))));
  put('typeEvidence',table(['Operação','Java CPU/op · µs','Java p99 · ms','Go CPU/op · µs','Go p99 · ms'],
    follow.runs[0].isolated.map((m,i)=>[labels[m.phase],...separate(i).flatMap(g=>[fmt(medianCost(g.map(t=>t.cpu_s/t.operations*1e6)),2),fmt(worst(g),2)])])));
  const cap=steps(opts.limit);
  put('rateCosts',table(['Pico · op/s',...columns],levels.filter(r=>r<=Math.min(...cap.maximum)).map((r,i)=>row(fmt(r),estimate(measured('opened',i),q,{...opts,rate:r})))));
  executive(result,opts,cap);
  decision(result,opts);
}
function decision(result,opts){
  const cap=steps(opts.limit);
  const [j,g]=pair('mixed','ops_s');
  const rss=pair('mixed','rss_mib');
  const cpu=pair('mixed',m=>m.cpu_s*1e6/m.operations);
  const confirmed=separate(-1).map(group=>group.every(m=>pass(m,100)));
  const text=[
   ['Desempenho em '+scopeName(),'Com quatro sessões, Java concluiu '+fmt(j)+' op/s e Go, '+fmt(g)+' op/s. '+(compare('mixed','ops_s').clear?'A direção foi consistente nos quatro pares.':'Pelo critério do protocolo, a diferença não é conclusiva.')+' Na triagem com fila e p99 abaixo de '+fmt(opts.limit)+' ms, os maiores patamares aprovados foram '+fmt(cap.maximum[0])+' e '+fmt(cap.maximum[1])+' op/s, respectivamente.'],
   ['Confirmação por 30 segundos','No teste de 30 s com 1 milhão de clientes e '+fmt(follow.rate)+' op/s, '+(confirmed.every(Boolean)?'ambas as stacks atenderam à meta original nos dois pares':confirmed.some(Boolean)?'só '+langs[confirmed.indexOf(true)]+' aprovou as duas rodadas':'nenhuma stack passou nas duas rodadas')+'. O pior p99 foi '+fmt(worst(separate(-1)[0]),2)+' ms em Java e '+fmt(worst(separate(-1)[1]),2)+' ms em Go. Isso não garante o mesmo resultado durante um dia inteiro.'],
   ['Memória e CPU','Na mistura com quatro sessões, o pico mediano de RSS foi '+fmt(rss[0],1)+' MiB em Java e '+fmt(rss[1],1)+' MiB em Go. Já o tempo de CPU por operação foi '+fmt(cpu[0],2)+' µs e '+fmt(cpu[1],2)+' µs. A reserva mínima de memória depende também da faixa de vCPU escolhida.'],
   ['Custo na simulação atual',result?'Com pico de '+fmt(opts.rate)+' op/s, a projeção é '+shortUsd(result.stacks[0].total)+' em Java e '+shortUsd(result.stacks[1].total)+' em Go por milhão. '+(result.ratio===1?'A aplicação cabe na mesma reserva em ambos os casos.':'A diferença em Go é '+signed((result.ratio-1)*100)+' sobre o custo total de Java. '): 'Sem ponto comum ou classe compatível neste cenário. Faltam dados para estimar a diferença.']
  ];
  put('decision','<div class="takeaways">'+text.map(([h,p])=>'<div><h3>'+h+'</h3><p>'+p+'</p></div>').join('')+'</div>'+
    '<div class="strip"><b>Recomendação.</b> Não aprovaria uma reescrita com base apenas neste ensaio. Mediria primeiro um fluxo real nas duas stacks em ARM64 na AWS, com a mesma redundância, duração, SLO e banco. Depois compararia a economia anual líquida ao custo da mudança e ao risco operacional.</div>');
}
function hostInfo(){
  const h=env.machine,pg=h.settings;
  const runs=[...data.runs,...follow.runs], first=runs[0].host,last=runs.at(-1).host_end;
  const ms=runs.flatMap(r=>r.metrics?[...r.metrics,...r.closed,...r.opened]:[...r.isolated,r.probe]);
  const range=(k,f=1,d=1)=>{
    const vals=ms.map(m=>m[k]/f);
    return fmt(Math.min(...vals),d)+' a '+fmt(Math.max(...vals),d);
  };
  const power=[...new Set(runs.flatMap(r=>[r.host.power,r.host_end.power]))].map(s=>s.includes('Battery')?'bateria':'tomada').join(' e ');
  const items=[
    ['Processador e sistema',env.chip+' · '+h['hw.model']+' · '+env.arch+'. '+h['hw.physicalcpu']+' núcleos físicos, '+h['hw.perflevel0.physicalcpu']+' de desempenho e '+h['hw.perflevel1.physicalcpu']+' de eficiência. macOS '+env.os+' ('+h.build+'), Darwin '+h.kernel+'. Alimentação registrada em '+power+'.'],
    ['Memória unificada',fmt(env.memory/2**30)+' GiB instalados. No início, '+fmt(first.free_mib)+' MiB livres e '+fmt(first.available_mib/1024,2)+' GiB disponíveis. No fim, '+fmt(last.free_mib)+' MiB livres e '+fmt(last.available_mib/1024,2)+' GiB disponíveis. O macOS pode recuperar parte da memória em cache.'],
    ['Durante as medições','Entre as '+ms.length+' fases, a memória disponível ao final de cada fase variou de '+range('available_mib',1024,2)+' GiB e a livre de '+range('free_mib',1,0)+' MiB. A utilização média de CPU do computador por fase foi de '+range('host_cpu_pct')+'%. Swap ocupado no início e no fim, respectivamente, '+fmt(first.swap_used_mib)+' e '+fmt(last.swap_used_mib)+' MiB.'],
    ['Disco e rede',h.disk.filter(s=>s.includes('Disk Size')).map(s=>s.split('(')[0].split(':').at(-1).trim().replace('.',',')).join('')+' de SSD local APFS, Apple Fabric. Espaço livre inicial de '+fmt(first.free_disk_gib,1)+' GiB. Clientes e PostgreSQL no mesmo Mac, por TCP em 127.0.0.1, sem TLS. O banco e os programas disputam os mesmos núcleos.'],
    ['Stack Java','OpenJDK Zulu 27.0.1.1+4 · HotSpot, G1 GC, heap máximo automático de '+fmt(Number(h.java_flags.match(/MaxHeapSize=(\d+)/)[1])/2**30,2)+' GiB. Driver pgJDBC '+env.jdbc+', SQL preparado desde a primeira execução e pool de threads.'],
    ['Stack Go',env.go+' · pgx '+env.pgx+' em modo nativo, cache de instruções e goroutines. As duas aplicações são CLIs diretas, sem framework web, ORM ou API externa. Uma conexão por trabalhador ativo, até 64 conexões abertas.'],
    ['PostgreSQL 17.12','Cluster isolado em UTF-8. Buffers compartilhados de '+pg.shared_buffers+', work_mem de '+pg.work_mem+', blocos de '+fmt(+pg.block_size)+' bytes e '+pg.max_connections+' conexões permitidas. fsync, commit síncrono, páginas completas de WAL e métricas de I/O ligados. Autovacuum desligado apenas para o experimento.'],
    ['Instrumentação','Python '+h.python+', psycopg '+h.psycopg+' e psutil '+h.psutil+'. RSS amostrado a cada 10 ms, CPU por processo e contadores de disco por IOKit. Dados coletados das '+first.at.slice(11,19)+' às '+last.at.slice(11,19)+' no horário de Brasília. Não houve isolamento físico de outros programas.']
  ];
  put('hostInfo','<div class="hostgrid">'+items.map(([h,p])=>'<div><h3>'+h+'</h3><p>'+p+'</p></div>').join('')+'</div>'+
    '<details><summary>Ver disponibilidade de memória antes de cada execução</summary><div class="scroll">'+
    table(['Início','Base','Stack','Par','Livre · MiB','Disponível · GiB','Disco livre · GiB'],runs.map(r=>[r.start.slice(11,19),r.metrics?fmt(r.customers):'Complementar',badge(r.language),r.pair,fmt(r.host.free_mib),fmt(r.host.available_mib/1024,2),fmt(r.host.free_disk_gib,1)]))+'</div></details>');
  put('pricing','Preços regionais sob demanda consultados em '+aws.captured.split('-').reverse().join('/')+'. <a href="'+q.vcpu.url+'">Fargate ARM64 (CSV)</a> · US$ '+fmt(q.vcpu.usd,4)+' por vCPU-h e US$ '+fmt(q.ram.usd,5)+' por GB-h. <a href="'+q.rds.url+'">RDS PostgreSQL (CSV)</a> · db.m7g.large a US$ '+fmt(q.rds.usd,3)+'/h, com preço proporcional nas classes maiores. Disco gp3 a US$ '+fmt(q.storage.usd,3)+'/GB-mês. <a href="https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html">Faixas de reserva permitidas</a>.');
}
function analysis(){drawCapacity();costs()}
$('slo').onchange=analysis;
for(const id of ['demand','duty','util','factor'])$(id).onchange=costs;
$('reset').onclick=()=>{
  for(const [id,v] of Object.entries({slo:100,duty:50,util:70,factor:1}))$(id).value=v;
  drawCapacity();
  if([...$('demand').options].some(o=>o.value==='10000'))$('demand').value=10000;
  costs();
};
function executive(result,opts,cap){
  const {rate,limit,load}=opts;
  const ratio=result?.ratio;
  const title=!result?'Não há comparação de custo nesta configuração.':
    ratio===1?'Java e Go empatam no custo projetado.':'Go custa <em>'+fmt(Math.abs(ratio-1)*100,1)+'% '+(ratio>1?'a mais':'a menos')+'</em> que Java na simulação.';
  put('verdict',title);
  const detail=result?'Com pico de '+fmt(rate)+' op/s e média de '+fmt(load*rate)+' op/s, o modelo reserva '+fmt(result.stacks[0].task.cores,2)+' vCPU para Java e '+fmt(result.stacks[1].task.cores,2)+' para Go. '+(ratio>1?'O menor uso de memória do Go não compensou a diferença de CPU neste cenário.':ratio===1?'As duas aplicações cabem na mesma faixa de preço.':'A tarefa Go fica na faixa de preço menor.'):'Não há taxa aprovada em comum ou a reserva excede as classes modeladas.';
  put('verdictDetail',detail);
  const line=(name,values)=>'<div class="summaryRow"><span>'+name+'</span>'+values.map((value,i)=>'<strong class="'+langs[i].toLowerCase()+'">'+value+'</strong>').join('')+'</div>';
  put('summaryBox',line(scopeName(),langs.map(badge))+
    line('US$ / milhão de operações',result?result.stacks.map(s=>fmt(s.total,5)):['—','—'])+
    line('Pico na triagem¹ · op/s',cap.maximum.map(v=>v?fmt(v):'—'))+
    line('4 sessões · op/s',pair('mixed','ops_s').map(v=>fmt(v)))+
    line('Pico de RSS² · MiB',pair('mixed','rss_mib').map(v=>fmt(v,1)))+
    '<div class="muted" style="margin-top:12px">¹ Maior oferta aprovada em 4/4 rodadas curtas com p99 &lt; '+fmt(limit)+' ms. &nbsp; ² Mediana da carga mista com quatro sessões.</div>');
  const confirm=separate(-1).map(rows=>accepted(rows,100));
  const outcome=confirm.every(Boolean)?'ambas passaram':confirm.some(Boolean)?'só '+langs[confirm.indexOf(true)]+' passou nas duas rodadas':'nenhuma passou nas duas rodadas';
  const same=levels.filter((r,i)=>r<=Math.min(...cap.maximum)&&estimate(measured('opened',i),q,{...opts,rate:r})?.ratio===1);
  put('takeHome','<p><b>Desempenho.</b> Com 1 milhão de clientes, '+outcome+' a '+fmt(follow.rate)+' op/s por 30 s, com p99 abaixo de 100 ms e pelo menos 99% da demanda atendida. A capacidade contínua em produção ainda precisa ser medida.</p>'+
    '<p><b>Decisão.</b> '+(same.length?'A '+fmt(same.at(-1))+' op/s, o custo modelado empata. ':'O tamanho da reserva muda o custo. ')+'Eu não justificaria uma migração só pela memória. Os preços são da AWS e o desempenho foi medido localmente.</p>');
}

import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {Script} from 'node:vm';
import assert from 'node:assert/strict';

const root=fileURLToPath(new URL('../', import.meta.url));
const cwd=resolve(root,'appsscript');
const conf=resolve(root,'deployment.json');
const read=file=>readFileSync(resolve(cwd,file),'utf8');
const config=JSON.parse(read('.clasp.json'));
assert.equal(config.scriptId,'191T6fj6Ga6Ehm3vegxE0w36bS069Xq--d9BirZ-zesaVdd3OVoLtDHWr');
const manifest=JSON.parse(read('appsscript.json'));
assert.deepEqual(manifest.webapp,{executeAs:'USER_DEPLOYING',access:'DOMAIN'});
assert.equal(manifest.timeZone,'America/Sao_Paulo');
const page=read('../index.html').replaceAll(/\/Users\/[^"\s]+\/\.local\/db/g,'[PGDATA]');
assert(!page.includes('/Users/'));
const script=page.match(/<script>([\s\S]*?)<\/script>/);
assert(script && page.match(/<script>/g).length===1);
new Script(script[1]);
// Encapsular o JS evita que o parser do HtmlService interprete HTML e URLs em strings.
const encoded=Buffer.from(script[1],'utf8').toString('base64');
const loader='(function(){var s=document.createElement("script");s.text=new TextDecoder().decode(Uint8Array.from(atob("'+encoded+'"),function(b){return b.charCodeAt(0)}));document.head.appendChild(s)})();';
const html=page.replace(/^[\s\S]*?<style>/,'<!DOCTYPE html><html><head><base target="_self"><style>')
  .replace(script[0],()=>'<script>'+loader+'</script>')
  .replaceAll('href="https://','target="_blank" rel="noopener" href="https://')
  .replace('</footer>\n<script>', '<p class="wrap note">Uso interno. A abertura deste relatório registra seu e-mail corporativo, a data e o horário de Brasília.</p></footer>\n<script>');
assert(html.includes('seu e-mail corporativo'));
assert(!html.includes('docs.google.com/spreadsheets'));
writeFileSync(resolve(cwd,'index.html.html'),html);
const clasp=(...args)=>execFileSync('clasp',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
if(process.argv.includes('--push')){
  const previous=existsSync(conf)?JSON.parse(readFileSync(conf,'utf8')):null;
  const list=clasp('list-deployments');
  if(previous)assert(list.includes(previous.deploymentId));
  else assert(!/AKfycb[\w-]+\s+@\d+/.test(list),'Confirme a implantação existente antes de prosseguir.');
  console.log(clasp('push','-f'));
  const out=clasp('deploy',...(previous?['-i',previous.deploymentId]:[]),'-d','Benchmark Java × Go · '+new Date().toISOString());
  console.log(out);
  const [,deploymentId,v]=out.match(/(AKfycb[\w-]+)\s+@(\d+)/);
  const url='https://script.google.com/a/macros/contaazul.com/s/'+deploymentId+'/exec';
  writeFileSync(conf,JSON.stringify({deploymentId,version:+v,url},null,2)+'\n');
  console.log(url);
}

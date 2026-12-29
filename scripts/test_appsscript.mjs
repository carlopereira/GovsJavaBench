import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync('appsscript/code.gs.js','utf8');
const rows=[];
const sheet={getLastRow:()=>rows.length,appendRow:row=>rows.push(row),getRange:(r,c)=>({setNumberFormat:f=>assert.equal(f,'dd/MM/yyyy HH:mm:ss')})};
let locked=false;
const context=vm.createContext({
  Session:{getActiveUser:()=>({getEmail:()=>context.email})},
  HtmlService:{createHtmlOutput:s=>s,createHtmlOutputFromFile:f=>({setTitle:()=>({addMetaTag:()=>f})})},
  LockService:{getScriptLock:()=>({waitLock:()=>{locked=true},hasLock:()=>locked,releaseLock:()=>{locked=false}})},
  SpreadsheetApp:{openById:()=>({getSheetByName:n=>n==='Acessos'?sheet:null}),flush:()=>assert(locked)},
  console:{error:msg=>{throw Error(msg)}}
});
vm.runInContext(code,context);
for(const email of ['','a@example.com','fake@contaazul.com.invalid','a@b@contaazul.com','=formula@contaazul.com']) {
  context.email=email;
  assert.match(context.doGet({parameter:{email:'test@contaazul.com'}}),/restrito/);
}
assert.equal(rows.length,0);
for(const email of ['TEST@contaazul.com','visitor@contaazul.com']){
  context.email=email;
  assert.equal(context.doGet(),'index');
  assert.equal(rows.at(-1)[1],email.toLowerCase());
  assert(Number.isFinite(rows.at(-1)[0].getTime()));
  assert(!locked);
}
assert.equal(rows.length,3);
console.log('Access checks passed');

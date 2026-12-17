const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
const code=app.slice(app.indexOf('// Journal des opérations :'),app.indexOf('function renderOpsLog()'));
function setup(storage=new Map(),employee=false){
 const sent=[],alerts=[];let status=200;
 const ctx=vm.createContext({EQ:employee,state:null,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  navigator:{onLine:true},document:{addEventListener(){}},window:{addEventListener(){}},
  setInterval(){},setTimeout(){return 1},clearTimeout(){},AbortController,
  alert:s=>alerts.push(s),fetch:async (url,req)=>{sent.push(JSON.parse(req.body));if(status===0)throw Error('network');return {ok:status===200,status}}});
 vm.runInContext(code+'\nthis.api={sendOp,retryOps,flushOps,opButton};',ctx);
 return {api:ctx.api,sent,alerts,storage,fail:s=>{status=s}};
}
(async()=>{
 const d='2026-12-17',a=setup();
 a.fail(429);await a.api.sendOp('confirme','epandage',d,{produit:'test',verglas:true});
 assert.match(a.alerts[0],/429/);assert.match(a.api.opButton(d,'epandage'),/attente/);
 assert.equal(Object.keys(JSON.parse(a.storage.get('ops-pending-v1'))).length,2);
 assert.equal(a.storage.has('ops-local'),false);
 const b=setup(a.storage);b.fail(0);await b.api.sendOp('confirme','sortie',d);
 assert.match(b.alerts[0],/injoignable/);
 assert.equal(Object.keys(JSON.parse(b.storage.get('ops-pending-v1'))).length,3);
 b.fail(200);await b.api.retryOps();
 assert.equal(Object.keys(JSON.parse(b.storage.get('ops-pending-v1'))).length,0);
 const local=JSON.parse(b.storage.get('ops-local'));assert.equal(local[d+':epandage'].produit,'test');assert.equal(local[d+':sortie'].action,'confirme');assert.equal(local[d+':verglas'].action,'confirme');
 const c=setup();c.fail(403);await c.api.sendOp('refuse','sortie',d);
 assert.match(c.alerts[0],/403/);
 await c.api.sendOp('annule','sortie',d);c.fail(200);await c.api.retryOps();
 assert.equal(JSON.parse(c.storage.get('ops-local'))[d+':sortie'].action,'annule');
 const employee=setup(new Map([['ops-pending-v1',JSON.stringify({[d+':sortie']:{action:'confirme',date:d,type:'sortie'}})]]),true);
 await employee.api.retryOps();assert.equal(employee.sent.length,0);
 console.log('Operations queue: failure, persistence, retry, replacement and employee isolation passed.');
})().catch(e=>{console.error(e);process.exitCode=1});

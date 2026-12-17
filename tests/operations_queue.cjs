const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
const code=app.slice(app.indexOf('// Journal des opérations :'),app.indexOf('function renderOpsLog()'));
function setup(storage=new Map(),employee=false){
 const ctx=vm.createContext({EQ:employee,state:null,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  document:{addEventListener(){}},window:{addEventListener(){}},URLSearchParams,crypto:{randomUUID},
  alert(){},renderQuick(){},renderSeason(){},renderOpsLog(){},fetch(){throw Error('No direct network writes allowed')}});
 vm.runInContext(code+'\nthis.api={sendOp,opsIssueUrl,reconcileOps,opButton};',ctx);
 return {api:ctx.api,storage,setReceipts:r=>{ctx.state={operations:{recus:r}}}};
}
const date='2026-12-17',key=date+':epandage',key2=date+':sortie',legacy={
 [key]:{action:'confirme',type:'epandage',date,produit:'Sel',t:123},
 [key2]:{action:'confirme',type:'sortie',date,produit:null,t:124}};
const a=setup(new Map([['ops-pending-v1',JSON.stringify(legacy)]]));
let q=JSON.parse(a.storage.get('ops-pending-v1'));
assert.equal(Object.keys(q).length,2);assert.ok(q[key].id);assert.notEqual(q[key].id,q[key2].id);
let u=new URL(a.api.opsIssueUrl()),body=JSON.parse(u.searchParams.get('body'));
assert.equal(u.origin,'https://github.com');assert.equal(u.pathname,'/mdulac86/Deneigement/issues/new');
assert.equal(u.searchParams.get('title'),'Journal déneigement (app)');
assert.equal(body.operations.length,2);assert.equal(body.operations[0].produit,'Sel');
assert.match(a.api.opButton(date,'epandage'),/transmettre/);
const b=setup(a.storage);assert.equal(JSON.parse(b.storage.get('ops-pending-v1'))[key].id,q[key].id);
b.setReceipts({[q[key].id]:{date,type:'epandage',action:'refuse'}});b.api.reconcileOps();
assert.equal(Object.keys(JSON.parse(b.storage.get('ops-pending-v1'))).length,2);
b.setReceipts({[q[key].id]:{date,type:'epandage',action:'confirme'}});b.api.reconcileOps();
assert.equal(Object.keys(JSON.parse(b.storage.get('ops-pending-v1'))).length,1);
b.api.sendOp('annule','sortie',date);let newer=JSON.parse(b.storage.get('ops-pending-v1'))[key2];
assert.notEqual(newer.id,q[key2].id);assert.equal(newer.action,'annule');
b.setReceipts({[q[key2].id]:{date,type:'sortie',action:'confirme'}});b.api.reconcileOps();
assert.equal(Object.keys(JSON.parse(b.storage.get('ops-pending-v1'))).length,1);
b.setReceipts({[newer.id]:{date,type:'sortie',action:'annule'}});b.api.reconcileOps();
assert.equal(Object.keys(JSON.parse(b.storage.get('ops-pending-v1'))).length,0);
const employee=setup(new Map([['ops-pending-v1',JSON.stringify(legacy)]]),true);
employee.api.sendOp('annule','sortie',date);assert.deepEqual(JSON.parse(employee.storage.get('ops-pending-v1')),legacy);
console.log('Operations GitHub: migration of two pending confirmations, issue URL, exact receipt reconciliation, replacement, employee isolation passed.');

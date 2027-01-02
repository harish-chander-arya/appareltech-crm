// Run with node --require tsx/cjs scripts/test-crm.cjs. No database connection.
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const user = { id:'1', username:'demo', userId:'A', fullName:'Demo', role:'Salesperson',
  status:'Active', passwordHash:bcrypt.hashSync('fixture',4), monthlyTarget:0 };
const session = { user, fingerprintHash:'fixture', expiresAt:new Date(Date.now()+60000) };
let device = 'Pending', cookie, expired = false;
require('next/headers').cookies = async () => ({ get: () => cookie });
const writes = [], reads = [], dispatches = [], payments = [];
let allocations;
const insert = ({data}) => { writes.push(data); return data; };
const model = name => ({
  create: insert, update:insert, findUnique:({where})=>({salesperson:Object.values(where).includes('private')?'Other':'Demo',status:'Completed'}),
  findMany:({where})=>{ reads.push([name,where]); return []; }
});
const entries = list => ({
  create:({data})=>{const row={...data,id:String(list.length)}; list.push(row); return row;},
  findMany:()=>list,
});
const db = {
  $transaction:callback=>callback({...db,$queryRaw:()=>[{id:user.id}]}),
  session:{create:insert, findUnique:()=>session, deleteMany:()=>{expired=true;}},
  user:{...model('user'),findFirst:({where})=>where.OR?null:user,findUnique:({where})=>where.id===user.id?user:null,
    findMany:({select})=>select?.passwordHash?[user]:[]},
  device:{...model('device'),findUnique:()=>({userId:'owner',fingerprintHash:'other'}),updateMany:()=>({count:1}),
    findMany:args=>args.take===2?[{status:device}]:model('device').findMany(args)},
  activityLog:{...model('logs'),count:()=>0},
  salespersonSetting:{...model('team'),findUnique:()=>null},
  lead:model('lead'), followUp:model('task'), transaction:model('order'), customer:model('customer'),
  wholesaler:{...model('ledger'),findUnique:()=>({id:'w',salesperson:'Demo',wholesalerId:'W'})},
  wholesalerDispatch:entries(dispatches), wholesalerPayment:entries(payments),
  wholesalerPaymentAllocation:{deleteMany:()=>{},createMany:({data})=>{allocations=data;}},
};
const file = require.resolve('../lib/db.ts');
require.cache[file] = {id:file, filename:file, loaded:true, exports:{db}};
const api = name => require('../app/api/'+name+'/route.ts');
const req = (body={},query='')=>new Request('http://localhost/'+query,{method:'POST',body:JSON.stringify(body)});
async function run() {
  const crm=api('crm'), records=api('records'), ledger=api('wholesalers'), admin=api('admin/users');
  assert.equal((await crm.GET(req())).status,401);
  const login=()=>api('auth/login').POST(req({username:'demo',password:'fixture',fingerprint:'fixture-device'}));
  assert.equal((await login()).status,403);
  device='Approved';
  const response=await login();
  cookie=response.cookies.get('atcrm_session');
  assert(cookie.httpOnly && Math.abs(cookie.expires.getTime()-Date.now()-43200000)<5000);
  user.mustChangePassword=true;
  assert.equal((await (await crm.GET(req())).json()).mustChangePassword,true);
  user.mustChangePassword=false;
  db.wholesalerDispatch.aggregate=({where})=>{
    if(user.role==='Salesperson') assert.equal(where.wholesaler.salesperson.equals,'Demo');
    return {_count:3,_sum:{totalAmount:123.45}};
  };
  const scoped=await (await crm.GET(req({},'?scope=lead'))).json();
  assert.deepEqual(reads.map(r=>r[0]),['lead','task']);
  assert(!scoped.transactions && scoped.followUps && scoped.leads);
  await ledger.GET(req({},'?account=W'));
  assert(reads.every(([,where])=>where.salesperson.equals==='Demo'));
  const originalLeadRead=db.lead.findMany;
  db.lead.findMany=()=>[{stage:'Won / Converted',estValue:25408}];
  const dashboard=await (await crm.GET(req())).json();
  assert.equal(dashboard.summary.activeLeads,0);
  assert.equal(dashboard.summary.leads,1);
  assert.equal(dashboard.summary.revenue,0);
  assert.equal(dashboard.summary.dispatchCount,3);
  assert.equal(dashboard.summary.dispatched,123.45);
  assert.equal(dashboard.stageCounts.find(s=>s.stage==='Won / Converted').value,25408);
  db.lead.findMany=()=>[{stage:'Lost',estValue:100},{stage:'On Hold',estValue:50}];
  const changed=await (await crm.GET(req({},'?scope=lead'))).json();
  assert.equal(changed.summary.activeLeads,1);
  assert.equal(changed.summary.leads,2);
  const originalOrderRead=db.transaction.findMany;
  db.transaction.findMany=()=>[{orderValue:200,amountPaid:25},{orderValue:50,amountPaid:50}];
  const sales=await (await crm.GET(req({},'?scope=transaction'))).json();
  assert.deepEqual(sales.summary,{revenue:250,paid:75,pending:175,orders:2});
  db.transaction.findMany=originalOrderRead;
  db.lead.findMany=originalLeadRead;
  assert.equal((await admin.GET(req())).status,403);
  for (const type of ['lead','followUp','transaction']) {
    for (const id of [undefined,'fixture']) {
      const data={customerName:'Sample',orderValue:50,amountPaid:20};
      assert.equal((await records.POST(req({type,id,data}))).status,200);
      if (type==='transaction') assert.equal(writes.at(-2).pendingAmount,30);
    }
    assert.equal((await records.POST(req({type,id:'private',data:{}}))).status,403);
    assert.equal((await records.POST(req({type,data:{salesperson:'Someone else'}}))).status,403);
  }
  assert.equal((await records.PATCH(req({type:'followUp',id:'F',data:{status:'Completed'}}))).status,200);
  db.followUp.updateMany=()=>{};
  db.lead.delete=db.followUp.delete=()=>{};
  for (const type of ['lead','followUp']) {
    assert.equal((await records.DELETE(req({},'?type='+type+'&id=fixture'))).status,200);
  }
  const post=async body=>assert.equal((await ledger.POST(req({...body,wholesalerId:'W'}))).status,200);
  const send=totalAmount=>post({action:'createDispatch',description:'Sample',dispatchDate:'2026-01-01',totalAmount});
  await post({action:'createAccount',name:'Fixture'});
  db.wholesaler.findUnique=()=>({id:'w',salesperson:'Other',wholesalerId:'W'});
  assert.equal((await ledger.POST(req({action:'receivePayment',paymentDate:'2026-01-02',amount:10,wholesalerId:'W'}))).status,403);
  db.wholesaler.findUnique=()=>({id:'w',salesperson:'Demo',wholesalerId:'W'});
  await send(10); await send(20);
  await post({action:'receivePayment',paymentDate:'2026-01-02',amount:35.25});
  assert.deepEqual(allocations.map(a=>Number(a.amount)),[10,20]);
  await send(8);
  assert.deepEqual(allocations.map(a=>Number(a.amount)),[10,20,5.25]);
  user.role='Manager';
  const employee={username:'sample',fullName:'Sample',password:'fixture1',role:'Salesperson'};
  assert.equal((await admin.POST(req(employee))).status,200);
  assert.equal((await admin.POST(req({...employee,role:'Manager'}))).status,403);
  assert.equal((await admin.PATCH(req({}))).status,403);
  assert.equal((await api('admin/activity-logs').GET(req())).status,403);
  user.role='Super Admin';
  assert.equal((await admin.PATCH(req({deviceId:'D',status:'Approved'}))).status,200);
  db.user.findUnique=()=>({...user,id:'2',userId:'B',role:'Salesperson'});
  db.salespersonSetting.updateMany=()=>{};
  db.user.findFirst=()=>null;
  assert.equal((await admin.PATCH(req({...employee,action:'updateUser',userId:'B',fullName:'Demo',monthlyTarget:500}))).status,200);
  assert.equal((await admin.PATCH(req({action:'setUserStatus',userId:'B',status:'Inactive'}))).status,200);
  assert(expired);
  expired=false;
  assert.equal((await api('admin/activity-logs').GET(req())).status,200);
  assert.equal((await crm.GET(req())).status,200);
  assert(reads.some(([name])=>name==='device'));
  session.expiresAt=new Date(0);
  assert.equal((await crm.GET(req())).status,401);
  await api('auth/logout').POST();
  assert(expired);
  console.log('Mock CRM route checks passed');
}
run().catch(error=>{console.error(error); process.exitCode=1;});


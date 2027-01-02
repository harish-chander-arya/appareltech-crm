import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { db, invoke, reset, state } from '../phase5/isolation';
import { dashboard, salesPages, stages } from '../../lib/workspace/contracts';
import { recordPage } from '../../lib/workspace/recordPages';
import { money, paise } from '../../lib/workspace/ledgerSummary';

// Load the real routes only after isolation has blocked sockets and replaced Prisma.
const api: typeof import('../../app/api/salesperson/[...path]/route') = require('../../app/api/salesperson/[...path]/route');
const { salesBinding } = require('../../lib/security');
const createdAt = new Date('2026-01-01');
const registered = new Date('2025-01-01');
const people = ['Seller Alpha','Seller Beta'].map((fullName,i)=>({...state.user,fullName,id:'id'+i,
  userId:'emp'+i,username:'seller'+i,createdAt:registered}));
type Row = Record<string,any>;
function fixture() {
  reset();
  const rows: Record<string,Row[]> = {lead:[],followUp:[],transaction:[],wholesaler:[],customer:[],
    wholesalerDispatch:[],wholesalerPayment:[],wholesalerPaymentAllocation:[],activityLog:[]};
  const actor = (i:number)=>Object.assign(state.user,people[i]);
  actor(0);
  const settings = people.map(u=>({name:u.fullName,active:true,target:50000}));
  const settingsState = {legacy:true,failAudit:false,failRead:false,failLinks:false,device:'Approved'};
  const matches = (row:Row, where:Row={}):boolean=>Object.entries(where).every(([field,val])=>{
    if (field==='AND') return val.every((w:Row)=>matches(row,w));
    if (field==='OR') return val.some((w:Row)=>matches(row,w));
    if (field==='sourceLead') return rows.lead.some(lead=>lead.leadId===row.sourceLeadId && matches(lead,val.is));
    if (field==='followUp') return !rows.followUp.some(t=>t.sourceLeadId===row.leadId);
    if (field==='dispatch'||field==='payment') {
      const list=field==='payment'?rows.wholesalerPayment:rows.wholesalerDispatch;
      return list.some(r=>r.id===row[field+'Id'] && matches(r,val));
    }
    const v=row[field];
    if (val==null) return v==null;
    if (val instanceof Date) return +val===+v;
    if (typeof val!=='object') return val===v;
    if (val.in) return val.in.includes(v);
    if (val.notIn) return !val.notIn.includes(v);
    if (val.equals) return val.equals.toLowerCase()===v.toLowerCase();
    if ('contains' in val) return v?.toLowerCase().includes(val.contains);
    return v!=null && (!('gte' in val)||v>=val.gte) && (!('lt' in val)||v<val.lt) && (!('gt' in val)||v>val.gt);
  });
  function model(name:string) {
    const find = ({where}:Row)=>rows[name].filter(r=>matches(r,where));
    // Prisma decimals cross the storage boundary as values, never as JS class instances.
    const stored = (data:Row)=>data.pendingAmount==null?data:{...data,pendingAmount:String(data.pendingAmount)};
    const update = (arg:Row)=>find(arg).map(r=>Object.assign(r,stored(arg.data)));
    return {
      findFirst:(arg:Row)=>{
        const row=find(arg)[0];
        return row && name==='lead'?{...row,followUp:rows.followUp.find(t=>t.sourceLeadId===row.leadId)}:row;
      },
      findUnique:(arg:Row)=>find(arg)[0] ?? null,
      findMany:(arg:Row)=>{
        if(settingsState.failRead && name==='lead') throw new Error('synthetic outage');
        const list=find(arg);
        if (name.startsWith('wholesaler') && Array.isArray(arg.orderBy)) list.sort((a,b)=>{
          for (const rule of arg.orderBy) {
            const field = Object.keys(rule)[0];
            const diff = a[field]<b[field] ? -1 : a[field]>b[field] ? 1 : 0;
            if (diff) return rule[field]==='asc'?diff:-diff;
          }
          return 0;
        });
        return list.slice(arg.skip||0,arg.take?(arg.skip||0)+arg.take:list.length);
      },
      createMany:({data}:Row)=>{
        assert.equal(name,'wholesalerPaymentAllocation');
        for(const link of data) model(name).create({data:link});
        return {count:settingsState.failLinks?0:data.length};
      },
      create:({data}:Row)=>{
        if (name==='activityLog' && settingsState.failAudit) throw new Error('synthetic rollback');
        const row={id:name+rows[name].length,createdAt,updatedAt:createdAt,timestamp:createdAt,
          active:true,paymentStatus:null,product:null,date:null,...stored(data)};
        rows[name].push(row);
        return row;
      },
      update:(arg:Row)=>update(arg)[0],updateMany:(arg:Row)=>({count:update(arg).length}),
      deleteMany:(arg:Row)=>{
        const removed=find(arg);
        rows[name]=rows[name].filter(r=>!removed.includes(r));
        return {count:removed.length};
      },
      count:(arg:Row)=>find(arg).length,
      aggregate:(arg:Row)=>{
        const list=find(arg);
        return {_count:list.length,_sum:Object.fromEntries(Object.keys(arg._sum).map(key=>
          [key,list.reduce((a,b)=>a+Number(b[key]||0),0)]))};
      },
      groupBy:(arg:Row)=>{
        if (settingsState.failRead) throw new Error('synthetic read failure');
        const groups = new Map<string,number>();
        for(const r of find(arg)) groups.set(r.stage,(groups.get(r.stage)||0)+1);
        return [...groups].map(([stage,count])=>({stage,_count:{_all:count},_sum:{estValue:count}}));
      },
    };
  }
  for (const name of Object.keys(rows)) db[name]=model(name);
  db.user={findMany:()=>people};
  db.salespersonSetting={findMany:()=>settings};
  db.device={findMany:()=>[{status:settingsState.device}]};
  // An independent in-memory result for the scoped SQL rollup. No real SQL is run.
  function summarize(ids:string[], search:string) {
    return ids.map(id=>{
      const d=rows.wholesalerDispatch.filter(x=>x.wholesalerId===id);
      const p=rows.wholesalerPayment.filter(x=>x.wholesalerId===id);
      const links=rows.wholesalerPaymentAllocation.filter(l=>p.some(x=>x.id===l.paymentId));
      const sum=(list:Row[],field:string)=>money(list.reduce((n,r)=>n+paise(r[field]),BigInt(0)));
      return {id,shipped:sum(d,'totalAmount'),received:sum(p,'amount'),allocated:sum(links,'amount'),
        dispatches:d.length,payments:p.length,invalid:links.some(l=>!d.some(x=>x.id===l.dispatchId)),
        matched:!!search && JSON.stringify([...d,...p]).toLowerCase().includes(search)};
    });
  }
  // Serialize synthetic callbacks. This exercises replay handling, not PostgreSQL locking.
  let queue:Promise<unknown>=Promise.resolve();
  db.$transaction=(fn:(tx:unknown)=>Promise<unknown>,options:Row)=>{
    const run=async()=>{
      const before=options.isolationLevel==='Serializable'?structuredClone(rows):null;
      try {return await fn({...db,$queryRaw:([sql]:TemplateStringsArray,...params:any[])=>
        sql.includes('WITH scope AS') ? summarize(params[0],params[1]) : sql.includes('FROM "Wholesaler"')
          ? rows.wholesaler.filter(w=>w.wholesalerId===params[0])
          : [{id:state.user.id,legacy:settingsState.legacy}]});}
      catch(error){if(before) Object.assign(rows,before);throw error;}
    };
    const done=queue.then(run);
    queue=done.catch(()=>{});
    return done;
  };
  return {rows,actor,settingsState,settings};
}
async function request(path:string, body?:object, headers:Record<string,string>={}) {
  const origin='https://fixture.invalid';
  const req=new Request(origin+'/api/salesperson/'+path,{method:body?'POST':'GET',headers:{
    origin,'Content-Type':'application/json','X-Sales-Session':await salesBinding(),...headers},
    body:body && JSON.stringify(body)});
  return api[body?'POST':'GET'](req,{params:Promise.resolve({path:path.split('?')[0].split('/')})});
}
async function read(path:string,status=200,headers?:Record<string,string>) {
  const response=await request(path,undefined,headers);
  const data=await response.json();
  assert.equal(response.status,status,path+' '+JSON.stringify(data).slice(0,160));
  assert.match(response.headers.get('Cache-Control')||'',/no-store/);
  return data;
}
async function save(payload:object,status=200,headers?:Record<string,string>){
  const response=await request('records',{key:randomUUID(),...payload},headers);
  const data=await response.json();
  assert.equal(response.status,status,JSON.stringify(data));
  return data;
}
const lead={customerName:'Synthetic contact',stage:'New Enquiry',temperature:'Hot',estValue:'12.34'};
const task={customerName:'Synthetic contact',status:'Upcoming',nextDate:'2026-12-01'};
const order={customerName:'Synthetic contact',date:'2026-12-01',orderValue:'100.10',amountPaid:'101.11'};

test('approved session boots without eager CRM rows, salesperson modules enforce roles and device status',async()=>{
  const {settingsState}=fixture();
  const tabs=['dashboard','pipeline','followups','wholesalers','customers','vip','orders'];
  const session=await (await invoke('crm','GET',undefined,'?scope=home&workspace=1')).json();
  assert.equal(session.user.salesBinding,await salesBinding());
  assert(!session.records && !session.leads);
  for(const path of tabs.filter(path=>path!=='wholesalers')) await read(path);
  const portfolioResponse=await request('wholesalers');
  assert.equal(portfolioResponse.status,503);
  assert.equal((await portfolioResponse.json()).code,'OWNERSHIP_OFFLINE');
  for(const role of ['Manager','Super Admin']) {
    state.user.role=role;
    for(const path of tabs) await read(path,403);
    await save({type:'lead',data:lead},403);
  }
  state.user.role='Salesperson';
  await read('dashboard',403,{'X-Sales-Session':'prior-tab'});
  await save({type:'lead',data:lead},403,{origin:'https://other.invalid'});
  settingsState.device='Rejected';
  await read('orders',401);
  await save({type:'transaction',data:order},401);
  settingsState.device='Approved';
  state.user.mustChangePassword=true;
  await read('customers',403);
  state.user.mustChangePassword=false;
  settingsState.legacy=false;
  await read('dashboard',403);
  await save({type:'lead',data:lead},403);
});

test('ten stages, lead edit, automatic follow-up, cancellation, re-entry and manual task updates',async()=>{
  const {rows}=fixture();
  for(const stage of stages) await save({type:'lead',data:{...lead,stage}});
  const page=recordPage.parse(await read('pipeline'));
  assert(page.tab==='pipeline');
  assert.deepEqual(page.columns.map(c=>c.stage),[...stages]);
  const selected = await read('pipeline?stage=Lost');
  assert.deepEqual(selected.columns.map((col:Row)=>col.stage),['Lost']);
  assert.equal(rows.followUp.length,1);
  const id=rows.followUp[0].sourceLeadId;
  await save({type:'lead',id,data:{...lead,stage:'Follow-up Pending',customerName:'Changed'}});
  assert.equal(rows.followUp[0].customerName,'Changed');
  for (const stage of ['Lost','Follow-up Pending']) await save({type:'stage',id,data:{stage}});
  assert.equal(rows.followUp[0].status,'Cancelled');
  await save({type:'followUp',data:{...task,sourceLeadId:id}},409);
  const sourceLeadId=rows.lead[0].leadId;
  await save({type:'followUp',data:{...task,sourceLeadId}});
  const followUpId=rows.followUp[1].followUpId;
  await save({type:'followUp',id:followUpId,data:{...task,feedback:'Called'}});
  assert.equal(rows.followUp[1].feedback,'Called');
  assert.equal(rows.followUp[1].sourceLeadId,sourceLeadId);
  await save({type:'complete',id:followUpId});
  assert.equal(rows.followUp[1].status,'Completed');
  assert.equal(recordPage.parse(await read('followups')).tab,'followups');
  assert.equal((await read('followups',200,{'X-Sales-Filter':'completed'})).total,1);
  assert.equal((await read('followups',200,{'X-Sales-Filter':'open'})).total,0);
  await read('followups',400,{'X-Sales-Filter':'unknown'});
  for(const record of [...rows.lead,...rows.followUp]) assert.equal(record.salesperson,people[0].fullName);
});

test('two identities, foreign links, forged attribution, direct edit, detail and deletion are isolated',async()=>{
  const {rows,actor,settings}=fixture();
  await save({type:'lead',data:lead});
  await save({type:'followUp',data:task});
  await save({type:'transaction',data:order});
  rows.wholesaler.push({id:'synthetic-account',wholesalerId:'WH-SYNTHETIC',name:'Synthetic Alpha',
    salesperson:people[0].fullName,active:true,createdAt});
  const id=rows.lead[0].leadId;
  const fid=rows.followUp[0].followUpId;
  const tid=rows.transaction[0].transactionId;
  actor(1);
  for(const [type,data] of [['lead',lead],['transaction',order],['followUp',task]] as const)
    await save({type,data:{...data,salesperson:people[0].fullName}},400);
  await save({type:'wholesaler',data:{name:'Account'}},403);
  await save({type:'lead',id,data:lead},404);
  await save({type:'deleteLead',id},404);
  await save({type:'deleteTask',id:fid},404);
  await save({type:'followUp',id:fid,data:task},404);
  await save({type:'transaction',id:tid,data:order},404);
  await save({type:'followUp',data:{...task,sourceLeadId:id}},404);
  await save({type:'transaction',data:{...order,customerId:'unknown'}},404);
  for(const path of ['pipeline?detail='+id,'followups?detail='+fid,'orders?detail='+tid])
    await read(path,404);
  assert.equal((await read('dashboard')).summary.leads,0);
  assert.equal((await read('orders')).total,0);
  await save({type:'lead',data:{...lead,customerName:'Beta'}});
  assert.equal(rows.lead[1].salesperson,people[1].fullName);
  rows.followUp[0].sourceLeadId=rows.lead[1].leadId;
  await save({type:'stage',id:rows.lead[1].leadId,data:{stage:'Lost'}},404);
  actor(0);
  assert.equal((await read('followups')).total,0);
  settings.push({...settings[0]});
  await read('pipeline',403);
  await save({type:'lead',data:lead},403);
});

test('order precision, duplicate concurrency, changed payload and audit failure rollback',async()=>{
  const {rows,settingsState}=fixture();
  const payload={key:randomUUID(),type:'transaction',data:order};
  const results=await Promise.all([save(payload),save(payload),save(payload)]);
  assert.deepEqual(results.map(r=>r.replayed).sort(),[false,true,true]);
  await save({...payload,data:{...order,amountPaid:'1'}},409);
  assert.equal(rows.transaction.length,1);
  assert.equal(rows.activityLog.length,1);
  assert.equal(String(rows.transaction[0].pendingAmount),'0');
  assert.equal(rows.transaction[0].salesperson,people[0].fullName);
  const home=dashboard.parse(await read('dashboard'));
  assert.equal(home.performance?.target,50000);
  assert.equal(home.performance?.revenue,100.10);
  assert.equal(home.summary.pending,100.10-101.11);
  await save({type:'transaction',data:{...order,amountPaid:'0.11'}});
  assert.equal(String(rows.transaction[1].pendingAmount),'99.99');
  for(const amountPaid of ['-1','1.001','NaN','9999999999999','1e5']) await save({type:'transaction',data:{...order,amountPaid}},400);
  settingsState.failAudit=true;
  await save({type:'lead',data:{...lead,stage:'Follow-up Pending'}},500);
  assert.equal(rows.lead.length+rows.followUp.length,0);
  settingsState.failAudit=false;
  settingsState.failRead=true;
  await read('pipeline',500);
  settingsState.failRead=false;
  await read('pipeline');
});

test('customer purchase history and VIP use only eligible stored metrics, preserve order linkage',async()=>{
  const {rows}=fixture();
  for(const [i,ltv] of ['49999.99','50000','50000.01','90000'].entries()) rows.customer.push({
    id:'customer'+i,customerId:'C'+i,name:'Customer '+i,salesperson:people[Number(i===3)].fullName,
    mobile:null,createdAt,totalOrders:i+1,ltv:Number(ltv),lastPurchase:null,type:null,status:'Stored'});
  const list=salesPages.customers.parse(await read('customers'));
  assert.equal(list.total,3);
  assert.equal((await read('customers',200,{'X-Sales-Filter':'high'})).total,2);
  assert.equal((await read('customers',200,{'X-Sales-Filter':'repeat'})).total,2);
  assert.equal((await read('customers',200,{'X-Record-Search':'customer%201'})).total,1);
  assert.equal((await read('customers',200,{'X-Record-Search':'customer%203'})).total,0);
  const vip=salesPages.vip.parse(await read('vip'));
  assert.deepEqual(vip.metrics,{base:3,repeat:2,high:2});
  assert(vip.rows.every(r=>r.status==='Stored'));
  await save({type:'transaction',data:{...order,customerId:'C0'}});
  await save({type:'transaction',data:order});
  await save({type:'transaction',id:rows.transaction[0].transactionId,data:{...order,product:'Edited'}});
  assert.equal(rows.transaction[0].customerId,'C0');
  const purchases=salesPages.orders.parse(await read('orders',200,{'X-Customer':'C0'}));
  assert.equal(purchases.total,1);
  await read('orders',404,{'X-Customer':'C3'});
  assert.equal((await read('choices?type=customer')).choices.length,3);
});

test('legacy creation evidence does not grant portfolio access without explicit ownership approval',async()=>{
  const {rows}=fixture();
  const account={id:'synthetic-account',wholesalerId:'WH-SYNTHETIC',name:'Synthetic account',
    salesperson:people[0].fullName,active:true,createdAt};
  rows.wholesaler.push(account);
  rows.activityLog.push({details:account.wholesalerId,userId:people[0].userId,role:'Salesperson',
    eventType:'WHOLESALER_CREATED',actionStatus:'Success',targetSheet:'Wholesaler',
    recordId:account.id,timestamp:createdAt});
  rows.wholesalerDispatch.push({id:'d',wholesalerId:account.id,dispatchDate:createdAt,createdAt,
    totalAmount:'9.99',dispatchId:'D',description:'Item'});
  rows.wholesalerPayment.push({id:'p',wholesalerId:account.id,paymentDate:createdAt,createdAt,
    amount:'10.01',paymentId:'P'});
  rows.wholesalerPaymentAllocation.push({id:'a',dispatchId:'d',paymentId:'p',amount:'9.99'});
  const before=structuredClone(rows);
  for(const path of ['wholesalers','wholesalers/'+account.wholesalerId,
    'wholesalers/'+account.wholesalerId+'?section=dispatches',
    'wholesalers/'+account.wholesalerId+'?section=payments']) {
    const response=await request(path);
    assert.equal(response.status,503);
    assert.equal((await response.json()).code,'OWNERSHIP_OFFLINE');
  }
  const search=await request('wholesalers',undefined,{'X-Record-Search':'Synthetic'});
  assert.equal(search.status,503);
  assert.equal((await search.json()).code,'OWNERSHIP_OFFLINE');
  assert.deepEqual(rows,before);
});

test('unverified account financial reads and writes fail closed without changing synthetic history',async()=>{
  const {rows}=fixture();
  const account={id:'synthetic-account',wholesalerId:'WH-SYNTHETIC',name:'Synthetic ledger',
    salesperson:people[0].fullName,active:true,createdAt};
  rows.wholesaler.push(account);
  rows.wholesalerDispatch.push({id:'dispatch',wholesalerId:account.id,dispatchDate:createdAt,createdAt,
    totalAmount:'21.00',dispatchId:'DSP-SYNTHETIC',description:'Synthetic goods'});
  rows.wholesalerPayment.push({id:'payment',wholesalerId:account.id,paymentDate:createdAt,createdAt,
    amount:'12.34',paymentId:'PAY-SYNTHETIC'});
  rows.wholesalerPaymentAllocation.push({id:'allocation',dispatchId:'dispatch',paymentId:'payment',amount:'12.34'});
  const before=structuredClone(rows);
  for(const path of ['wholesalers','wholesalers/'+account.wholesalerId,
    'wholesalers/'+account.wholesalerId+'?section=dispatches',
    'wholesalers/'+account.wholesalerId+'?section=payments']) {
    const response=await request(path);
    assert.equal(response.status,503);
    assert.equal((await response.json()).code,'OWNERSHIP_OFFLINE');
  }
  await save({type:'createDispatch',wholesalerId:account.wholesalerId,
    data:{dispatchDate:'2026-12-01',totalAmount:'1.00',description:'Synthetic'}},403);
  await save({type:'receivePayment',wholesalerId:account.wholesalerId,
    data:{paymentDate:'2026-12-01',amount:'1.00'}},403);
  assert.deepEqual(rows,before);
});

test('synthetic dashboard payload and handler benchmark, including JSON serialization',async()=>{
  const {rows}=fixture();
  for(let i=0;i<1000;i++) {
    const common={id:String(i),createdAt,updatedAt:createdAt,salesperson:people[0].fullName};
    rows.lead.push({...common,...lead,leadId:'L'+i});
    rows.followUp.push({...common,...task,nextDate:createdAt,followUpId:'F'+i});
    rows.transaction.push({...common,...order,date:createdAt,transactionId:'T'+i});
  }
  async function run(old:boolean) {
    const start=performance.now();
    const response=old?await invoke('crm','GET',undefined,'?scope=home'):await request('dashboard');
    assert.equal(response.status,200);
    const bytes=Buffer.byteLength(await response.text());
    return {bytes,ms:performance.now()-start};
  }
  const older=[],current=[];
  for(let i=0;i<24;i++) {
    const pair=i%2?[await run(true),await run(false)]:[await run(false),await run(true)];
    if(i>=4) {older.push(pair[i%2?0:1]);current.push(pair[i%2?1:0]);}
  }
  assert(current[0].bytes<older[0].bytes);
  for(const [name,samples] of [['home',older],['dashboard',current]] as const) {
    const sorted=samples.map(s=>s.ms).sort((a,b)=>a-b);
    console.log(name,samples[0].bytes,'bytes, median',((sorted[9]+sorted[10])/2).toFixed(2),'ms, p95',sorted[18].toFixed(2),'ms');
  }
});

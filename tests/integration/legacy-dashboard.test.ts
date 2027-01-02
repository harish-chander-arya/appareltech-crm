import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {db, invoke, render, reset, state} from '../phase5/isolation';
import {legacyDashboard} from '../../lib/ownership/legacy-dashboard';

const now=new Date('2027-01-01T19:00:00Z');
function fixture() {
  reset();
  const createdAt=new Date('2026-01-01');
  const people=['Alpha','Bravo'].map((fullName,i)=>({...state.user,fullName,createdAt,
    username:'seller'+i,userId:'EMP'+i,id:'internal'+i,monthlyTarget:25000}));
  const settings=people.map(p=>({name:p.fullName,target:p.monthlyTarget,active:true}));
  const rows=people.map((p,i)=>({salesperson:p.fullName,createdAt:now,customerName:'Synthetic '+i,
    leadId:'L'+i,stage:'Contacted',followUpId:'F'+i,status:'Upcoming',nextDate:new Date('2027-01-02'),
    transactionId:'T'+i,orderValue:100+i,amountPaid:110,wholesalerId:'W'+i,name:'Account '+i}));
  const scoped=(list:any[])=>({findMany:({where}:any)=>{
    assert.equal(where.salesperson.mode,'insensitive');
    return list.filter(r=>r.salesperson.toLowerCase()===where.salesperson.equals.toLowerCase());
  }});
  const logs=people.map((p,i)=>({details:'W'+i,userId:p.userId,role:p.role,eventType:'WHOLESALER_CREATED',timestamp:now}));
  const tx:any={$queryRaw:()=>[{legacy:true}],user:{findMany:()=>people},salespersonSetting:{findMany:()=>settings},
    lead:scoped(rows),transaction:scoped(rows),followUp:scoped(rows),wholesaler:scoped(rows),
    activityLog:{findMany:()=>logs}};
  return {tx,people,settings,rows,logs,scoped};
}

test('two approved sign-ins get only their own home projection without registering another device',async()=>{
  const {tx,people}=fixture();
  const {hash}=require('../../lib/security');
  for(const [i,user] of people.entries()){
    const fingerprint=randomUUID();
    let token='',session:any;
    require('next/headers').cookies=async()=>({get:()=>({value:token})});
    db.user={...db.user,findMany:()=>[user],findUnique:()=>user};
    db.session={create:({data}:any)=>{session={...data,user};},findUnique:({where}:any)=>
      session.tokenHash===where.tokenHash ? session : null};
    db.device={findMany:({where}:any)=>{
      assert.deepEqual(where,{userId:user.id,fingerprintHash:hash(fingerprint)});
      return [{status:'Approved'}];
    }};
    db.$transaction=(fn:any,options:any)=>fn(options.isolationLevel==='RepeatableRead'?tx:
      {...db,$queryRaw:()=>[{id:user.id}]});
    const response=await invoke('auth/login','POST',{username:user.username,password:'synthetic',fingerprint});
    assert.equal(response.status,200);
    token=response.headers.get('set-cookie')!.split(';')[0].split('=')[1];
    const result=await invoke('crm','GET',undefined,'?scope=home&salesperson=other');
    assert.equal(result.status,200);
    assert.equal(result.headers.get('Cache-Control'),'private, no-store');
    const data=await result.json();
    assert.equal(data.user.monthlyTarget,25000);
    assert.equal(data.records.summary.revenue,100+i);
    assert.equal(data.records.summary.pending,-10+i);
    assert.equal(data.records.leads[0].leadId,'L'+i);
    assert.equal(data.records.followUps[0].followUpId,'F'+i);
    assert.deepEqual(data.records.wholesalers,[]);
    assert.equal(data.records.partial.wholesalers,true);
    assert(!JSON.stringify(data).includes('Synthetic '+(1-i)));
    const html=render('dashboard',data);
    assert(html.includes('Synthetic '+i) && !html.includes('Account '+i));
    assert(!html.includes('Access restricted'));
    assert.equal((await invoke('crm')).status,403);
    assert.equal((await invoke('wholesalers')).status,403);
    assert.equal((await invoke('admin/users')).status,403);
  }
  assert(!state.writes.some(key=>key.startsWith('device.')));
});

test('ambiguous or reused names, conflicting settings and schema cutover fail closed',async()=>{
  const {tx,people,settings}=fixture();
  const actor=people[0];
  people.push({...people[1],fullName:'  ALPHA ',status:'Inactive'});
  assert.equal(await legacyDashboard(tx,actor),null);
  people.pop();
  settings.push({...settings[0],name:'alpha'});
  assert.equal(await legacyDashboard(tx,actor),null);
  settings.pop();
  settings[0].active=false;
  assert.equal(await legacyDashboard(tx,actor),null);
  settings[0].active=true;
  assert.equal(await legacyDashboard(tx,{...actor,id:'different'}),null);
  assert.equal(await legacyDashboard(tx,{...actor,role:'Manager'}),null);
  tx.$queryRaw=()=>[{legacy:false}];
  assert.equal(await legacyDashboard(tx,actor),null);
});

test('unresolved accounts, pre-employment records and conflicting lead links cannot leak or hide unrelated sales',async()=>{
  const {tx,people,rows,logs,scoped}=fixture();
  logs[0].userId=people[1].userId;
  tx.followUp=scoped([...rows,{...rows[0],sourceLeadId:'L1',sourceLead:rows[1]},
    {...rows[0],status:'Completed'},{...rows[0],nextDate:new Date('2027-01-01')}]);
  tx.lead=scoped([...rows,{...rows[0],createdAt:new Date(0)}]);
  tx.transaction=scoped([...rows,{...rows[0],salesperson:'ALPHA'}]);
  const data=await legacyDashboard(tx,people[0],now);
  assert(data);
  assert.equal(data.summary.revenue,200);
  assert.equal(data.summary.performanceRevenue,100);
  assert.equal(data.summary.today,1);
  assert.equal(data.summary.overdue,1);
  assert.equal(data.leads.length,1);
  assert.equal(data.followUps.length,3);
  assert.deepEqual(data.wholesalers,[]);
  assert.deepEqual(data.partial,{leads:true,followUps:true,sales:false,wholesalers:true});
  logs.length=0;
  assert.equal((await legacyDashboard(tx,people[0]))?.wholesalers.length,0);
});

import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import {reset,state,invoke,render} from '../phase5/isolation';
import {createOwnership, configuredOwnership} from '../../lib/ownership/workflow';

const route = require('../../app/api/ownership/route');
const origin = 'https://fixture.invalid';
const post = (action:string,source=origin) => route.POST(new Request(origin+'/api/ownership',{
  method:'POST',headers:{origin:source,'content-type':'application/json'},body:JSON.stringify({action})}));
const get = () => route.GET(new Request(origin+'/api/ownership'));
beforeEach(()=>reset());

test('ownership service is disconnected and never queries missing tables or creates device requests',async()=>{
  assert.equal(configuredOwnership(),null);
  state.signedIn=false;
  assert.equal((await get()).status,401);
  state.signedIn=true;
  for(const role of ['Manager','Super Admin','Salesperson']){
    state.user.role=role;
    const reads=await get();
    assert.equal(reads.status,role==='Salesperson'?403:503);
    assert.equal(reads.headers.get('Cache-Control'),'private, no-store');
    for(const action of ['propose','approve','reject','activate','device']){
      const allowed=role==='Manager' ? action==='propose' : role==='Super Admin' && ['approve','reject'].includes(action);
      assert.equal((await post(action)).status,allowed?503:403);
    }
    assert.equal((await post('approve','https://elsewhere.invalid')).status,403);
  }
  state.user.mustChangePassword=true;
  state.user.role='Super Admin';
  assert.equal((await get()).status,403);
  assert.deepEqual(state.writes,[]);
  assert.deepEqual(state.reads,[]);
});

test('salesperson dashboard reports restricted service without diagnosing a pending device',async()=>{
  state.user.role='Salesperson';
  const result=await invoke('crm','GET',undefined,'?scope=home');
  assert.equal(result.status,200);
  const data=await result.json();
  assert.equal(data.ownershipState,'restricted');
  assert.equal(data.ownershipAvailable,false);
  for(const [ownershipState,label] of Object.entries({restricted:'Access restricted',pending:'Ownership approval pending',
    unassigned:'Ownership not assigned',verification:'Ownership pending verification',verified:'Ownership verified'})){
    const html=render('dashboard',{...data,ownershipState,ownershipAvailable:ownershipState!=='restricted'});
    assert(html.includes(label));
    assert.doesNotMatch(html,/device approval pending/i);
  }
});

test('team queue filters both manager and current account scope, with no unresolved or cross-team picker',async()=>{
  const person = {id:'manager',role:'Manager',mustChangePassword:false,status:'Active'};
  const allowed={teamId:'t',accountId:'a',classification:'vacant',review:{accountId:'a',classification:'vacant'},
    teamAuthorityRef:'evidence',account:{name:'Synthetic',wholesalerId:'A'}};
  let grants=true;
  const rows={ownershipManagerGrant:{findMany:({where}:any)=>{
    assert.equal(where.employeeId,person.id);
    return grants?[{teamId:'t',authorityRef:'proof'}]:[];
  }},ownershipScope:{findMany:({where}:any)=>{
    assert.deepEqual(where.teamId.in,['t']);
    return [allowed,{...allowed,review:{...allowed.review,classification:'ambiguous'}}];
  }},ownershipMembership:{findMany:()=>['t','foreign'].map(teamId=>({teamId,authorityRef:'verified',employee:{userId:teamId}}))},
  ownershipRequest:{count:()=>0,findMany:({where}:any)=>{
    assert.deepEqual(where,{managerId:'manager',OR:[{teamId:'t',accountId:{in:['a']}}],status:'PENDING'});
    return [];
  }},$queryRaw:()=>[{now:new Date()}]};
  const svc=createOwnership({$transaction:(f:any)=>f(rows)} as unknown as PrismaClient,()=>null);
  const data=await svc.read(person,0,true);
  assert.equal(data.accounts.length,1);
  assert.deepEqual(data.accounts[0].candidates,[{userId:'t'}]);
  grants=false;
  await assert.rejects(svc.read(person,0,false));
  await assert.rejects(svc.read({...person,role:'Salesperson'},0,false));
});

test('personal status distinguishes verified, pending, held, restricted and empty facts',async()=>{
  const actor={id:'seller',role:'Salesperson',status:'Active',mustChangePassword:false};
  const facts={enrolled:false,verified:false,pending:false,held:false,linked:false};
  const svc=createOwnership({$transaction:(f:any)=>f({$queryRaw:()=>[facts],ownershipRequest:{findFirst:()=>null}})} as unknown as PrismaClient,()=>null);
  assert.equal(await svc.status(actor),'restricted');
  facts.enrolled=true;
  assert.equal(await svc.status(actor),'unassigned');
  facts.linked=true;
  assert.equal(await svc.status(actor),'restricted');
  facts.held=true;
  assert.equal(await svc.status(actor),'verification');
  facts.pending=true;
  assert.equal(await svc.status(actor),'pending');
  facts.verified=true;
  assert.equal(await svc.status(actor),'verified');
});

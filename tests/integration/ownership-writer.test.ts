import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { denyExternalAccess } from '../fixtures/legacy-contracts';
import { ownershipWriter } from '../../lib/ownership/writer';

denyExternalAccess();
const one = BigInt(1);
const proposal = { action: 'propose', account: 'public', candidate: 'new', reason: 'Synthetic transfer', intent: randomUUID() };
const approval = { action: 'approve', request: 'request', reason: 'Reviewed' };
const activation = { action: 'activate', request: 'request' };

// Only the transaction boundary and rows are simulated. No SQL is executed.
function fixture() {
  const token = randomUUID();
  const state = { actor: 'manager', now: 1000, time: new Date(2000) as Date | 'immediate' | null,
    device: 'Approved', granted: true, member: true, writer: true, audit: true, conflict: false };
  const user = (id:string, role:string) => ({ id, role, status: 'Active', mustChangePassword: false,
    viaOwnershipAccess_employee: { revision: one, policyVersion: one } });
  const users: Record<string, ReturnType<typeof user>> = {
    manager: user('manager','Manager'), reviewer: user('reviewer','Super Admin'),
    old: user('old','Salesperson'), new: user('new','Salesperson'),
  };
  require('next/headers').cookies = async () => ({ get: (name:string) => name === 'atcrm_session' && {value: token} });
  let store: any = {
    scope: { id:'scope', accountId:'a', account:{active:true}, teamId:'team', team:{active:true,revision:one},
      classification:'verified', currentEventId:'oldEvent', teamAuthorityRef:'proof', revision:one,
      currentEvent:{id:'oldEvent',accountId:'a',teamId:'team',ownerId:'old',sequence:one,effectiveAt:new Date(0)},
      review:{id:'review',accountId:'a',revision:one,classification:'verified',evidenceDigest:'proof'} },
    events: [], audit: [],
  };
  const client:any = { $transaction: async (work:any, options:any) => {
    assert.equal(options.isolationLevel,'Serializable');
    const draft = structuredClone(store);
    const due = () => draft.request?.status === 'SCHEDULED' && draft.decision.effectiveAt.getTime() <= state.now;
    const audit = (operation:string, row:any) => draft.audit.push({ operation, actorId:state.actor,
      subjectRef:row.id, afterRevision:row.revision });
    const result = await work({
      $queryRaw: async (strings:TemplateStringsArray,...args:any[]) => {
        const sql = strings.join('?');
        if (sql.includes('AS now')) return [{ now:new Date(state.now) }];
        if (sql.includes('set_config')) return state.writer ? [{bound:args[0]}] : [];
        if (sql.includes('FOR UPDATE')) return [{id:'scope'}];
        if (sql.includes('INSERT INTO')) {
          const [id,requestId,actorId,actorRole,reason,authorityRef,time] = args;
          draft.decision = {id,requestId,actorId,actorRole,reason,authorityRef,outcome:'APPROVED',
            effectiveAt:time ?? new Date(state.now),recordedAt:new Date(state.now)};
          audit('OwnershipDecision.INSERT',draft.decision);
          return [draft.decision];
        }
        if (sql.includes('OwnershipEffectiveHead')) {
          assert.deepEqual(args,['public',state.actor]);
          return !due() && args[1] === draft.scope.currentEvent.ownerId ? [{allowed:true}] : [];
        }
        throw Error('Unexpected query');
      },
      session:{findUnique:({where}:any)=>{
        assert.equal(where.tokenHash,createHash('sha256').update(token).digest('hex'));
        return { id:'session',expiresAt:new Date(5000),fingerprintHash:'browser',user:users[state.actor] };
      }},
      device:{findMany:()=>[{status:state.device}]},
      user:{findUnique:({where}:any)=>users[where.id ?? where.userId]},
      wholesaler:{findUnique:()=>({id:'a'})},
      ownershipManagerGrant:{findMany:({where}:any)=>state.granted && where.employeeId==='manager' &&
        where.teamId==='team' ? [{authorityRef:'manager', revision:one}] : []},
      ownershipMembership:{findMany:({where}:any)=>state.member && where.employeeId==='new' &&
        where.teamId==='team' ? [{authorityRef:'member',revision:one}] : []},
      ownershipScope:{findUnique:()=>structuredClone(draft.scope), updateMany:({where,data}:any)=>{
        if (state.conflict || where.currentEventId!==draft.scope.currentEventId) return { count:0 };
        draft.scope.currentEventId=data.currentEventId;
        draft.scope.currentEvent=draft.events.at(-1);
        draft.scope.revision++;
        audit('OwnershipScope.UPDATE',draft.scope);
        return {count:1};
      }},
      ownershipAudit:{findFirst:({where}:any)=>draft.audit.find((a:any)=>Object.entries(where).every(([k,v])=>
        a[k]===v) && (state.audit || a.operation !== 'OwnershipScope.UPDATE'))},
      ownershipRequest:{
        findUnique:({where}:any)=>where.publicId==='request' ||
          where.managerId_intentKey?.intentKey===draft.request?.intentKey ? draft.request : null,
        findFirst:()=>draft.request,findMany:()=>due()?[draft.request]:[],
        create:({data}:any)=>{
          draft.request={...data,id:'r',publicId:'request',status:'PENDING',revision:one};
          audit('OwnershipRequest.INSERT',draft.request);
          return draft.request;
        },
        updateMany:({where,data}:any)=>{
          if (draft.request.status!==where.status || draft.request.revision!==where.revision) return {count:0};
          draft.request={...draft.request,status:data.status,revision:where.revision+one};
          audit('OwnershipRequest.UPDATE',draft.request);
          return {count:1};
        },
      },
      ownershipDecision:{findUnique:()=>draft.decision,create:({data}:any)=>{
        draft.decision={...data,id:'deny'};
        audit('OwnershipDecision.INSERT',draft.decision);
        return draft.decision;
      }},
      ownershipEvent:{create:({data}:any)=>{
        const event={...data,id:'next'};
        draft.events.push(event);
        audit('OwnershipEvent.INSERT',event);
        return event;
      }},
    });
    store=draft;
    return result;
  }};
  return {state, users, data:()=>store, ...ownershipWriter(client,()=>state.time)};
}

test('session and team facts are mandatory, including a dedicated writer connection', async () => {
  const f=fixture();
  for (const value of [{actor:'old'},{actor:'reviewer'},{device:'Revoked'},{granted:false},{member:false},{writer:false},{now:5000}]) {
    const prev={...f.state};
    Object.assign(f.state,value);
    await assert.rejects(f.execute(proposal));
    Object.assign(f.state,prev);
  }
  await assert.rejects(f.execute({...proposal,managerId:'manager',role:'Manager'}));
  f.users.new.status='Inactive';
  await assert.rejects(f.execute(proposal));
  f.users.new.status='Active';
  f.data().scope.classification='ambiguous';
  await assert.rejects(f.execute(proposal));
  assert(!f.data().request);
});

test('intent replay, duplicate pending requests, self-approval, rejection and terminality', async () => {
  const f=fixture();
  await f.execute(proposal);
  await f.execute(proposal);
  await assert.rejects(f.execute({...proposal,reason:'different'}));
  await assert.rejects(f.execute({...proposal,intent:randomUUID()}));
  await assert.rejects(f.execute(approval));
  f.users.manager.role='Super Admin';
  await assert.rejects(f.execute({...approval,action:'reject'}));
  f.state.actor='reviewer';
  assert.equal((await f.execute({...approval,action:'reject'})).status,'REJECTED');
  await assert.rejects(f.execute(approval));
  assert.equal(f.data().events.length,0);
  assert.equal(f.data().audit.length,3);
});

test('scheduled handoff, boundary denial, missed activation and safe reconciliation', async () => {
  const f=fixture();
  await f.execute(proposal);
  f.state.actor='reviewer';
  assert.equal((await f.execute(approval)).status,'SCHEDULED');
  await assert.rejects(f.execute(activation));
  f.state.actor='old';
  f.state.now=1999;
  assert(await f.canService('public'));
  f.state.now=2000;
  assert(!await f.canService('public'));
  f.state.actor='new';
  assert(!await f.canService('public'));
  f.state.actor='reviewer';
  f.state.now=2010;
  f.state.granted=false;
  assert.equal((await f.reconcileDue())[0].status,'RECHECK_REQUIRED');
  assert.equal(f.data().events.length,0);
  f.state.granted=true;
  assert.equal((await f.reconcileDue())[0].status,'APPROVED');
  assert.deepEqual(await f.reconcileDue(),[]);
  const event=f.data().events[0];
  assert.equal(event.effectiveAt.getTime(),2000);
  assert.equal(event.priorId,'oldEvent');
  assert.equal(event.ownerId,'new');
  f.state.actor='old';
  assert(!await f.canService('public'));
  f.state.actor='new';
  assert(await f.canService('public'));
});

test('exact-time application activates once and retains the approved instant', async () => {
  const f=fixture();
  await f.execute(proposal);
  f.state.actor='reviewer';
  await f.execute(approval);
  f.state.now=2000;
  await f.execute(activation);
  await assert.rejects(f.execute(activation));
  assert.equal(f.data().events.length,1);
  f.state.actor='new';
  assert(await f.canService('public'));
});

test('policy absence, authority drift, missing audit and stale projection roll back', async () => {
  const f=fixture();
  await f.execute(proposal);
  f.state.actor='reviewer';
  f.state.time=null;
  await assert.rejects(f.execute(approval));
  f.state.time='immediate';
  f.data().scope.team.revision++;
  await assert.rejects(f.execute(approval));
  f.data().scope.team.revision=one;
  f.state.audit=false;
  await assert.rejects(f.execute(approval));
  f.state.audit=true;
  f.state.conflict=true;
  await assert.rejects(f.execute(approval));
  assert.equal(f.data().request.status,'PENDING');
  assert.equal(f.data().audit.length,1);
  assert(!f.data().decision);
  assert.equal(f.data().events.length,0);
  f.state.conflict=false;
  await f.execute(approval);
  assert.equal(f.data().audit.length,5);
});

import { allocateFIFO } from '../ledger';
import { journalSnapshot } from '../ledger/journal';
import { dispatchOrder, paymentOrder, ledgerLimit, money, paise, reconcile, zero } from '../workspace/ledgerSummary';
import { Conflict, type Tx } from './access';
import type { LockedAccount } from './ledgerAccess';
import type { SalesCommand } from './input';

type Posting = Extract<SalesCommand, {type:'createDispatch'|'receivePayment'}>;
export type AccountCommand = Extract<SalesCommand, {wholesalerId:string}>;
type JournalActor = { operationId:string; payloadDigest:string; actorId:string; actorUsername:string; actorRole:string };

export async function changeAccount(tx: Tx, row: LockedAccount, input: AccountCommand, suffix: string,
  actor: JournalActor) {
  if (input.type==='createDispatch' || input.type==='receivePayment') {
    return postEntry(tx,row.id,input,suffix,actor);
  }
  if (row.updatedAt.toISOString()!==input.version) throw new Conflict('Account changed. Refresh before saving.');
  const where = {id:row.id,active:true,updatedAt:row.updatedAt};
  const deactivate = input.type==='deactivateAccount';
  if (deactivate) {
    const entries = {wholesalerId:row.id};
    if (await tx.wholesalerDispatch.count({where:entries}) || await tx.wholesalerPayment.count({where:entries}))
      throw new Conflict('Only empty accounts can be deactivated. All postings and allocations have been preserved.');
  }
  const data = deactivate ? {active:false} : {
    name:input.data.name,mobile:input.data.mobile || null,address:input.data.address || null,notes:input.data.notes || null,
  };
  const updated = await tx.wholesaler.updateMany({where,data});
  if (updated.count!==1) throw new Conflict('Account changed. Refresh before saving.');
  return {eventType:deactivate?'WHOLESALER_DEACTIVATED':'WHOLESALER_PROFILE_UPDATED',
    targetSheet:'Wholesaler',recordId:row.id,details:input.wholesalerId};
}

type Entry = { id: string; face: bigint };
type Link = { dispatchId: string; paymentId: string; amount: bigint };
const invalid = 'Ledger history needs review. No entry was posted.';
const limitReached = 'This account exceeds the ledger verification limit. No entry was posted.';

// Compare the stored ledger with replay before extending it. Never repair a discrepancy
// or rewrite a payment's existing links to make a backdated posting fit.
export function newAllocations(ds: Entry[], ps: Entry[], links: Link[], added: {dispatch: boolean; id: string}) {
  const previousD = added.dispatch ? ds.filter(d => d.id !== added.id) : ds;
  const previousP = added.dispatch ? ps : ps.filter(p => p.id !== added.id);
  if (previousD.length + previousP.length !== ds.length + ps.length - 1 ||
      reconcile(previousD, previousP, links).issues.length) throw new Conflict(invalid);

  // Each face fits Decimal(14,2). The original allocator subtracts individual
  // integer-paise values only. Portfolio and account totals remain BigInt.
  function entry({id, face}: Entry) {
    if (face <= zero || face > BigInt(Number.MAX_SAFE_INTEGER)) throw new Conflict(invalid);
    return { id, paise: Number(face) };
  }
  const expected = allocateFIFO(ds.map(entry), ps.map(entry));
  if (expected.length > ledgerLimit) throw new Conflict(limitReached);
  const key = (d: string, p: string) => JSON.stringify([d,p]);
  const stored = new Map(links.map(l => [key(l.dispatchId,l.paymentId),l.amount]));
  const next: {dispatchId:string;paymentId:string;amount:string}[] = [];
  for (const {dispatchId, paymentId, paise: units} of expected) {
    const pair = key(dispatchId,paymentId);
    const amount = BigInt(units);
    if (stored.get(pair) === amount) {
      stored.delete(pair);
    } else if ((added.dispatch ? dispatchId : paymentId) === added.id) {
      next.push({dispatchId,paymentId,amount:money(amount)});
    } else throw new Conflict('This date would change previous FIFO allocations. Check the date or contact an administrator.');
  }
  if (stored.size) throw new Conflict('This entry would move earlier allocations. No entry was posted.');
  return next;
}

// Caller provides a serializable transaction containing the employee lock, scope
// recheck, account lock, replay check and mandatory unique activity log.
async function postEntry(tx: Tx, accountId: string, input: Posting, suffix: string, actor: JournalActor) {
  const dispatch = input.type === 'createDispatch';
  const reference = (dispatch ? 'DSP-' : 'PAY-') + suffix;
  const where = {wholesalerId: accountId};
  const beforeAllocations = await tx.wholesalerPaymentAllocation.findMany({
    where:{OR:[{dispatch:where},{payment:where}]},
    select:{dispatchId:true,paymentId:true,amount:true},take:ledgerLimit+1,
  });
  const posted = dispatch
    ? await tx.wholesalerDispatch.create({
        data: { ...where, dispatchId:reference, dispatchDate:new Date(input.data.dispatchDate),
          invoiceNumber:input.data.invoiceNumber || null, description:input.data.description,
          totalAmount:input.data.totalAmount, notes:input.data.notes || null },
      })
    : await tx.wholesalerPayment.create({
        data: { ...where, paymentId:reference, paymentDate:new Date(input.data.paymentDate),
          amount:input.data.amount, paymentMode:input.data.paymentMode || null,
          reference:input.data.reference || null, notes:input.data.notes || null },
      });
  const dispatches = await tx.wholesalerDispatch.findMany({
    where:{...where,voidedAt:null}, orderBy:[...dispatchOrder], select:{id:true,totalAmount:true}, take:ledgerLimit+1,
  });
  const payments = await tx.wholesalerPayment.findMany({
    where:{...where,voidedAt:null}, orderBy:[...paymentOrder], select:{id:true,amount:true}, take:ledgerLimit+1,
  });
  const links = await tx.wholesalerPaymentAllocation.findMany({
    where:{OR:[{dispatch:where},{payment:where}]},
    select:{dispatchId:true,paymentId:true,amount:true}, take:ledgerLimit+1,
  });
  if ([dispatches,payments,links].some(group=>group.length>ledgerLimit)) throw new Conflict(limitReached);
  const next = newAllocations(
    dispatches.map(d=>({id:d.id,face:paise(d.totalAmount)})),
    payments.map(p=>({id:p.id,face:paise(p.amount)})),
    links.map(l=>({...l,amount:paise(l.amount)})),
    {dispatch,id:posted.id},
  );
  if (next.length) {
    const result = await tx.wholesalerPaymentAllocation.createMany({data:next});
    if (result.count !== next.length) throw new Conflict(invalid);
  }
  await tx.wholesalerLedgerCorrection.create({data:{
    operationId:actor.operationId,accountId,targetType:dispatch?'DISPATCH':'PAYMENT',
    targetId:posted.id,action:dispatch?'CREATE_DISPATCH':'CREATE_PAYMENT',
    actorId:actor.actorId,actorUsername:actor.actorUsername,actorRole:actor.actorRole,
    payloadDigest:actor.payloadDigest,afterData:journalSnapshot(posted),
    beforeAllocations:journalSnapshot(beforeAllocations),
    afterAllocations:journalSnapshot([...links,...next]),
  }});
  return {eventType:dispatch?'WHOLESALER_CREATE_DISPATCH':'WHOLESALER_RECEIVE_PAYMENT',
    details:input.wholesalerId+' '+reference};
}

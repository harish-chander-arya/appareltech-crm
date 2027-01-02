import { Prisma } from '@prisma/client';
import { db } from '../db';
import { currentUser, hash, lockEmployee } from '../security';
import { syncLeadFollowUp } from '../workspace/syncLead';
import { InvalidRead, UnavailableRead } from '../workspace/access';
import { Conflict, salesRequest, salesScope, type SalesScope, type Tx } from './access';
import { commandSchema, type SalesCommand } from './input';
import { changeAccount, type AccountCommand } from './ledger';
import { lockAccount } from './ledgerAccess';
import { journalSnapshot } from '../ledger/journal';
import { permitted } from '../ownership/runtime';

async function change(tx: Tx, {actor,where,tasks}: SalesScope, input: Exclude<SalesCommand,AccountCommand | {type:'wholesaler'}>, suffix: string) {
  const salesperson = actor.fullName;
  if (input.type === 'transaction') {
    const {customerId, ...fields} = input.data;
    if (input.id && customerId) throw new InvalidRead('Customer linkage cannot be changed.');
    if (customerId && !await tx.customer.findFirst({where:{...where,customerId},select:{id:true}}))
      throw new UnavailableRead();
    const pendingAmount = Prisma.Decimal.max(0,new Prisma.Decimal(fields.orderValue).minus(fields.amountPaid));
    const data = {...fields,pendingAmount};
    const details = input.id ?? 'TXN-'+suffix;
    if (input.id) {
      const result = await tx.transaction.updateMany({where:{...where,transactionId:details},data});
      if (result.count !== 1) throw new UnavailableRead();
    } else {
      await tx.transaction.create({data:{...data,transactionId:details,customerId,salesperson}});
    }
    return {eventType:input.id?'TRANSACTION_UPDATED':'TRANSACTION_CREATED',details};
  }
  if (input.type === 'lead' || input.type === 'stage' || input.type === 'deleteLead') {
    const details = input.id ?? 'LEAD-'+suffix;
    if (input.id) {
      const old = await tx.lead.findFirst({where:{...where,leadId:details},
        select:{id:true,followUp:{select:{id:true}}}});
      if (!old || (old.followUp && !await tx.followUp.findFirst({
        where:{...tasks,id:old.followUp.id},select:{id:true}}))) throw new UnavailableRead();
    }
    if (input.type === 'deleteLead') {
      await tx.followUp.updateMany({where:{...tasks,sourceLeadId:details,status:{notIn:['Completed','Cancelled']}},
        data:{status:'Cancelled'}});
      await tx.lead.delete({where:{leadId:details,...where}});
      return {eventType:'LEAD_DELETED',details};
    }
    const row = input.type === 'lead' && !input.id
      ? await tx.lead.create({data:{...input.data,leadId:details,salesperson}})
      : await tx.lead.update({where:{leadId:details,...where},data:input.data});
    await syncLeadFollowUp(row,tx);
    return {eventType:input.type==='stage'?'LEAD_STAGE_CHANGED':input.id?'LEAD_UPDATED':'LEAD_CREATED',details};
  }
  const details = input.id ?? 'FU-'+suffix;
  if (input.type === 'followUp' && !input.id) {
    const {sourceLeadId} = input.data;
    if (sourceLeadId) {
      const related = await tx.lead.findFirst({where:{...where,leadId:sourceLeadId},select:{followUp:{select:{id:true}}}});
      if (!related) throw new UnavailableRead();
      if (related.followUp) throw new Conflict('This lead already has a follow-up. Edit that task instead.');
    }
    await tx.followUp.create({data:{...input.data,followUpId:details,salesperson}});
    return {eventType:'FOLLOWUP_CREATED',details};
  }
  const match = {...tasks,followUpId:details};
  if (input.type === 'followUp' && input.data.sourceLeadId) throw new InvalidRead('Lead linkage cannot be changed.');
  const removed = input.type === 'deleteTask';
  const result = removed ? await tx.followUp.deleteMany({where:match}) :
    await tx.followUp.updateMany({where:match,data:input.type==='complete'?{status:'Completed'}:input.data});
  if (result.count !== 1) throw new UnavailableRead();
  return {eventType:removed?'FOLLOWUP_DELETED':'FOLLOWUP_UPDATED',details};
}

export function salesPost(req: Request, adminLedger = false) {
  return salesRequest(req,async actor => {
    if (req.headers.get('origin') !== new URL(req.url).origin ||
        req.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new Error('FORBIDDEN');
    const raw = await req.text();
    if (raw.length > 32000) throw new InvalidRead('Request too large.');
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new InvalidRead(); }
    const result = commandSchema.safeParse(body);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new InvalidRead(issue.code==='unrecognized_keys'?'Unexpected fields.':issue.path.join('.')+' — '+issue.message);
    }
    const input = result.data;
    if ((input.type==='wholesaler' || 'wholesalerId' in input) && !permitted(actor,'ledgerWrite'))
      throw new Error('FORBIDDEN');
    if (adminLedger && input.type!=='wholesaler' && !('wholesalerId' in input)) throw new Error('FORBIDDEN');
    const suffix = hash(JSON.stringify([actor.id,input.key]));
    const logId = 'SALES-'+suffix;
    const fingerprint = hash(JSON.stringify(input));
    for (let attempt=0;;attempt++) {
      try {
        return await db.$transaction(async tx => {
          await lockEmployee(tx,actor.id);
          const current = await currentUser(tx);
          if (!current || current.id!==actor.id || current.mustChangePassword || current.role!==actor.role ||
              current.fullName!==actor.fullName || current.userId!==actor.userId || current.username!==actor.username)
            throw new Error('FORBIDDEN');
          const scope = adminLedger ? null : await salesScope(tx,actor);
          // A repeated request must still pass the current account checks.
          const row = 'wholesalerId' in input ? await lockAccount(tx,scope,input.wholesalerId) : undefined;
          if (row && !row.active && input.type!=='deactivateAccount') throw new UnavailableRead();
          const previous = await tx.activityLog.findUnique({where:{logId},select:{newValue:true}});
          if (previous) {
            if (previous.newValue!==fingerprint) throw new Conflict('This save already succeeded with different details. Refresh before editing.');
            return {success:true,replayed:true};
          }
          let event;
          const journalActor = { operationId:logId, payloadDigest:fingerprint, actorId:actor.id,
            actorUsername:actor.username, actorRole:actor.role };
          if (input.type==='wholesaler') {
            const {name,mobile,address,notes}=input.data;
            const details='WH-'+suffix;
            const created=await tx.wholesaler.create({data:{wholesalerId:details,name,
              salesperson:adminLedger?'':actor.fullName,mobile:mobile || null,address:address || null,
              notes:notes || null}});
            await tx.wholesalerLedgerCorrection.create({data:{
              ...journalActor,accountId:created.id,targetType:'ACCOUNT',targetId:created.id,
              action:'CREATE_ACCOUNT',afterData:journalSnapshot(created),
            }});
            event={eventType:'WHOLESALER_CREATED',details,targetSheet:'Wholesaler',recordId:created.id};
          } else if ('wholesalerId' in input && row) {
            event=await changeAccount(tx,row,input,suffix,journalActor);
          } else if (scope && !('wholesalerId' in input)) {
            event=await change(tx,scope,input,suffix);
          } else throw new Error('FORBIDDEN');
          // Unique audit and deterministic public IDs guard the same intent across concurrent retries.
          await tx.activityLog.create({data:{logId,recordId:event.details,...event,userId:actor.userId,username:actor.username,
            role:actor.role,newValue:fingerprint,actionStatus:'Success'}});
          return {success:true,replayed:false};
        },{isolationLevel:'Serializable',timeout:15000});
      } catch (e) {
        const code = e instanceof Prisma.PrismaClientKnownRequestError ? e.code : '';
        if (!['P2034','P2002'].includes(code)) throw e;
        if (attempt>=2) throw new Conflict('Record changed. Refresh and check before retrying.');
      }
    }
  },adminLedger);
}

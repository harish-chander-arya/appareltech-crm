import type { Prisma } from '@prisma/client';
import { active, type Principal } from './policy';

export type Actor = Principal & { userId: string; username: string; fullName: string };
export const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

// Read-only subset of the pre-ownership GET /api/crm. No client-provided owner filters.
// Normalization only detects ambiguity. It never expands the database match.
export async function legacyIdentity(tx: Prisma.TransactionClient, user: Actor) {
  const name = user.fullName;
  if (!active(user) || user.role !== 'Salesperson' || !normalize(name) ||
      name !== name.trim() || /[%_\\]/.test(name)) return null;
  const [gate] = await tx.$queryRaw<{legacy: boolean}[]>`
    SELECT to_regclass('public."OwnershipScope"') IS NULL
       AND to_regclass('public."OwnershipRequest"') IS NULL
       AND to_regclass('public."OwnershipEvent"') IS NULL AS legacy`;
  if (gate?.legacy !== true) return null;

  const [people, settings] = await Promise.all([
    tx.user.findMany({select:{id:true,userId:true,username:true,fullName:true,createdAt:true,role:true,status:true,mustChangePassword:true}}),
    tx.salespersonSetting.findMany({select:{name:true,target:true,active:true}}),
  ]);
  const key = normalize(name);
  const candidates = people.filter(p => [p.fullName,p.username,p.userId].some(v => normalize(v) === key));
  const owner = candidates[0];
  const matched = settings.filter(s => normalize(s.name) === key);
  const setting = matched[0];
  if (candidates.length !== 1 || owner.id !== user.id || owner.userId !== user.userId ||
      owner.username !== user.username || owner.fullName !== name || !active(owner) || owner.role !== 'Salesperson' ||
      matched.length !== 1 || !setting.active || setting.name.toLowerCase() !== name.toLowerCase()) return null;

  return { owner, setting };
}

export async function evidencedAccounts<T extends {wholesalerId:string; createdAt:Date}>(
  tx: Prisma.TransactionClient, user: Actor, safeAccounts: T[]) {
  const logs = safeAccounts.length ? await tx.activityLog.findMany({
    where: {eventType:{in:['WHOLESALER_CREATED','WHOLESALER_EDIT_ACCOUNT']},
      details:{in:safeAccounts.map(a=>a.wholesalerId)},actionStatus:'Success'},
    select:{details:true,userId:true,role:true,eventType:true,timestamp:true},
  }) : [];
  const evidence = new Map<string, typeof logs[number] | null>();
  for (const log of logs) if (log.details) evidence.set(log.details, evidence.has(log.details) ? null : log);
  return safeAccounts.filter(a => {
    const log = evidence.get(a.wholesalerId);
    return log?.eventType==='WHOLESALER_CREATED' && log.userId===user.userId &&
      log.role==='Salesperson' && log.timestamp>=a.createdAt;
  });
}

export async function legacyDashboard(tx: Prisma.TransactionClient, user: Actor, now = new Date()) {
  const identity = await legacyIdentity(tx, user);
  if (!identity) return null;
  const {owner, setting} = identity;
  const name = user.fullName;
  const salesperson = { equals: name, mode: 'insensitive' as const };
  const where = { salesperson };
  const [leads, tasks, orders, accounts] = await Promise.all([
    tx.lead.findMany({ where, orderBy:{updatedAt:'desc'}, select:{
      leadId:true, customerName:true, stage:true, product:true, nextFollowUp:true, createdAt:true, salesperson:true,
    }}),
    tx.followUp.findMany({ where, orderBy:{nextDate:'asc'}, select:{
      followUpId:true, customerName:true, nextDate:true, nextAction:true, status:true, createdAt:true, salesperson:true,
      sourceLeadId:true, sourceLead:{select:{salesperson:true,createdAt:true}},
    }}),
    tx.transaction.findMany({ where, orderBy:{date:'desc'}, select:{
      transactionId:true, customerName:true, product:true, date:true, orderValue:true, amountPaid:true,
      paymentStatus:true, createdAt:true, salesperson:true,
    }}),
    tx.wholesaler.findMany({ where, orderBy:{name:'asc'}, select:{
      wholesalerId:true, name:true, createdAt:true, salesperson:true,
    }}),
  ]);
  const own = (row: {salesperson:string;createdAt:Date}) =>
    row.salesperson.toLowerCase() === name.toLowerCase() && row.createdAt >= owner.createdAt;
  const myLeads = leads.filter(own);
  const followUps = tasks.filter(t => own(t) && (!t.sourceLeadId || (t.sourceLead && own(t.sourceLead))));
  const sales = orders.filter(own);
  // Legacy labels and creation logs are review evidence, not ownership approval.
  const wholesalers: typeof accounts = [];

  const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(now);
  const start = Date.parse(day+'T00:00:00Z');
  const open = followUps.filter(t=>t.status!=='Completed' && t.status!=='Cancelled');
  const revenue = sales.reduce((total,s)=>total+Number(s.orderValue),0);
  const paid = sales.reduce((total,s)=>total+Number(s.amountPaid),0);
  const performance = sales.filter(s=>s.salesperson===setting.name);
  return {
    summary: {
      revenue, paid, pending:revenue-paid,
      activeLeads:myLeads.filter(l=>l.stage!=='Won / Converted' && l.stage!=='Lost').length,
      overdue:open.filter(t=>t.nextDate && t.nextDate.getTime()<start).length,
      today:open.filter(t=>t.nextDate && t.nextDate.getTime()>=start && t.nextDate.getTime()<start+86400000).length,
      target:Number(setting.target), performanceOrders:performance.length,
      performanceRevenue:performance.reduce((total,s)=>total+Number(s.orderValue),0),
    },
    partial:{leads:myLeads.length!==leads.length,followUps:followUps.length!==tasks.length,
      sales:sales.length!==orders.length,wholesalers:wholesalers.length!==accounts.length},
    leads:myLeads.map(({leadId,customerName,stage,product,nextFollowUp})=>({leadId,customerName,stage,product,nextFollowUp})),
    followUps:followUps.map(({followUpId,customerName,nextDate,nextAction,status})=>({followUpId,customerName,nextDate,nextAction,status})),
    sales:sales.map(({transactionId,customerName,date,product,orderValue,amountPaid,paymentStatus})=>
      ({transactionId,customerName,date,product,orderValue:Number(orderValue),amountPaid:Number(amountPaid),paymentStatus})),
    wholesalers:wholesalers.map(({wholesalerId,name})=>({wholesalerId,name})),
  };
}

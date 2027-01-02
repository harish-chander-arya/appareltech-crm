import { UnavailableRead } from '../workspace/access';
import { accountIds, Conflict, type SalesScope, type Tx } from './access';

type Account = {id:string; wholesalerId:string; createdAt:Date; salesperson:string};
export const accountSelect = {id:true,wholesalerId:true,createdAt:true,updatedAt:true,
  name:true,address:true,mobile:true,notes:true,salesperson:true,active:true} as const;

// Review never implies posting authority. Only self-created records with a bound
// creation audit support direct servicing. Older label-only records stay read-only.
// This does not write to, resolve or supersede the ownership approval system.
export async function serviceableAccounts(tx: Tx, accounts: Account[]) {
  const allowed = new Set<string>();
  if (!accounts.length) return allowed;
  const [gate] = await tx.$queryRaw<{legacy:boolean}[]>`
    SELECT to_regclass('public."OwnershipScope"') IS NULL
       AND to_regclass('public."OwnershipRequest"') IS NULL
       AND to_regclass('public."OwnershipEvent"') IS NULL AS legacy`;
  if (!gate?.legacy) return allowed;
  const logs = await tx.activityLog.findMany({
    where:{details:{in:accounts.map(a=>a.wholesalerId)},actionStatus:'Success',
      eventType:{in:['WHOLESALER_CREATED','WHOLESALER_EDIT_ACCOUNT']}},
    select:{role:true,userId:true,recordId:true,targetSheet:true,eventType:true,details:true,timestamp:true},
  });
  const creators = new Map<string,typeof logs[number] | null>();
  for (const log of logs) if (log.details) creators.set(log.details,creators.has(log.details) ? null : log);
  const people = await tx.user.findMany({where:{userId:{in:logs.flatMap(l=>l.userId?[l.userId]:[])}},
    select:{userId:true,role:true,fullName:true,createdAt:true}});
  const byId = new Map(people.map(u=>[u.userId,u]));
  for (const account of accounts) {
    const event = creators.get(account.wholesalerId);
    if (!event?.userId || event.eventType!=='WHOLESALER_CREATED' || event.targetSheet!=='Wholesaler' ||
        event.recordId!==account.id || event.timestamp<account.createdAt) continue;
    const creator = byId.get(event.userId);
    if (!creator || creator.createdAt>account.createdAt || creator.role!==event.role) continue;
    if ((creator.role==='Salesperson' && creator.fullName===account.salesperson) ||
        (creator.role==='Super Admin' && account.salesperson==='')) allowed.add(account.id);
  }
  return allowed;
}

export async function lockAccount(tx: Tx, scope: SalesScope | null, publicId: string) {
  const ids = scope ? await accountIds(tx,scope,publicId) : undefined;
  if (ids && ids.length!==1) throw new UnavailableRead();
  const rows = await tx.$queryRaw<{id:string}[]>`
    SELECT id FROM "Wholesaler" WHERE "wholesalerId" = ${publicId} FOR UPDATE`;
  if (rows.length!==1 || (ids && rows[0].id!==ids[0])) throw new UnavailableRead();
  const row = await tx.wholesaler.findUnique({where:{id:rows[0].id},select:accountSelect});
  if (!row || row.wholesalerId!==publicId) throw new UnavailableRead();
  if (!(await serviceableAccounts(tx,[row])).has(row.id))
    throw new Conflict('Ownership is unverified. This account is available for review only.');
  return row;
}
export type LockedAccount = Awaited<ReturnType<typeof lockAccount>>;

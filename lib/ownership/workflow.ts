import type { PrismaClient } from '@prisma/client';
import { ownershipWriter } from './writer';
import { active, type Principal } from './policy';

export type OwnershipState = 'restricted' | 'unassigned' | 'verification' | 'pending' | 'verified';
const person = { select: { userId: true, fullName: true } } as const;

// Only a trusted server composition may supply a writer client and an approved time resolver.
// No environment switch, fallback to the CRM connection or default effective date.
export function configuredOwnership(): ReturnType<typeof createOwnership> | null {
  return null;
}

export function createOwnership(client: PrismaClient, resolveTime: Parameters<typeof ownershipWriter>[1]) {
  const writer = ownershipWriter(client, resolveTime);
  async function read(user: Principal, page: number, pending: boolean) {
    if (!active(user) || !['Manager','Super Admin'].includes(user.role)) throw Error('FORBIDDEN');
    return client.$transaction(async tx => {
      const [row] = await tx.$queryRaw<{now: Date}[]>`SELECT clock_timestamp() AS now`;
      const interval = { validFrom: { lte: row.now }, OR: [{ validTo: null }, { validTo: { gt: row.now } }] };
      const manager = user.role === 'Manager';
      const grants = manager ? await tx.ownershipManagerGrant.findMany({
        where: { ...interval, employeeId: user.id, team: { active: true },
          employee: { status: 'Active', role: 'Manager', mustChangePassword: false,
            viaOwnershipAccess_employee: { isNot: null } } },
        select: { teamId: true, authorityRef: true },
      }) : [];
      const teams = grants.filter(g => g.authorityRef.trim() &&
        grants.filter(other => other.teamId === g.teamId).length === 1).map(g => g.teamId);
      if (manager && !teams.length) throw Error('FORBIDDEN');
      const scopes = manager ? await tx.ownershipScope.findMany({
        where: { teamId: { in: teams }, classification: { in: ['verified','vacant'] },
          account: { active: true } },
        select: { accountId: true, teamId: true, teamAuthorityRef: true, classification: true,
          review: { select: { accountId: true, classification: true } },
          account: { select: { wholesalerId: true, name: true } }, currentEvent: {select: {
            accountId:true, teamId:true, effectiveAt:true, owner: person } } },
        orderBy: { accountId: 'asc' },
      }) : [];
      const allowed = scopes.filter(s => s.teamAuthorityRef?.trim() && s.review.accountId === s.accountId &&
        s.review.classification === s.classification && (s.classification === 'vacant' ? !s.currentEvent :
          s.currentEvent && s.currentEvent.accountId === s.accountId && s.currentEvent.teamId === s.teamId &&
          s.currentEvent.effectiveAt <= row.now));
      const members = manager ? await tx.ownershipMembership.findMany({
        where: { ...interval, teamId: { in: teams }, employee: { role: 'Salesperson', status: 'Active',
          mustChangePassword: false, viaOwnershipAccess_employee: { isNot: null } } },
        select: { teamId: true, employee: person, authorityRef: true },
        orderBy: { employeeId: 'asc' },
      }) : [];
      const accounts = allowed.map(s => ({ ...s.account, owner: s.currentEvent?.owner ?? null,
        candidates: members.filter(m => m.teamId === s.teamId && m.authorityRef.trim() &&
          m.employee.userId !== s.currentEvent?.owner.userId).map(m => m.employee) }));
      const scope = manager ? { managerId: user.id,
        OR: teams.map(teamId => ({teamId, accountId: { in: allowed.filter(s=>s.teamId===teamId).map(s=>s.accountId) }})) } : {};
      const pendingCount = await tx.ownershipRequest.count({where:{...scope,status:'PENDING'}});
      const rows = await tx.ownershipRequest.findMany({
        where: { ...scope, ...(pending ? {status:'PENDING'} : {}) },
        orderBy: [{submittedAt:'desc'},{id:'desc'}], take: 21, skip: page * 20,
        select: { publicId:true, operation:true, status:true, submittedAt:true, reason:true,
          manager:person, target:person, previousOwner:person,
          account:{select:{wholesalerId:true,name:true}},
          viaOwnershipDecision_request:{select:{outcome:true,recordedAt:true,effectiveAt:true,
            ...(!manager && {actor:person,rationale:true})}},
        },
      });
      return {accounts, pendingCount, more:rows.length>20, requests:rows.slice(0,20).map(
        ({viaOwnershipDecision_request:decision,...r})=>({...r,decision}))};
    }, { isolationLevel: 'RepeatableRead' });
  }

  // Personal summary only. No account names, case evidence or other employees' data.
  async function status(user: Principal): Promise<OwnershipState> {
    if (!active(user) || user.role !== 'Salesperson') return 'restricted';
    return client.$transaction(async tx => {
      const [result] = await tx.$queryRaw<{verified:boolean; pending:boolean; held:boolean; linked:boolean; enrolled:boolean}[]>`
        SELECT EXISTS (SELECT 1 FROM public."OwnershipEffectiveHead" h
          JOIN public."Wholesaler" w ON w.id=h."accountId" AND w.active
          JOIN public."OwnershipTeam" t ON t.id=h."teamId" AND t.active
          JOIN public."OwnershipMembership" m ON m."teamId"=h."teamId" AND m."employeeId"=h."ownerId"
          WHERE h."ownerId"=${user.id} AND m."validFrom"<=clock_timestamp()
          AND (m."validTo" IS NULL OR clock_timestamp()<m."validTo")) AS verified,
        EXISTS (SELECT 1 FROM public."OwnershipRequest" WHERE "targetId"=${user.id} AND status='PENDING') AS pending,
        EXISTS (SELECT 1 FROM public."OwnershipScope" s JOIN public."OwnershipEvent" e ON e.id=s."currentEventId"
          WHERE e."ownerId"=${user.id} AND s.classification <> 'verified') AS held,
        EXISTS (SELECT 1 FROM public."OwnershipScope" s JOIN public."OwnershipEvent" e ON e.id=s."currentEventId"
          WHERE e."ownerId"=${user.id}) AS linked,
        EXISTS (SELECT 1 FROM public."OwnershipAccess" WHERE "employeeId"=${user.id}) AS enrolled`;
      if (!result?.enrolled) return 'restricted';
      if (result.verified) return 'verified';
      if (result.pending) return 'pending';
      if (result.held) return 'verification';
      const scheduled = await tx.ownershipRequest.findFirst({where:{status:'SCHEDULED',
        OR:[{targetId:user.id},{previousOwnerId:user.id}]},select:{id:true}});
      return scheduled || result.linked ? 'restricted' : 'unassigned';
    }, {isolationLevel:'RepeatableRead'});
  }
  return {read, status, execute:writer.execute};
}

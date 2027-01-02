import { createHash, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import type { Prisma, PrismaClient, OwnershipRequest } from '@prisma/client';
import { z } from 'zod';
import { active, canApprove } from './policy';

// Server composition only. No default connection, endpoint, timer or policy decision.
type Tx = Prisma.TransactionClient;
type EffectiveTime = (request: Readonly<OwnershipRequest>) => Date | 'immediate' | null;
const key = z.string().trim().min(1).max(128);
const reason = z.string().trim().min(1).max(2000);
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('propose'), account: key, candidate: key, reason, intent: z.string().uuid() }).strict(),
  z.object({ action: z.literal('approve'), request: key, reason }).strict(),
  z.object({ action: z.literal('reject'), request: key, reason }).strict(),
  z.object({ action: z.literal('activate'), request: key }).strict(),
]);
const principal = { id: true, role: true, status: true, mustChangePassword: true } as const;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('OWNERSHIP_DENIED_OR_STALE');
}
function digest(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts, (_, value) =>
    typeof value === 'bigint' ? value.toString() : value)).digest('hex');
}
async function clock(tx: Tx) {
  const [row] = await tx.$queryRaw<{now: Date}[]>`SELECT clock_timestamp() AS now`;
  check(row?.now instanceof Date);
  return row.now;
}

async function authenticate(tx: Tx, token: string) {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const session = await tx.session.findUnique({ where: { tokenHash },
    select: { id: true, expiresAt: true, fingerprintHash: true, user: { select: principal } } });
  check(session && active(session.user) && session.fingerprintHash);
  const devices = await tx.device.findMany({
    where: { userId: session.user.id, fingerprintHash: session.fingerprintHash },
    select: { status: true }, take: 2,
  });
  check(devices.length === 1 && devices[0].status === 'Approved' && session.expiresAt > await clock(tx));
  return session;
}

// Never expose a callback with the writer transaction to a route.
async function withSession<T>(client: PrismaClient, work: (tx: Tx, s: Awaited<ReturnType<typeof authenticate>>) => Promise<T>) {
  const token = (await cookies()).get('atcrm_session')?.value;
  check(token);
  return client.$transaction(async tx => {
    const session = await authenticate(tx, token);
    const result = await work(tx, session);
    check(session.expiresAt > await clock(tx));
    return result;
  }, { isolationLevel: 'Serializable' });
}

async function eligibility(tx: Tx, accountId: string, managerId: string, targetId: string) {
  const locked = await tx.$queryRaw<{id:string}[]>`
    SELECT id FROM public."OwnershipScope" WHERE "accountId" = ${accountId} FOR UPDATE`;
  check(locked.length === 1);
  const scope = await tx.ownershipScope.findUnique({ where: { accountId },
    include: { account: { select: { active: true } }, currentEvent: true, review: true, team: true } });
  const now = await clock(tx);
  check(scope?.account.active && scope.team?.active && scope.teamId && scope.teamAuthorityRef?.trim());
  const { teamId, currentEvent: prior, review } = scope;
  check(review.accountId === accountId && review.evidenceDigest.trim() &&
    review.classification === scope.classification);
  check(prior ? scope.classification === 'verified' && prior.accountId === accountId &&
    prior.teamId === teamId && prior.effectiveAt <= now && prior.ownerId !== targetId
    : scope.classification === 'vacant');
  const employee = (id: string) => tx.user.findUnique({ where: { id },
    select: { ...principal, viaOwnershipAccess_employee: true } });
  const manager = await employee(managerId);
  const seller = await employee(targetId);
  check(manager && active(manager) && manager.role === 'Manager' && manager.viaOwnershipAccess_employee);
  check(seller && active(seller) && seller.role === 'Salesperson' && seller.viaOwnershipAccess_employee);
  const interval = { teamId, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] };
  const grants = await tx.ownershipManagerGrant.findMany({ where: { ...interval, employeeId: managerId }, take: 2 });
  const memberships = await tx.ownershipMembership.findMany({ where: { ...interval, employeeId: targetId }, take: 2 });
  check(grants.length === 1 && memberships.length === 1 && grants[0].authorityRef.trim() && memberships[0].authorityRef.trim());
  const authorityDigest = digest(accountId, scope.revision, scope.teamAuthorityRef, scope.team.revision,
    prior?.id, review.id, review.revision, review.evidenceDigest, managerId, targetId,
    manager.viaOwnershipAccess_employee, seller.viaOwnershipAccess_employee, grants[0], memberships[0]);
  return { scope, prior, facts: { accountId, managerId, targetId, teamId, authorityDigest,
    reviewId: review.id, caseRevision: review.revision, evidenceDigest: review.evidenceDigest,
    scopeRevision: scope.revision, previousOwnerId: prior?.ownerId ?? null, operation: prior ? 'TRANSFER' : 'ASSIGN' } };
}

async function checkAudit(tx: Tx, actorId: string, operation: string, subjectRef: string, afterRevision?: bigint) {
  const audit = await tx.ownershipAudit.findFirst({ where: { actorId, operation, subjectRef, afterRevision },
    select: { id: true } });
  check(audit);
}

export function ownershipWriter(client: PrismaClient, resolveTime: EffectiveTime) {
  async function execute(input: unknown) {
    const cmd = command.parse(input);
    return withSession(client, async (tx, session) => {
      const actor = session.user;
      check(cmd.action === 'propose' ? actor.role === 'Manager' : canApprove(actor));
      const [binding] = await tx.$queryRaw<{bound: string}[]>`
        SELECT set_config('app.ownership_session', ${session.id}, true) AS bound
        WHERE current_user = 'appareltech_ownership_writer'`;
      check(binding?.bound === session.id);
      if (cmd.action === 'propose') {
        // Public keys select candidates only. Resolve all internal IDs on the server.
        const account = await tx.wholesaler.findUnique({ where: { wholesalerId: cmd.account }, select: { id: true } });
        const target = await tx.user.findUnique({ where: { userId: cmd.candidate }, select: { id: true } });
        check(account && target);
        const { facts } = await eligibility(tx, account.id, actor.id, target.id);
        const payloadDigest = digest(account.id, target.id, cmd.reason);
        const existing = await tx.ownershipRequest.findUnique({
          where: { managerId_intentKey: { managerId: actor.id, intentKey: cmd.intent } } });
        if (existing) {
          check(existing.payloadDigest === payloadDigest && existing.teamId === facts.teamId);
          return { request: existing.publicId, status: existing.status };
        }
        check(!await tx.ownershipRequest.findFirst({ where: { accountId: account.id,
          status: { in: ['PENDING','DISPUTED','SCHEDULED'] } } }));
        const created = await tx.ownershipRequest.create({ data: { ...facts, reason: cmd.reason,
          intentKey: cmd.intent, payloadDigest } });
        await checkAudit(tx, actor.id, 'OwnershipRequest.INSERT', created.id, created.revision);
        return { request: created.publicId, status: created.status };
      }

      const request = await tx.ownershipRequest.findUnique({ where: { publicId: cmd.request } });
      check(request && request.managerId !== actor.id);
      const activation = cmd.action === 'activate';
      check(request.status === (activation ? 'SCHEDULED' : 'PENDING'));
      const transition = async (status: string) => {
        const changed = await tx.ownershipRequest.updateMany({
          where: { id: request.id, revision: request.revision, status: request.status },
          data: { status, revision: { increment: 1 } },
        });
        check(changed.count === 1);
        await checkAudit(tx, actor.id, 'OwnershipRequest.UPDATE', request.id, request.revision + BigInt(1));
        return { request: request.publicId, status };
      };
      if (cmd.action === 'reject') {
        const denial = await tx.ownershipDecision.create({ data: { requestId: request.id, actorId: actor.id,
          actorRole: actor.role, outcome: 'REJECTED', rationale: cmd.reason, authorityRef: request.authorityDigest } });
        await checkAudit(tx, actor.id, 'OwnershipDecision.INSERT', denial.id);
        return transition('REJECTED');
      }

      const { facts, scope, prior } = await eligibility(tx, request.accountId, request.managerId, request.targetId);
      for (const field of Object.keys(facts) as Array<keyof typeof facts>) check(facts[field] === request[field]);
      const time = resolveTime(request);
      check(time === 'immediate' || (time instanceof Date && Number.isFinite(time.getTime())));
      let decisionId: string;
      let effectiveAt: Date;
      if (activation) {
        const decision = await tx.ownershipDecision.findUnique({ where: { requestId: request.id } });
        check(decision?.outcome === 'APPROVED' && decision.actorRole === 'Super Admin' &&
          decision.actorId !== request.managerId && decision.authorityRef === request.authorityDigest &&
          decision.effectiveAt && time instanceof Date && time.getTime() === decision.effectiveAt.getTime() &&
          decision.recordedAt <= decision.effectiveAt && decision.effectiveAt <= await clock(tx));
        const reviewer = await tx.user.findUnique({ where: { id: decision.actorId }, select: principal });
        check(reviewer && canApprove(reviewer));
        decisionId = decision.id;
        effectiveAt = decision.effectiveAt;
      } else {
        // Immediate decisions use exactly the same instant as the database's recordedAt trigger.
        decisionId = randomUUID();
        const [saved] = await tx.$queryRaw<{effectiveAt: Date}[]>`
          INSERT INTO public."OwnershipDecision"
          (id, "requestId", "actorId", "actorRole", outcome, rationale, "authorityRef", "effectiveAt")
          VALUES (${decisionId}, ${request.id}, ${actor.id}, ${actor.role}, 'APPROVED', ${cmd.reason},
            ${request.authorityDigest}, COALESCE(${time === 'immediate' ? null : time}::timestamptz,
            date_trunc('milliseconds', statement_timestamp())))
          RETURNING "effectiveAt"`;
        check(saved?.effectiveAt);
        await checkAudit(tx, actor.id, 'OwnershipDecision.INSERT', decisionId);
        effectiveAt = saved.effectiveAt;
        if (effectiveAt > await clock(tx)) return transition('SCHEDULED');
      }

      check(!prior || prior.effectiveAt < effectiveAt);
      const result = await transition('APPROVED');
      const event = await tx.ownershipEvent.create({ data: { accountId: scope.accountId, teamId: facts.teamId,
        ownerId: facts.targetId, priorId: prior?.id, decisionId, effectiveAt,
        sequence: (prior?.sequence ?? BigInt(0)) + BigInt(1) } });
      await checkAudit(tx, actor.id, 'OwnershipEvent.INSERT', event.id);
      const advanced = await tx.ownershipScope.updateMany({ where: { id: scope.id, revision: scope.revision,
        currentEventId: scope.currentEventId }, data: { currentEventId: event.id, classification: 'verified',
        revision: { increment: 1 } } });
      check(advanced.count === 1);
      await checkAudit(tx, actor.id, 'OwnershipScope.UPDATE', scope.id, scope.revision + BigInt(1));
      return result;
    });
  }

  // Server-side catch-up. Each item re-authenticates, rechecks authority and commits independently.
  async function reconcileDue(after?: string) {
    const due = await withSession(client, async (tx, session) => {
      check(canApprove(session.user));
      return tx.ownershipRequest.findMany({ where: { status: 'SCHEDULED',
        ...(after ? { publicId: { gt: key.parse(after) } } : {}),
        viaOwnershipDecision_request: { is: { outcome: 'APPROVED', effectiveAt: { lte: await clock(tx) } } } },
        select: { publicId: true }, orderBy: { publicId: 'asc' }, take: 50 });
    });
    const results = [];
    for (const row of due) {
      try { results.push(await execute({ action: 'activate', request: row.publicId })); }
      catch { results.push({ request: row.publicId, status: 'RECHECK_REQUIRED' }); }
    }
    return results;
  }

  // Salesperson-only read predicate. Never authorize from the projection pointer alone.
  async function canService(account: string) {
    return withSession(client, async (tx, session) => {
      check(session.user.role === 'Salesperson');
      const rows = await tx.$queryRaw<{allowed: boolean}[]>`
        SELECT true AS allowed FROM public."OwnershipEffectiveHead" h
        JOIN public."Wholesaler" a ON a.id = h."accountId" AND a.active
        JOIN public."OwnershipTeam" t ON t.id = h."teamId" AND t.active
        JOIN public."OwnershipAccess" x ON x."employeeId" = h."ownerId"
        JOIN public."OwnershipMembership" m ON m."employeeId" = h."ownerId" AND m."teamId" = h."teamId"
        WHERE a."wholesalerId" = ${key.parse(account)} AND h."ownerId" = ${session.user.id}
          AND m."validFrom" <= clock_timestamp() AND (m."validTo" IS NULL OR clock_timestamp() < m."validTo")
        LIMIT 2`;
      return rows.length === 1 && rows[0].allowed;
    });
  }
  return { execute, reconcileDue, canService };
}

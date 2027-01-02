import { Prisma } from '@prisma/client';
import { requireUser, salesBinding } from '../security';
import { configuredOwnership } from '../ownership/workflow';
import { evidencedAccounts, legacyIdentity, type Actor } from '../ownership/legacy-dashboard';
import { InvalidRead, LedgerSchemaUnavailable, UnavailableRead } from '../workspace/access';
import { viewer } from '../workspace/contracts';

export type Tx = Prisma.TransactionClient;
export class Conflict extends Error {}
export class OwnershipUnavailable extends Error {}
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

export async function salesRequest(req: Request, read: (user: Actor) => Promise<object>, adminLedger = false) {
  const authenticate = () => adminLedger ? requireUser(['Super Admin'], 'ledger') : requireUser(['Salesperson'], 'home');
  try {
    const user = await authenticate();
    if (configuredOwnership() || req.headers.get('X-Sales-Session') !== await salesBinding())
      throw new Error('FORBIDDEN');
    const result = await read(user);
    const current = await authenticate();
    if (current.id !== user.id || current.userId !== user.userId || current.fullName !== user.fullName ||
        current.username !== user.username) throw new Error('FORBIDDEN');
    return Response.json({ viewer: viewer.parse(user), ...result }, { headers });
  } catch (error) {
    const fail = (status: number, message: string) => Response.json({ message }, { headers, status });
    if (error instanceof InvalidRead) return fail(400, error.message || 'Check the requested fields.');
    if (error instanceof UnavailableRead) return fail(404, 'Record unavailable.');
    if (error instanceof Conflict) return fail(409, error.message);
    if (error instanceof OwnershipUnavailable)
      return Response.json({ code: 'OWNERSHIP_OFFLINE',
        message: 'Ownership verification is unavailable. Wholesaler accounts remain restricted.' },
      { status: 503, headers });
    if (error instanceof LedgerSchemaUnavailable)
      return Response.json({ code: 'LEDGER_SCHEMA_UNAVAILABLE',
        message: 'Wholesaler history is unavailable because required ledger storage is not installed.' },
      { status: 503, headers });
    const databaseUnavailable = error instanceof Prisma.PrismaClientInitializationError ||
      error instanceof Prisma.PrismaClientKnownRequestError && ['P2021','P2022'].includes(error.code);
    if (databaseUnavailable)
      return Response.json({ code: 'DATABASE_UNAVAILABLE', message: 'The database is temporarily unavailable.' },
        { status: 503, headers });
    if (error instanceof Error) {
      if (error.message === 'UNAUTHORIZED') return fail(401, 'Sign in again.');
      if (['FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED'].includes(error.message)) return fail(403, 'Access restricted.');
    }
    return Response.json({ code: 'SERVER_ERROR', message: 'The request could not be completed. Retry safely.' },
      { status: 500, headers });
  }
}

// This is legacy sales attribution, never a team grant or a transfer of financial ownership.
export async function salesScope(tx: Tx, actor: Actor) {
  const identity = await legacyIdentity(tx, actor);
  if (!identity) throw new Error('FORBIDDEN');
  const where = { salesperson: { equals: identity.owner.fullName, mode: 'insensitive' as const },
    createdAt: { gte: identity.owner.createdAt } };
  // Keep relation conditions under AND so keyset pagination cannot replace them.
  const tasks = { ...where, AND: [{ OR: [{ sourceLeadId: null }, { sourceLead: { is: where } }] }] };
  return { actor, where, tasks, setting: identity.setting };
}
export type SalesScope = Awaited<ReturnType<typeof salesScope>>;

export async function accountIds(tx: Tx, { actor, where }: SalesScope, account?: string) {
  const ids: string[] = [];
  let after: string | undefined;
  for (;;) {
    const rows: { id: string; createdAt: Date; wholesalerId: string; salesperson: string }[] =
      await tx.wholesaler.findMany({
        where: { ...where, ...(account && {wholesalerId: account}), ...(after && {id: {gt: after}}) },
        orderBy: {id:'asc'}, take: 250, select: {id:true, wholesalerId:true, createdAt:true, salesperson:true},
      });
    const own = rows.filter(r => r.salesperson.toLowerCase() === actor.fullName.toLowerCase());
    ids.push(...(await evidencedAccounts(tx, actor, own)).map(r => r.id));
    if (rows.length < 250) return ids;
    after = rows[rows.length - 1].id;
  }
}

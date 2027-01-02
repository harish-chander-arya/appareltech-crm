import { db } from '@/lib/db';
import { currentUser } from '@/lib/security';
import { active } from '@/lib/ownership/policy';
import { normalize } from '@/lib/ownership/legacy-dashboard';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
const reply = (body: object, status = 200) => Response.json(body, { status, headers });

type Audit = {
  details: string | null;
  userId: string | null;
  role: string | null;
  eventType: string;
  actionStatus: string;
  targetSheet: string | null;
  recordId: string | null;
  timestamp: Date;
};

export async function GET() {
  let actor: Awaited<ReturnType<typeof currentUser>>;
  try {
    actor = await currentUser();
  } catch {
    return reply({ code: 'REVIEW_UNAVAILABLE', message: 'Ownership evidence could not be loaded.' }, 503);
  }
  if (!actor) return reply({ code: 'UNAUTHORIZED', message: 'Sign in again.' }, 401);
  if (!active(actor) || actor.role !== 'Super Admin')
    return reply({ code: 'FORBIDDEN', message: 'Super Admin access is required.' }, 403);

  try {
    const data = await db.$transaction(async tx => {
      const [schema] = await tx.$queryRaw<{ ownershipPresent: boolean }[]>`
        SELECT to_regclass('public."OwnershipScope"') IS NOT NULL
          OR to_regclass('public."OwnershipAccess"') IS NOT NULL
          OR to_regclass('public."OwnershipRequest"') IS NOT NULL
          OR to_regclass('public."OwnershipEvent"') IS NOT NULL AS "ownershipPresent"`;
      if (schema?.ownershipPresent !== false) return null;

      const accounts = await tx.wholesaler.findMany({
        select: { id: true, wholesalerId: true, name: true, salesperson: true, active: true, createdAt: true },
        orderBy: [{ name: 'asc' }, { wholesalerId: 'asc' }],
      });
      const people = await tx.user.findMany({
        where: { status: 'Active', role: 'Salesperson', mustChangePassword: false },
        select: { id: true, userId: true, username: true, fullName: true },
      });
      const logs: Audit[] = accounts.length ? await tx.activityLog.findMany({
        where: {
          details: { in: accounts.map(account => account.wholesalerId) },
          actionStatus: 'Success',
          eventType: { in: ['WHOLESALER_CREATED', 'WHOLESALER_EDIT_ACCOUNT'] },
        },
        select: { details: true, userId: true, role: true, eventType: true, actionStatus: true,
          targetSheet: true, recordId: true, timestamp: true },
      }) : [];

      return {
        accounts: accounts.map(account => {
          const label = normalize(account.salesperson);
          const matches = new Map(people.filter(person => !!label &&
            [person.fullName, person.username, person.userId].some(value => normalize(value) === label),
          ).map(person => [person.id, person]));
          const matchingEmployee = matches.size === 1
            ? [...matches.values()][0]
            : null;
          const evidence = logs.filter(log => log.details === account.wholesalerId);
          const creator = evidence.length === 1 ? evidence[0] : null;
          const creatorMatches = !!creator && creator.eventType === 'WHOLESALER_CREATED' &&
            creator.timestamp >= account.createdAt && creator.role === 'Salesperson' &&
            !!matchingEmployee && creator.userId === matchingEmployee.userId;
          const auditRecordBound = creatorMatches && creator.targetSheet === 'Wholesaler' &&
            creator.recordId === account.id;
          const conflictingEvidence = evidence.length > 1 || evidence.some(log =>
            log.eventType !== 'WHOLESALER_CREATED' || log.timestamp < account.createdAt ||
            (!!matchingEmployee && (log.role !== 'Salesperson' || log.userId !== matchingEmployee.userId)));
          const reasons = [
            matches.size === 1
              ? 'The recorded text matches one active salesperson; this is a candidate, not an ownership approval.'
              : `The recorded text matches ${matches.size} active salespeople and is ambiguous.`,
            creatorMatches && auditRecordBound
              ? 'A successful, record-bound account-creation audit matches the candidate stable User ID.'
              : creatorMatches
                ? 'A successful creation audit references this account and candidate stable User ID, but the legacy log lacks row-binding fields; it is corroborating evidence only.'
              : evidence.length > 1
                ? `${evidence.length} successful create/edit audit entries conflict; ownership remains unverified.`
                : evidence.length === 1
                  ? 'The account-creation audit does not independently confirm the candidate.'
                  : 'No successful create/edit audit evidence was found.',
          ];
          return {
            accountId: account.wholesalerId,
            name: account.name,
            recordedSalesperson: account.salesperson,
            active: account.active,
            verificationStatus: 'unverified' as const,
            matchingEmployee: matchingEmployee
              ? { userId: matchingEmployee.userId, fullName: matchingEmployee.fullName }
              : null,
            matchingEmployeeCount: matches.size,
            creationMatches: creatorMatches,
            conflictingEvidence,
            reasons,
          };
        }),
      };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });

    const current = await currentUser();
    if (!current || !active(current) || current.id !== actor.id || current.role !== actor.role)
      return reply({ code: 'FORBIDDEN', message: 'Access changed. Reload the page.' }, 403);
    if (!data) return reply({ code: 'OWNERSHIP_OFFLINE',
      message: 'Ownership storage or its approval runtime is not ready. No assignment was changed.' }, 503);
    return reply({ ...data, viewerId: actor.userId, viewerRole: actor.role });
  } catch {
    return reply({ code: 'REVIEW_UNAVAILABLE',
      message: 'Ownership evidence could not be loaded. No assignment was changed.' }, 503);
  }
}

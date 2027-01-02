import type { Actor, Grant } from '../../modules/security/contracts/types';

// Inject the existing requireUser guard. Never accept a request body as a principal.
type Principal = { id: string; userId: string; role: string; status: string; mustChangePassword: boolean };
type AccessSnapshot = { revision: number; grants: readonly Grant[] };

export async function resolveActor(
  requireUser: () => Promise<Principal>,
  accessFor: (internalId: string) => Promise<AccessSnapshot>,
): Promise<Actor> {
  const { id, userId, role, status, mustChangePassword } = await requireUser();
  if (!id.trim() || !userId.trim() || status !== 'Active') throw new Error('UNAUTHORIZED');
  if (mustChangePassword !== false) throw new Error('PASSWORD_CHANGE_REQUIRED');
  if (role !== 'Super Admin' && role !== 'Manager' && role !== 'Salesperson') throw new Error('FORBIDDEN');
  const { revision, grants } = await accessFor(id);
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('FORBIDDEN');
  return { id, userId, role, revision, grants: grants.map(g => ({ ...g })) };
}

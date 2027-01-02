import { requireUser } from '../security';
import { dashboardEnabled } from './mode';
import { roles, viewer, type Viewer } from './contracts';

export function ownerScope(user: Viewer) {
  return user.role === 'Salesperson'
    ? { salesperson: { equals: user.fullName, mode: 'insensitive' as const } }
    : {};
}

export class InvalidRead extends Error {}
export class UnavailableRead extends Error {}
export class LedgerSchemaUnavailable extends Error {}

export async function privateRead(read: (user: Viewer) => Promise<object>, tab = 'dashboard') {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
  const failure = (status: number, code: string) => Response.json({ code }, { status, headers });
  if (!dashboardEnabled(tab)) return failure(404, 'NOT_FOUND');
  try {
    const surface = tab === 'wholesalers' ? 'ledger' : 'crm';
    const actor = await requireUser([...roles], surface);
    const user = viewer.parse(actor);
    const result = await read(user);
    const current = await requireUser([...roles], surface);
    if (actor.id !== current.id || user.userId !== current.userId || user.role !== current.role ||
        user.fullName !== current.fullName) return failure(403, 'FORBIDDEN');
    return Response.json({ viewer: user, ...result }, { headers });
  } catch (error) {
    if (error instanceof InvalidRead) return failure(400, 'INVALID_INPUT');
    if (error instanceof UnavailableRead) return failure(404, 'NOT_FOUND');
    if (error instanceof LedgerSchemaUnavailable) return failure(503, 'LEDGER_SCHEMA_UNAVAILABLE');
    if (error instanceof Error) {
      if (error.message === 'UNAUTHORIZED') return failure(401, error.message);
      if (['FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED'].includes(error.message)) return failure(403, error.message);
    }
    return failure(500, 'READ_FAILED');
  }
}

import type { Actor, Capability, Ownership, Scope } from '../contracts/types';

// Proposed policy only. Evaluate against a fresh server revision and UTC milliseconds.
export function scopeFor(actor: Actor, action: Capability, revision: number, now: number): Scope {
  const deny = { kind: 'deny' } as const;
  if (!actor.id.trim() || !Number.isSafeInteger(revision) || revision < 0 ||
      actor.revision !== revision || !Number.isFinite(now)) return deny;
  const admin = actor.role === 'Super Admin';
  switch (action) {
    case 'employee.manage':
    case 'device.review':
    case 'audit.read':
      return admin ? { kind: 'company' } : deny;
    case 'employee.createSalesperson':
    case 'crm.read':
      if (admin) return { kind: 'company' };
      if (actor.role === 'Salesperson' && action === 'crm.read') return { kind: 'owner', id: actor.id };
      if (actor.role !== 'Manager') return deny;
      const ids = actor.grants.filter(g => g.teamId.trim() && Number.isFinite(g.from) && g.from <= now &&
        (g.until === null || (Number.isFinite(g.until) && now < g.until))).map(g => g.teamId);
      return ids.length ? { kind: 'teams', ids: [...new Set(ids)] } : deny;
    default:
      return deny;
  }
}

// Reference semantics for future query predicates. Unresolved rows require separate review.
export function matchesOwnership(scope: Scope, record: Ownership): boolean {
  if (record.state !== 'confirmed' || !record.ownerUserId.trim()) return false;
  switch (scope.kind) {
    case 'company': return true;
    case 'owner': return scope.id === record.ownerUserId;
    case 'teams': return record.membershipVerified && !!record.teamId && scope.ids.includes(record.teamId);
    default: return false;
  }
}

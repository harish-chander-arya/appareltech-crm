// Only trusted server-side snapshots may supply these facts. All IDs are internal.
export type Principal = { id: string; role: string; status: string; mustChangePassword: boolean };
type Interval = { from: number; until: number | null };
type Membership = Interval & { teamId: string; userId: string; kind: 'manager' | 'member' };
type Approval = { eventId: string; approvedBy: string; approvedRole: string; approvedAt: number };
type Service = Interval & {
  accountId: string; teamId: string; userId: string; priorOwnerId: string | null;
  approval: Approval | null; revision: string;
};
export type Facts = {
  accountId: string;
  classification: 'verified' | 'missing' | 'ambiguous' | 'conflict' | 'unassigned' | 'inactive' | 'historical';
  history: readonly Service[];
  memberships: readonly Membership[];
  shared: readonly (Interval & { accountId: string; revision: string; userId: string; approval: Approval | null })[];
};
const id = (value: string) => typeof value === 'string' && !!value && value.trim() === value;
const current = (row: Interval, now: number) => Number.isSafeInteger(now) &&
  Number.isSafeInteger(row.from) && row.from <= now &&
  (row.until === null || (Number.isSafeInteger(row.until) && now < row.until));
const approved = (a: Approval | null, start: number) => !!a && id(a.eventId) && id(a.approvedBy) &&
  a.approvedRole === 'Super Admin' && Number.isSafeInteger(a.approvedAt) && a.approvedAt <= start;

export function active(user: Principal) {
  return id(user.id) && user.status === 'Active' && user.mustChangePassword === false &&
    ['Super Admin', 'Manager', 'Salesperson'].includes(user.role);
}

function member(rows: readonly Membership[], team: string, user: string, kind: Membership['kind'], now: number) {
  return id(team) && rows.some(r => r.kind === kind && r.teamId === team && r.userId === user && current(r, now));
}

// Necessary conditions only. Neither predicate creates an assignment or resolves a dispute.
export function canPropose(manager: Principal, target: Principal, team: string,
  rows: readonly Membership[], now: number) {
  return active(manager) && manager.role === 'Manager' && active(target) && target.role === 'Salesperson' &&
    member(rows, team, manager.id, 'manager', now) && member(rows, team, target.id, 'member', now);
}

export function canApprove(user: Principal) {
  return active(user) && user.role === 'Super Admin';
}

// Review is independent of servicing and never grants permission to post.
export function canReviewLedger(user: Principal) {
  return active(user) && user.role === 'Super Admin';
}

export function ownershipReview(label: string | null) {
  return label?.trim() ? 'unverified' : 'unassigned';
}

// Apply to the account and every linked financial resource. Posting dates never grant access.
export function canReadHistory(user: Principal, requestedId: string, resourceAccountId: string,
  facts: Facts | null, now: number) {
  if (!active(user) || !id(requestedId) || requestedId !== resourceAccountId ||
      facts?.accountId !== requestedId) return false;
  if (canReviewLedger(user)) return true;
  if (facts.classification !== 'verified') return false;
  const owners = facts.history.filter(row => current(row, now));
  if (owners.length !== 1) return false;
  const owner = owners[0];
  if (owner.accountId !== requestedId || !id(owner.userId) || !id(owner.teamId) || !id(owner.revision) ||
      !approved(owner.approval, owner.from)) return false;
  if (user.role === 'Manager') return member(facts.memberships, owner.teamId, user.id, 'manager', now);
  if (owner.userId === user.id) return true;
  if (owner.priorOwnerId === user.id || facts.history.some(r => r.userId === user.id && r.from < owner.from)) return false;
  return facts.shared.some(r => r.accountId === requestedId && r.revision === owner.revision &&
    r.userId === user.id && current(r, now) && approved(r.approval, r.from));
}

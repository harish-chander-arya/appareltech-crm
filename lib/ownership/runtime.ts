import { active, canReviewLedger, type Principal } from './policy';

export type Surface = 'crm' | 'ledger' | 'ledgerWrite' | 'administration' | 'home';

// No identity mapping, team grants or account classifications exist in the current schema.
// Only the confirmed company reviewer can inspect the unverified records.
export function permitted(user: Principal, surface: Surface) {
  if (surface === 'home') return active(user) && ['Salesperson', 'Super Admin'].includes(user.role);
  if (surface === 'ledger') return canReviewLedger(user);
  if (surface === 'ledgerWrite') return false;
  return active(user) && user.role === 'Super Admin' &&
    (surface === 'crm' || surface === 'administration');
}

// Called only after requireUser has validated the active session.
export function dispatchScope(viewer: { role: string }) {
  return viewer.role === 'Super Admin' ? {} : null;
}

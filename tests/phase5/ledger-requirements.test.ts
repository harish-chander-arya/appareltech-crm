import { describe, test } from 'node:test';

// Specification only. No fake future writer and no passing assertion of durable guarantees.
describe('future ledger controls — pending separate implementation and integration evidence', () => {
  test.todo('R1 reversal and linked replacement preserve original postings, original statement and allocation history');
  test.todo('R2 same intent after a lost response or concurrent retry returns one committed receipt, posting and audit');
  test.todo('R3 changed payload under a reused intent conflicts and an unauthorized replay discloses nothing');
  test.todo('R4 distinct concurrent receipts and dispatches serialize with conserved balances and no duplicate applications');
  test.todo('R5 same-account constraints, positive links and aggregate capacity prevent invalid allocations at persistence');
  test.todo('R6 an audit or receipt failure rolls back every effect including account creation in PostgreSQL');
  test.todo('R7 stale revisions and revoked ownership prevent corrections and captured approvals remain attributable');
  test.todo('R8 exact large balances, immutable allocation releases and complete replay reconcile to every paise');
});

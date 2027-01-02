import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { call, db, reset, state } from '../phase5/isolation';

beforeEach(() => {
  reset();
  state.user.role = 'Super Admin';
});

test('pre-migration ledger reads stay compatible and report the missing journal without writes', async () => {
  db.$queryRaw = async () => [{ ready: false }];
  db.wholesaler.findMany = async () => [{
    id: 'account-internal',
    wholesalerId: 'WH-1',
    name: 'Sample wholesaler',
    mobile: null,
    address: null,
    salesperson: 'Example',
    notes: null,
    active: true,
    createdAt: new Date('2026-03-01T00:00:00Z'),
    updatedAt: new Date('2026-03-01T00:00:00Z'),
    dispatches: [{
      id: 'dispatch-internal', dispatchId: 'DSP-1', wholesalerId: 'account-internal',
      dispatchDate: new Date('2026-03-01T00:00:00Z'), invoiceNumber: null,
      description: 'Sample', totalAmount: '100.00', notes: null,
      createdAt: new Date('2026-03-01T00:00:00Z'), allocations: [],
    }],
    payments: [],
  }];
  db.user.findMany = async () => [];

  const result = await call('wholesalers');

  assert.equal(result.readOnly, true);
  assert.equal(result.correctionHistoryAvailable, false);
  assert.equal(result.wholesalers[0].summary.totalDispatched, 100);
  assert.deepEqual(result.wholesalers[0].corrections, []);
  assert.deepEqual(state.writes, []);
});

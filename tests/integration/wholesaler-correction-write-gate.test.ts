import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { permitted } from '../../lib/ownership/runtime';
import { call, reset, state } from '../phase5/isolation';

beforeEach(() => {
  reset();
  state.user.role = 'Super Admin';
});

test('correction and posting writes stay denied until the separate ledger gate is approved', async () => {
  for (const role of ['Super Admin', 'Manager', 'Salesperson']) {
    state.user.role = role;
    assert.equal(permitted(state.user, 'ledgerWrite'), false);
  }
  state.user.role = 'Super Admin';
  const result = await call('wholesalers', 'POST', {
    action: 'createDispatch',
    operationId: '4c39f11a-2efc-4c24-9ad5-6692b24dcd19',
    wholesalerId: 'A',
    dispatchDate: '2026-03-01',
    description: 'Synthetic dispatch',
    totalAmount: 100,
  }, 403);

  assert.equal(result.success, false);
  assert.deepEqual(state.writes, []);
});

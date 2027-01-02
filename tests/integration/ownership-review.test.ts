import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { db, reset, state } from '../phase5/isolation';

const security = require('../../lib/security');
let actor: Record<string, unknown>;
const securityModule = require.resolve('../../lib/security');
require.cache[securityModule]!.exports = { ...security, currentUser: async () => actor };
const route = require('../../app/api/ownership/review/route');

const audit = (accountId: string, userId: string, recordId: string, eventType = 'WHOLESALER_CREATED') => ({
  details: accountId, userId, role: 'Salesperson', eventType, actionStatus: 'Success',
  targetSheet: 'Wholesaler', recordId, timestamp: new Date('2026-01-02T00:00:00Z'),
});

beforeEach(() => {
  reset();
  actor = { ...state.user, role: 'Super Admin', userId: 'ADMIN-1' };
  db.$transaction = async (work: (tx: unknown) => Promise<unknown>) => work(db);
  db.$queryRaw = async () => [{ ownershipPresent: false }];
  db.wholesaler.findMany = async () => [
    { id: 'a-internal', wholesalerId: 'WH-A', name: 'Synthetic A', salesperson: 'Seller Alpha',
      active: true, createdAt: new Date('2026-01-01T00:00:00Z') },
    { id: 'b-internal', wholesalerId: 'WH-B', name: 'Synthetic B', salesperson: 'Duplicated',
      active: true, createdAt: new Date('2026-01-01T00:00:00Z') },
    { id: 'c-internal', wholesalerId: 'WH-C', name: 'Synthetic C', salesperson: 'Seller Beta',
      active: true, createdAt: new Date('2026-01-01T00:00:00Z') },
  ];
  db.user.findMany = async () => [
    { id: 'employee-a', userId: 'EMP-A', username: 'alpha', fullName: 'Seller Alpha' },
    { id: 'employee-b', userId: 'EMP-B', username: 'beta', fullName: 'Seller Beta' },
    { id: 'employee-c', userId: 'employee-c', username: 'other', fullName: 'Duplicated' },
    { id: 'employee-d', userId: 'EMP-D', username: 'other2', fullName: 'Duplicated' },
  ];
  db.activityLog.findMany = async () => [
    audit('WH-A', 'EMP-A', 'a-internal'),
    audit('WH-B', 'EMP-B', 'b-internal'),
    audit('WH-B', 'EMP-B', 'b-internal', 'WHOLESALER_EDIT_ACCOUNT'),
    audit('WH-C', 'OTHER', 'c-internal'),
  ];
});

test('Super Admin gets read-only assignment evidence and stable candidate identities', async () => {
  const response = await route.GET();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control') || '', /no-store/);
  const data = await response.json();
  assert.equal(data.viewerRole, 'Super Admin');
  assert.equal(data.accounts.length, 3);
  const [unique, ambiguous, conflicting] = data.accounts;
  assert.equal(unique.matchingEmployee.userId, 'EMP-A');
  assert.equal(unique.verificationStatus, 'unverified');
  assert.equal(unique.creationMatches, true);
  assert.equal(unique.conflictingEvidence, false);
  assert.equal(ambiguous.matchingEmployee, null);
  assert.equal(ambiguous.matchingEmployeeCount, 2);
  assert.equal(conflicting.creationMatches, false);
  assert.equal(conflicting.conflictingEvidence, true);
  assert.deepEqual(state.writes, []);
  assert.doesNotMatch(JSON.stringify(data), /totalDispatched|amountPaid|allocations/);
});

test('salespersons cannot inspect ownership review and missing ownership storage cannot imply success', async () => {
  actor = { ...actor, role: 'Salesperson' };
  assert.equal((await route.GET()).status, 403);
  actor = { ...actor, role: 'Super Admin' };
  db.$queryRaw = async () => [{ ownershipPresent: true }];
  const unavailable = await route.GET();
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).code, 'OWNERSHIP_OFFLINE');
  assert.deepEqual(state.writes, []);
});

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { db, state, reset, invoke, render } from './isolation';
import { syntheticLedger } from './ledger-fixture';
import { canApprove, canPropose, canReadHistory, type Facts } from '../../lib/ownership/policy';
import { permitted } from '../../lib/ownership/runtime';
import { readFailure } from '../../app/components/workspace/useModuleRead';
import { SessionChanged } from '../../app/components/workspace/commands';
import { paise, reconcile } from '../../lib/workspace/ledgerSummary';

const actor = (id: string, role = 'Salesperson') =>
  ({ id, role, status: 'Active', mustChangePassword: false, fullName: 'Same label' });
const a = actor('a'), b = actor('b'), manager = actor('m', 'Manager'), admin = actor('s', 'Super Admin');
const approval = { approvedRole: admin.role, approvedBy: admin.id, approvedAt: 1, eventId: 'approved' };
const initial = { accountId: 'x', userId: 'a', priorOwnerId: null, teamId: 'east',
  revision: 'first', from: 2, until: 10, approval };
const next = { ...initial, userId: 'b', priorOwnerId: 'a', revision: 'second', from: 10,
  until: null, approval: { ...approval, eventId: 'transfer' } };
const facts: Facts = {
  accountId: 'x', classification: 'verified', history: [initial, next], shared: [],
  memberships: [
    { teamId: 'east', userId: 'm', kind: 'manager', from: 1, until: 11 },
    { teamId: 'east', userId: 'b', kind: 'member', from: 1, until: null },
  ],
};
const read = (user: typeof a, now = 10, snapshot = facts) => canReadHistory(user, 'x', 'x', snapshot, now);

test('Manager needs both scoped grants to propose and cannot approve', () => {
  assert(canPropose(manager, b, 'east', facts.memberships, 9));
  assert(!canPropose(manager, a, 'east', facts.memberships, 9));
  assert(!canPropose(manager, b, 'west', facts.memberships, 9));
  assert(!canApprove(manager));
  assert(canApprove(admin));
  assert(!canApprove({ ...admin, mustChangePassword: true }));
  assert(read(manager) && !read(manager, 11) && !read(actor('other', 'Manager')));
});

test('history follows present access across T, without rewriting attribution', () => {
  const postings = [3, 10, 27];
  const visible = (user: typeof a, time: number) => postings.filter(() => read(user, time));
  assert.deepEqual(visible(a, 9), postings);
  assert.deepEqual(visible(b, 9), []);
  assert.deepEqual(visible(a, 10), []);
  assert.deepEqual(visible(b, 10), postings);
  assert(!read(a, 30) && read(b, 30) && read(admin, 30));
  assert.equal(initial.userId, 'a');
});

test('inactive, mismatched parent, missing evidence and conflicting owners deny', () => {
  assert(!read({ ...b, status: 'Inactive' }));
  assert(!canReadHistory(admin, 'x', 'y', facts, 10));
  assert(!canReadHistory(b, 'y', 'y', facts, 10));
  assert(!canReadHistory(admin, 'x', 'x', null, 10));
  for (const classification of ['ambiguous', 'missing', 'conflict', 'historical', 'inactive', 'unassigned'] as const) {
    const unresolved = { ...facts, classification };
    assert(read(admin, 10, unresolved));
    assert(!read(manager, 10, unresolved));
    assert(!read(b, 10, unresolved));
    assert(!read({ ...admin, status: 'Inactive' }, 10, unresolved));
  }
  for (const history of [[next, next], [{ ...next, approval: null }],
    [{ ...next, approval: { ...approval, approvedRole: 'Manager' } }]])
    assert(!read(b, 10, { ...facts, history }));
});

test('explicit shared service cannot revive outgoing rights or survive a revision', () => {
  const share = { accountId: 'x', revision: 'second', userId: 'c', from: 10, until: 20, approval };
  const c = actor('c');
  assert(!read(c));
  assert(read(c, 10, { ...facts, shared: [share] }));
  for (const change of [{ approval: null }, { revision: 'first' }, { accountId: 'y' }, { until: 10 }])
    assert(!read(c, 10, { ...facts, shared: [{ ...share, ...change }] }));
  assert(!read(a, 10, { ...facts, shared: [{ ...share, userId: 'a' }] }));
});

beforeEach(reset);
test('session probe reveals no records and checks status, role and forced change each time', async () => {
  const probe = () => invoke('crm', 'GET', undefined, '?scope=session');
  state.user.role = 'Super Admin';
  assert.deepEqual(await (await probe()).json(), { viewerId: 'public', viewerRole: 'Super Admin' });
  state.user.role = 'Manager';
  assert.equal((await probe()).status, 403);
  state.user.role = 'Super Admin';
  state.user.mustChangePassword = true;
  assert.equal((await (await probe()).json()).mustChangePassword, true);
  state.user.status = 'Inactive';
  assert.equal((await probe()).status, 401);
  assert.deepEqual(state.reads, []);
});

test('paise conservation for FIFO with a carried advance above the safe integer limit', () => {
  const face = paise('90071992547409.93');
  const payment = [{ id: 'p', face }];
  const linked = { dispatchId: 'd', paymentId: 'p', amount: face - BigInt(1) };
  const first = [{ id: 'd', face: linked.amount }];
  const before = reconcile(first, payment, [linked]);
  assert.deepEqual(before.issues, []);
  assert.equal(before.totals.advance, BigInt(1));
  assert.equal(before.totals.netBalance, -BigInt(1));
  const { totals, issues } = reconcile([...first, { id: 'future', face: BigInt(7) }], payment,
    [linked, { dispatchId: 'future', paymentId: 'p', amount: BigInt(1) }]);
  assert.deepEqual(issues, []);
  assert.equal(totals.advance, BigInt(0));
  assert.equal(totals.outstanding, BigInt(6));
  assert.equal(totals.netBalance, totals.totalDispatched - totals.totalReceived);
  assert(reconcile(first, payment, [{ ...linked, amount: face }]).issues.includes('DISPATCH_OVERDRAWN'));
});
const mode = require.resolve('../../lib/workspace/mode');
require.cache[mode] = { id: mode, filename: mode, loaded: true,
  exports: { dashboardEnabled: () => true } } as NodeModule;

for (const role of ['Manager', 'Salesperson']) {
  test(role + ' cannot read or post unresolved ledger accounts even by direct URL', async () => {
    state.user.role = role;
    assert(!permitted(state.user, 'ledger'));
    assert.equal((await invoke('wholesalers', 'GET', undefined, '?account=x')).status, 403);
    assert.equal((await invoke('wholesalers', 'POST', { action: 'createAccount' })).status, 403);
    for (const section of ['overview', 'dispatches', 'payments', 'allocations']) {
      const response = await require('../../app/api/workspace/wholesalers/[account]/route').GET(
        new Request('https://fixture.invalid/?section=' + section), { params: Promise.resolve({ account: 'x' }) });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    }
    assert.deepEqual(state.reads, []);
    assert.deepEqual(state.writes, []);
  });
}

test('no manager or salesperson fallback on legacy writes, scoped refresh or private search', async () => {
  for (const role of ['Manager', 'Salesperson']) {
    state.user.role = role;
    for (const method of ['POST', 'PATCH', 'DELETE'])
      assert.equal((await invoke('records', method, {})).status, 403);
    for (const query of ['', '?scope=transaction', '?scope=team'])
      assert.equal((await invoke('crm', 'GET', undefined, query)).status, 403);
    for (const tab of ['dashboard', 'customers', 'orders', 'vip', 'pipeline', 'followups', 'team', 'options', 'wholesalers']) {
      const response = await require('../../app/api/workspace/' + tab + '/route').GET(
        new Request('https://fixture.invalid/', { headers: { 'X-Record-Search': 'synthetic' } }));
      assert.equal(response.status, 403, tab);
    }
  }
  assert.deepEqual(state.reads, []);
  assert.deepEqual(state.writes, []);
});

test('Super Admin gets company dispatch totals and review access without posting rights', async () => {
  state.user.role = 'Super Admin';
  db.wholesalerDispatch = { aggregate: () => ({ _count: 1, _sum: { totalAmount: '10.25' } }) };
  const result = await invoke('crm');
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('Cache-Control'), 'private, no-store');
  const crm = await result.json();
  assert.equal(crm.ledgerReview, true);
  assert.equal(crm.summary.dispatched, 10.25);
  const h = syntheticLedger();
  h.seed.accounts[1].salesperson = ' ';
  h.seed.dispatches.push({ id: 'd', wholesalerId: 'a', createdAt: new Date(), totalAmount: '10.25' });
  h.seed.payments.push({ id: 'p', wholesalerId: 'a', createdAt: new Date(), amount: '7.15' });
  h.seed.links.push({ paymentId: 'p', dispatchId: 'd', amount: '7.15' });
  const before = h.snapshot();
  const response = await invoke('wholesalers');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const { wholesalers, readOnly } = await response.json();
  assert(readOnly);
  assert.equal(wholesalers.length, 2);
  assert.equal(wholesalers[0].ownershipStatus, 'unverified');
  assert.equal(wholesalers[1].ownershipStatus, 'unassigned');
  assert.deepEqual(wholesalers[0].summary, { totalDispatched: 10.25, totalReceived: 7.15, outstanding: 3.1, advance: 0 });
  const html = render('wholesalers', { ...crm, wholesalers });
  assert.match(html, /Fixture A/);
  assert.match(html, /Ownership unverified/);
  assert.doesNotMatch(html, /Ledger unavailable|Receive Payment|Add Wholesaler/);
  for (const action of ['createAccount', 'createDispatch', 'receivePayment', 'deletePayment'])
    assert.equal((await invoke('wholesalers', 'POST', { action })).status, 403);
  assert.deepEqual(h.snapshot(), before);
  assert.deepEqual(h.log, []);
});

test('ledger expiry, forced change and revocation never disclose account rows', async () => {
  state.user.role = 'Super Admin';
  state.signedIn = false;
  assert.equal((await invoke('wholesalers')).status, 401);
  state.signedIn = true;
  state.user.mustChangePassword = true;
  assert.equal((await invoke('wholesalers')).status, 403);
  state.user.mustChangePassword = false;
  db.wholesaler = { findMany: () => {
    state.user.role = 'Salesperson';
    return [{ name: 'protected', dispatches: [], payments: [] }];
  } };
  const result = await invoke('wholesalers');
  assert.equal(result.status, 403);
  assert.doesNotMatch(await result.text(), /protected/);
});

test('private API discards data if authority changes while a request is pending', async () => {
  state.user.role = 'Super Admin';
  const { privateRead } = require('../../lib/workspace/access');
  const response = await privateRead(async () => {
    state.user.role = 'Manager';
    return { rows: ['secret'] };
  });
  assert.equal(response.status, 403);
  assert.doesNotMatch(await response.text(), /secret/);
});

test('admin logs suppress unresolved ledger detail and Manager cannot enumerate employees', async () => {
  state.user.role = 'Manager';
  assert.equal((await invoke('admin/users')).status, 403);
  state.user.role = 'Super Admin';
  db.activityLog = { count: () => 1, findMany: () => [{ eventType: 'WHOLESALER_CREATED', details: 'sensitive-id' }] };
  const response = await invoke('admin/activity-logs');
  assert.equal(response.status, 200);
  assert.doesNotMatch(await response.text(), /sensitive-id/);
});

test('permission revoked during read discards response and session errors evict cached data', async () => {
  state.user.role = 'Super Admin';
  db.lead = { findMany: () => { state.user.status = 'Inactive'; return [{ customerName: 'restricted' }]; } };
  const result = await invoke('crm', 'GET', undefined, '?scope=lead');
  assert.equal(result.status, 401);
  assert.doesNotMatch(await result.text(), /restricted/);
  assert.equal(readFailure({ loading: true, failed: false, data: {} as never }, new SessionChanged()).data, undefined);
});

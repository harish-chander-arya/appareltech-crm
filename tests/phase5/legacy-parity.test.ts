import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { call, db, invoke, ledgerDouble, render, reset, state } from './isolation';
import { customers, hire, login, orderRows, orders, stages, tasks } from './fixtures';
import { allocateFIFO } from '../../lib/ledger';

beforeEach(reset);

test('all ten stages are accepted, returned in order and grouped with estimates', async () => {
  const leads: object[] = [];
  db.lead = { create: ({ data }: { data: object }) => { leads.push(data); return data; }, findMany: () => leads };
  db.followUp = { ...db.followUp, findUnique: () => null };
  for (const [i, stage] of stages.entries()) {
    await call('records', 'POST', { type: 'lead', data: { stage, customerName: 'Test', estValue: i + 1 } });
  }
  await call('records', 'POST', { type: 'lead', data: { stage: 'Unknown' } }, 400);
  const result = await call('crm');
  assert.equal(result.summary.leads, 10);
  assert.equal(result.summary.activeLeads, 8);
  assert.deepEqual(result.stageCounts, stages.map((stage, i) => ({ stage, count: 1, value: i + 1 })));
  assert.equal((render('pipeline', result).match(/class="kanban /g) || []).length, 10);
});

test('pending creates one linked task, edits synchronize, exit cancels and re-entry preserves cancellation', async () => {
  type Row = Record<string, any>;
  let lead: Row = {}, task: Row = {}, creates = 0;
  db.lead = {
    create: ({ data }: Row) => (lead = data),
    findUnique: () => lead,
    update: ({ data }: Row) => Object.assign(lead, data),
  };
  db.followUp = {
    findUnique: ({ where }: Row) => {
      assert.equal(where.sourceLeadId, lead.leadId);
      return creates ? task : null;
    },
    create: ({ data }: Row) => { creates++; task = data; },
    update: ({ data, where }: Row) => {
      assert.equal(where.sourceLeadId, lead.leadId);
      Object.assign(task, data);
    },
  };
  const data = { stage: 'Follow-up Pending', customerName: 'First', nextFollowUp: '2026-01-02' };
  await call('records', 'POST', { type: 'lead', data });
  assert.equal(task.status, 'Upcoming');
  assert.equal(task.followUpId, 'FU-' + lead.leadId);
  assert.equal(task.sourceLeadId, lead.leadId);
  assert.equal(task.salesperson, 'Example');
  assert.equal(task.nextAction, 'Follow up with lead');
  const id = lead.leadId;
  await call('records', 'POST', { type: 'lead', id, data: { ...data, customerName: 'Edited', nextFollowUp: '2026-02-01' } });
  assert.equal(task.customerName, 'Edited');
  assert.equal(task.nextDate.toISOString(), '2026-02-01T00:00:00.000Z');
  const change = (stage: string) => call('records', 'PATCH', { type: 'lead', id, data: { stage } });
  await change('Contacted');
  assert.equal(task.status, 'Cancelled');
  await change('Follow-up Pending');
  assert.equal(task.status, 'Cancelled');
  task.status = 'Completed';
  await change('Lost');
  assert.equal(task.status, 'Completed');
  assert.equal(creates, 1);
});

test('India midnight moves UTC date-only tasks across buckets, excluding terminal and undated tasks', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2025-12-31T18:29:59Z') });
  db.followUp = { findMany: () => tasks };
  const due = async () => {
    const { summary } = await call('crm');
    return [summary.overdue, summary.today];
  };
  assert.deepEqual(await due(), [1, 1]);
  t.mock.timers.tick(1000);
  assert.deepEqual(await due(), [2, 1]);
});

test('dashboard aggregates all orders separately from dispatches and clamps only per-order pending', async () => {
  db.transaction = { findMany: () => orders };
  db.wholesalerDispatch = { aggregate: () => ({ _count: 2, _sum: { totalAmount: '555.55' } }) };
  const { summary: s } = await call('crm');
  assert.deepEqual([s.orders, s.revenue, s.paid, s.pending, s.dispatchCount, s.dispatched],
    [3, 240.75, 130.25, 110.5, 2, 555.55]);
  db.transaction = { findMany: () => [orders[0]], create: ({ data }: { data: object }) => data };
  assert.equal((await call('crm')).summary.pending, -10);
  let saved = -1;
  db.transaction.create = ({ data }: { data: { pendingAmount: number } }) => {
    saved = data.pendingAmount;
    return { transactionId: 'O' };
  };
  await call('records', 'POST', { type: 'transaction', data: orders[0] });
  assert.equal(saved, 0);
});

test('recent orders search the serialized row before taking six in route order', async () => {
  db.transaction = { findMany: ({ orderBy }: { orderBy: object[] }) => {
    assert.deepEqual(orderBy, [{ date: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }]);
    return orderRows(16);
  } };
  const data = await call('crm');
  const ids = (query: string) => render('dashboard', data, query).match(/REF-\d+/g);
  assert.deepEqual(ids(''), ['REF-0', 'REF-1', 'REF-2', 'REF-3', 'REF-4', 'REF-5']);
  assert.deepEqual(ids('nEeDle'), ['REF-1', 'REF-3', 'REF-5', 'REF-7', 'REF-9', 'REF-11']);
  assert.equal(ids('absent'), null);
});

test('repeat > 1 and LTV >= 50000 are independent of table search', async () => {
  db.customer = { findMany: () => customers };
  const data = await call('crm');
  const html = render('vip', data, 'frequent');
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Repeat customers 2 High lifetime value 2 Customer base 4/);
  const rows = render('vip', data).split('<tbody>')[1];
  assert.match(rows, />repeat</);
  assert.match(rows, />frequent</);
  assert.doesNotMatch(rows, />(single|none)</);
  assert.doesNotMatch(html, />repeat</);
});

test('team shows active targets, exact name totals across dates and zero-sale rows', async () => {
  state.user.role = 'Manager';
  db.salespersonSetting = { findMany: ({ where }: { where: object }) => {
    assert.deepEqual(where, { active: true });
    return [{ name: 'Example', target: '5000' }, { name: 'Idle', target: '2500' }];
  } };
  db.transaction = { findMany: () => orders };
  const body = render('team', await call('crm')).split('<tbody>')[1];
  const cells = Array.from(body.matchAll(/<td>([^<]+)<\/td>/g), m => m[1]);
  assert.deepEqual(cells, ['Example', '5000', '2', '₹200', 'Idle', '2500', '0', '₹0']);
});

test('FIFO splits a receipt and carries advance into later dispatches in paise', () => {
  const row = (id: string, paise: number) => ({ id, paise });
  const payments = [row('A', 1), row('B', 5)];
  assert.deepEqual(allocateFIFO([], payments), []);
  assert.deepEqual(allocateFIFO([row('X', 3), row('Y', 2)], payments), [
    { dispatchId: 'X', paymentId: 'A', paise: 1 },
    { dispatchId: 'X', paymentId: 'B', paise: 2 },
    { dispatchId: 'Y', paymentId: 'B', paise: 2 },
  ]);
});

test('ledger history, backdating, advances, edits and deletes rebuild allocations', async () => {
  const h = ledgerDouble();
  const post = (body: object, status = 200) => call('wholesalers', 'POST', { wholesalerId: 'W', ...body }, status);
  const history = async () => (await call('wholesalers', 'GET', undefined, 200, '?account=W')).wholesalers[0];
  const dispatch = (dispatchDate: string, totalAmount: number) =>
    post({ action: 'createDispatch', dispatchDate, totalAmount, description: 'Test' });
  const receipt = { action: 'receivePayment', paymentDate: '2026-01-01', amount: 35.25 };
  await post(receipt);
  assert.equal((await history()).summary.advance, 35.25);
  await dispatch('2026-01-03', 20);
  await dispatch('2026-01-02', 10);
  assert.deepEqual(h.allocations(), [['1', '3', 10], ['1', '2', 20]]);
  assert.equal((await history()).payments[0].advanceAmount, 5.25);
  await dispatch('2026-01-04', 8);
  assert.deepEqual(h.allocations(), [['1', '3', 10], ['1', '2', 20], ['1', '4', 5.25]]);
  assert.deepEqual((await history()).summary, { totalDispatched: 38, totalReceived: 35.25, outstanding: 2.75, advance: 0 });
  await post({ action: 'deleteAccount', id: 'account' }, 409);
  await post({ ...receipt, action: 'editPayment', id: '1', amount: 12 });
  assert.deepEqual(h.allocations(), [['1', '3', 10], ['1', '2', 2]]);
  await post({ action: 'editDispatch', id: '3', dispatchDate: '2026-01-02', description: 'Changed', totalAmount: 5 });
  assert.deepEqual(h.allocations(), [['1', '3', 5], ['1', '2', 7]]);
  await post({ action: 'deleteDispatch', id: '3' });
  assert.equal((await history()).dispatches.length, 2);
  assert.deepEqual(h.allocations(), [['1', '2', 12]]);
  await post({ action: 'deletePayment', id: '1' });
  const final = await history();
  assert.equal(final.payments.length, 0);
  assert.equal(final.summary.outstanding, 28);
  assert.deepEqual(h.allocations(), []);
  assert.equal(h.clears(), 8);
  assert.equal(h.events.length, 8);
  assert(h.isolation.every(level => level === 'Serializable'));
  h.account.salesperson = 'Different';
  await post(receipt, 403);
  assert.equal(h.clears(), 8);
});

test('login, device admission, approval, forced change and logout', async () => {
  state.signedIn = false;
  await call('crm', 'GET', undefined, 401);
  await call('auth/login', 'POST', { ...login, password: 'incorrect' }, 401);
  let status = '';
  db.device = {
    findMany: () => status ? [{ status }] : [],
    create: ({ data }: { data: { status: string } }) => { status = data.status; },
  };
  assert.equal((await call('auth/login', 'POST', login, 403)).pendingDevice, true);
  assert.equal(status, 'Pending');
  for (status of ['Pending', 'Revoked', 'Rejected']) await call('auth/login', 'POST', login, 403);
  status = 'Approved';
  state.user.mustChangePassword = true;
  const response = await invoke('auth/login', 'POST', login);
  assert.equal(response.status, 200);
  assert.equal(status, 'Approved');
  assert.match(response.headers.get('set-cookie') || '', /HttpOnly/i);
  assert.equal((await response.json()).mustChangePassword, true);
  state.signedIn = true;
  assert.equal((await call('crm', 'GET', undefined, 403)).mustChangePassword, true);
  await call('auth/change-password', 'POST', { password: 'synthetic-new' });
  assert(state.changed);
  state.user.mustChangePassword = false;
  await call('auth/logout', 'POST');
  await call('crm', 'GET', undefined, 401);
  status = '';
  state.user.role = 'Super Admin';
  await call('auth/login', 'POST', login, 403);
  assert.equal(status, 'Pending');
});

for (const role of ['Salesperson', 'Manager', 'Super Admin']) {
  test(role + ' CRM predicates, navigation and admin permissions', async () => {
    state.user.role = role;
    const sp = role === 'Salesperson', admin = role === 'Super Admin';
    const data = await call('crm');
    const predicate = sp ? { salesperson: { equals: 'Example', mode: 'insensitive' } } : {};
    assert.deepEqual(state.reads.slice(0, 4), [predicate, predicate, predicate, predicate]);
    const html = render('dashboard', data);
    assert.equal(html.includes('Sales Team'), !sp);
    assert.equal(html.includes('Security &amp; Admin'), admin);
    assert.equal(html.includes('Add Salesperson'), role === 'Manager');
    await call('admin/users', 'GET', undefined, admin ? 200 : 403);
    await call('admin/activity-logs', 'GET', undefined, admin ? 200 : 403);
    await call('admin/users', 'POST', hire, sp ? 403 : 200);
    if (!admin) await call('admin/users', 'POST', { ...hire, role: 'Manager' }, 403);
    let batch = false;
    db.device = {
      findMany: () => [{status:'Approved'}],
      findUnique: () => ({ userId: 'owner', fingerprintHash: 'registered' }),
      updateMany: ({ where }: { where: object }) => {
        assert.deepEqual(where, { deviceId: 'D', userId: 'owner', fingerprintHash: 'registered', status: 'Pending' });
        batch = true;
        return {count: 1};
      },
    };
    await call('admin/users', 'PATCH', { deviceId: 'D', status: 'Approved' }, admin ? 200 : 403);
    assert.equal(batch, admin);
    await call('records', 'POST', { type: 'transaction', id: 'other', data: {} }, sp ? 403 : 200);
  });
}

test('synthetic CRM GET reference measurements (no timing pass threshold)', async t => {
  state.user.role = 'Manager';
  for (const size of [10, 10000]) {
    const rows = orderRows(size);
    db.transaction = { findMany: () => rows };
    const ms: number[] = [];
    let bytes = 0;
    for (let i = 0; i < 33; i++) {
      const start = performance.now();
      const response = await invoke('crm');
      const body = await response.text();
      const elapsed = performance.now() - start;
      assert.equal(response.status, 200);
      assert.equal(JSON.parse(body).summary.orders, size);
      bytes = Buffer.byteLength(body);
      if (i >= 3) ms.push(elapsed);
    }
    ms.sort((a, b) => a - b);
    t.diagnostic(JSON.stringify({ size, bytes, p50ms: ms[14].toFixed(2), p95ms: ms[28].toFixed(2) }));
  }
});

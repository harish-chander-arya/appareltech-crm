import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { call, db, render, reset, state } from './isolation';
import { customers, orders } from './fixtures';

beforeEach(reset);
const people = Array.from({ length: 52 }, (_, i) => ({
  id: 'c' + i, customerId: 'C-' + i, name: 'Buyer' + String(i).padStart(2, '0'),
  mobile: null, type: 'Retail', lastPurchase: null, totalOrders: 1, ltv: '17.50',
  salesperson: 'Example', lastProduct: i === 51 ? 'hidden-match' : '',
}));
const sales = people.map((person, i) => ({
  id: 'o' + i, transactionId: 'TX-' + i, customerName: person.name,
  customerId: i === 51 ? null : person.customerId, orderValue: '17.50', amountPaid: '5',
  date: i >= 50 ? null : new Date('2024-08-01'), createdAt: new Date('2025-01-01'),
  paymentStatus: 'Partial', salesperson: 'Example', remarks: person.lastProduct,
}));
const staff = [{ name: 'Example', target: '5000' }, { name: 'Idle', target: '2500' }];

test('legacy Customer 360 pages both tables, matches hidden fields and keeps unlinked orders', async () => {
  db.customer = { findMany: () => people };
  db.transaction = { findMany: () => sales };
  const data = await call('crm');
  const full = render('customers', data);
  assert.equal(full.match(/1 - 50 of 52/g)?.length, 2);
  assert.doesNotMatch(full, />C-51<|>TX-51</);
  const filtered = render('customers', data, 'HIDDEN-match');
  assert.match(filtered, />C-51</);
  assert.match(filtered, />TX-51</);
  assert.match(filtered, />17.50</);
  assert.match(filtered, />₹18</);
});

test('legacy classification trusts stored totals even when orders disagree, team ignores text search', async () => {
  state.user.role = 'Manager';
  db.customer = { findMany: () => customers };
  db.transaction = { findMany: () => orders };
  db.salespersonSetting = { findMany: () => staff };
  const data = await call('crm');
  assert.match(render('vip', data, 'absent').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '),
    /Repeat customers 2 High lifetime value 2 Customer base 4/);
  const team = render('team', data, 'absent');
  assert.match(team, />Example<.*>5000<.*>2<.*>₹200</);
  assert.match(team, />Idle<.*>2500<.*>0<.*>₹0</);
});

test('legacy order edit retains customer linkage and clamps overpayment without updating profiles', async () => {
  let saved: any;
  db.transaction = { findUnique: () => sales[0], update: (args: any) => { saved = args; return sales[0]; } };
  await call('records', 'POST', { type: 'transaction', id: 'TX-0', data: { ...sales[0], amountPaid: '20' } });
  assert.equal(saved.data.customerId, 'C-0');
  assert.equal(saved.data.pendingAmount, 0);
  assert.deepEqual(saved.where.salesperson, { equals: 'Example', mode: 'insensitive' });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { salesPages, orderDetail, type SalesList } from '../../lib/workspace/contracts';
import { dashboardEnabled } from '../../lib/workspace/mode';
import { fetchSalesPage, SalesRows } from '../../app/components/workspace/PagedTable';
import { Navigation } from '../../app/components/workspace/Navigation';
import RecordDialog, { editValues } from '../../app/components/workspace/RecordDialog';
import { command, runOnce, SessionChanged } from '../../app/components/workspace/commands';

const original = dashboardEnabled;
let enabled = true;
const mode = require.resolve('../../lib/workspace/mode');
const tabs = ['customers', 'vip', 'team'];
require.cache[mode]!.exports = { dashboardEnabled: (tab: string) => enabled && tabs.includes(tab) };
const endpoints = ['customers', 'orders', 'vip', 'team'] as const;
function request(section: SalesList, params: Record<string, string> = {}, search = ''): Promise<Response> {
  const handler = require('../../app/api/workspace/' + section + '/route').GET;
  return handler(new Request('https://fixture.invalid/' + section + '?' + new URLSearchParams(params),
    { headers: { 'X-Record-Search': encodeURIComponent(search) } }));
}
async function get(section: SalesList, params = {}, search = '') {
  const response = await request(section, params, search);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control')!, /private, no-store/);
  const result = await response.json();
  salesPages[section].parse(result);
  return result;
}

type Args = Record<string, any>;
const profiles = customers.map((c, i) => ({ ...people[i], ...c, status: 'Stored' }));
function fixture(vip = false) {
  const reads: string[] = [];
  const scope = state.user.role === 'Salesperson' ? { equals: 'Example', mode: 'insensitive' } : undefined;
  function scoped(where: Args) { assert.deepEqual(where.salesperson, scope); }
  function slice(rows: { id: string }[], args: Args) {
    const start = args.cursor ? rows.findIndex(r => r.id === args.cursor.id) + args.skip : 0;
    assert(args.take <= 200);
    return rows.slice(start, start + args.take);
  }
  const filtered = (where: Args) => {
    scoped(where);
    return (vip ? profiles : people).filter(c =>
      (!where.totalOrders || c.totalOrders > where.totalOrders.gt) && (!where.ltv || Number(c.ltv) >= where.ltv.gte));
  };
  db.followUp = { count: ({ where }: Args) => { scoped(where); reads.push('due'); return 3; } };
  db.customer = {
    count: ({ where }: Args) => filtered(where).length,
    findMany: (args: Args) => {
      reads.push('customers');
      assert.deepEqual(args.orderBy, [{ name: 'asc' }, { id: 'asc' }]);
      return slice(filtered(args.where), args);
    },
  };
  db.transaction = {
    count: ({ where }: Args) => { scoped(where); return sales.length; },
    findMany: (args: Args) => {
      if (args.where.salesperson?.in) {
        reads.push('group');
        assert.deepEqual(args.where, { salesperson: { in: ['Example', 'Idle'] } });
        assert.deepEqual(args.select, { id: true, salesperson: true, orderValue: true });
        assert.equal(args.take, 500);
        return orders.filter(o => args.where.salesperson.in.includes(o.salesperson));
      }
      reads.push('orders');
      scoped(args.where);
      assert.deepEqual(args.orderBy, [{ date: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' }]);
      return slice(sales, args);
    },
    findFirst: ({ where, select }: Args) => {
      scoped(where);
      assert.equal(select.customerId, true);
      if (where.transactionId !== 'TX-0') return null;
      return { ...sales[0], mobile: null, product: 'Synthetic', category: null, qty: '1', orderStatus: 'Pending' };
    },
  };
  db.salespersonSetting = {
    count: () => staff.length,
    findMany: ({ where }: Args) => {
      reads.push('staff');
      assert.deepEqual(where, { active: true });
      return staff.map((s, i) => ({ ...s, id: String(i) }));
    },
  };
  return reads;
}

test('all sales reads fail closed before accessing business records', async () => {
  for (const section of endpoints) {
    reset();
    assert.equal(original(section), false);
    enabled = false;
    assert.equal((await request(section)).status, 404);
    enabled = true;
    state.signedIn = false;
    assert.equal((await request(section)).status, 401);
    state.signedIn = true;
    state.user.mustChangePassword = true;
    assert.equal((await request(section)).status, 403);
    state.user.mustChangePassword = false;
    state.user.role = 'Invalid';
    assert.equal((await request(section)).status, 403);
    assert.equal(state.reads.length, 0);
  }
});

for (const role of ['Super Admin', 'Manager', 'Salesperson'] as const) {
  test(role + ' separate profile and order scopes, continuation, search and detail', async () => {
    state.user.role = role;
    const reads = fixture();
    const first = await get('customers');
    assert.deepEqual(reads, ['customers', 'due']);
    assert.equal(first.total, 52);
    assert.equal(first.rows.length, 50);
    assert.equal(first.rows[0].ltv, '17.50');
    assert.equal(first.rows[0].totalOrders, 1);
    assert.equal((await get('customers', { after: first.next })).rows.length, 2);
    const history = await get('orders');
    assert.equal(history.rows.length, 50);
    assert.equal((await get('orders', { after: history.next })).rows[1].transactionId, 'TX-51');
    assert.equal((await request('orders', { after: first.next })).status, 400);
    assert.equal((await request('customers', { after: first.next }, 'changed')).status, 400);
    for (const section of ['customers', 'orders'] as const) {
      const filtered = await get(section, {}, 'HIDDEN-MATCH');
      assert.equal(filtered.total, 1);
      assert.equal(filtered.rows[0][section === 'orders' ? 'transactionId' : 'customerId'], section === 'orders' ? 'TX-51' : 'C-51');
      assert.doesNotMatch(JSON.stringify(filtered), /hidden-match/);
    }
    const detail = orderDetail.parse((await (await request('orders', { detail: 'TX-0' })).json()).detail);
    const values = editValues(false, detail, true);
    assert.equal(values.customerId, 'C-0');
    assert.equal(values.date, '2024-08-01');
    assert.equal(values.orderValue, '17.50');
    assert.equal((await (await request('orders', { detail: 'unavailable' })).json()).detail, null);
    assert.equal((await request('orders', { detail: 'TX-0', after: history.next })).status, 400);
    state.user.fullName = 'Other';
    assert.equal((await request('orders', { after: history.next })).status, 400);
  });

  test(role + ' independent VIP metrics, exact-name targets and desktop/mobile links', async () => {
    state.user.role = role;
    const reads = fixture(true);
    const vip = await get('vip');
    assert.deepEqual(vip.metrics, { repeat: 2, high: 2, base: 4 });
    assert.deepEqual(vip.rows.map((r: Args) => r.customerId), ['repeat', 'frequent']);
    assert.equal(vip.rows[0].status, 'Stored');
    const filtered = await get('vip', {}, 'frequent');
    assert.deepEqual(filtered.metrics, vip.metrics);
    assert.equal(filtered.total, 1);
    assert.deepEqual(reads, ['customers', 'due', 'customers', 'due']);
    if (role === 'Salesperson') {
      assert.equal((await request('team')).status, 403);
      assert(!reads.includes('staff'));
    } else {
      const team = await get('team');
      assert.deepEqual(team.rows, [
        { ...staff[0], orders: 2, revenue: 200 }, { ...staff[1], orders: 0, revenue: 0 },
      ]);
      const html = renderToStaticMarkup(createElement(SalesRows, { page: team, section: 'team', title: 'Team',
        columns: ['name', 'target', 'orders', 'revenue'], disabled: false, edit() {} }));
      assert.match(html, />Example<.*>5000<.*>2<.*>₹200</);
    }
    const html = renderToStaticMarkup(createElement(Navigation, { user: vip.viewer, tab: 'vip', logout() {}, busy: false }));
    for (const id of ['customers', 'vip', 'wholesalers']) assert.equal(html.split('href="/' + id + '"').length, 3);
    assert.equal(html.includes('href="/team"'), role !== 'Salesperson');
    assert.equal(html.includes('Security &amp; Admin'), role === 'Super Admin');
    assert.equal(html.includes('Add Salesperson'), role === 'Manager');
  });
}

test('legacy destinations advertise only enabled pilots, deep links resolve the private shell and Team redirects salespeople', async () => {
  const page = require('../../app/[tab]/page').default;
  const root = require('../../app/page').default;
  const visit = (tab: string) => page({ params: Promise.resolve({ tab }) });
  assert.deepEqual((await root()).props.pilotTabs, tabs);
  assert.deepEqual((await visit('wholesalers')).props.pilotTabs, ['team', 'vip', 'customers']);
  for (const tab of tabs) {
    const view = await visit(tab);
    assert.equal(view.type.name, 'WorkspaceEntry');
    assert.equal(view.props.tab, tab);
  }
  const server = require('next/server');
  const connection = server.connection;
  server.connection = async () => {};
  try {
    const entry = require('../../app/components/workspace/WorkspaceEntry').default;
    await assert.rejects(entry({ tab: 'team' }), (err: any) => err.digest.includes('/dashboard'));
    state.user.role = 'Manager';
    const shell = await entry({ tab: 'team' });
    assert.equal(shell.props.tab, 'team');
    assert.deepEqual(shell.props.salesTabs, tabs);
  } finally { server.connection = connection; }
  enabled = false;
  try {
    assert.deepEqual((await root()).props.pilotTabs, []);
    for (const tab of tabs) assert.equal((await visit(tab)).type.name, 'CrmApp');
  } finally { enabled = true; }
});

test('team half-rupee rounding agrees with the legacy table and retains exact-name grouping', async () => {
  state.user.role = 'Manager';
  const history = ['0.03', '0.29', '0.18'].map((orderValue, i) => ({ ...sales[i], orderValue }));
  db.transaction = { findMany: () => history };
  db.salespersonSetting = { findMany: () => staff };
  const legacy = render('team', await call('crm'));
  fixture();
  db.transaction = { findMany: () => history };
  const team = await get('team');
  assert.equal(team.rows[0].revenue, 0.03 + 0.29 + 0.18);
  const html = renderToStaticMarkup(createElement(SalesRows, { page: team, section: 'team',
    title: 'Team', columns: ['name', 'target', 'orders', 'revenue'], disabled: false, edit() {} }));
  const cells = (s: string) => [...s.matchAll(/<td>([^<]*)<\/td>/g)].map(m => m[1]);
  assert.deepEqual(cells(html), cells(legacy));
});

test('stored repeat and LTV agree with linked orders at the exact threshold and ignore unlinked orders', async () => {
  const history = [25000, 25000, 99].map((orderValue, i) => ({ ...sales[i], customerId: i < 2 ? 'C-0' : null, orderValue }));
  const customer = { ...people[0], ltv: '50000', totalOrders: 2, status: 'Original' };
  fixture();
  db.customer = { findMany: () => [customer], count: () => 1 };
  db.transaction = { findMany: () => history, count: () => history.length };
  const vip = await get('vip');
  const profile = (await get('customers')).rows[0];
  const linked = history.filter(o => o.customerId === profile.customerId);
  assert.equal(linked.length, profile.totalOrders);
  assert.equal(linked.reduce((n, row) => n + row.orderValue, 0), Number(profile.ltv));
  assert.equal(vip.rows[0].ltv, profile.ltv);
  assert.deepEqual(vip.metrics, { high: 1, repeat: 1, base: 1 });
  assert.equal((await get('orders')).total, 3);
});

test('filtered continuation scans past a full batch without leaking hidden fields', async () => {
  fixture();
  const rows = Array.from({ length: 211 }, (_, i) => ({ ...people[0], id: 'row' + i,
    customerId: String(i), lastProduct: i % 2 === 0 ? 'filtered' : 'other' }));
  db.customer = { findMany: ({ cursor, take, skip }: Args) => {
    const start = cursor ? rows.findIndex(r => r.id === cursor.id) + skip : 0;
    return rows.slice(start, start + take);
  } };
  const one = await get('customers', {}, 'filtered');
  const two = await get('customers', { after: one.next }, 'filtered');
  const three = await get('customers', { after: two.next }, 'filtered');
  assert.deepEqual([one.total, two.total, three.total], [106, 106, 106]);
  assert.equal(three.rows.length, 6);
  assert.equal(three.next, null);
  assert.deepEqual([...one.rows, ...two.rows, ...three.rows].map(r => r.customerId),
    rows.filter(r => r.lastProduct === 'filtered').map(r => r.customerId));
});

test('orders-only retry, stale identity denial and duplicate transaction submit protection', async t => {
  fixture();
  const response = await get('orders');
  const user = response.viewer;
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    urls.push(url);
    if (url === '/api/records') {
      assert.equal(JSON.parse(String(init.body)).type, 'transaction');
      return Response.json({ success: true });
    }
    if (urls.length === 1) return Response.json({}, { status: 503 });
    return Response.json(urls.length === 2 ? response : { viewer: { ...user, role: 'Manager' } });
  });
  const retry = () => fetchSalesPage('orders', undefined, 'hidden-match', user, new AbortController().signal);
  await assert.rejects(retry(), /Read failed/);
  assert.equal((await retry()).rows.length, 50);
  await assert.rejects(retry(), SessionChanged);
  assert.deepEqual(urls, Array(3).fill('/api/workspace/orders'));
  const lock = { current: false };
  const submit = () => runOnce(lock, async () => { await command('records', { type: 'transaction', data: sales[0] }); });
  await Promise.all([submit(), submit(), submit()]);
  assert.equal(urls.filter(x => x === '/api/records').length, 1);
  const dialog = renderToStaticMarkup(createElement(RecordDialog, {
    user, order: true, close() {}, expire() {}, saved() {}, recheck() {},
  }));
  assert.match(dialog, /New Transaction/);
  assert.match(dialog, /Amount Paid/);
});

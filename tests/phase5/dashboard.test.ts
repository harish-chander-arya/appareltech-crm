import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { db, invoke, reset, state } from './isolation';
import { customers, orderRows, orders, stages, tasks } from './fixtures';
import { dashboard, recent } from '../../lib/workspace/contracts';
import Dashboard from '../../app/components/workspace/views/Dashboard';

// Replace the mode module in this test process only, before requiring the adapter.
const mode = require.resolve('../../lib/workspace/mode');
require.cache[mode] = { id: mode, filename: mode, loaded: true,
  exports: { dashboardEnabled: () => true } } as NodeModule;
const { GET }: typeof import('../../app/api/workspace/dashboard/route') =
  require('../../app/api/workspace/dashboard/route');

function request(search?: string) {
  return new Request('https://fixture.invalid/api/workspace/dashboard' +
    (search === undefined ? '' : '?section=orders'), {
    headers: search ? { 'X-Order-Search': encodeURIComponent(search) } : {},
  });
}

beforeEach(() => {
  reset();
  state.user.role = 'Manager';
  db.lead = { ...db.lead, groupBy: () => [] };
  db.followUp = { ...db.followUp, count: () => 0 };
  db.transaction = {
    findMany: () => [],
    aggregate: () => ({ _count: 0, _sum: { orderValue: null, amountPaid: null } }),
  };
});

test('legacy and pilot agree on stage order, due windows, role cards, dispatches and negative pending', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2025-12-31T18:30:00Z') });
  const leads = stages.map((stage, i) => ({ stage, estValue: i + 1 }));
  db.lead = {
    findMany: () => leads,
    groupBy: ({ by }: { by: string[] }) => {
      assert.deepEqual(by, ['stage']);
      return leads.map(({ stage, estValue }) => ({ stage, _count: { _all: 1 }, _sum: { estValue } })).reverse();
    },
  };
  db.customer = { findMany: () => customers, count: () => customers.length };
  db.followUp = {
    findMany: () => tasks,
    count: ({ where }: { where: { status: object; nextDate: { gte?: Date; lt: Date } } }) => {
      assert.deepEqual(where.status, { notIn: ['Completed', 'Cancelled'] });
      const { gte, lt } = where.nextDate;
      if (gte) assert.equal(gte.toISOString(), '2026-01-01T00:00:00.000Z');
      assert.equal(lt.toISOString(), gte ? '2026-01-02T00:00:00.000Z' : '2026-01-01T00:00:00.000Z');
      return gte ? 1 : 2;
    },
  };
  db.wholesalerDispatch = { aggregate: () => ({ _count: 2, _sum: { totalAmount: '555.55' } }) };
  const row = { ...orders[0], transactionId: 'A', customerName: 'Sample', product: null, paymentStatus: null };
  db.transaction = {
    findMany: () => [row],
    aggregate: () => ({ _count: 1, _sum: { orderValue: row.orderValue, amountPaid: row.amountPaid } }),
  };
  for (const role of ['Manager', 'Salesperson', 'Super Admin']) {
    state.user.role = role;
    const old = await (await invoke('crm')).json();
    const data = dashboard.parse(await (await GET(request())).json());
    assert.deepEqual(data.summary, old.summary);
    assert.deepEqual(data.stageCounts, old.stageCounts);
    assert.equal(data.summary.pending, -10);
    const html = renderToStaticMarkup(React.createElement(Dashboard, { data, loading: false }));
    assert.doesNotMatch(html, /Showing previous results/);
    const stale = renderToStaticMarkup(React.createElement(Dashboard, { data, loading: false, retryOrders() {} }));
    assert.match(stale, /Recent orders<\/h2><div role="alert".*Showing previous results.*Retry orders.*<table/);
    assert.equal(stale.replace(/<div role="alert".*?<\/div>/, ''), html);
    assert(html.includes(role === 'Salesperson' ? 'My Revenue' : 'Total Revenue'));
    assert(html.includes('href="/wholesalers"') && html.includes('href="/followups"'));
    assert.match(html, /555\.55/);
  }
});

test('search looks beyond the first batch and first six, without exposing remarks or querying totals', async () => {
  const rows = orderRows(120).map((row, i) => ({
    ...row, id: String(i), paymentStatus: null, remarks: i < 100 ? 'none' : row.remarks,
  }));
  const calls: string[] = [];
  db.transaction = { findMany: ({ take, cursor, skip, orderBy }: {
    take: number; cursor?: { id: string }; skip?: number; orderBy: object[];
  }) => {
    assert.equal(take, 100);
    assert.deepEqual(orderBy[0], { date: { sort: 'desc', nulls: 'last' } });
    calls.push(cursor?.id ?? 'initial');
    if (cursor) assert.equal(skip, 1);
    return cursor ? rows.slice(100) : rows.slice(0, 100);
  } };
  db.lead = { groupBy: assert.fail };
  const response = await GET(request('NEEDLE'));
  const raw = await response.json();
  assert.equal(raw.summary, undefined);
  assert.equal(raw.orders[0].remarks, undefined);
  assert.deepEqual(recent.parse(raw).orders.map(o => o.transactionId),
    [101, 103, 105, 107, 109, 111].map(n => 'REF-' + n));
  assert.deepEqual(calls, ['initial', '99']);
  assert.deepEqual((await (await GET(request('missing'))).json()).orders, []);
});

test('same synthetic manager fixture and timing boundary as Phase 5.0', async t => {
  for (const size of [10, 10000]) {
    const rows = orderRows(size);
    db.transaction = {
      findMany: ({ take }: { take?: number }) => take ? rows.slice(0, take).map(row => ({
        transactionId: row.transactionId, date: row.date, customerName: row.customerName,
        product: row.product, orderValue: row.orderValue, paymentStatus: null,
      })) : rows,
      // Include the in-memory sum cost in the pilot rather than timing a precomputed answer.
      aggregate: () => ({ _count: rows.length, _sum: {
        orderValue: rows.reduce((n, row) => n + Number(row.orderValue), 0),
        amountPaid: rows.reduce((n, row) => n + Number(row.amountPaid), 0),
      } }),
    };
    for (const variant of ['legacy', 'pilot']) {
      const ms: number[] = [];
      let bytes = 0;
      for (let i = 0; i < 33; i++) {
        const start = performance.now();
        const response = variant === 'legacy' ? await invoke('crm') : await GET(request());
        const body = await response.text();
        const elapsed = performance.now() - start;
        assert.equal(response.status, 200);
        const result = JSON.parse(body);
        assert.equal(result.summary.orders, size);
        assert.equal(result.summary.pending, size * 5.25);
        if (variant === 'pilot') assert.equal(dashboard.parse(result).orders.length, 6);
        bytes = Buffer.byteLength(body);
        if (i >= 3) ms.push(elapsed);
      }
      ms.sort((a, b) => a - b);
      t.diagnostic(JSON.stringify({ variant, size, bytes, p50ms: ms[14].toFixed(2), p95ms: ms[28].toFixed(2) }));
    }
  }
});

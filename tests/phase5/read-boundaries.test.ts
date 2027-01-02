import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { db, reset, state } from './isolation';
import { dashboard } from '../../lib/workspace/contracts';
import { privateJson, readFailure } from '../../app/components/workspace/useModuleRead';
import { command, SessionChanged } from '../../app/components/workspace/commands';

let enabled = false;
const mode = require.resolve('../../lib/workspace/mode');
require.cache[mode] = { id: mode, filename: mode, loaded: true,
  exports: { dashboardEnabled: () => enabled } } as NodeModule;
const view = require('../../app/api/workspace/dashboard/route').GET;
const options = require('../../app/api/workspace/options/route').GET;
const request = new Request('https://fixture.invalid/');
beforeEach(() => { reset(); enabled = true; });

test('both endpoints fail closed before business reads', async () => {
  for (const get of [view, options]) {
    reset();
    enabled = false;
    assert.equal((await get(request)).status, 404);
    enabled = true;
    state.signedIn = false;
    assert.equal((await get(request)).status, 401);
    state.signedIn = true;
    state.user.mustChangePassword = true;
    assert.equal((await get(request)).status, 403);
    state.user.mustChangePassword = false;
    state.user.role = 'Unrecognized';
    assert.equal((await get(request)).status, 403);
    assert.equal(state.reads.length, 0);
  }
});

for (const role of ['Super Admin', 'Manager', 'Salesperson']) {
  test(role + ' scoped aggregate and projection boundaries', async () => {
    state.user.role = role;
    const own = role === 'Salesperson';
    const where = own ? { salesperson: { equals: 'Example', mode: 'insensitive' } } : {};
    const calls: string[] = [];
    function capture(name: string, value: unknown) {
      return (args: { where: object }) => {
        calls.push(name);
        assert.deepEqual(args.where, where);
        return value;
      };
    }
    db.lead = { groupBy: capture('leads', []) };
    db.customer = { count: capture('customers', 0) };
    db.followUp = { count: ({ where: filter }: { where: Record<string, unknown> }) => {
      assert.deepEqual(filter.salesperson, own ? where.salesperson : undefined);
      calls.push('tasks');
      return 0;
    } };
    db.transaction = {
      aggregate: capture('orders', { _count: 0, _sum: { orderValue: null, amountPaid: null } }),
      findMany: (args: { where: object; select: object; take: number }) => {
        assert.equal(args.take, 6);
        assert.deepEqual(Object.keys(args.select).sort(), ['customerName', 'date', 'orderValue', 'paymentStatus', 'product', 'transactionId']);
        return capture('recent', [])(args);
      },
    };
    db.wholesalerDispatch = { aggregate: (args: { where: object }) => {
      assert.deepEqual(args.where, own ? { wholesaler: where } : {});
      calls.push('dispatch');
      return { _count: 0, _sum: { totalAmount: null } };
    } };
    const response = await view(request);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const json = await response.json();
    assert.deepEqual(Object.keys(json.viewer).sort(), ['fullName', 'role', 'userId']);
    assert.equal(dashboard.parse(json).summary.pending, 0);
    assert.deepEqual(calls.sort(), ['customers', 'dispatch', 'leads', 'orders', 'recent', 'tasks', 'tasks']);
    assert.equal(state.reads.length, 0);
    db.salespersonSetting = { findMany: (args: object) => {
      assert(!own);
      assert.deepEqual(args, { where: { active: true }, select: { name: true } });
      return [{ name: 'Example' }, { name: 'Other' }];
    } };
    assert.deepEqual((await (await options(request)).json()).names, own ? ['Example'] : ['Example', 'Other']);
  });
}

test('invalid input, read errors, stale session and failed mutations never leak or retry writes', async t => {
  assert.equal((await view(new Request('https://fixture.invalid/?scope=all'))).status, 400);
  db.transaction = { findMany: () => [], aggregate: () => { throw Error('private details'); } };
  db.lead = { groupBy: () => [] };
  const response = await view(request);
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { code: 'READ_FAILED' });
  const prior = { data: dashboard.parse({
    viewer: { userId: 'public', role: 'Manager', fullName: 'Example' }, orders: [],
    summary: { leads: 0, activeLeads: 0, customers: 0, today: 0, overdue: 0, revenue: 0, paid: 0, pending: 0, orders: 0, dispatchCount: 0, dispatched: 0 },
    stageCounts: Array.from({ length: 10 }, () => ({ stage: 'x', count: 0, value: 0 })),
  }), loading: true, failed: false };
  assert.equal(readFailure(prior, Error()).data, prior.data);
  const stale = readFailure(prior, Error(), true);
  assert.equal(stale.data, prior.data);
  assert.equal(stale.failed, false);
  assert.equal(stale.ordersFailed, true);
  assert.equal(readFailure(stale, new SessionChanged(), true).data, undefined);
  assert.equal(readFailure(prior, new SessionChanged()).data, undefined);
  const signal = new AbortController().signal;
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ viewer: { userId: 'other' } }));
  await assert.rejects(privateJson('dashboard', prior.data.viewer, signal), SessionChanged);
  mock.mock.mockImplementation(async () => Response.json({}, { status: 401 }));
  await assert.rejects(privateJson('dashboard', prior.data.viewer, signal), SessionChanged);
  mock.mock.mockImplementation(async () => { throw Error('unknown outcome'); });
  await assert.rejects(command('records', { type: 'lead' }), /unknown outcome/);
  assert.equal(mock.mock.callCount(), 3);
});

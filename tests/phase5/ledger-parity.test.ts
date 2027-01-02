import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { call, db, invoke, reset, state } from './isolation';
import { syntheticLedger } from './ledger-fixture';
import { allocateFIFO } from '../../lib/ledger';

const day = '2026-03-01';
const dispatch = (amount: unknown, date = day) => ({
  action: 'createDispatch', dispatchDate: date, totalAmount: amount, description: 'Synthetic shipment',
});
const payment = (amount: unknown, date = day) => ({
  action: 'receivePayment', paymentDate: date, amount, reference: 'synthetic-ref',
});
const post = (body: object, status = 200, account = 'A') =>
  call('wholesalers', 'POST', { wholesalerId: account, ...body }, status);
const get = async (account = 'A') =>
  (await call('wholesalers', 'GET', undefined, 200, '?account=' + account)).wholesalers[0];

function balances(summary: Record<string, number>, d: number, r: number, due: number, credit: number) {
  // Expected values and equality checks in integer paise, independent of route conversion.
  assert.deepEqual(summary, { totalDispatched: d / 100, totalReceived: r / 100,
    outstanding: due / 100, advance: credit / 100 });
  assert.equal(due - credit, d - r);
}

beforeEach(reset);

describe('legacy FIFO and balance characterization', () => {
  test('F1 seeded interval oracle checks capacities, order, conservation and exact pairs', () => {
    let seed = 541;
    function sample() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    }
    // Each entry occupies a cumulative interval. Its overlap with another interval
    // gives the expected link independently of the production two-pointer algorithm.
    function series(prefix: string) {
      let end = 0;
      return Array.from({ length: sample() % 13 }, (_, i) => {
        const start = end;
        const paise = sample() % 50000 + 1;
        end += paise;
        return { id: prefix + i, paise, start, end };
      });
    }
    for (let run = 0; run < 250; run++) {
      const ds = series('d'), ps = series('p');
      const links = allocateFIFO(ds, ps);
      const expected = ps.flatMap(p => ds.flatMap(d => {
        const paise = Math.min(p.end, d.end) - Math.max(p.start, d.start);
        return paise > 0 ? [{ dispatchId: d.id, paymentId: p.id, paise }] : [];
      }));
      assert.deepEqual(links, expected, 'synthetic history ' + run);
      const used = links.reduce((n, a) => n + a.paise, 0);
      assert.equal(used, Math.min(ds[ds.length - 1]?.end ?? 0, ps[ps.length - 1]?.end ?? 0));
      for (const d of ds) assert(links.filter(a => a.dispatchId === d.id).reduce((n, a) => n + a.paise, 0) <= d.paise);
      for (const p of ps) assert(links.filter(a => a.paymentId === p.id).reduce((n, a) => n + a.paise, 0) <= p.paise);
    }
  });

  test('F2 empty, split receipt and later partial settlement preserve raw and displayed amounts', async () => {
    const h = syntheticLedger();
    balances((await get()).summary, 0, 0, 0, 0);
    await post(dispatch('100.00'));
    await post(dispatch(50));
    await post(payment(120));
    const account = await get();
    balances(account.summary, 15000, 12000, 3000, 0);
    assert.deepEqual(account.dispatches.map((d: any) => [d.allocatedAmount, d.outstanding]), [[100, 0], [20, 30]]);
    assert.deepEqual([account.payments[0].allocatedAmount, account.payments[0].advanceAmount], [120, 0]);
    await post(payment(40));
    balances((await get()).summary, 15000, 16000, 0, 1000);
    assert.deepEqual(h.snapshot().links.map(l => l.amount), ['100', '20', '30']);
    assert.equal((await get()).payments[1].advanceAmount, 10);
  });

  test('F3 a single advance funds three future dispatches without another receipt', async () => {
    const h = syntheticLedger();
    await post(payment(170));
    balances((await get()).summary, 0, 17000, 0, 17000);
    for (const [amount, face, due, advance] of [[100, 10000, 0, 7000], [50, 15000, 0, 2000], [30, 18000, 1000, 0]]) {
      await post(dispatch(amount, '2099-05-12'));
      balances((await get()).summary, face, 17000, due, advance);
      assert.equal(h.snapshot().payments.length, 1);
    }
    assert.deepEqual(h.snapshot().links.map(l => l.amount), ['100', '50', '20']);
  });

  test('F4 equal dates and timestamps use internal IDs on both sides, independent of insertion', async () => {
    const h = syntheticLedger();
    const date = new Date(day);
    for (const id of ['2', '1']) {
      h.seed.dispatches.push({ id: 'd' + id, wholesalerId: 'a', createdAt: date, dispatchDate: date, totalAmount: '2' });
      h.seed.payments.push({ id: 'p' + id, wholesalerId: 'a', createdAt: date, paymentDate: date, amount: '1' });
    }
    await post(payment(1, '2026-03-02'));
    assert.deepEqual(h.snapshot().links.map(l => [l.paymentId, l.dispatchId]), [['p1', 'd1'], ['p2', 'd1'], ['row-1', 'd2']]);
  });

  test('F5 decimal strings survive paise conversion and allocations, including the entry maximum', async () => {
    const h = syntheticLedger();
    await post(dispatch('0.03'));
    await post(payment('0.01'));
    await post(payment('0.02'));
    balances((await get()).summary, 3, 3, 0, 0);
    await post(dispatch('1.15'));
    await post(payment('1.14'));
    balances((await get()).summary, 118, 117, 1, 0);
    assert.deepEqual(h.snapshot().links.map(l => l.amount), ['0.01', '0.02', '1.14']);
    await post(payment('999999999999'));
    balances((await get()).summary, 118, 99999999999900 + 117, 0, 99999999999899);
  });

  test('F6 invalid amounts and invalid calendar dates leave existing allocations unchanged', async () => {
    const h = syntheticLedger();
    await post(payment(1));
    await post(dispatch(1));
    const before = h.snapshot();
    for (const invalid of [0, -1, 0.001, '1.005', 'bad', 'Infinity', '1000000000000', null]) {
      await post(payment(invalid), 400);
      await post(dispatch(invalid), 400);
    }
    await post(dispatch(1, '2026-02-29'), 400);
    await post(payment(1, 'not-a-date'), 400);
    assert.deepEqual(h.snapshot(), before);
  });

  test('F7 characterization gap: aggregate paise can exceed safe integer range', async () => {
    const h = syntheticLedger();
    // 91 maximum receipts plus one paisa have an odd exact sum beyond 2^53.
    for (let i = 0; i <= 91; i++) h.seed.payments.push({
      id: 'p' + i, wholesalerId: 'a', createdAt: new Date(i), amount: i === 91 ? '0.01' : '999999999999',
    });
    const exact = BigInt(91) * BigInt('99999999999900') + BigInt(1);
    const value = (await get()).summary.totalReceived;
    assert.equal(Number.isSafeInteger(value * 100), false);
    assert.notEqual(BigInt(Math.round(value * 100)), exact);
  });

  test('F8 invalid historical links are clamped per dispatch and receipt but advance clamps at account level', async () => {
    const h = syntheticLedger();
    await post(dispatch(10));
    await post(payment(10));
    await post(payment(5));
    const bad = h.snapshot();
    // Inject a corrupt read projection only. No application mutation or repair.
    db.wholesaler.findMany = () => [{ ...bad.accounts[0],
      dispatches: [{ ...bad.dispatches[0], allocations: [{ amount: 12 }] }],
      payments: [{ ...bad.payments[0], allocations: [{ amount: 12 }] }, { ...bad.payments[1], allocations: [] }],
    }];
    const account = await get();
    assert.equal(account.dispatches[0].outstanding, 0);
    assert.equal(account.dispatches[0].allocatedAmount, 12);
    assert.deepEqual(account.payments.map((p: any) => p.advanceAmount), [0, 5]);
    assert.equal(account.summary.advance, 3);
  });
});

describe('legacy ownership, corrections and deletion', () => {
  test('A1 Salesperson reads use case-insensitive scope, missing and foreign parents disclose nothing', async () => {
    const h = syntheticLedger();
    h.seed.accounts[0].salesperson = 'EXAMPLE';
    assert.equal((await get()).wholesalerId, 'A');
    assert.deepEqual(h.calls[0].where, { wholesalerId: 'A', salesperson: { equals: 'Example', mode: 'insensitive' } });
    for (const key of ['B', 'missing']) {
      assert.equal(await get(key), undefined);
      for (const body of [payment(1), dispatch(1), { action: 'deleteAccount', id: 'b' }]) await post(body, 403, key);
    }
    assert.equal(h.log.includes('clear'), false);
    assert.equal(h.snapshot().events.length, 0);
  });

  test('A2 whitespace mismatch and duplicate names expose limits of current name ownership', async () => {
    const h = syntheticLedger();
    h.seed.accounts[0].salesperson = ' Example ';
    assert.equal(await get(), undefined);
    await post(payment(1));
    assert.equal(h.snapshot().payments.length, 1);
    state.user.fullName = 'Other';
    state.user.userId = 'another-synthetic-id';
    assert.equal((await get('B')).wholesalerId, 'B');
    state.user.userId = 'duplicate-name-id';
    assert.equal((await get('B')).wholesalerId, 'B');
  });

  test('A3 salesperson account create forces self and edit cannot transfer ownership', async () => {
    const h = syntheticLedger();
    await post({ action: 'createAccount', name: 'Synthetic', salesperson: 'Other' });
    assert.equal(h.snapshot().accounts[2].salesperson, 'Example');
    await post({ action: 'editAccount', name: 'Renamed', id: 'a', salesperson: 'Other' });
    assert.equal(h.snapshot().accounts[0].salesperson, 'Example');
    await post({ action: 'deleteAccount', id: 'b' }, 400);
    await post({ action: 'deleteAccount', id: 'a' });
    assert.equal(await get(), undefined);
    assert.equal(h.snapshot().accounts.length, 2);
  });

  for (const role of ['Super Admin', 'Manager']) {
    test('A4 ' + role + ' sees company totals without netting and validates changed assignment', async () => {
      const h = syntheticLedger();
      state.user.role = role;
      await post(dispatch(100));
      await post(payment(100), 200, 'B');
      const list = (await call('wholesalers')).wholesalers;
      assert.equal(list.length, 2);
      balances(list[0].summary, 10000, 0, 10000, 0);
      balances(list[1].summary, 0, 10000, 0, 10000);
      assert.deepEqual(h.snapshot().links, []);
      const edit = { action: 'editAccount', id: 'a', name: 'Synthetic' };
      await post({ ...edit, salesperson: 'Inactive' }, 400);
      await post({ ...edit, salesperson: 'Other' });
      assert.deepEqual(h.calls.filter(c => c.op === 'assignee').map(c => c.where), ['Inactive', 'Other'].map(fullName =>
        ({ fullName, role: 'Salesperson', status: 'Active' })));
      assert.equal(h.snapshot().accounts[0].salesperson, 'Other');
      state.user.role = 'Salesperson';
      assert.equal(await get(), undefined);
    });
  }

  test('A5 foreign child IDs cannot update or delete even for a company-wide actor', async () => {
    const h = syntheticLedger();
    state.user.role = 'Manager';
    for (const key of ['A', 'B']) {
      await post(dispatch(10), 200, key);
      await post(payment(5), 200, key);
    }
    const before = h.snapshot();
    assert.deepEqual(before.links.map(l => [l.dispatchId, l.paymentId]), [['row-1', 'row-2'], ['row-3', 'row-4']]);
    for (const body of [
      { ...dispatch(8), action: 'editDispatch', id: 'row-3' }, { action: 'deleteDispatch', id: 'row-3' },
      { ...payment(8), action: 'editPayment', id: 'row-4' }, { action: 'deletePayment', id: 'row-4' },
    ]) {
      await post(body, 409);
      assert.deepEqual(h.calls[h.calls.length - 1].where, { id: body.id, wholesalerId: 'a' });
      assert.deepEqual(h.snapshot(), before);
    }
    await post(payment(1));
    assert.deepEqual(h.snapshot().links.filter(l => l.paymentId === 'row-4'), [before.links[1]]);
  });

  test('A6 denied sessions and forced change do not reach account reads or transactions', async () => {
    const h = syntheticLedger();
    for (const reason of ['signed-out', 'disabled', 'forced', 'expired']) {
      state.signedIn = reason !== 'signed-out';
      state.user.status = reason === 'disabled' ? 'Disabled' : 'Active';
      state.user.mustChangePassword = reason === 'forced';
      if (reason === 'expired') db.session = { findUnique: () => ({ expiresAt: new Date(0), user: state.user }) };
      const status = reason === 'forced' ? 403 : 401;
      await call('wholesalers', 'GET', undefined, status);
      await post(payment(1), status);
    }
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.log, []);
  });

  test('A7 characterization gap: unrecognized active role reaches broad legacy branches', async () => {
    syntheticLedger();
    state.user.role = 'Unknown';
    assert.equal((await call('wholesalers')).wholesalers.length, 2);
    await post(payment(1), 200, 'B');
  });

  test('C1 mutable edits replace facts, reassign FIFO links and leave only partial audit evidence', async () => {
    const h = syntheticLedger();
    await post(dispatch(10));
    await post(dispatch(20, '2026-03-02'));
    await post(payment(15));
    const before = h.snapshot();
    assert.deepEqual(before.links.map(l => l.amount), ['10', '5']);
    await post({ ...dispatch(8, '2026-02-28'), action: 'editDispatch', id: 'row-2' });
    await post({ ...payment(9), action: 'editPayment', id: 'row-3' });
    const edited = h.snapshot();
    assert.deepEqual(edited.links.map(l => [l.dispatchId, l.amount]), [['row-2', '8'], ['row-1', '1']]);
    assert.equal(edited.payments.length, 1);
    assert.equal(edited.payments[0].paymentId, before.payments[0].paymentId);
    assert.equal(edited.payments[0].amount, '9');
    assert.equal(edited.events[4].eventType, 'WHOLESALER_EDIT_PAYMENT');
    assert.equal(edited.events[4].details, 'A ' + edited.payments[0].paymentId + ' INR 9');
    await post({ action: 'deleteDispatch', id: 'row-2' });
    balances((await get()).summary, 1000, 900, 100, 0);
    await post({ action: 'deletePayment', id: 'row-3' });
    balances((await get()).summary, 1000, 0, 1000, 0);
    const final = h.snapshot();
    assert.equal(final.payments.length, 0);
    assert.equal(final.dispatches.length, 1);
    assert.deepEqual(final.links, []);
    assert.equal(final.events.length, 7);
    assert(final.events.every(e => e.actionStatus === 'Success' && e.userId === state.user.userId));
    assert.deepEqual(final.events.slice(-2).map(e => e.eventType), ['WHOLESALER_DELETE_DISPATCH', 'WHOLESALER_DELETE_PAYMENT']);
  });

  test('C2 payment-only and fully settled accounts still reject deletion', async () => {
    const h = syntheticLedger();
    await post(payment(5));
    const remove = () => post({ action: 'deleteAccount', id: 'a' }, 409);
    await remove();
    await post(dispatch(5));
    balances((await get()).summary, 500, 500, 0, 0);
    await remove();
    assert.equal(h.snapshot().accounts.length, 2);
  });
});

describe('legacy transaction boundary and known failure modes', () => {
  for (const point of ['clear', 'posting', 'allocation', 'audit', 'commit'] as const) {
    test('T1 simulated abort at ' + point + ' discards staged rows and does not retry', async () => {
      const h = syntheticLedger();
      await post(dispatch(10));
      await post(payment(4));
      const before = h.snapshot();
      h.log.length = 0;
      h.fail(point);
      const response = await invoke('wholesalers', 'POST', { ...payment(3), wholesalerId: 'A' });
      assert.equal(response.status, point === 'commit' ? 409 : 500);
      assert.doesNotMatch(await response.text(), /synthetic private failure/);
      const steps = ['Serializable', 'clear', 'posting', 'allocation', 'audit', 'commit'];
      assert.deepEqual(h.log, [...steps.slice(0, steps.indexOf(point) + 1), 'abort']);
      assert.deepEqual(h.snapshot(), before);
      balances((await get()).summary, 1000, 400, 600, 0);
    });
  }

  test('T2 account creation can survive a separate failed audit call', async () => {
    const h = syntheticLedger();
    db.activityLog = { create: () => { throw Error('fixture audit unavailable'); } };
    await post({ action: 'createAccount', name: 'Synthetic split' }, 500);
    assert.equal(h.snapshot().accounts[2].name, 'Synthetic split');
    assert.deepEqual(h.log, []);
    assert.deepEqual(h.snapshot().events, []);
  });

  test('T3 two identical accepted receipt requests produce distinct payment IDs', async () => {
    const h = syntheticLedger();
    const receipt = payment('80.00');
    await post(dispatch(100));
    await post(receipt);
    await post(receipt);
    const { payments } = h.snapshot();
    assert.equal(payments.length, 2);
    assert.notEqual(payments[0].paymentId, payments[1].paymentId);
    balances((await get()).summary, 10000, 16000, 0, 6000);
  });
});

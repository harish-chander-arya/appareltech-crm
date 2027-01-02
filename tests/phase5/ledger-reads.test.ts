import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { db, reset, state } from './isolation';
import { dashboardEnabled } from '../../lib/workspace/mode';
import { allocateFIFO } from '../../lib/ledger';
import { reconcile, paise, money } from '../../lib/workspace/ledgerSummary';

import { checkResource } from '../../app/components/workspace/ledgerRead';
import { legacyJson } from '../../lib/workspace/ledgerSearch';

const original = dashboardEnabled;
let enabled = true;
const mode = require.resolve('../../lib/workspace/mode');
require.cache[mode]!.exports = { dashboardEnabled: (tab: string) => enabled && tab === 'wholesalers' };
type Row = Record<string, any>;
let calls: string[], fail: string;
beforeEach(() => { reset(); enabled = true; calls = []; fail = ''; });

function fixture(count = 2, pairs = 1) {
  const parents: Row[] = [], ds: Row[] = [], ps: Row[] = [], links: Row[] = [];
  const date = new Date('2025-01-01');
  for (let i = 0; i < count; i++) {
    const id = 'a' + i;
    parents.push({ id, wholesalerId: 'W' + i, name: 'Account ' + String(i).padStart(5, '0'),
      salesperson: i === 1 ? 'Foreign' : 'EXAMPLE', mobile: null, address: null, active: true, notes: 'hidden' + i });
    for (let j = 0; j < pairs; j++) {
      const key = i + '-' + String(j).padStart(6, '0');
      ds.push({ id: 'd' + key, dispatchId: 'D' + key, invoiceNumber: 'INV' + key, description: 'Synthetic',
        dispatchDate: date, createdAt: date, wholesalerId: id, totalAmount: '1.15' });
      ps.push({ id: 'p' + key, paymentId: 'P' + key, paymentDate: date, createdAt: date,
        reference: 'REF' + key, wholesalerId: id, amount: '1.15' });
      links.push({ dispatchId: 'd' + key, paymentId: 'p' + key, amount: '1.15' });
    }
  }
  const index = (rows: Row[]) => new Map(rows.map(r => [r.id, r]));
  const d = index(ds), p = index(ps);
  function matches(r: Row, where: Row): boolean {
    return Object.entries(where).every(([k, v]) => {
      if (k === 'OR') return v.some((w: Row) => matches(r, w));
      if (k === 'dispatch' || k === 'payment') {
        const other = (k === 'dispatch' ? d : p).get(r[k + 'Id']);
        return !!other && matches(other, v);
      }
      if (k === 'salesperson') {
        assert.equal(v.mode, 'insensitive');
        return r[k].toLowerCase() === v.equals.toLowerCase();
      }
      return v.in ? v.in.includes(r[k]) : v === r[k];
    });
  }
  function project(r: Row, select: Row): Row {
    return Object.fromEntries(Object.keys(select).filter(k => select[k]).map(k => [k,
      select[k] === true ? r[k] : project((k === 'dispatch' ? d : p).get(r[k + 'Id'])!, select[k].select)]));
  }
  function model(name: string, rows: Row[]) {
    const find = ({ where, take, skip = 0, orderBy, select }: Row) => {
      calls.push(name);
      if (fail === name) throw new Error('private detail');
      const result = rows.filter(r => matches(r, where));
      if (!select) return result;
      if (orderBy?.[0]?.dispatchDate === 'desc' || orderBy?.[0]?.paymentDate === 'desc') result.reverse();
      return result.slice(skip, skip + take).map(r => project(r, select));
    };
    return { findMany: find, count: (q: Row) => find(q).length, findFirst: (q: Row) => find({ ...q, take: 1 })[0] };
  }
  const tx = { wholesaler: model('accounts', parents), wholesalerDispatch: model('dispatch', ds),
    wholesalerPayment: model('payment', ps), wholesalerPaymentAllocation: model('links', links) };
  db.$transaction = (fn: (client: object) => unknown, opts: Row) => {
    assert.equal(opts.isolationLevel, 'RepeatableRead');
    return fn(tx);
  };
  return { ds, ps, parents, links };
}

async function read(account = '', query = '', search = '', status = 200) {
  const route = require('../../app/api/workspace/wholesalers/' + (account ? '[account]/' : '') + 'route');
  assert.equal(route.POST, undefined);
  const request = new Request('https://fixture.invalid/?' + query,
    { headers: { 'X-Record-Search': encodeURIComponent(search) } });
  const response = await route.GET(request, { params: Promise.resolve({ account }) });
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Vary'), 'Cookie');
  return response.json();
}

test('default disabled and denied sessions never start ledger reads', async () => {
  fixture();
  assert.equal(original('wholesalers'), false);
  enabled = false;
  await read('', '', '', 404);
  await read('W0', '', '', 404);
  enabled = true;
  state.signedIn = false;
  await read('', '', '', 401);
  state.signedIn = true;
  state.user.mustChangePassword = true;
  await read('W0', '', '', 403);
  state.user.mustChangePassword = false;
  state.user.role = 'Unknown';
  await read('', '', '', 403);
  assert.deepEqual(calls, []);
});

for (const role of ['Manager', 'Super Admin', 'Salesperson']) test(role + ' scope before totals, search and children', async () => {
  fixture();
  state.user.role = role;
  const own = role === 'Salesperson';
  const list = await read();
  if (role === 'Super Admin') {
    assert.equal(list.rows[0].ownershipStatus, 'unverified');
    assert.equal((await read('W1')).account.ownershipStatus, 'unverified');
  }
  assert.equal(list.count, own ? 1 : 2);
  assert.equal(list.summary.totalAllocated, own ? '1.15' : '2.30');
  assert.equal((await read('', '', 'REF1-')).total, own ? 0 : 1);
  assert.equal(JSON.stringify(list).includes('hidden'), false);
  assert.equal((await read('W0')).account.notes, 'hidden0');
  for (const q of ['', 'section=dispatches', 'section=payments', 'section=allocations&payment=P1-000000']) {
    const result = await read('W1', q, '', own ? 404 : 200);
    if (own) assert.deepEqual(result, await read('missing', q, '', 404));
  }
  await read('W0', 'section=allocations&dispatch=D1-000000', '', 404);
});

test('list filters hidden fields beyond a batch without changing scope totals', async () => {
  fixture(105);
  const first = await read();
  assert.equal(first.rows.length, 50);
  assert.equal(first.total, 104);
  const second = await read('', 'after=' + first.next);
  const last = await read('', 'after=' + second.next);
  assert.equal(last.rows.length, 4);
  assert.equal(last.next, null);
  assert.equal(new Set([...first.rows, ...second.rows, ...last.rows].map(x => x.wholesalerId)).size, 104);
  for (const term of ['hidden104', 'ref104-', 'INV104-', '2025-01-01', '1.15']) {
    const r = await read('', '', term);
    assert.equal(r.total, term === '1.15' || term.startsWith('2025') ? 104 : 1);
    assert.deepEqual(r.summary, first.summary);
  }
  await read('', 'after=' + first.next, 'new', 400);
  state.user.role = 'Manager';
  await read('', 'after=' + first.next, '', 400);
});

test('independent history pages, shared revision projection, cursor and input rejection', async () => {
  fixture(1, 51);
  for (const section of ['dispatches', 'payments']) {
    calls.length = 0;
    const first = await read('W0', 'section=' + section);
    assert.equal(first.rows.length, 50);
    assert.equal(first.rows[0].allocatedAmount, '1.15');
    const bytes = Buffer.byteLength(JSON.stringify(first));
    console.log({ section, bytes });
    assert(bytes <= 256 * 1024);
    assert.deepEqual(calls, ['accounts', 'dispatch', 'payment', 'links']);
    assert(!('payments' in first || 'dispatches' in first));
    const last = await read('W0', 'section=' + section + '&after=' + first.next);
    assert.equal(last.rows.length, 1);
    assert.equal(last.next, null);
    await read('W0', 'section=' + (section === 'payments' ? 'dispatches' : 'payments') + '&after=' + first.next, '', 400);
  }
  for (const q of ['section=payments&section=payments', 'section=allocations', 'section=allocations&payment=a&dispatch=b',
    'payment=p', 'after=bad', 'section=list', 'sort=id']) await read('W0', q, '', 400);
  await read('', 'section=overview', '', 400);
});

test('5.4B F2 and F3 account snapshots preserve gross portfolio balances', async () => {
  state.user.role = 'Manager';
  const { ds, ps, links } = fixture(2, 3);
  ds.splice(2, 1);
  ps.splice(4, 2);
  ps.splice(2, 1);
  ds.forEach((r, i) => r.totalAmount = ['100', '50', '100', '50', '30'][i]);
  ps.forEach((r, i) => r.amount = ['120', '40', '170'][i]);
  const link = (i: number, j: number, amount: string) =>
    ({ dispatchId: ds[i].id, paymentId: ps[j].id, amount });
  links.splice(0, links.length, link(0, 0, '100'), link(1, 0, '20'), link(1, 1, '30'),
    link(2, 2, '100'), link(3, 2, '50'), link(4, 2, '20'));
  const r = await read();
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.rows.map((a: Row) => a.summary.netBalance), ['-10.00', '10.00']);
  assert.deepEqual(r.summary, { totalDispatched: '330.00', totalReceived: '330.00',
    totalAllocated: '320.00', outstanding: '10.00', advance: '10.00', netBalance: '0.00',
    rawOutstanding: '10.00', rawAdvance: '10.00' });
  const trace = await read('W0', 'section=allocations&dispatch=D0-000001');
  assert.deepEqual(trace.rows.map((l: Row) => l.amount), ['20.00', '30.00']);
});

test('one advance across 51 future dispatches and bounded traces both ways', async () => {
  const { ps, links } = fixture(1, 51);
  ps.splice(1);
  ps[0].amount = '59.00';
  links.forEach(l => l.paymentId = ps[0].id);
  const overview = (await read('W0')).account;
  assert.deepEqual(overview.issues, []);
  assert.deepEqual(overview.summary, { totalDispatched: '58.65', totalReceived: '59.00', totalAllocated: '58.65',
    outstanding: '0.00', advance: '0.35', netBalance: '-0.35', rawAdvance: '0.35', rawOutstanding: '0.00' });
  const q = 'section=allocations&payment=P0-000000';
  calls.length = 0;
  const first = await read('W0', q);
  assert.deepEqual(calls, ['accounts', 'dispatch', 'payment', 'links']);
  assert.equal(first.rows.length, 50);
  assert.equal((await read('W0', q + '&after=' + first.next)).rows.length, 1);
  assert.equal((await read('W0', 'section=allocations&dispatch=D0-000000')).rows[0].payment.paymentId, 'P0-000000');
  assert.equal((await read('W0', 'section=payments')).rows[0].advanceAmount, '0.35');
});

test('cross-account allocations withhold amounts and foreign references', async () => {
  const { links } = fixture();
  links[0].dispatchId = links[1].dispatchId;
  for (const role of ['Salesperson', 'Manager']) {
    state.user.role = role;
    for (const r of [await read(), (await read('W0')).account, await read('W0', 'section=payments'),
      await read('W0', 'section=allocations&payment=P0-000000')]) {
      assert(r.issues.includes('INVALID_ENDPOINT'));
      assert(!JSON.stringify(r).includes('INV1-'));
      if ('summary' in r) assert.equal(r.summary, null);
      else if (r.rows.length) assert.equal(r.rows[0].allocatedAmount, null);
      else assert.equal(r.total, null);
    }
  }
});

test('malformed links flag overdraw, duplicates, nonpositive and invalid precision', async () => {
  const { links } = fixture(1);
  links.push({ ...links[0], amount: '0.01' });
  const card = (await read('W0')).account;
  assert.equal(card.summary.outstanding, '0.00');
  assert.equal(card.summary.rawOutstanding, '-0.01');
  for (const code of ['DISPATCH_OVERDRAWN', 'PAYMENT_OVERDRAWN', 'DUPLICATE_PAIR', 'FIFO_MISMATCH'])
    assert(card.issues.includes(code));
  assert.equal((await read('W0', 'section=dispatches')).rows[0].rawResidual, '-0.01');
  links[1].amount = '-0.01';
  assert((await read()).issues.includes('NONPOSITIVE_LINK'));
  links[1].amount = '0.001';
  assert.equal((await read()).summary, null);
  assert((await read()).issues.includes('INVALID_PRECISION'));
});

test('FIFO mismatch with balanced totals and exact large portfolio paise', async () => {
  const { links } = fixture(1, 2);
  [links[0].paymentId, links[1].paymentId] = [links[1].paymentId, links[0].paymentId];
  assert.deepEqual((await read()).issues, ['FIFO_MISMATCH']);
  const data = fixture(1, 92);
  data.ds.length = data.links.length = 0;
  data.ps.forEach((p, i) => p.amount = i === 91 ? '0.01' : '999999999999');
  assert.equal((await read()).summary.advance, '90999999999909.01');
});

test('250 synthetic histories agree with legacy FIFO pairs and signed balances', () => {
  for (let i = 0; i < 250; i++) {
    const rows = (n: number, prefix: string) => Array.from({ length: n }, (_, j) =>
      ({ id: prefix + j, paise: 1 + ((i + 7) * (j + 13) * prefix.charCodeAt(0)) % 10011 }));
    const ds = rows(i % 11, 'd'), ps = rows(i % 13, 'p');
    const faces = (r: typeof ds) => r.map(x => ({ id: x.id, face: BigInt(x.paise) }));
    const sum = (r: typeof ds) => r.reduce((a, b) => a + b.paise, 0);
    const r = reconcile(faces(ds), faces(ps), allocateFIFO(ds, ps).map(l => ({ ...l, amount: BigInt(l.paise) })));
    assert.deepEqual(r.issues, []);
    assert.equal(r.totals.totalAllocated, BigInt(Math.min(sum(ds), sum(ps))));
    assert.equal(r.totals.netBalance, BigInt(sum(ds) - sum(ps)));
    assert.equal(paise(money(r.totals.netBalance)), r.totals.netBalance);
  }
});

test('read failures return no partial pages or diagnostics and retries recover', async () => {
  fixture();
  for (const [account, q, fault] of [['', '', 'accounts'], ['W0', '', 'links'], ['W0', 'section=dispatches', 'dispatch'],
    ['W0', 'section=payments', 'payment'], ['W0', 'section=allocations&payment=P0-000000', 'links']]) {
    const first = await read(account, q);
    fail = fault;
    assert.deepEqual(await read(account, q, '', 500), { code: 'READ_FAILED' });
    fail = '';
    assert.deepEqual((await read(account, q)).rows, first.rows);
  }
  assert.equal(state.writes.length, 0);
});

test('synthetic collection payload and query budget', async () => {
  state.user.role = 'Manager';
  for (const [accounts, pairs] of [[10, 5], [1000, 50], [1, 25000]]) {
    fixture(accounts, pairs);
    calls.length = 0;
    const start = performance.now();
    const r = await read();
    const bytes = Buffer.byteLength(JSON.stringify(r));
    console.log({ accounts, postings: pairs * accounts * 2, calls: calls.length, bytes, ms: Math.round(performance.now() - start) });
    assert.equal(r.count, accounts);
    assert.equal(r.paymentCount, pairs * accounts);
    assert.deepEqual(r.issues, []);
    assert.equal(calls.length, 4 * Math.ceil(accounts / 100) + Number(accounts % 100 === 0));
    assert(bytes < 128 * 1024);
  }
});

test('E1 reads share a revision until a posting changes, even with identical sums', async () => {
  const { ds, links } = fixture(1, 2);
  const first = await read('W0');
  const path = 'section=allocations&dispatch=D0-000000';
  for (const q of ['section=dispatches', 'section=payments', path]) {
    const child = await read('W0', q);
    assert.equal(child.revision, first.revision);
    assert.equal(child.accountId, 'W0');
    checkResource(child, 'wholesalers/W0?' + q, first.revision);
  }
  ds[0].description = 'Corrected';
  const second = await read('W0');
  assert.deepEqual(second.account.summary, first.account.summary);
  assert.notEqual(second.revision, first.revision);
  [links[0].paymentId, links[1].paymentId] = [links[1].paymentId, links[0].paymentId];
  const newTrace = await read('W0', path);
  assert.throws(() => checkResource(newTrace, 'wholesalers/W0?' + path, second.revision));
});

test('E2 ownership loss denies every account read and invalidates retained scope', async () => {
  const { parents } = fixture();
  const first = await read();
  const before = await read('W0');
  fail = 'links';
  const get = require('../../app/api/workspace/wholesalers/[account]/route').GET;
  const attempt = () => get(new Request('https://fixture.invalid/'), { params: Promise.resolve({ account: 'W0' }) });
  assert.equal((await attempt()).headers.get('X-Ledger-Access'), before.accessKey);
  parents[0].salesperson = 'Foreign';
  assert.equal((await attempt()).status, 404);
  fail = '';
  for (const q of ['', 'section=dispatches', 'section=payments', 'section=allocations&payment=P0-000000'])
    await read('W0', q, '', 404);
  const now = await read();
  assert.equal(now.total, 0);
  assert.notEqual(now.accessKey, first.accessKey);
  assert.equal(state.writes.length, 0);
});

test('E3 explicit incomplete response at projection sentinel and withheld trace', async () => {
  const { links } = fixture();
  links[0].dispatchId = links[1].dispatchId;
  const r = await read('W0', 'section=allocations&payment=P0-000000');
  assert.deepEqual(r.issues, ['INVALID_ENDPOINT']);
  assert.equal(r.total, null);
  assert.deepEqual(r.rows, []);
  const data = fixture(1);
  const link = data.links[0];
  data.links.length = 60000;
  data.links.fill(link);
  assert((await read('W0')).account.issues.includes('DUPLICATE_PAIR'));
  data.links.push(link);
  assert.deepEqual(await read('W0', '', '', 422), { code: 'INCOMPLETE_PROJECTION' });
  assert.deepEqual(await read('', '', '', 422), { code: 'INCOMPLETE_PROJECTION' });
});

test('E4 exact legacy numeric literals, hidden JSON, whitespace and limits', async () => {
  const { parents, ds, links, ps } = fixture(1);
  parents[0].notes = 'Two  Spaces';
  ds[0].totalAmount = '10';
  links[0].amount = ps[0].amount = '1.5';
  for (const q of ['"totalDispatched":10,', '"outstanding":8.5', '"allocatedAmount":1.5,',
    '"totalAmount":"10"', '"notes":"two  spaces"', '  ', 'two  spaces']) assert.equal((await read('', '', q)).total, 1, q);
  for (const q of ['two spaces', '"outstanding":"8.50"', '   ', 'x'.repeat(1000)])
    assert.equal((await read('', '', q)).total, 0, q);
  for (const q of ['x'.repeat(1001), '₹'.repeat(456), 'x\u0000y', 'a\nb']) await read('', '', q, 400);
  assert.equal(legacyJson({ advance: '90999999999909.01', allocatedAmount: '0.00' }),
    '{"advance":90999999999909.01,"allocatedAmount":0}');
});

test('E5 changed, expired and malformed continuations never shift a page silently', async () => {
  const { parents } = fixture(53);
  const token = (await read()).next;
  parents.shift();
  assert.deepEqual(await read('', 'after=' + token, '', 409), { code: 'PAGE_CHANGED' });
  await read('', 'after=' + token + 'x', '', 400);
  const now = Date.now;
  const fresh = (await read()).next;
  try {
    Date.now = () => now() + 901000;
    await read('', 'after=' + fresh, '', 409);
  } finally { Date.now = now; }
  const { ds, ps, links } = fixture(1, 51);
  links.forEach(l => l.paymentId = ps[0].id);
  for (const q of ['section=dispatches', 'section=payments', 'section=allocations&payment=P0-000000']) {
    const r = await read('W0', q);
    assert(r.next);
    ds[0].dispatchDate = new Date(ds[0].dispatchDate.getTime() + 1000);
    await read('W0', q + '&after=' + r.next, '', 409);
  }
});

test('E6 reject a different account, section, continuation, trace selector or endpoint', async () => {
  fixture();
  const card = await read('W0');
  const path = 'wholesalers/W0';
  assert.throws(() => checkResource({ ...card, account: { ...card.account, wholesalerId: 'W1' } }, path));
  const q = 'section=allocations&payment=P0-000000';
  const r = await read('W0', q);
  for (const change of [{ accountId: 'W1' }, { section: 'dispatches' }, { payment: 'P1-000000' }, { after: 'unexpected' }])
    assert.throws(() => checkResource({ ...r, ...change }, path + '?' + q));
  r.rows[0].payment.paymentId = 'P1-000000';
  assert.throws(() => checkResource(r, path + '?' + q));
});

test('G1 history reuses the snapshot without leaking notes, internal IDs or rows from another account', async () => {
  const { ds, ps } = fixture(2, 129);
  state.user.role = 'Manager';
  ds[128].notes = ps[128].notes = 'never project this';
  for (const [section, field, prefix] of [['dispatches','dispatchId','D'], ['payments','paymentId','P']]) {
    const keys = [];
    let after = '';
    do {
      calls.length = 0;
      const page = await read('W0', 'section=' + section + after);
      assert.deepEqual(calls, ['accounts', 'dispatch', 'payment', 'links']);
      for (const row of page.rows) {
        assert(!('notes' in row || 'id' in row || 'wholesalerId' in row));
        assert.equal(row.allocatedAmount, '1.15');
        keys.push(row[field]);
      }
      after = page.next ? '&after=' + page.next : '';
    } while (after);
    assert.deepEqual(keys, Array.from({ length: 129 }, (_, i) => prefix + '0-' + String(128 - i).padStart(6, '0')));
  }
});

test('G2 scope and revisions stay request-local across concurrent readers and later reassignment', async () => {
  const { parents, ps } = fixture(2, 129);
  const pages = await Promise.all(['', 'section=payments', 'section=dispatches',
    'section=allocations&payment=P0-000000'].map(q => read('W0', q)));
  assert.equal(new Set(pages.map(p => p.revision)).size, 1);
  assert.equal(calls.length, 16);
  ps[128].reference = 'changed beyond first chunk';
  assert.notEqual((await read('W0')).revision, pages[0].revision);
  await read('W0', 'section=payments&after=' + pages[1].next, '', 409);
  parents[0].salesperson = 'Foreign';
  await read('W0', 'section=payments', '', 404);
  assert.equal(state.writes.length, 0);
});

test('G3 revision includes dates, money, references, notes, public keys and link identities at chunk edges', async () => {
  const { ds, ps, links } = fixture(1, 257);
  const base = (await read('W0')).revision;
  for (const [row, changes] of [
    [ds[127], { invoiceNumber: 'new', description: 'new', totalAmount: '1.14', notes: 'new',
      dispatchDate: new Date(42), createdAt: new Date(84), dispatchId: 'changed' }],
    [ps[128], { reference: 'new', paymentMode: 'new', amount: '1.16', notes: 'new',
      paymentDate: new Date(42), createdAt: new Date(84), paymentId: 'changed' }],
    [links[256], { id: 'replaced', amount: '1.13', dispatchId: ds[0].id, paymentId: ps[0].id }],
  ] as [Row, Row][]) {
    for (const [key, value] of Object.entries(changes)) {
      const original = row[key];
      row[key] = value;
      assert.notEqual((await read('W0', 'section=payments')).revision, base, key);
      row[key] = original;
    }
  }
  assert.equal((await read('W0')).revision, base);
});

test('G4 trace follows database counterpart order, including duplicates and unsafe links beyond the visible page', async () => {
  const { ds, links } = fixture(2, 60);
  state.user.role = 'Manager';
  const local: Row[] = links.slice(0, 60).reverse().map(l => ({ ...l, paymentId: links[0].paymentId }));
  local.push({ ...local[59], amount: '0.02' });
  links.splice(0, 60, ...local);
  const q = 'section=allocations&payment=P0-000000';
  const first = await read('W0', q);
  assert.equal(first.total, 61);
  assert.deepEqual(first.rows.slice(0, 2).map((r: Row) => r.amount), ['1.15', '0.02']);
  assert.equal(first.rows[2].dispatch.dispatchId, ds[1].dispatchId);
  const next = await read('W0', q + '&after=' + first.next);
  assert.equal(next.rows.at(-1).dispatch.dispatchId, ds[59].dispatchId);
  links[0].dispatchId = ds[60].id;
  const blocked = await read('W0', q);
  assert.deepEqual(blocked.issues, ['INVALID_ENDPOINT']);
  assert.deepEqual(blocked.rows, []);
  assert.equal(blocked.total, null);
});

test('G5 stop loading immediately at each child projection sentinel', async () => {
  for (const [key, count] of [['ds', 2], ['ps', 3], ['links', 4]] as const) {
    const rows = fixture(1)[key];
    rows.length = 60001;
    rows.fill(rows[0]);
    calls.length = 0;
    assert.deepEqual(await read('W0', 'section=dispatches', '', 422), { code: 'INCOMPLETE_PROJECTION' });
    assert.equal(calls.length, count);
    assert.deepEqual(state.writes, []);
  }
});

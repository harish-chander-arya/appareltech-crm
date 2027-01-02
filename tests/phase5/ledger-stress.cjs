// Run with node --expose-gc --require tsx/cjs tests/phase5/ledger-stress.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ts = require('typescript');
const { db, reset, state } = require('./isolation.ts');
reset();
state.user.role = 'Manager';
const mode = require.resolve('../../lib/workspace/mode');
require(mode);
require.cache[mode].exports = { dashboardEnabled: tab => tab === 'wholesalers' };
let calls = 0, hashMs = 0, heap = 0;
const sample = () => { heap = Math.max(heap, process.memoryUsage().heapUsed); };
const clock = { start: () => performance.now(), end: start => { hashMs += performance.now() - start; sample(); } };
// Instrument just the child fingerprint loop in the in-memory test copy.
// No hooks or clocks are installed in the application.
const file = require.resolve('../../lib/workspace/wholesalers.ts');
const source = fs.readFileSync(file, 'utf8');
const begin = 'for (const group of [ds, ps, links])';
const end = 'if (revisionOnly)';
for (const marker of [begin, end]) assert.equal(source.split(marker).length, 2);
const instrumented = source.replace(begin, 'const t0 = clock.start(); ' + begin)
  .replace(end, 'clock.end(t0); ' + end);
const js = ts.transpileModule(instrumented, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022
} }).outputText;
const api = {};
new Function('exports', 'require', 'clock', js)(api, createRequire(file), clock);
const date = new Date('2026-01-01T00:00:00Z');
const key = i => String(i).padStart(6,'0');

function fixture(n, pairs, split = false) {
  const parents = [], ds = [], ps = [], links = [];
  for (let i = 0; i < n; i++) {
    const id = 'a' + key(i);
    parents.push({ id, wholesalerId: 'W' + i, name: id, mobile: null, address: null,
      salesperson: 'Synthetic', notes: null, active: true, createdAt: date, updatedAt: date });
    for (let j = 0; j < pairs; j++) {
      const k = key(ds.length);
      const base = { wholesalerId: id, createdAt: date, notes: null };
      ds.push({ ...base, id: 'd' + k, dispatchId: 'D' + k, invoiceNumber: 'INV' + k,
        dispatchDate: date, totalAmount: '1.00', description: 'Synthetic dispatch' });
      if (!split || j === 0) ps.push({ ...base, id: 'p' + k, paymentId: 'P' + k, reference: 'R' + k,
        paymentMode: null, paymentDate: date, amount: split ? pairs + '.00' : '1.00' });
      links.push({ id: 'l' + k, paymentId: ps.at(-1).id, dispatchId: 'd' + k, amount: '1.00' });
    }
  }
  // Contiguous synthetic ranges represent indexed parent lookups. Respect
  // select, dates (all tied), ID order and the requested skip/take.
  function model(rows, kind) {
    function select(q) {
      calls++;
      const { where: w, select: fields, skip = 0, take, orderBy } = q;
      let src = rows;
      if (kind === 'account') {
        if (w.wholesalerId) src = rows.filter(r => r.wholesalerId === w.wholesalerId);
      } else {
        const ids = w.OR?.[0].dispatch.wholesalerId.in ?? w.wholesalerId?.in;
        if (n > 1 && ids) {
          const start = Number(ids[0].slice(1)) * pairs;
          src = rows.slice(start, start + ids.length * pairs);
        }
        for (const k of ['dispatchId', 'paymentId']) if (w[k]) {
          const keys = new Set(w[k].in ?? [w[k]]);
          src = src.filter(r => keys.has(r[k]));
        }
      }
      if (!fields) return src.length;
      if (orderBy?.[0]?.dispatchDate === 'desc' || orderBy?.[0]?.paymentDate === 'desc') src = src.slice().reverse();
      const keys = Object.keys(fields).filter(k => fields[k]);
      const result = src.slice(skip, skip + take).map(r => {
        const item = {};
        for (const k of keys) {
          if (k === 'dispatch') {
            const d = ds[Number(r.dispatchId.slice(1))];
            item.dispatch = { dispatchId: d.dispatchId, invoiceNumber: d.invoiceNumber };
          } else if (k === 'payment') item.payment = { paymentId: ps[Number(r.paymentId.slice(1))].paymentId };
          else item[k] = r[k];
        }
        return item;
      });
      sample();
      return result;
    }
    return { findMany: select, count: select, findFirst: q => select({ ...q, take: 1 })[0] };
  }
  const tx = { wholesaler: model(parents, 'account'), wholesalerDispatch: model(ds),
    wholesalerPayment: model(ps), wholesalerPaymentAllocation: model(links) };
  db.$transaction = (fn, options) => {
    assert.equal(options.isolationLevel, 'RepeatableRead');
    return fn(tx);
  };
}

const stats = a => {
  const sorted = a.slice().sort((x, y) => x - y);
  return [0.5, 0.95].map(p => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(2));
};
async function bench(name, section = '', width = 1, pageTwo = false) {
  const account = section ? 'W0' : undefined;
  const query = section && section !== 'overview' ? 'section=' + section : '';
  const run = (after = '') => api.ledgerRead(new Request('https://fixture.invalid/?' + query +
    (after ? '&after=' + after : '')), account);
  let token = '';
  if (pageTwo) {
    token = (await (await run()).json()).next;
    assert(token);
  }
  const times = [], hashes = [], heaps = [], bytes = [], models = [];
  for (let i = -1; i < 11; i++) {
    global.gc();
    calls = hashMs = 0;
    heap = process.memoryUsage().heapUsed;
    const initial = heap;
    const start = performance.now();
    const responses = await Promise.all(Array.from({ length: width }, () => run(token)));
    const bodies = await Promise.all(responses.map(r => r.text()));
    const elapsed = performance.now() - start;
    sample();
    for (const [j, body] of bodies.entries()) {
      const result = JSON.parse(body);
      if (name === 'over') {
        assert.equal(responses[j].status, 422);
        assert.deepEqual(result, { code: 'INCOMPLETE_PROJECTION' });
      } else {
        assert.equal(responses[j].status, 200);
        if (result.rows) assert(result.rows.length <= 50);
        if (result.summary || result.account) {
          assert.equal((result.summary ?? result.account.summary).netBalance, '0.00');
          assert.deepEqual(result.issues ?? result.account.issues, []);
        }
        if (section === 'dispatches') assert.equal(result.rows[0].dispatchId, pageTwo ? 'D024949' : 'D002499');
        if (section === 'payments') assert.equal(result.rows[0].paymentId, 'P024949');
        if (section.startsWith('allocations')) assert.equal(result.rows[0].dispatch.dispatchId, 'D000050');
      }
    }
    if (i < 0) continue;
    times.push(elapsed); hashes.push(hashMs); heaps.push((heap - initial) / 1048576);
    bytes.push(bodies.reduce((sum, body) => sum + Buffer.byteLength(body), 0)); models.push(calls);
  }
  assert.equal(new Set(models).size, 1);
  console.log(JSON.stringify({ name, ms: stats(times), fingerprint: stats(hashes), MiB: stats(heaps),
    calls: models[0], bytes: Math.max(...bytes) }));
}
async function main() {
  fixture(10, 5); await bench('small');
  fixture(1000, 50); await bench('portfolio');
  fixture(1, 25000); await bench('skew'); await bench('overview', 'overview');
  await bench('dispatch2', 'dispatches', 1, true);
  await bench('payment2', 'payments', 1, true);
  fixture(1, 25000, true); await bench('trace2', 'allocations&payment=P000000', 1, true);
  fixture(1, 59999, true); await bench('near', 'overview');
  fixture(1, 60001, true); await bench('over', 'overview');
  fixture(1, 2500); await bench('concurrent', 'dispatches', 4);
  assert.equal(state.writes.length, 0);
}
main().catch(e => { console.error(e); process.exitCode = 1; });

import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuditEvent } from '../../shared/server/audit';
import { receiptKey, type Intent, type Receipt } from '../../shared/server/idempotency';
import { ConfirmedAbort, executeCommand, type CommandPorts } from '../../shared/server/transaction';

const intent: Intent = { actorId: 'a', operation: 'lead.create', key: 'one', digest: 'payload-A' };
type State = { writes: string[]; events: AuditEvent[]; receipts: Map<string, Receipt> };

function harness() {
  let state: State = { writes: [], events: [], receipts: new Map() };
  let attempts = 0;
  const faults = { at: '', aborts: 0 };
  const ports: CommandPorts<State> = {
    transaction: {
      async run(work) {
        attempts++;
        const tx = structuredClone(state);
        const result = await work(tx);
        if (faults.aborts > 0) {
          faults.aborts--;
          throw new ConfirmedAbort();
        }
        if (faults.at === 'commit') throw Error('commit');
        state = tx;
        if (faults.at === 'response') throw Error('response');
        return result;
      },
    },
    async authorize(_tx, _input, prior) {
      if (prior && faults.at === 'revoked') throw Error('revoked');
    },
    receipts: {
      async claim(tx, input) { return tx.receipts.get(receiptKey(input)); },
      async complete(tx, input, result) {
        tx.receipts.set(receiptKey(input), { digest: input.digest, result });
        if (faults.at === 'receipt') throw Error('receipt');
      },
    },
    audit: { async append(tx, event) {
      tx.events.push(event);
      if (faults.at === 'audit') throw Error('audit');
    } },
    async backoff() {},
  };
  function dependent(tx: State) {
    tx.writes.push('task');
    if (faults.at === 'task') throw Error('task');
  }
  const run = (input = intent) => executeCommand(ports, input, String(attempts), async tx => {
    tx.writes.push('lead');
    dependent(tx);
    return { id: String(tx.writes.length), version: 1 };
  });
  return { run, faults, state: () => state, attempts: () => attempts };
}

for (const failure of ['task', 'audit', 'receipt', 'commit']) {
  test(failure + ' failure rolls back the entire command', async () => {
    const h = harness();
    h.faults.at = failure;
    await assert.rejects(h.run(), new RegExp(failure));
    assert.deepEqual(h.state(), { writes: [], events: [], receipts: new Map() });
    assert.equal(h.attempts(), 1);
  });
}

test('lost response replays one authorized result and rejects different intent', async () => {
  const h = harness();
  h.faults.at = 'response';
  await assert.rejects(h.run(), /response/);
  assert.equal(h.attempts(), 1);
  h.faults.at = '';
  assert.deepEqual(await h.run(), { id: '2', version: 1 });
  await assert.rejects(h.run({ ...intent, digest: 'payload-B' }), /KEY_REUSED/);
  h.faults.at = 'revoked';
  await assert.rejects(h.run(), /revoked/);
  assert.deepEqual(h.state().writes, ['lead', 'task']);
  assert.equal(h.state().events.length, 1);
  assert.equal(h.state().receipts.size, 1);
});

test('confirmed abort retries are bounded and receipt keys are isolated', async () => {
  const h = harness();
  h.faults.aborts = 2;
  await h.run();
  assert.equal(h.attempts(), 3);
  assert.equal(h.state().events.length, 1);
  await h.run({ ...intent, actorId: 'b' });
  await h.run({ ...intent, operation: 'another' });
  assert.equal(h.state().receipts.size, 3);
  const blocked = harness();
  blocked.faults.aborts = 4;
  await assert.rejects(blocked.run(), ConfirmedAbort);
  assert.equal(blocked.attempts(), 3);
  assert.equal(blocked.state().writes.length, 0);
});

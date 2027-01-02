import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { call, db, render, reset, state } from './isolation';
import { stages } from './fixtures';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { recordPage } from '../../lib/workspace/recordPages';
import { changeRecord, command, runOnce } from '../../app/components/workspace/commands';
import { editValues } from '../../app/components/workspace/RecordDialog';
import { Navigation } from '../../app/components/workspace/Navigation';
import { mergePage } from '../../app/components/workspace/RecordWorkspace';
import { dashboardEnabled } from '../../lib/workspace/mode';

beforeEach(reset);
const leads = stages.map((stage, i) => ({
  id: 'l' + i, leadId: 'L' + i, stage, customerName: 'Buyer-' + i, salesperson: 'Example',
  estValue: 1000 + i, temperature: 'Warm', remarks: i === 4 ? 'HiddenMatch' : '',
  updatedAt: new Date('2026-01-01'),
}));
const tasks = Array.from({ length: 51 }, (_, i) => ({
  id: String(i).padStart(3, '0'), followUpId: 'F' + i, customerName: 'Task-' + i,
  salesperson: 'Example', nextDate: i < 50 ? new Date('2026-01-01') : null,
  status: 'Upcoming', feedback: i === 50 ? 'HiddenMatch' : '',
}));

test('legacy pipeline and tasks search hidden fields before grouping or slicing', async () => {
  db.lead = { findMany: () => leads };
  db.followUp = { findMany: () => tasks };
  const data = await call('crm');
  const board = render('pipeline', data, 'hiddenmatch');
  assert.match(board, /Buyer-4/);
  assert.doesNotMatch(board, /Buyer-3/);
  assert.equal(board.match(/class="kanban /g)?.length, 10);
  assert.doesNotMatch(render('followups', data), /Task-50/);
  assert.match(render('followups', data, 'HIDDENMATCH'), /Task-50/);
});

test('legacy task completion leaves linked lead and next date alone', async () => {
  let changes: Record<string, unknown> = {};
  db.followUp = {
    findUnique: () => tasks[0],
    update: ({ data }: { data: typeof changes }) => { changes = data; },
  };
  await call('records', 'PATCH', { type: 'followUp', id: 'F0', data: { status: 'Completed' } });
  assert.deepEqual(JSON.parse(JSON.stringify(changes)), { status: 'Completed' });
});

let enabled = true;
const mode = require.resolve('../../lib/workspace/mode');
const original = dashboardEnabled;
require.cache[mode]!.exports = { dashboardEnabled: (tab: string) => enabled && ['pipeline', 'followups'].includes(tab) };
const endpoints = {
  pipeline: require('../../app/api/workspace/pipeline/route').GET,
  followups: require('../../app/api/workspace/followups/route').GET,
};
type Tab = keyof typeof endpoints;
function request(tab: Tab, params: Record<string, string> = {}, query = ''): Promise<Response> {
  return endpoints[tab](new Request('https://fixture.invalid/' + tab + '?' + new URLSearchParams(params),
    { headers: { 'X-Record-Search': encodeURIComponent(query) } }));
}
async function read(tab: Tab, params = {}, query = '') {
  const response = await request(tab, params, query);
  assert.equal(response.status, 200);
  return recordPage.parse(await response.json());
}
type Args = Record<string, any>;
function fixture() {
  const scope = state.user.role === 'Salesperson' ? { equals: 'Example', mode: 'insensitive' } : undefined;
  const check = ({ where }: Args) => assert.deepEqual(where.salesperson, scope);
  const all = [...leads, ...Array.from({ length: 11 }, (_, i) => ({ ...leads[0], id: 'z' + (10+i), leadId: 'Z'+i }))];
  db.lead = {
    groupBy(args: Args) {
      check(args);
      return stages.map(stage => ({ stage, _count: { _all: all.filter(l => l.stage === stage).length } }));
    },
    findMany(args: Args) {
      check(args);
      return all.filter(l => args.where.stage.in.includes(l.stage) &&
        (!args.where.OR || l.id > args.where.OR[1].id.gt)).slice(0, args.take);
    },
    findFirst(args: Args) { check(args); return args.where.leadId === 'L0' ? leads[0] : null; },
  };
  db.followUp = {
    count(args: Args) {
      check(args);
      const range = args.where.nextDate;
      if (!range) return tasks.length;
      assert.deepEqual(args.where.status.notIn.sort(), ['Cancelled', 'Completed']);
      return tasks.filter(t => t.nextDate && t.nextDate < range.lt && (!range.gte || t.nextDate >= range.gte)).length;
    },
    findMany(args: Args) {
      check(args);
      assert.deepEqual(args.orderBy, [{ nextDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }]);
      return tasks.filter(t => !args.where.OR || t.id > args.where.OR[1].id.gt).slice(0, args.take);
    },
    findFirst(args: Args) { check(args); return tasks[0]; },
  };
}

test('both pilots default off and deny unauthenticated, forced and invalid roles before reads', async () => {
  for (const tab of ['pipeline', 'followups'] as const) {
    reset();
    assert.equal(original(tab), false);
    enabled = false;
    assert.equal((await request(tab)).status, 404);
    enabled = true;
    state.signedIn = false;
    assert.equal((await request(tab)).status, 401);
    state.signedIn = true;
    state.user.mustChangePassword = true;
    assert.equal((await request(tab)).status, 403);
    state.user.mustChangePassword = false;
    state.user.role = 'Other';
    assert.equal((await request(tab)).status, 403);
    assert.equal(state.reads.length, 0);
  }
});

for (const role of ['Super Admin', 'Manager', 'Salesperson'] as const) {
  test(role + ' list, details, projections, hidden search and navigation', async () => {
    state.user.role = role;
    fixture();
    const board = await read('pipeline');
    assert(board.tab === 'pipeline');
    assert.deepEqual(board.columns.map(c => c.stage), stages);
    assert.equal(board.columns[0].total, 12);
    assert.equal(board.columns[0].rows.length, 10);
    const after = board.columns[0].next!;
    const page = await read('pipeline', { stage: stages[0], after });
    const merged = mergePage(board, page, stages[0]);
    assert(merged.tab === 'pipeline');
    assert.equal(merged.columns[0].rows.length, 12);
    assert.equal(merged.columns[0].next, null);
    assert.equal((await request('pipeline', { stage: stages[1], after })).status, 400);
    assert.equal((await request('followups', { after })).status, 400);
    for (const tab of ['pipeline', 'followups'] as const) {
      const filtered = await read(tab, {}, 'hiddenMATCH');
      assert.doesNotMatch(JSON.stringify(filtered), /HiddenMatch/);
      if (filtered.tab === 'pipeline') assert.deepEqual(filtered.columns.flatMap(c => c.rows.map(l => l.leadId)), ['L4']);
      else assert.deepEqual(filtered.rows.map(t => t.followUpId), ['F50']);
      const detail = await request(tab, { detail: tab === 'pipeline' ? 'L0' : 'F0' });
      assert.equal((await detail.json()).detail.salesperson, 'Example');
      const html = renderToStaticMarkup(createElement(Navigation, { user: board.viewer, tab, logout() {}, busy: false }));
      assert.equal(html.split('href="/' + tab + '" aria-current="page"').length, 3);
      assert.equal(html.includes('Sales Team'), role !== 'Salesperson');
    }
    assert.equal((await (await request('pipeline', { detail: 'absent' })).json()).detail, null);
  });
}

test('India rollover, duplicate task dates, null tail, filtered totals and cursor scope', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2025-12-31T18:29:59Z') });
  fixture();
  const before = await read('followups');
  assert.equal(before.today, 0);
  t.mock.timers.tick(1000);
  const first = await read('followups', {}, 'Task-');
  assert(first.tab === 'followups');
  assert.equal(first.today, 50);
  assert.equal(first.rows.length, 50);
  const after = first.next!;
  const tail = await read('followups', { after }, 'Task-');
  assert(tail.tab === 'followups');
  assert.equal(tail.total, 51);
  assert.equal(tail.rows[0].nextDate, null);
  assert.equal(tail.next, null);
  t.mock.timers.tick(86400000);
  assert.equal((await read('pipeline')).overdue, 50);
  assert.equal((await request('followups', { after }, 'other')).status, 400);
  state.user.fullName = 'Different';
  assert.equal((await request('followups', { after }, 'Task-')).status, 400);
});

test('failed reads retry without writes and return private errors', async () => {
  for (const tab of ['pipeline', 'followups'] as const) {
    db.lead = db.followUp = {};
    const error = await request(tab);
    assert.equal(error.status, 500);
    assert.deepEqual(await error.json(), { code: 'READ_FAILED' });
    fixture();
    assert.equal((await read(tab)).tab, tab);
    assert.equal(state.writes.length, 0);
  }
});

test('edit projection preserves inactive assignment, custom source and hidden timestamps', () => {
  const timestamp = '2026-01-01T18:30:00.000Z';
  const lead = { source: 'Legacy', salesperson: 'Former', lastContacted: timestamp,
    conversionStatus: 'Original', dateReceived: timestamp, nextFollowUp: timestamp };
  assert.deepEqual(editValues(false, lead), { ...lead, dateReceived: '2026-01-01', nextFollowUp: '2026-01-01' });
  assert.deepEqual(editValues(true, { date: timestamp, nextDate: timestamp, status: 'Cancelled', sourceLeadId: 'L0' }),
    { date: '2026-01-01', nextDate: '2026-01-01', status: 'Cancelled' });
});

test('paired pilot deep links load the right shell and leave the Dashboard disabled', async () => {
  const tabs = require('../../app/[tab]/page');
  for (const tab of ['pipeline', 'followups']) {
    const result = await tabs.default({ params: Promise.resolve({ tab }) });
    assert.equal(result.type.name, 'WorkspaceEntry');
    assert.equal(result.props.tab, tab);
    assert.equal(tabs.generateStaticParams().some((p: { tab: string }) => p.tab === tab), false);
  }
  assert.equal((await tabs.default({ params: Promise.resolve({ tab: 'dashboard' }) })).type.name, 'CrmApp');
});

test('duplicate action lock, stage, complete and delete use legacy commands once', async t => {
  const requests: Request[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(new Request('https://fixture.invalid' + url, init));
    return Response.json({ success: true });
  });
  const lock = { current: false };
  const stage = () => runOnce(lock, async () => { await changeRecord('lead', 'L0', { stage: stages[6] }); });
  await Promise.all([stage(), stage(), stage()]);
  await changeRecord('followUp', 'F0', { status: 'Completed' });
  await changeRecord('lead', 'L0');
  assert.deepEqual(requests.map(r => r.method), ['PATCH', 'PATCH', 'DELETE']);
  assert.deepEqual(await requests[0].json(), { type: 'lead', id: 'L0', data: { stage: stages[6] } });
  assert.equal((await requests[1].json()).data.status, 'Completed');
  assert.equal(new URL(requests[2].url).search, '?type=lead&id=L0');
  for (const type of ['lead', 'followUp']) {
    const save = () => runOnce(lock, async () => { await command('records', { type, data: {} }); });
    await Promise.all([save(), save(), save()]);
  }
  assert.deepEqual(requests.slice(3).map(r => r.method), ['POST', 'POST']);
  assert.equal((await requests[3].json()).type, 'lead');
  assert.equal((await requests[4].json()).type, 'followUp');
});

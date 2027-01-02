import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { reset, state } from './isolation';
import { day, rupees } from '../../app/components/workspace/ledgerRead';
import { dashboardEnabled } from '../../lib/workspace/mode';

const original = dashboardEnabled;
let enabled = false;
require('next/server').connection = async () => {};
const mode = require.resolve('../../lib/workspace/mode');
require.cache[mode]!.exports = { dashboardEnabled: (tab: string) => enabled && tab === 'wholesalers' };
const home = require('../../app/page');
const tabs = require('../../app/[tab]/page');
const entry = require('../../app/components/workspace/WorkspaceEntry');
const page = () => tabs.default({ params: Promise.resolve({ tab: 'wholesalers' }) });

beforeEach(() => { reset(); enabled = true; });
test('ledger default and both legacy entrances respect the server gate', async () => {
  assert.equal(original('wholesalers'), false);
  assert.deepEqual((await home.default()).props.pilotTabs, ['wholesalers']);
  assert.deepEqual((await tabs.default({ params: Promise.resolve({ tab: 'admin' }) })).props.pilotTabs, ['wholesalers']);
  assert.equal((await page()).props.tab, 'wholesalers');
  assert.equal((await page()).type, entry.default);
  enabled = false;
  assert.deepEqual((await home.default()).props.pilotTabs, []);
  assert.equal((await page()).type.name, 'CrmApp');
  assert.equal((await page()).props.initialTab, 'wholesalers');
});

for (const role of ['Manager', 'Super Admin', 'Salesperson']) test(role + ' private ledger entry and both navigations', async () => {
  state.user.role = role;
  const shell = await entry.default({ tab: 'wholesalers' });
  assert.equal(shell.props.user.role, role);
  const html = renderToStaticMarkup(shell);
  assert.equal(html.match(/aria-current="page"/g)?.length, 2);
  assert.match(html, /Mobile CRM navigation/);
  assert.equal(html.includes('Sales Team'), role !== 'Salesperson');
  assert.doesNotMatch(html, /Add Lead|Add Order|Record Payment|Create Dispatch/);
  assert.deepEqual(state.writes, []);
});

test('ledger formatters retain paise, sign, unknowns and UTC business day', () => {
  assert.equal(rupees('90999999999909.01'), '₹9,09,99,99,99,99,909.01');
  assert.equal(rupees('-0.01'), '−₹0.01');
  assert.equal(rupees(null), 'Unavailable');
  assert.match(rupees('1.001'), /Invalid/);
  assert.match(day('2026-01-31T23:59:59Z'), /31 Jan 2026/);
  assert.equal(day('broken'), 'Invalid date');
});

import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { call, db, reset, state } from './isolation';
import { login } from './fixtures';
import { Navigation } from '../../app/components/workspace/Navigation';
import ModuleBoundary from '../../app/components/workspace/ModuleBoundary';
import RecordDialog from '../../app/components/workspace/RecordDialog';
import { dashboardEnabled } from '../../lib/workspace/mode';

const original = dashboardEnabled;
let pilot = false;
// There is no Next request context in the isolated renderer.
require('next/server').connection = async () => {};
const mode = require.resolve('../../lib/workspace/mode');
require.cache[mode]!.exports = { dashboardEnabled: (tab = 'dashboard') => pilot && tab === 'dashboard' };
const home: typeof import('../../app/page') = require('../../app/page');
const tabs: typeof import('../../app/[tab]/page') = require('../../app/[tab]/page');
const entry: typeof import('../../app/components/workspace/WorkspaceEntry') =
  require('../../app/components/workspace/WorkspaceEntry');

beforeEach(() => { reset(); pilot = false; });

test('default rollback, both pilot aliases, legacy deep links and unknown tabs', async () => {
  const paths = ['dashboard', 'pipeline', 'followups', 'wholesalers', 'team', 'vip', 'customers', 'admin'];
  const page = (tab: string) => tabs.default({ params: Promise.resolve({ tab }) });
  assert.equal(original(), false);
  assert.deepEqual(tabs.generateStaticParams().map(p => p.tab), paths);
  assert.equal((await home.default()).type.name, 'CrmApp');
  assert.equal((await page('dashboard')).type.name, 'CrmApp');
  pilot = true;
  assert.equal((await home.default()).type.name, 'WorkspaceEntry');
  assert.equal((await page('dashboard')).type.name, 'WorkspaceEntry');
  assert.deepEqual(tabs.generateStaticParams().map(p => p.tab), paths.slice(1));
  for (const tab of paths.slice(1)) {
    const element = await page(tab);
    assert.equal(element.type.name, 'CrmApp');
    assert.equal(element.props.initialTab, tab);
  }
  await assert.rejects(page('other'), /404/);
  pilot = false;
  assert.equal((await home.default()).type.name, 'CrmApp');
});

test('sign-in, device denial, forced password, safe viewer and sign-out never preload CRM', async () => {
  state.signedIn = false;
  const html = async () => renderToStaticMarkup(await entry.default());
  assert.match(await html(), /Welcome back/);
  const device = db.device;
  db.device = { findMany: () => [{ status: 'Pending' }] };
  assert.equal((await call('auth/login', 'POST', login, 403)).pendingDevice, true);
  db.device = device;
  state.user.mustChangePassword = true;
  assert.equal((await call('auth/login', 'POST', login)).mustChangePassword, true);
  state.signedIn = true;
  assert.match(await html(), /Set your personal password/);
  await call('auth/change-password', 'POST', { password: 'synthetic-new' });
  assert(state.changed);
  state.user.mustChangePassword = false;
  const shell = await entry.default();
  assert.deepEqual(shell.props.user, { userId: 'public', role: 'Salesperson', fullName: 'Example' });
  assert.match(renderToStaticMarkup(shell), /Search orders/);
  await call('auth/logout', 'POST');
  assert.match(await html(), /Welcome back/);
  assert.deepEqual(state.reads, []);
});

test('session outage, invalid role, disabled user and module errors have distinct recovery', async () => {
  const html = async () => renderToStaticMarkup(await entry.default());
  state.user.status = 'Inactive';
  assert.match(await html(), /Welcome back/);
  state.user.status = 'Active';
  state.user.role = 'Invalid';
  assert.match(await html(), /access denied/);
  db.session = { findUnique: () => { throw Error('internal'); } };
  assert.match(await html(), /Session check failed/);
  const boundary = new ModuleBoundary({ retry: () => assert.fail('no implicit retry') });
  boundary.state = ModuleBoundary.getDerivedStateFromError();
  assert.match(renderToStaticMarkup(boundary.render()), /Retry view/);
});

for (const role of ['Super Admin', 'Manager', 'Salesperson'] as const) {
  test(role + ' desktop and mobile routes and Add Lead defaults', () => {
    const user = { userId: 'public', fullName: 'Example', role };
    const html = renderToStaticMarkup(React.createElement(Navigation, { user, due: 3, busy: false, logout() {} }));
    for (const tab of ['dashboard', 'pipeline', 'followups', 'customers', 'vip', 'wholesalers', 'team', 'admin']) {
      const hidden = role === 'Salesperson' && ['team', 'admin'].includes(tab);
      assert.equal(html.split('href="/' + tab + '"').length - 1, hidden ? 0 : 2);
    }
    assert.equal(html.includes('Add Salesperson'), role === 'Manager');
    assert.equal(html.includes('Security &amp; Admin'), role === 'Super Admin');
    assert.match(html, /Mobile CRM navigation/);
    assert.match(html, /3 due/);
    const dialog = renderToStaticMarkup(React.createElement(RecordDialog, { user, close() {}, expire() {}, saved() {}, recheck() {} }));
    assert.match(dialog, /New Lead/);
    assert.match(dialog, /New Enquiry/);
    assert.match(dialog, /Next Follow Up/);
    assert.match(dialog, /IndiaMART/);
    assert.equal((dialog.match(/<label /g) || []).length, 12);
  });
}

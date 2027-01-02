import assert from 'node:assert/strict';
import test from 'node:test';
import { installDoubles } from '../fixtures/legacy-contracts';

const state = installDoubles();
const routes = {
  'auth/login': ['POST'], 'auth/logout': ['POST'], 'auth/change-password': ['POST'],
  crm: ['GET'], records: ['POST', 'PATCH', 'DELETE'], wholesalers: ['GET', 'POST'],
  'admin/users': ['GET', 'POST', 'PATCH'], 'admin/activity-logs': ['GET'],
};
type Route = keyof typeof routes;
const seen = new Set<string>();

async function send(path: Route, method: string, status: number, body?: object, query = '') {
  const handler = require('../../app/api/' + path + '/route.ts')[method];
  const request = new Request('https://fixture.invalid/api/' + path + query, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });
  const response: Response = await handler(request);
  assert.equal(response.status, status, method + ' ' + path);
  seen.add(method + ' ' + path);
  return response.json();
}

test('legacy route contracts in one isolated session', async () => {
  await send('crm', 'GET', 401);
  await send('auth/change-password', 'POST', 401, {});
  const login = await send('auth/login', 'POST', 200, {
    username: 'sample', password: 'synthetic', fingerprint: 'synthetic-device',
  });
  assert.equal(login.user.userId, 'public');
  assert.equal(login.user.passwordHash, undefined);
  state.signedIn = true;
  state.user.mustChangePassword = true;
  assert.deepEqual(await send('crm', 'GET', 403), { mustChangePassword: true });
  await send('auth/change-password', 'POST', 400, { password: '' });
  assert(!state.changed);
  await send('auth/change-password', 'POST', 200, { password: 'synthetic-change' });
  assert(state.changed);
  state.user.mustChangePassword = false;
  const summary = await send('crm', 'GET', 200);
  assert.equal(summary.summary.dispatched, 0);
  assert.deepEqual(state.reads[0], { salesperson: { equals: 'Example', mode: 'insensitive' } });
  assert.equal(summary.user.monthlyTarget, 0);
  // Two distinct internal identities with the same name produce the same legacy filter.
  state.user.id = 'second';
  const offset = state.reads.length;
  await send('crm', 'GET', 200, undefined, '?scope=lead');
  assert.deepEqual(state.reads[offset], state.reads[0]);
  state.user.id = 'internal';

  await send('records', 'POST', 200, { type: 'lead', data: { customerName: 'Fixture' } });
  for (const type of ['lead', 'followUp']) {
    const data = type === 'lead' ? { stage: 'Contacted' } : { status: 'Completed' };
    const before = state.writes.length;
    await send('records', 'PATCH', 403, { type, id: 'other', data });
    await send('records', 'DELETE', 403, undefined, '?type=' + type + '&id=other');
    assert.equal(state.writes.length, before);
    await send('records', 'PATCH', 200, { type, id: 'own', data });
    await send('records', 'DELETE', 200, undefined, '?type=' + type + '&id=own');
  }
  assert.deepEqual(state.writes.filter(w => /^(lead|task)/.test(w)), [
    'lead.create', 'lead.update', 'task.updateMany', 'lead.delete', 'task.update', 'task.delete',
  ]);
  assert.deepEqual((await send('wholesalers', 'GET', 200)).wholesalers, []);
  await send('wholesalers', 'POST', 200, { action: 'createAccount', name: 'Sample' });
  await send('admin/users', 'GET', 403);
  state.user.role = 'Manager';
  const start = state.reads.length;
  await send('crm', 'GET', 200, undefined, '?scope=lead');
  assert.deepEqual(state.reads[start], {});
  const fields = { username: 'newuser', fullName: 'New Hire', password: 'synthetic', role: 'Manager' };
  await send('admin/users', 'POST', 403, fields);
  await send('admin/users', 'POST', 200, { ...fields, role: 'Salesperson' });
  await send('admin/users', 'PATCH', 403, {});
  await send('admin/activity-logs', 'GET', 403);
  state.user.role = 'Super Admin';
  assert.equal((await send('admin/users', 'GET', 200)).pageSize, 10);
  await send('admin/users', 'PATCH', 200, { deviceId: 'D', status: 'Approved' });
  await send('admin/activity-logs', 'GET', 200);
  await send('auth/logout', 'POST', 200);
  await send('crm', 'GET', 401);
  assert.deepEqual(seen, new Set(Object.entries(routes).flatMap(([path, methods]) =>
    methods.map(method => method + ' ' + path))));
});

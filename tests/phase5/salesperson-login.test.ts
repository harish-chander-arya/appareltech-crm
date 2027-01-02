import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db, invoke, render, reset, state } from './isolation';
import { loginIdentifier } from '../../lib/loginIdentifier';

test('registered salesperson signs in by ID and username after device approval and password change', async () => {
  reset();
  const { hash, passwordHash, verifyPassword } = require('../../lib/security');
  const adminPassword = randomUUID();
  const admin = { ...state.user, role: 'Super Admin', passwordHash: await passwordHash(adminPassword) };
  const users = [admin];
  const settings: unknown[] = [];
  const original = randomUUID();
  let fingerprint = original;
  const devices: any[] = [{deviceId:'known', userId:admin.id, fingerprintHash:hash(original), status:'Approved'}];
  const matches = (row:any, where:any) => Object.keys(where).every(k => row[k] === where[k]);
  const sessions = new Map<string, any>();
  let cookie = '';
  require('next/headers').cookies = async () => ({
    get: () => cookie ? { value: cookie } : undefined, delete: () => { cookie = ''; },
  });
  const filter = (where: any) => users.filter(user => where.OR.some((item: any) => {
    if (item.OR) return filter(item).includes(user);
    const key = item.username ? 'username' : 'userId';
    assert.equal(item[key].mode, 'insensitive');
    return user[key].toLowerCase() === item[key].equals.toLowerCase();
  }));
  db.user = {
    findUnique: ({where}:any) => users.find(u => u.id === where.id),
    findFirst: ({where}: any) => filter(where)[0],
    findMany: ({where, take}: any) => filter(where).slice(0, take),
    create: ({data}: any) => {
      const row = { ...data, id: randomUUID(), status: 'Active' };
      users.push(row);
      return row;
    },
    update: ({where, data}: any) => Object.assign(users.find(u => u.id === where.id)!, data),
  };
  db.device = {
    findMany: ({where,select}:any) => where ? devices.filter(d=>matches(d,where)) : devices.map(d=>{
      assert(!select.fingerprintHash);
      const user = users.find(u=>u.id===d.userId)!;
      return {deviceId:d.deviceId,status:d.status,user:{userId:user.userId,username:user.username}};
    }),
    findUnique: ({where}:any) => devices.find(d=>matches(d,where)),
    create: ({data}:any) => devices.push(data),
    updateMany: ({where,data}:any) => {
      const rows = devices.filter(d=>matches(d,where));
      rows.forEach(d=>Object.assign(d,data));
      return {count:rows.length};
    },
  };
  db.salespersonSetting = { findUnique: () => null, create: ({data}: any) => settings.push(data) };
  db.session = {
    create: ({data}: any) => sessions.set(data.tokenHash, { ...data, user: users.find(u => u.id === data.userId) }),
    findUnique: ({where}: any) => sessions.get(where.tokenHash),
    deleteMany: ({where}:any) => { for(const [key,row] of sessions) if(matches(row,where)) sessions.delete(key); },
  };
  async function login(identifier: object, password: string, status = 200) {
    const response = await invoke('auth/login', 'POST', { ...identifier, password, fingerprint });
    assert.equal(response.status, status);
    const header = response.headers.get('set-cookie');
    if (status === 200) {
      assert.match(header!, /HttpOnly/i);
      cookie = header!.split(';')[0].split('=')[1];
    } else assert.equal(header, null);
    const body = await response.json();
    assert(!JSON.stringify(body).includes('passwordHash'));
    return body;
  }
  await login({username: admin.username}, adminPassword);
  const adminCookie = cookie;
  const temporary = ' ' + randomUUID() + ' ';
  const created = await invoke('admin/users', 'POST', { username: '  PilotSales  ', fullName: 'Test Seller',
    role: 'Salesperson', password: temporary, monthlyTarget: 2500 });
  assert.equal(created.status, 200);
  const { userId } = await created.json();
  assert.equal(settings.length, 1);
  const seller = users[1];
  assert.equal(seller.userId, userId);
  assert.equal(seller.username, 'pilotsales');
  assert.equal(seller.mustChangePassword, true);
  assert.equal(seller.status, 'Active');
  assert.notEqual(seller.passwordHash, temporary);
  assert(await verifyPassword(temporary, seller.passwordHash));
  cookie = '';
  assert.equal((await login({ username: '  ' }, temporary, 400)).success, false);
  await login({ username: userId }, temporary.trim(), 401);
  await login({ username: 'unknown' }, temporary, 401);
  seller.status = 'Inactive';
  await login({ username: userId }, temporary, 401);
  seller.status = 'Active';
  assert((await login({ username: userId.toLowerCase() }, temporary, 403)).pendingDevice);
  assert((await login({ userId }, temporary, 403)).pendingDevice);
  assert.equal(devices.length,2);
  fingerprint = randomUUID();
  assert((await login({userId},temporary,403)).pendingDevice);
  assert.equal(sessions.size,1);
  cookie = adminCookie;
  const queue = () => invoke('crm','GET',undefined,'?scope=devices');
  const pending = (await (await queue()).json()).devices.filter((d:any)=>d.status==='Pending');
  assert.equal(pending.length,2);
  assert(pending.every((d:any)=>d.user.userId===userId));
  const device = devices.find(d => d.userId === seller.id);
  const decide = (row:any,status:string) => invoke('admin/users','PATCH',{deviceId:row.deviceId,status});
  assert.equal((await invoke('admin/users', 'PATCH', {deviceId: device.deviceId, status: 'Approved'})).status, 200);
  assert.equal(devices[2].status,'Pending');
  assert.equal((await decide(device,'Rejected')).status,409);
  assert.equal((await decide(devices[2],'Rejected')).status,200);
  cookie = '';
  assert.match((await login({userId},temporary,403)).message,/rejected/i);
  fingerprint = original;
  assert((await login({ username: ' ' + userId + ' ' }, temporary)).mustChangePassword);
  const home = () => invoke('crm', 'GET', undefined, '?scope=home');
  assert.equal((await home()).status, 403);
  const permanent = randomUUID();
  assert.equal((await invoke('auth/change-password', 'POST', {password: permanent})).status, 200);
  const dashboard = await (await home()).json();
  assert(dashboard.personal);
  assert.equal(dashboard.user.userId, userId);
  assert.equal(dashboard.user.monthlyTarget, 2500);
  assert.match(render('dashboard', dashboard), /Salesperson dashboard/);
  assert.equal((await invoke('wholesalers')).status, 403);
  assert.equal((await invoke('admin/users')).status, 403);
  assert.equal((await invoke('crm')).status, 403);
  await invoke('auth/logout', 'POST');
  assert.equal((await home()).status, 401);
  await login({ username: seller.username }, temporary, 401);
  assert.equal((await login({ username: ' PilotSales ' }, permanent)).mustChangePassword, false);
  assert.equal((await login({ userId }, permanent)).user.userId, userId);
  const sellerCookie = cookie;
  fingerprint = randomUUID();
  assert((await login({userId},permanent,403)).pendingDevice);
  for (const role of ['Salesperson','Manager']) {
    seller.role = role;
    assert.equal((await decide(devices[3],'Approved')).status,403);
    assert.equal((await queue()).status,403);
  }
  seller.role = 'Salesperson';
  cookie = adminCookie;
  assert.equal((await decide(devices[3],'Approved')).status,200);
  await login({userId},permanent);
  const otherCookie = cookie;
  cookie = adminCookie;
  assert.equal((await decide(devices[3],'Revoked')).status,200);
  assert(!sessions.has(hash(otherCookie)));
  cookie = otherCookie;
  assert.equal((await home()).status,401);
  await login({userId},permanent,403);
  cookie = sellerCookie;
  assert.equal((await home()).status,200);
  assert.equal(devices.length,4);
  fingerprint = original;
  users.push({ ...admin, username: userId.toLowerCase() });
  await login({ username: userId }, permanent, 401);
  assert.equal((await login({ username: admin.username }, adminPassword)).user.role, 'Super Admin');
});

test('concurrent new administrator sign-ins serialize before checking for a pending request', async () => {
  reset();
  state.user.role = 'Super Admin';
  const rows: any[] = [];
  let tail = Promise.resolve();
  let locks = 0;
  db.$transaction = async (work:any, options:any) => {
    assert.equal(options.isolationLevel,'ReadCommitted');
    let release!:()=>void;
    let locked = false;
    try {
      return await work({...db,
        $queryRaw: async (sql:TemplateStringsArray,id:string) => {
          assert.match(sql.join('?'),/FOR UPDATE/);
          assert.equal(id,state.user.id);
          const prior = tail;
          tail = new Promise<void>(resolve=>{release=resolve});
          await prior;
          locks++;
          locked = true;
          return [{id}];
        },
        device: {
          findMany: () => { assert(locked); return rows; },
          create: ({data}:any) => rows.push(data),
        },
      });
    } finally { release?.(); }
  };
  const body = {username:state.user.username,password:'synthetic',fingerprint:randomUUID()};
  const results = await Promise.all([1,2,3].map(()=>invoke('auth/login','POST',body)));
  for(const response of results) {
    assert.equal(response.status,403);
    assert.equal(response.headers.get('set-cookie'),null);
    assert((await response.json()).pendingDevice);
  }
  assert.equal(locks,3);
  assert.equal(rows.length,1);
  assert.equal(rows[0].status,'Pending');
  reset();
});

test('identifier comparison treats pattern characters literally', () => {
  assert.equal(loginIdentifier(' a_b% ').OR[0].username?.equals, 'a\\_b\\%');
});

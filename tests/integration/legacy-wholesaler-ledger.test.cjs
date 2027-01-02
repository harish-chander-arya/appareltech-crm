const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Prisma } = require('@prisma/client');

const originalCookies = require('next/headers').cookies;
let actor;
let queriedAccounts;
let accountRows;
let tx;
let allocationWrites;
let allocationDeletes;

const date = new Date('2027-01-01T00:00:00.000Z');
const account = (id, salesperson, dispatches = [], payments = []) => ({
  id,
  wholesalerId: id,
  name: id,
  mobile: null,
  address: null,
  salesperson,
  notes: null,
  active: true,
  createdAt: date,
  updatedAt: date,
  dispatches,
  payments,
});
const assigned = account('WH-ARVIND', 'ARVINDSP1', [{
  id: 'dispatch-1',
  dispatchId: 'DSP-1',
  wholesalerId: 'WH-ARVIND',
  dispatchDate: date,
  invoiceNumber: 'INV-1',
  description: 'Synthetic dispatch',
  totalAmount: 100,
  notes: null,
  createdAt: date,
  allocations: [{ amount: 60 }],
}], [{
  id: 'payment-1',
  paymentId: 'PAY-1',
  wholesalerId: 'WH-ARVIND',
  paymentDate: date,
  amount: 80,
  paymentMode: 'Bank Transfer',
  reference: null,
  notes: null,
  createdAt: date,
  allocations: [{ amount: 60, dispatch: { dispatchId: 'DSP-1', invoiceNumber: 'INV-1' } }],
}]);
const other = account('WH-OTHER', 'OTHERSP1');

actor = {
  id: 'internal-arvind',
  userId: 'USR-ARVIND',
  username: 'arvindsp1',
  fullName: 'ARVINDSP1',
  role: 'Salesperson',
  status: 'Active',
  mustChangePassword: false,
  monthlyTarget: 0,
};

const db = {
  session: {
    findUnique: async () => ({ user: actor, fingerprintHash: 'synthetic-fingerprint', expiresAt: new Date(Date.now() + 60_000) }),
  },
  device: { findMany: async () => [{ status: 'Approved' }] },
  user: {
    findMany: async () => [{ fullName: 'ARVINDSP1' }, { fullName: 'OTHERSP1' }],
    findFirst: async () => ({ fullName: 'ARVINDSP1' }),
  },
  wholesaler: {
    findMany: async args => {
      queriedAccounts.push(args);
      const filter = args.where?.salesperson?.equals?.toLowerCase();
      return filter ? accountRows.filter(row => row.salesperson.toLowerCase() === filter) : accountRows;
    },
    findUnique: async () => assigned,
  },
  activityLog: { create: async () => ({}) },
  $transaction: async callback => callback(tx),
};

const dbModule = require.resolve('../../lib/db.ts');
require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db } };
require('next/headers').cookies = async () => ({ get: () => ({ value: 'synthetic-session' }) });
const ledger = require('../../app/api/wholesalers/route.ts');
const request = (url, body) => new Request(url, {
  method: body ? 'POST' : 'GET',
  ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
});

test.beforeEach(() => {
  actor = {
    id: 'internal-arvind',
    userId: 'USR-ARVIND',
    username: 'arvindsp1',
    fullName: 'ARVINDSP1',
    role: 'Salesperson',
    status: 'Active',
    mustChangePassword: false,
    monthlyTarget: 0,
  };
  queriedAccounts = [];
  accountRows = [assigned, other];
  allocationWrites = [];
  allocationDeletes = 0;
  tx = {
    wholesaler: {
      findUnique: async () => assigned,
      create: async ({ data }) => ({ ...account('WH-NEW', data.salesperson), ...data }),
    },
    wholesalerPaymentAllocation: {
      deleteMany: async () => { allocationDeletes++; },
      createMany: async ({ data }) => { allocationWrites = data; },
    },
    wholesalerDispatch: {
      count: async () => 0,
      findMany: async () => [],
      create: async ({ data }) => ({ dispatchId: data.dispatchId, totalAmount: data.totalAmount }),
    },
    wholesalerPayment: { findMany: async () => [] },
    activityLog: { create: async () => ({}) },
  };
});

test('legacy ledger filters salesperson accounts and preserves stored financial history', async () => {
  const before = assigned.dispatches[0].allocations.map(row => ({ ...row }));
  const response = await ledger.GET(request('http://localhost/api/wholesalers?account=WH-OTHER'));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.wholesalers.map(row => row.wholesalerId), ['WH-ARVIND']);
  assert.deepEqual(body.wholesalers[0].summary, {
    totalDispatched: 100,
    totalReceived: 80,
    outstanding: 40,
    advance: 20,
  });
  assert.deepEqual(assigned.dispatches[0].allocations, before);
  assert.equal(allocationDeletes, 0);
  assert.equal(queriedAccounts[0].select.dispatches.select.voidedAt, undefined);
  assert.equal(queriedAccounts[0].select.payments.select.voidedAt, undefined);

  actor = { ...actor, role: 'Manager', fullName: 'MANAGER1' };
  const managerBody = await (await ledger.GET(request('http://localhost/api/wholesalers'))).json();
  assert.deepEqual(managerBody.wholesalers.map(row => row.wholesalerId), ['WH-ARVIND', 'WH-OTHER']);

  actor = { ...actor, role: 'Super Admin', fullName: 'ADMIN1' };
  const adminBody = await (await ledger.GET(request('http://localhost/api/wholesalers'))).json();
  assert.deepEqual(adminBody.wholesalers.map(row => row.wholesalerId), ['WH-ARVIND', 'WH-OTHER']);
});

test('salesperson cannot post to another salesperson account', async () => {
  let dispatchCreates = 0;
  db.wholesaler.findUnique = async () => other;
  tx.wholesaler.findUnique = async () => other;
  tx.wholesalerDispatch.create = async () => { dispatchCreates++; };

  const response = await ledger.POST(request('http://localhost/api/wholesalers', {
    action: 'createDispatch',
    wholesalerId: 'WH-OTHER',
    dispatchDate: '2027-01-01',
    description: 'Synthetic dispatch',
    totalAmount: 10,
  }));

  assert.equal(response.status, 403);
  assert.equal(dispatchCreates, 0);
  assert.equal(allocationDeletes, 0);
  db.wholesaler.findUnique = async () => assigned;
});

test('legacy dispatch writes calculate FIFO allocations against synthetic records only', async () => {
  const dispatches = [{ id: 'dispatch-old', totalAmount: new Prisma.Decimal(100) }];
  const payments = [{ id: 'payment-old', amount: new Prisma.Decimal(120) }];
  tx.wholesaler.findUnique = async () => assigned;
  tx.wholesalerDispatch.findMany = async () => dispatches;
  tx.wholesalerPayment.findMany = async () => payments;
  tx.wholesalerDispatch.create = async ({ data }) => {
    const row = { id: 'dispatch-new', dispatchId: data.dispatchId, totalAmount: data.totalAmount };
    dispatches.push(row);
    return row;
  };

  const response = await ledger.POST(request('http://localhost/api/wholesalers', {
    action: 'createDispatch',
    wholesalerId: 'WH-ARVIND',
    dispatchDate: '2027-01-02',
    description: 'Synthetic dispatch',
    totalAmount: 50,
  }));

  assert.equal(response.status, 200);
  assert.equal(allocationDeletes, 1);
  assert.deepEqual(allocationWrites.map(row => [row.dispatchId, row.paymentId, Number(row.amount)]), [
    ['dispatch-old', 'payment-old', 100],
    ['dispatch-new', 'payment-old', 20],
  ]);
});

test.after(() => {
  require('next/headers').cookies = originalCookies;
  delete require.cache[dbModule];
});

// Synthetic, test-only Prisma boundary. Import isolation before loading any route.
import assert from 'node:assert/strict';
import { db } from './isolation';
import { Prisma } from '@prisma/client';

type Account = { id: string; wholesalerId: string; salesperson: string; name: string };
type Fact = {
  id: string; wholesalerId: string; createdAt: Date; dispatchDate?: Date; paymentDate?: Date;
  dispatchId?: string; paymentId?: string; amount?: string; totalAmount?: string;
};
type Link = { paymentId: string; dispatchId: string; amount: string };
type Event = { eventType: string; details: string; actionStatus: string; userId: string };
type Store = { accounts: Account[]; payments: Fact[]; dispatches: Fact[]; links: Link[]; events: Event[] };
type Fault = 'clear' | 'posting' | 'allocation' | 'audit' | 'commit';
type Args = Record<string, any>; // Only the subset of the Prisma call shape exercised by the route.
const copy = <T>(value: T): T => structuredClone(value);
const failure = (code: string) => new Prisma.PrismaClientKnownRequestError('synthetic conflict', {
  code, clientVersion: 'fixture',
});

// Keep persisted decimals as text so cloning cannot strip prototype methods.
function normalize(data: Args) {
  const row = { ...data };
  for (const key of ['amount', 'totalAmount']) {
    if (key in row) row[key] = String(row[key]);
  }
  return row;
}

export function syntheticLedger() {
  const initial: Store = {
    accounts: [
      { id: 'a', wholesalerId: 'A', name: 'Fixture A', salesperson: 'Example' },
      { id: 'b', wholesalerId: 'B', name: 'Fixture B', salesperson: 'Other' },
    ],
    payments: [], dispatches: [], links: [], events: [],
  };
  const log: string[] = [];
  const calls: { op: string; where: Args }[] = [];
  let fault: Fault | undefined;
  let serial = 0;
  function checkpoint(point: Fault) {
    log.push(point);
    if (fault === point) {
      fault = undefined;
      if (point === 'commit') throw failure('P2034');
      throw Error('synthetic private failure');
    }
  }
  function client(store: Store) {
    function entries(table: 'dispatches' | 'payments', date: 'dispatchDate' | 'paymentDate') {
      const rows = store[table];
      function index(where: Args) {
        calls.push({ op: table, where });
        const i = rows.findIndex(r => r.id === where.id &&
          (where.wholesalerId === undefined || r.wholesalerId === where.wholesalerId));
        if (i < 0) throw failure('P2025');
        return i;
      }
      return {
        count: ({ where }: Args) => rows.filter(r => r.wholesalerId === where.wholesalerId).length,
        findMany: ({ where, orderBy }: Args) => {
          assert.deepEqual(orderBy, [{ [date]: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]);
          return rows.filter(r => r.wholesalerId === where.wholesalerId).sort((a, b) =>
            +a[date]! - +b[date]! || +a.createdAt - +b.createdAt || a.id.localeCompare(b.id));
        },
        create: ({ data }: Args) => {
          const row = { ...normalize(data), id: 'row-' + ++serial, createdAt: new Date(serial) } as Fact;
          rows.push(row);
          checkpoint('posting');
          return row;
        },
        update: ({ where, data }: Args) => {
          const row = Object.assign(rows[index(where)], normalize(data));
          checkpoint('posting');
          return row;
        },
        delete: ({ where }: Args) => {
          const row = rows.splice(index(where), 1)[0];
          checkpoint('posting');
          return row;
        },
      };
    }
    return {
      wholesaler: {
        findUnique: ({ where }: Args) => store.accounts.find(a => a.wholesalerId === where.wholesalerId),
        findMany: ({ where }: Args) => {
          calls.push({ op: 'read', where });
          return store.accounts.filter(a => (!where.wholesalerId || a.wholesalerId === where.wholesalerId) &&
            (!where.salesperson || a.salesperson.toLowerCase() === where.salesperson.equals.toLowerCase()))
            .map(a => ({ ...a,
              dispatches: store.dispatches.filter(d => d.wholesalerId === a.id).map(d =>
                ({ ...d, allocations: store.links.filter(l => l.dispatchId === d.id) })),
              payments: store.payments.filter(p => p.wholesalerId === a.id).map(p =>
                ({ ...p, allocations: store.links.filter(l => l.paymentId === p.id) })),
            }));
        },
        create: ({ data }: Args) => {
          const row = { ...data, id: 'account-' + ++serial } as Account;
          store.accounts.push(row);
          return row;
        },
        update: ({ where, data }: Args) => Object.assign(store.accounts.find(a => a.id === where.id)!, data),
        delete: ({ where }: Args) => {
          const i = store.accounts.findIndex(a => a.id === where.id);
          if (i < 0) throw failure('P2025');
          return store.accounts.splice(i, 1)[0];
        },
      },
      user: {
        findMany: () => [{ fullName: 'Example' }, { fullName: 'Other' }],
        findFirst: ({ where }: Args) => {
          calls.push({ op: 'assignee', where });
          return ['Example', 'Other'].includes(where.fullName) ? { fullName: where.fullName } : null;
        },
      },
      wholesalerDispatch: entries('dispatches', 'dispatchDate'),
      wholesalerPayment: entries('payments', 'paymentDate'),
      wholesalerPaymentAllocation: {
        deleteMany: ({ where }: Args) => {
          calls.push({ op: 'clear', where });
          const ids = store.payments.filter(p => p.wholesalerId === where.payment.wholesalerId).map(p => p.id);
          store.links = store.links.filter(link => !ids.includes(link.paymentId));
          checkpoint('clear');
        },
        createMany: ({ data }: { data: Link[] }) => {
          store.links.push(...data.map(row => ({ ...row, amount: String(row.amount) })));
          checkpoint('allocation');
        },
      },
      activityLog: { create: ({ data }: { data: Event }) => { store.events.push(data); checkpoint('audit'); } },
    };
  }

  // Root methods dynamically use committed state. Only the transaction client sees staged rows.
  let committed = initial;
  Object.assign(db, client(committed));
  db.$transaction = async (run: (tx: ReturnType<typeof client>) => Promise<Response>, options: Args) => {
    log.push(options.isolationLevel);
    const staged = copy(committed);
    try {
      const response = await run(client(staged));
      checkpoint('commit');
      committed = staged;
      Object.assign(db, client(committed));
      return response;
    } catch (error) {
      log.push('abort');
      throw error;
    }
  };
  return { snapshot: () => copy(committed), seed: initial, calls, log, fail: (point: Fault) => { fault = point; } };
}

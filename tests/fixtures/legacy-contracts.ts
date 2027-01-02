// Load in an isolated process before importing any route.
export function denyExternalAccess() {
  function blocked(): never {
    process.exitCode = 1; // A handler may catch the exception and return a generic status.
    throw new Error('Unexpected database or network access');
  }
  globalThis.fetch = blocked;
  require('node:net').Socket.prototype.connect = blocked;
  require('node:dgram').Socket.prototype.send = blocked;
  Object.defineProperty(require('@prisma/client'), 'PrismaClient', {
    value: class { constructor() { blocked(); } },
  });
}

export function installDoubles() {
  denyExternalAccess();
  const user = {
    id: 'internal', userId: 'public', fullName: 'Example', username: 'sample',
    role: 'Salesperson', status: 'Active', mustChangePassword: false, monthlyTarget: 0,
    passwordHash: require('bcryptjs').hashSync('synthetic', 4),
  };
  const state = { signedIn: false, user, changed: false, reads: [] as unknown[], writes: [] as string[] };
  require('next/headers').cookies = async () => ({
    get: () => state.signedIn ? { value: 'synthetic-token' } : undefined,
  });

  function record(name: string) {
    return {
      findUnique: ({ where }: { where: Record<string, string> }) => ({
        salesperson: Object.values(where).includes('other') ? 'Different' : 'Example',
        status: 'Completed', stage: 'Contacted',
      }),
      findMany: ({ where }: { where: unknown }) => { state.reads.push(where); return []; },
      create: () => { state.writes.push(name + '.create'); return {}; },
      update: () => { state.writes.push(name + '.update'); return { leadId: 'L', stage: 'Contacted' }; },
      updateMany: () => { state.writes.push(name + '.updateMany'); },
      delete: () => { state.writes.push(name + '.delete'); },
      count: () => 0,
    };
  }
  const db = {
    session: {
      findUnique: () => ({ expiresAt: new Date(Date.now() + 60000), fingerprintHash: 'fixture', user }),
      create: () => ({}), deleteMany: () => { state.signedIn = false; },
    },
    user: {
      ...record('user'), findFirst: ({ where }: { where: { OR?: unknown } }) => where.OR ? null : user,
      findUnique: ({where}: {where: { id?: string }}) => where.id === user.id ? user : null,
      findMany: ({ select }: { select?: { passwordHash?: boolean } }) => select?.passwordHash ? [user] : [],
      update: ({ data }: { data: { mustChangePassword?: boolean; passwordHash?: string } }) => {
        if (data.mustChangePassword === false && data.passwordHash?.startsWith('$2')) state.changed = true;
      },
    },
    device: { ...record('device'),
      findMany: (args: {take?: number; where: object}) => args.take === 2 ? [{status: 'Approved'}] : record('device').findMany(args),
      findUnique: () => ({userId: 'owner', fingerprintHash: 'registered'}),
      updateMany: () => ({count: 1}) },
    activityLog: record('audit'), lead: record('lead'), followUp: record('task'),
    transaction: record('order'), customer: record('customer'), wholesaler: record('account'),
    salespersonSetting: { ...record('settings'), findUnique: () => null },
    wholesalerDispatch: { aggregate: () => ({ _count: 0, _sum: { totalAmount: null } }) },
    $transaction: (work: (client: unknown) => unknown) => work({...db, $queryRaw: () => [{id:user.id}]}),
  };
  const path = require.resolve('../../lib/db.ts');
  if (require.cache[path]) throw Error('Database module imported before isolation');
  require.cache[path] = { id: path, filename: path, loaded: true, exports: { db } } as NodeModule;
  return state;
}

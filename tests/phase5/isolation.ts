import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { installDoubles } from '../fixtures/legacy-contracts';

// This module belongs exclusively to the isolated Phase 5 test process.
export const state = installDoubles();
export const db = require('../../lib/db.ts').db;
const models = { ...db };
const principal = { ...state.user };
export function reset() {
  Object.assign(db, models);
  Object.assign(state.user, principal);
  state.signedIn = true;
  state.changed = false;
  state.reads.length = 0;
  state.writes.length = 0;
}

type Route = 'crm' | 'records' | 'wholesalers' | 'admin/users' | 'admin/activity-logs'
  | 'auth/login' | 'auth/change-password' | 'auth/logout';

export async function invoke(path: Route, method = 'GET', body?: object, query = ''): Promise<Response> {
  const handler = require('../../app/api/' + path + '/route.ts')[method];
  return handler(new Request('https://fixture.invalid/api/' + path + query, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  }));
}

export async function call(path: Route, method = 'GET', body?: object, status = 200, query = '') {
  const result = await invoke(path, method, body, query);
  assert.equal(result.status, status, method + ' ' + path);
  return result.json();
}

// Compile the existing TSX in memory. Seed only three initial hook values.
// Fail explicitly if a hook changes. All projections and JSX run from the real source.
function compileWorkspace() {
  let source = readFileSync('app/components/crm-app.tsx', 'utf8');
  for (const [original, seeded] of [
    ['[data, setData] = useState<Data>(null)', '[data, setData] = useState<Data>(fixture.data)'],
    ['[checkingSession, setCheckingSession] = useState(true)', '[checkingSession, setCheckingSession] = useState(false)'],
    ["[query, setQuery] = useState('')", '[query, setQuery] = useState(fixture.query)'],
  ]) {
    assert.equal(source.split(original).length, 2, 'Review changed workspace hook: ' + original);
    source = source.replace(original, seeded);
  }
  const { outputText } = ts.transpileModule(source, {
    fileName: 'crm-app.tsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const load = (name: string) => {
    if (name === 'next/navigation') return { usePathname: () => null };
    if (name === './ApprovalDashboard') return require('../../app/components/ApprovalDashboard');
    if (name === '@/components/WorkspaceVisuals') return require('../../components/WorkspaceVisuals');
    assert(['react', 'react/jsx-runtime', 'lucide-react'].includes(name), 'Review new UI dependency');
    return require(name);
  };
  const factory = new Function('exports', 'require', 'fixture', outputText + '\nreturn exports.default;');
  return (tab: string, data: object, query = '') => {
    const component = factory({}, load, { data, query });
    return renderToStaticMarkup(createElement(component, { initialTab: tab }));
  };
}

export const render = compileWorkspace();

type Row = Record<string, any>;
type Mutation = { data: Row; where: Row };

export function ledgerDouble() {
  const account = { id: 'account', wholesalerId: 'W', salesperson: 'Example' };
  const dispatches: Row[] = [], payments: Row[] = [], links: Row[] = [];
  const events: string[] = [];
  const isolation: string[] = [];
  let sequence = 0, clears = 0;
  function entries(rows: Row[], date: string) {
    function index(where: Row) {
      const i = rows.findIndex(r => r.id === where.id && r.wholesalerId === where.wholesalerId);
      assert(i >= 0, 'expected scoped row');
      return i;
    }
    return {
      count: () => rows.length,
      create: ({ data }: Mutation) => {
        const row = { ...data, id: String(++sequence), createdAt: sequence };
        rows.push(row);
        return row;
      },
      update: ({ data, where }: Mutation) => Object.assign(rows[index(where)], data),
      delete: ({ where }: Mutation) => rows.splice(index(where), 1)[0],
      findMany: ({ orderBy, where }: Row) => {
        assert.equal(where.wholesalerId, account.id);
        assert.deepEqual(orderBy, [{ [date]: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]);
        return [...rows].sort((a, b) => a[date] - b[date] || a.createdAt - b.createdAt);
      },
    };
  }
  db.$transaction = (run: (tx: unknown) => unknown, options: Row) => {
    isolation.push(options.isolationLevel);
    return run(db);
  };
  db.activityLog = { create: ({ data }: Mutation) => events.push(data.eventType) };
  db.wholesaler = {
    findUnique: () => account,
    findMany: ({ include, where }: Row) => {
      assert.equal(where.salesperson.equals, 'Example');
      assert.equal(include.dispatches.orderBy[0].dispatchDate, 'desc');
      assert.equal(include.payments.orderBy[0].paymentDate, 'desc');
      return [{ ...account,
        dispatches: dispatches.map(d => ({ ...d, allocations: links.filter(l => l.dispatchId === d.id) })),
        payments: payments.map(p => ({ ...p, allocations: links.filter(l => l.paymentId === p.id) })),
      }];
    },
  };
  db.wholesalerDispatch = entries(dispatches, 'dispatchDate');
  db.wholesalerPayment = entries(payments, 'paymentDate');
  db.wholesalerPaymentAllocation = {
    deleteMany: ({ where }: Row) => {
      assert.equal(where.payment.wholesalerId, account.id);
      links.length = 0;
      clears++;
    },
    createMany: ({ data }: { data: Row[] }) => links.push(...data),
  };
  return { account, events, isolation, clears: () => clears,
    allocations: () => links.map(l => [l.paymentId, l.dispatchId, Number(l.amount)]) };
}

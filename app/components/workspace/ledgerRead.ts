import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { Viewer } from '@/lib/workspace/contracts';
import { SessionChanged } from './commands';
import { privateJson, ReadUnavailable, LedgerFailure } from './useModuleRead';

const amount = z.string();
const optional = z.string().nullish();
const issues = z.array(z.string());
const summary = z.object({
  totalDispatched: amount, totalReceived: amount, totalAllocated: amount,
  outstanding: amount, advance: amount, netBalance: amount, rawOutstanding: amount, rawAdvance: amount,
}).nullable();
const card = z.object({
  wholesalerId: z.string(), name: z.string(), salesperson: z.string(), active: z.boolean(),
  ownershipStatus: z.enum(['unverified', 'unassigned']).optional(),
  serviceable:z.boolean().optional(),createdAt:optional,updatedAt:optional,
  address: optional, mobile: optional, notes: optional, dispatchCount: z.number(), paymentCount: z.number(),
  issues, summary,
});
const base = z.object({ readAt: z.string(), revision: z.string().min(1), accessKey: z.string().min(1) });
const page = base.extend({ total: z.number().int().nonnegative(), next: z.string().nullable(), issues });
export const portfolio = page.extend({ section: z.literal('list'), count: z.number(), summary, rows: z.array(card) });
export const overview = base.extend({ section: z.literal('overview'), account: card });
const entry = z.object({ issues, allocatedAmount: amount.nullable(), rawResidual: amount.nullable(),notes:optional,createdAt:optional });
export const history = z.discriminatedUnion('section', [
  page.extend({ section: z.literal('dispatches'), rows: z.array(entry.extend({
    dispatchId: z.string(), invoiceNumber: optional, dispatchDate: z.string(), description: z.string(),
    totalAmount: amount, outstanding: amount.nullable(),
  })) }),
  page.extend({ section: z.literal('payments'), rows: z.array(entry.extend({
    paymentId: z.string(), paymentDate: z.string(), paymentMode: optional, reference: optional,
    amount, advanceAmount: amount.nullable(),
  })) }),
]);
export const allocations = page.extend({ section: z.enum(['allocations','links']), total: z.number().nullable(),
  rows: z.array(z.object({ amount: amount.nullable(), issues,createdAt:optional,
    dispatch: z.object({ dispatchId: z.string(), invoiceNumber: optional }),
    payment: z.object({ paymentId: z.string(),reference:optional }),
  })) });
export type Card = z.infer<typeof card>;
export type Access = { user: Viewer; expire: () => void; unavailable: (reason?: string) => void;
  revision?: string; accountAccess?: string };
export type Position = { query: string; cursors: string[] };
const first: Position = { query: '', cursors: [] };

export function rupees(value?: string | null) {
  if (value == null) return 'Unavailable';
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return 'Invalid amount (' + value + ')';
  const whole = BigInt(match[2]).toLocaleString('en-IN');
  return (match[1] ? '−' : '') + '₹' + whole + '.' + (match[3] ?? '').padEnd(2, '0');
}

export function day(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : 'Invalid date';
}

const changed = 'The ledger changed or the page expired. Reload the portfolio to see compatible balances and histories.';
const incomplete = 'Incomplete projection. The read limit was exceeded. Balances and allocations cannot be confirmed.';

export function checkResource(raw: unknown, url: string, revision?: string) {
  const [resource, args] = url.split('?');
  const params = new URLSearchParams(args);
  const account = resource === 'wholesalers' ? null : decodeURIComponent(resource.slice('wholesalers/'.length));
  const section = params.get('section') ?? (account === null ? 'list' : 'overview');
  const info = z.object({ accountId: z.string().nullable(), section: z.string(), revision: z.string().min(1),
    dispatch: z.string().nullable(), payment: z.string().nullable(), after: z.string().nullable() }).parse(raw);
  if (info.section !== section || info.accountId !== account || info.dispatch !== params.get('dispatch') ||
    info.payment !== params.get('payment') || info.after !== params.get('after')) throw new ReadUnavailable();
  if (revision && revision !== info.revision) throw new LedgerFailure(409, null, null);
  if (section === 'overview' && overview.parse(raw).account.wholesalerId !== account) throw new ReadUnavailable();
  if (section === 'allocations') {
    const trace = allocations.parse(raw);
    if (trace.rows.some(r => (info.dispatch !== null && r.dispatch.dispatchId !== info.dispatch) ||
      (info.payment !== null && r.payment.paymentId !== info.payment))) throw new ReadUnavailable();
  }
}

export function useLedgerRead<T extends { revision: string; accessKey: string }>({ user, expire, unavailable, revision, accountAccess }: Access, path: string,
  schema: { parse: (raw: unknown) => T }, active = true) {
  // Only commit the requested page and its cursor stack together on success.
  const [state, set] = useState<{ data?: T; loading: boolean; failed: boolean; position: Position }>(
    { loading: true, failed: false, position: first });
  const lastAccess = useRef<string | undefined>(undefined);
  const pending = useRef(first);
  const flight = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const run = useCallback(async (position: Position) => {
    if (flight.current) return;
    clearTimeout(timer.current);
    pending.current = position;
    const controller = new AbortController();
    flight.current = controller;
    set(prev => ({ ...prev, loading: true }));
    const cursor = position.cursors.at(-1);
    const url = cursor ? path + (path.includes('?') ? '&' : '?') + 'after=' + encodeURIComponent(cursor) : path;
    try {
      const raw = await privateJson(url, user, controller.signal, position.query);
      if (controller.signal.aborted) return;
      checkResource(raw, url, revision);
      const data = schema.parse(raw);
      if (accountAccess && accountAccess !== data.accessKey) throw new ReadUnavailable();
      lastAccess.current = data.accessKey;
      set({ data, loading: false, failed: false, position });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof SessionChanged) return expire();
      if (error instanceof ReadUnavailable) return unavailable();
      if (error instanceof LedgerFailure) {
        if (error.status === 422) return unavailable(incomplete);
        if (error.status === 409 || (error.status === 400 && cursor)) return unavailable(changed);
        if (error.code === 'DATABASE_UNAVAILABLE')
          return unavailable('The database is temporarily unavailable. Retry your authorized portfolio.');
        if (error.code === 'LEDGER_SCHEMA_UNAVAILABLE')
          return unavailable('Wholesaler history is unavailable because required ledger storage is not installed. Retry after your administrator completes the approved database setup.');
        if (error.code === 'OWNERSHIP_OFFLINE')
          return unavailable('Ownership verification is unavailable. Wholesaler accounts remain restricted until the approved ownership setup is ready.');
        if (error.code === 'OWNERSHIP_NOT_VERIFIED')
          return unavailable('Ownership has not been verified by a Super Admin. This account remains restricted.');
        const expected = accountAccess ?? lastAccess.current;
        if (error.status === 500 && error.proof && (!expected || error.proof === expected)) {
          set(prev => ({ ...prev, loading: false, failed: true }));
          return;
        }
      }
      // No verified session/scope proof, malformed response or network loss.
      unavailable();
    } finally {
      if (flight.current === controller) flight.current = null;
    }
  }, [user, path, schema, expire, unavailable, revision, accountAccess]);
  const retry = useCallback(() => { void run(pending.current); }, [run]);
  useLayoutEffect(() => {
    if (!active) {
      lastAccess.current = undefined;
      set({ loading: true, failed: false, position: first });
      return;
    }
    let mounted = true;
    queueMicrotask(() => { if (mounted) retry(); });
    return () => {
      mounted = false;
      clearTimeout(timer.current);
      flight.current?.abort();
      flight.current = null;
    };
  }, [retry, active]);
  useEffect(() => {
    if (!active) return;
    window.addEventListener('focus', retry);
    return () => window.removeEventListener('focus', retry);
  }, [active, retry]);
  function search(query: string) {
    flight.current?.abort();
    flight.current = null;
    clearTimeout(timer.current);
    pending.current = { query, cursors: [] };
    set(prev => ({ ...prev, loading: true, failed: false }));
    timer.current = setTimeout(retry, 250);
  }
  function move(next: string | null) {
    const { query, cursors } = state.position;
    void run({ query, cursors: next ? [...cursors, next] : cursors.slice(0, -1) });
  }
  return { ...state, retry, search, move };
}

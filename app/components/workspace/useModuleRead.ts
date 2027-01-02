'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { dashboard, recent, type DashboardData, type Viewer } from '@/lib/workspace/contracts';
import { SessionChanged } from './commands';

export class ReadUnavailable extends Error {}
export class LedgerFailure extends Error {
  constructor(readonly status: number, readonly proof: string | null, readonly code: string | null) {
    super('Ledger read failed');
  }
}

export async function privateJson(path: string, user: Viewer, signal: AbortSignal, query = '',
  {customer,filter}: {customer?:string;filter?:string} = {}) {
  const adminLedger = user.ledgerBinding && path.startsWith('wholesalers');
  const response = await fetch(adminLedger ? '/api/admin/ledger' + path.slice('wholesalers'.length)
    : (user.salesBinding ? '/api/salesperson/' : '/api/workspace/') + path, {
    cache: 'no-store', signal,
    headers: { ...(user.salesBinding && { 'X-Sales-Session': user.salesBinding }),
      ...(adminLedger && { 'X-Sales-Session': user.ledgerBinding! }),
      ...(customer && { 'X-Customer': encodeURIComponent(customer) }),
      ...(filter && { 'X-Sales-Filter': filter }),
      ...(query && { [path.startsWith('dashboard') ? 'X-Order-Search' : 'X-Record-Search']: encodeURIComponent(query) }) },
  });
  if (response.status === 401 || response.status === 403) throw new SessionChanged();
  if (response.status === 404 && path.startsWith('wholesalers')) throw new ReadUnavailable();
  if (!response.ok && path.startsWith('wholesalers')) {
    const body = await response.json().catch(() => null);
    const codes = ['DATABASE_UNAVAILABLE', 'LEDGER_SCHEMA_UNAVAILABLE', 'OWNERSHIP_NOT_VERIFIED', 'OWNERSHIP_OFFLINE'];
    const code = typeof body?.code === 'string' && codes.includes(body.code) ? body.code : null;
    throw new LedgerFailure(response.status, response.headers.get('X-Ledger-Access'), code);
  }
  if (!response.ok) throw new Error('Read failed');
  const json = await response.json();
  if (json?.viewer?.userId !== user.userId || json.viewer.role !== user.role ||
      json.viewer.fullName !== user.fullName) throw new SessionChanged();
  return json;
}

export type ReadState = { data?: DashboardData; loading: boolean; failed: boolean; ordersFailed?: boolean };
export function readFailure(previous: ReadState, error: unknown, ordersOnly = false): ReadState {
  if (error instanceof SessionChanged) return { loading: false, failed: false };
  if (ordersOnly) return { ...previous, loading: false, failed: false, ordersFailed: true };
  return { ...previous, loading: false, failed: true };
}

export function useModuleRead(user: Viewer, expire: () => void) {
  const [state, setState] = useState<ReadState>({ loading: true, failed: false });
  const [query, setQuery] = useState('');
  const current = useRef<AbortController | null>(null);
  const search = useRef('');
  const needsTotals = useRef(true);
  const read = useCallback(async (full: boolean) => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    needsTotals.current ||= full;
    const ordersOnly = !needsTotals.current;
    setState(prev => ({ ...prev, loading: true, failed: false }));
    try {
      const path = ordersOnly ? 'dashboard?section=orders' : 'dashboard';
      const json = await privateJson(path, user, controller.signal, search.current);
      if (controller.signal.aborted) return;
      if (ordersOnly) {
        const { orders } = recent.parse(json);
        setState(prev => ({ data: prev.data && { ...prev.data, orders }, loading: false, failed: false }));
      } else {
        const data = dashboard.parse(json);
        needsTotals.current = false;
        setState({ data, loading: false, failed: false });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setState(prev => readFailure(prev, error, ordersOnly));
      if (error instanceof SessionChanged) expire();
    } finally {
      if (current.current === controller) current.current = null;
    }
  }, [user, expire]);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useCallback(() => {
    clearTimeout(timer.current);
    void read(true);
  }, [read]);
  useEffect(() => {
    // Skip the discarded mount during development Strict Mode effect replay.
    let mounted = true;
    queueMicrotask(() => { if (mounted) refresh(); });
    const restore = (event: PageTransitionEvent) => { if (event.persisted) expire(); };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', restore);
    return () => {
      mounted = false;
      clearTimeout(timer.current);
      current.current?.abort();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', restore);
    };
  }, [refresh, expire]);

  function changeQuery(value: string) {
    search.current = value;
    setQuery(value);
    current.current?.abort();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void read(false), 250);
  }
  function retryOrders() {
    if (needsTotals.current || (current.current && !current.current.signal.aborted)) return;
    clearTimeout(timer.current);
    void read(false);
  }
  return { ...state, query, changeQuery, refresh, retryOrders };
}

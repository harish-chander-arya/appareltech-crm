'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import type { SalesTab, Viewer } from '@/lib/workspace/contracts';
import { Navigation } from './Navigation';
import { Dashboard, RecordDialog, salesViews, Wholesalers } from './registry';
import { useModuleRead } from './useModuleRead';
import { command } from './commands';
import ModuleBoundary from './ModuleBoundary';
import { Loading, ReadError } from './ModuleStatus';
import type { RecordTab } from '@/lib/workspace/recordPages';
import RecordWorkspace from './RecordWorkspace';

export default function PrivateShell({ user, tab = 'dashboard', paired, salesTabs = [] }: {
  user: Viewer; tab?: RecordTab | SalesTab | 'dashboard' | 'wholesalers'; paired?: boolean; salesTabs?: SalesTab[];
}) {
  const [hidden, setHidden] = useState(false);
  const [message, setMessage] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const lock = useRef(false);
  const expire = useCallback(() => {
    setHidden(true);
    window.location.reload();
  }, []);
  async function logout() {
    if (lock.current) return;
    lock.current = true;
    setSigningOut(true);
    try {
      await command('auth/logout');
      expire();
    } catch {
      setMessage('Sign out failed. Please retry.');
      setSigningOut(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    const visibility = () => {
      if (document.hidden) setHidden(true);
      else window.location.reload();
    };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) expire(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pageshow', restore);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pageshow', restore);
    };
  }, [expire]);
  if (hidden) return <Loading />;
  const shared = { user, expire, signingOut, logout, logoutError: message };
  if (tab === 'wholesalers') return <div className="min-h-screen">
    <Navigation {...{ user, tab, logout }} busy={signingOut} />
    <main className="lg:ml-[238px] p-4 pb-28 sm:p-6 sm:pb-28 lg:pb-8 xl:p-8 max-w-[1800px]">
      {message && <p role="alert">{message}</p>}
      <ModuleBoundary key={JSON.stringify(user)} retry={() => {}}>
        <Suspense fallback={<Loading />}>
          {signingOut ? <Loading /> : <Wholesalers user={user} expire={expire} />}
        </Suspense>
      </ModuleBoundary>
    </main>
  </div>;
  if (tab === 'customers' || tab === 'vip' || tab === 'team')
    return <SalesShell {...shared} initial={tab} tabs={salesTabs} />;
  if (tab !== 'dashboard') return <RecordWorkspace {...shared} initial={tab} paired={paired} />;
  return <DashboardShell {...shared} />;
}

function SalesShell({ user, initial, tabs, logout, expire, signingOut, logoutError }: {
  user: Viewer; initial: SalesTab; tabs: SalesTab[]; logout: () => void; expire: () => void;
  signingOut: boolean; logoutError: string;
}) {
  const [tab, setTab] = useState(initial);
  const [query, setQuery] = useState('');
  const [due, setDue] = useState<number>();
  const [refresh, setRefresh] = useState(0);
  const [orders, setOrders] = useState(0);
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<{ id?: string }>();
  const reload = () => setRefresh(n => n + 1);
  const order = tab === 'customers';
  const View = salesViews[tab];
  function switchTab(next: SalesTab) {
    setDialog(undefined);
    setNotice('');
    setTab(next);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    function pop() {
      const next = tabs.find(t => location.pathname === '/' + t);
      if (next) switchTab(next);
    }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) expire(); };
    const focus = () => { if (!dialog) reload(); };
    window.addEventListener('popstate', pop);
    window.addEventListener('pageshow', restore);
    window.addEventListener('focus', focus);
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('focus', focus);
    };
  }, [tabs, dialog, expire]);
  return <div className="min-h-screen">
    <Navigation {...{ user, tab, due, logout }} busy={signingOut} visitSales={next => {
      if (!tabs.includes(next)) return false;
      window.history.pushState(null, '', '/' + next);
      switchTab(next);
      return true;
    }} />
    <main className="lg:ml-[238px] p-4 pb-28 sm:p-6 sm:pb-28 xl:p-8 max-w-[1800px]">
      <header className="flex flex-wrap items-center justify-between gap-3 mb-7">
        <div><p className="text-[10px] uppercase tracking-widest text-zinc-400">Wholesale Printing &amp; Machinery CRM · {new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
          <h1 className="text-2xl font-bold">{{ customers: 'Customer 360°', vip: 'VIP & Repeat', team: 'Sales Team' }[tab]}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tab !== 'team' && <input aria-label="Search records" placeholder="Search records..." className="field max-w-48"
            value={query} onChange={event => setQuery(event.target.value)} />}
          <button className="btn border" onClick={reload}>Refresh</button>
          <button className="btn btn-primary" disabled={signingOut || !!dialog}
            onClick={() => { setNotice(''); setDialog({}); }}><Plus size={15} /> Add {order ? 'Order' : 'Lead'}</button>
        </div>
      </header>
      {(logoutError || notice) && <p role="status" className="mb-3">{logoutError || notice}</p>}
      <ModuleBoundary key={tab} retry={reload}>
        <Suspense fallback={<Loading />}>
          <View {...{ user, expire, refresh, orders, setDue }} query={tab === 'team' ? '' : query}
            edit={id => { setNotice(''); setDialog({ id }); }} />
        </Suspense>
      </ModuleBoundary>
      {dialog && <ModuleBoundary retry={() => setDialog(undefined)}>
        <Suspense fallback={<Loading />}>
          <RecordDialog user={user} order={order} id={dialog.id} expire={expire} close={() => setDialog(undefined)}
            recheck={reload} saved={() => {
              setDialog(undefined);
              setNotice(order ? 'Order saved.' : 'Lead saved.');
              if (order) setOrders(n => n + 1);
              else reload();
            }} />
        </Suspense>
      </ModuleBoundary>}
    </main>
  </div>;
}

function DashboardShell({ user, expire, signingOut, logout, logoutError }: {
  user: Viewer; expire: () => void; signingOut: boolean; logout: () => void; logoutError: string;
}) {
  const [dialog, setDialog] = useState(false);
  const [message, setMessage] = useState('');
  const view = useModuleRead(user, expire);
  const summary = view.data?.summary;
  return <div className="min-h-screen">
    <Navigation user={user} due={summary && summary.overdue + summary.today} logout={logout} busy={signingOut} />
    <main className="lg:ml-[238px] p-4 pb-28 sm:p-6 sm:pb-28 lg:pb-8 xl:p-8 max-w-[1800px]">
      <header className="flex flex-wrap items-center justify-between gap-3 mb-7">
        <div><div className="text-[10px] tracking-[.15em] uppercase text-zinc-400 font-bold">
          Wholesale Printing &amp; Machinery CRM · {new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}
        </div><h1 className="text-2xl font-bold">Executive</h1></div>
        <div className="flex items-center gap-2 flex-wrap">
          <input className="field max-w-48" aria-label="Search orders" placeholder="Search orders..."
            value={view.query} onChange={e => view.changeQuery(e.target.value)} />
          <button className="btn border bg-white" aria-label="Refresh" disabled={view.loading} onClick={view.refresh}>
            <RefreshCw size={14} className={view.loading ? 'animate-spin' : ''} />
          </button>
          <button className="btn btn-primary" disabled={signingOut || dialog} onClick={() => {
            setMessage('');
            setDialog(true);
          }}><Plus size={15} /> Add Lead</button>
        </div>
      </header>
      {(signingOut || message || logoutError) && <p className="mb-3 text-sm" role="status">{signingOut ? 'Signing out...' : logoutError || message}</p>}
      {view.failed && <ReadError retry={view.refresh} />}
      <ModuleBoundary key={user.userId + '/dashboard'} retry={view.refresh}>
        <Suspense fallback={<Loading />}>
          <Dashboard data={view.data} loading={view.loading}
            retryOrders={view.ordersFailed && !view.failed ? view.retryOrders : undefined} />
        </Suspense>
      </ModuleBoundary>
      {dialog && <ModuleBoundary retry={() => setDialog(false)}>
        <Suspense fallback={<Loading />}>
          <RecordDialog user={user} expire={expire} recheck={view.refresh} close={() => setDialog(false)} saved={() => {
            setDialog(false);
            setMessage('Lead saved.');
            view.refresh();
          }} />
        </Suspense>
      </ModuleBoundary>}
    </main>
  </div>;
}

'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { stages, type Viewer } from '@/lib/workspace/contracts';
import { recordPage, type RecordPage, type RecordTab } from '@/lib/workspace/recordPages';
import { Navigation } from './Navigation';
import { Loading, ReadError } from './ModuleStatus';
import ModuleBoundary from './ModuleBoundary';
import { Followups, Pipeline, RecordDialog } from './registry';
import { privateJson } from './useModuleRead';
import { changeRecord, runOnce, salesIntent, saveSalesRecord, SessionChanged } from './commands';

export type RecordActions = {
  busy: boolean; edit: (id: string) => void; remove: (id: string) => void;
  change: (id: string, stage?: string) => void;
};
type Target = { stage?: string; after?: string; history: string[] };
const first: Target = { history: [] };

export function mergePage(previous: RecordPage | undefined, page: RecordPage, stage?: string): RecordPage {
  if (!stage) return page;
  if (previous?.tab !== 'pipeline' || page.tab !== 'pipeline' || page.columns[0].stage !== stage) throw new Error();
  const incoming = page.columns[0];
  return { ...page, columns: previous.columns.map(column => {
    if (column.stage !== stage) return column;
    const rows = new Map(column.rows.map(row => [row.leadId, row]));
    for (const row of incoming.rows) rows.set(row.leadId, row);
    return { ...column, rows: [...rows.values()], next: incoming.next };
  }) };
}

export default function RecordWorkspace({ user, initial, paired, expire, signingOut, logout, logoutError }: {
  user: Viewer; initial: RecordTab; paired?: boolean; expire: () => void;
  signingOut: boolean; logout: () => void; logoutError: string;
}) {
  const [tab, setTab] = useState(initial);
  const [query, setQuery] = useState('');
  const [due, setDue] = useState<number>();
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => { if (event.persisted) expire(); };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, [expire]);
  useEffect(() => {
    if (!paired) return;
    const pop = () => {
      const path = location.pathname.slice(1);
      if (path === 'pipeline' || path === 'followups') setTab(path);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [paired]);
  return <div className="min-h-screen">
    <Navigation user={user} tab={tab} due={due} logout={logout} busy={writing || signingOut}
      navigate={paired ? next => {
        if (writing) return;
        window.history.pushState(null, '', '/' + next);
        setTab(next);
        window.scrollTo(0, 0);
      } : undefined} />
    <main className="lg:ml-[238px] p-4 pb-28 sm:p-6 sm:pb-28 xl:p-8 max-w-[1800px]">
      {logoutError && <p role="alert">{logoutError}</p>}
      <Records key={tab} {...{ user, tab, query, setQuery, expire, setDue, writing, setWriting, signingOut }} />
    </main>
  </div>;
}

export function Records({ user, tab, query, setQuery, expire, setDue, writing, setWriting, signingOut }: {
  user: Viewer; tab: RecordTab; query: string; setQuery: (s: string) => void; expire: () => void;
  setDue: (n: number) => void; writing: boolean; setWriting: (b: boolean) => void; signingOut: boolean;
}) {
  const task = tab === 'followups';
  const [filter,setFilter] = useState('');
  const [data, setData] = useState<RecordPage>();
  const [history, setHistory] = useState<string[]>([]);
  const [target, setTarget] = useState(first);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<{ id?: string }>();
  const lock = useRef(false);
  const current = useRef<AbortController | null>(null);
  const delay = useRef(false);
  function load(next = first, debounce = false) {
    current.current?.abort();
    delay.current = debounce;
    setLoading(true);
    setFailed(false);
    setTarget({ ...next });
  }
  useEffect(() => {
    const controller = new AbortController();
    current.current = controller;
    const params = new URLSearchParams();
    if (target.stage) params.set('stage', target.stage);
    else if (filter && !task) params.set('stage',filter);
    if (target.after) params.set('after', target.after);
    const timer = setTimeout(async () => {
      try {
        const json = await privateJson(tab + (params.size ? '?' + params : ''), user, controller.signal, query,
          { filter:task?filter:undefined });
        if (controller.signal.aborted) return;
        const page = recordPage.parse(json);
        if (page.tab !== tab) throw new Error();
        if (page.tab === 'followups' && !page.rows.length && target.history.length) {
          load();
          return;
        }
        setData(mergePage(data, page, target.stage));
        setHistory(target.history);
        setDue(page.today + page.overdue);
        setLoading(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof SessionChanged) return expire();
        setFailed(true);
        setLoading(false);
      }
    }, delay.current ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
    // Each target captures the last committed page. Updating data must not start another read.
  }, [target, tab, query, user, expire, setDue, filter, task]);
  useEffect(() => {
    function refresh() { if (!dialog && !lock.current && !loading && !failed) load(); }
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [dialog, loading, failed]);

  const busy = loading || writing || signingOut || !!dialog;
  function mutate(id: string, patch?: { stage: string } | { status: 'Completed' }) {
    if (busy || failed || (!patch && !confirm('Delete this record?'))) return;
    void runOnce(lock, async () => {
      setWriting(true);
      setNotice('');
      try {
        if (user.salesBinding) {
          await saveSalesRecord(user.salesBinding,{ id, key:salesIntent(),
            type:patch ? (task?'complete':'stage') : (task?'deleteTask':'deleteLead'),
            data:task ? undefined : patch });
        } else await changeRecord(task ? 'followUp' : 'lead', id, patch);
        setNotice(patch ? 'Record saved.' : 'Record deleted.');
      } catch (error) {
        if (error instanceof SessionChanged) return expire();
        setNotice('Change could not be confirmed. Check the latest records before trying again.');
      } finally { setWriting(false); }
      load();
    });
  }
  const actions: RecordActions = {
    busy: busy || failed, edit: id => setDialog({ id }), remove: id => mutate(id),
    change: (id, stage) => mutate(id, task ? { status: 'Completed' } : { stage: stage! }),
  };
  return <>
    <header className="flex flex-wrap items-center justify-between gap-3 mb-7">
      <div><p className="text-[10px] uppercase tracking-widest text-zinc-400">Wholesale Printing &amp; Machinery CRM · {new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
        <h1 className="text-2xl font-bold">{task ? 'Follow-ups' : 'Lead Pipeline'}</h1></div>
      <div className="flex flex-wrap items-center gap-2">
        {user.salesBinding && <select className="field max-w-48" aria-label={task?'Task filter':'Stage filter'}
          disabled={writing} value={filter} onChange={e=>{setFilter(e.target.value);setData(undefined);load();}}>
          <option value="">{task?'All follow-ups':'All stages'}</option>
          {task ? Object.entries({open:'Open',today:'Due today',overdue:'Overdue',completed:'Completed'}).map(
            ([value,label])=><option key={value} value={value}>{label}</option>) :
            stages.map(stage=><option key={stage}>{stage}</option>)}
        </select>}
        <input className="field max-w-48" aria-label="Search records" placeholder="Search records..."
          disabled={writing} value={query} onChange={e => { setQuery(e.target.value); load(first, true); }} />
        <button className="btn border" disabled={busy} onClick={() => load()}>Refresh</button>
        <button className="btn btn-primary" disabled={busy} onClick={() => { setNotice(''); setDialog({}); }}>
          Add {task ? 'Follow-up' : 'Lead'}
        </button>
      </div>
    </header>
    {user.salesBinding && task && data && <p className="mb-4 text-sm text-zinc-600">
      All open follow-ups · <strong>{data.overdue} overdue</strong> · {data.today} due today
    </p>}
    {notice && <p role="status" className="mb-3">{notice}</p>}
    {failed && <ReadError retry={() => load(target)} />}
    {loading && <Loading />}
    <ModuleBoundary retry={() => load()}>
      <Suspense fallback={<Loading />}>
        {data?.tab === 'pipeline' && <Pipeline board={data} actions={actions} personal={!!user.salesBinding}
          more={(stage, after) => load({ stage, after, history: [] })} />}
        {data?.tab === 'followups' && <Followups tasks={data} actions={actions} page={history.length}
          previous={() => load({ history: history.slice(0, -1), after: history[history.length - 2] })}
          next={() => { if (data.next) load({ history: [...history, data.next], after: data.next }); }} />}
      </Suspense>
    </ModuleBoundary>
    {dialog && <ModuleBoundary retry={() => setDialog(undefined)}>
      <Suspense fallback={<Loading />}>
        <RecordDialog user={user} task={task} id={dialog.id} expire={expire} close={() => setDialog(undefined)}
          recheck={() => load()} saved={() => { setDialog(undefined); setNotice('Record saved.'); load(); }} />
      </Suspense>
    </ModuleBoundary>}
  </>;
}

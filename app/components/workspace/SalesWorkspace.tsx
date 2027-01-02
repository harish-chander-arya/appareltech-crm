'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import type { Viewer } from '@/lib/workspace/contracts';
import { Navigation } from './Navigation';
import { Dashboard, Wholesalers, RecordDialog, salesViews } from './registry';
import { Records } from './RecordWorkspace';
import { SalesListPanel } from './PagedTable';
import ModuleBoundary from './ModuleBoundary';
import { Loading, ReadError } from './ModuleStatus';
import { useModuleRead } from './useModuleRead';

type Props = {user: Viewer; tab: string; logout: () => void; busy:boolean; error:string; reset:()=>void};
type Shared = { user: Viewer; expire:()=>void; setDue:(n:number)=>void };
const actions = {lead:'Lead', followUp:'Follow-up', wholesaler:'Wholesaler', transaction:'Order'};
type Kind = keyof typeof actions;

export default function SalesWorkspace({ user, tab, logout, busy, error, reset }: Props) {
  const [locked,setLocked] = useState(false);
  const expire = useCallback(()=>setLocked(true),[]);
  const [due,setDue] = useState<number>();
  const [writing,setWriting] = useState(false);
  const [query,setQuery] = useState('');
  useEffect(()=>{setQuery('');},[tab]);
  if (locked || !user.salesBinding || user.role!=='Salesperson') return <main className="min-h-screen grid place-items-center p-5">
    <section className="panel space-y-3 p-6 max-w-md"><h1 className="font-bold">Workspace unavailable</h1>
      <p role="alert">Your session or sales profile could not be verified. Retry or contact your administrator.</p>
      <button className="btn border" onClick={reset}>Retry</button>
      <button className="btn border" onClick={logout} disabled={busy}>Sign out</button></section></main>;
  const shared = {user,expire,setDue};
  return <div className="min-h-screen" onClick={event=>{
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = (event.target as Element).closest('a');
    if (!link || link.origin!==location.origin || !/^\/(dashboard|pipeline|followups|vip|customers|wholesalers)$/.test(link.pathname)) return;
    event.preventDefault();
    if (writing || busy) return;
    window.history.pushState(null,'',link.pathname);
    window.scrollTo(0,0);
  }}>
    <Navigation user={user} tab={tab} due={due} logout={logout} busy={busy || writing}/>
    <main className="lg:ml-[238px] max-w-[1800px] p-4 sm:p-6 xl:p-8 pb-32 sm:pb-32 lg:pb-8">
      {error && <p className="text-rose-700 mb-4" role="alert">{error}</p>}
      <ModuleBoundary key={tab} retry={reset}><Suspense fallback={<Loading/>}>
        {tab==='pipeline' || tab==='followups'
          ? <Records {...shared} {...{tab,query,setQuery,writing,setWriting}} signingOut={busy}/>
          : tab==='wholesalers' || tab==='customers' || tab==='vip'
            ? <Portfolio {...shared} tab={tab}/> : <Executive {...shared}/>}
      </Suspense></ModuleBoundary>
    </main>
  </div>;
}

function Editor({kind,id,user,expire,close,saved,recheck,customer}: Omit<Shared,'setDue'> & {
  customer?: {id:string;name:string};
  kind:Kind; id?:string; close:()=>void; saved:()=>void; recheck:()=>void;
}) {
  return <ModuleBoundary retry={close}><Suspense fallback={<Loading/>}>
    <RecordDialog {...{user,expire,close,saved,recheck,id,customer}} order={kind==='transaction'}
      task={kind==='followUp'} wholesaler={kind==='wholesaler'}/>
  </Suspense></ModuleBoundary>;
}

function Executive({user,expire,setDue}: Shared) {
  const view = useModuleRead(user,expire);
  const [kind,setKind] = useState<Kind>();
  const [notice,setNotice] = useState('');
  const totals = view.data?.summary;
  useEffect(()=>{ if (totals) setDue(totals.today+totals.overdue); },[totals,setDue]);
  return <>
    <header className="flex flex-wrap gap-3 items-center justify-between mb-5">
      <div><p className="text-xs font-semibold text-zinc-500">{user.fullName} · My workspace</p>
        <h1 className="text-2xl font-bold">Executive</h1></div>
      <div className="flex gap-2 items-center w-72">
        <div className="relative"><Search className="absolute top-3 left-2 text-zinc-500" aria-hidden="true" size={16}/>
          <input className="field" type="search" maxLength={1000}
            aria-label="Search orders" placeholder="Search orders…" value={view.query} onChange={e=>view.changeQuery(e.target.value)}/>
        </div>
        <button className="btn border bg-white" aria-label="Refresh" disabled={view.loading} onClick={view.refresh}>
          <RefreshCw size={16}/></button></div>
    </header>
    <div className="grid grid-cols-2 md:flex gap-2 mb-6">
      {(Object.keys(actions) as Kind[]).map(action=><button key={action}
        className={action==='lead'?'btn btn-primary':'btn bg-white border'}
        onClick={()=>{setNotice('');setKind(action);}}><Plus size={15}/>Add {actions[action]}</button>)}
    </div>
    {notice && <p role="status" className="mb-4 text-emerald-800">{notice}</p>}
    {view.failed && <ReadError retry={view.refresh}/>}
    <Dashboard data={view.data} loading={view.loading} retryOrders={view.ordersFailed&&!view.failed?view.retryOrders:undefined}/>
    {kind && <Editor {...{kind,user,expire}} close={()=>setKind(undefined)} recheck={view.refresh}
      saved={()=>{setKind(undefined);setNotice(actions[kind]+' saved.');view.refresh();}}/>}
  </>;
}

function Portfolio({user,expire,setDue,tab}: Shared & {tab:'customers'|'vip'|'wholesalers'}) {
  const [query,setQuery] = useState('');
  const [refresh,reload] = useState(0);
  const [orders,refreshOrders] = useState(0);
  const [customer,setCustomer] = useState<{id:string;name:string}>();
  const [filter,setFilter] = useState('');
  const [dialog,open] = useState<{kind:Kind;id?:string}>();
  const [notice,setNotice] = useState('');
  const ledger = tab==='wholesalers';
  const kind = ledger?'wholesaler':tab==='vip' && !customer?'lead':'transaction';
  const read = ()=>reload(n=>n+1);
  const props = { user,expire,setDue,query,refresh,orders,filter,edit:(id:string)=>open({kind:'transaction',id}),
    purchases:(id:string,name:string)=>{setCustomer({id,name});window.scrollTo(0,0);} };
  const View = tab==='vip'?salesViews.vip:salesViews.customers;
  return <>
    <header className="flex flex-wrap items-center justify-between mb-5 gap-3">
      <div><p className="text-xs font-semibold text-zinc-500">My accounts</p>
        <h1 className="text-2xl font-bold">{ledger?'Wholesaler Ledger':tab==='vip'?'VIP & Repeat':'Customer 360°'}</h1>
      </div>
      <div className="flex gap-2 flex-wrap items-center">
        {tab==='customers' && !customer && <select aria-label="Filter customers" className="field max-w-48"
          value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="">All customers</option><option value="repeat">Repeat customers</option>
          <option value="high">Lifetime value ₹50,000+</option>
        </select>}
        {!ledger && !customer && <input aria-label="Search records" type="search" placeholder="Search records…"
          className="field max-w-48" maxLength={1000} value={query} onChange={e=>setQuery(e.target.value)}/>}
        {!ledger && <button className="btn border" onClick={read}>Refresh</button>}
        {!ledger && <button className="btn btn-primary" onClick={()=>{setNotice('');open({kind});}}>
          <Plus size={15}/>Add {actions[kind]}</button>}
      </div>
    </header>
    {notice && <p className="mb-3 text-emerald-800" role="status">{notice}</p>}
    {ledger ? <Wholesalers key={refresh} user={user} expire={expire}/> : customer ? <>
      <button className="btn border mb-3" onClick={()=>setCustomer(undefined)}>Back to list</button>
      <SalesListPanel {...props} query="" customer={customer.id} section="orders"
        title={'Purchase history · '+customer.name} columns={['transactionId','date','customerName','orderValue','paymentStatus']}/>
    </> : <View {...props}/>}
    {dialog && <Editor {...dialog} customer={customer} user={user} expire={expire} close={()=>open(undefined)} recheck={read}
      saved={()=>{open(undefined);setNotice(actions[dialog.kind]+' saved.');
        if (dialog.kind==='transaction') refreshOrders(n=>n+1); else read();}}/>}
  </>;
}

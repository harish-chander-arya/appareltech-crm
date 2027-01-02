import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Highlight } from '@/components/WorkspaceVisuals';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import { ledgerSearchLimit, validSearch } from '@/lib/workspace/ledgerSearch';
import { PostingActions, type PostingProps, type Section } from '../LedgerEntryDialog';
import { allocations, day, history, overview, portfolio, rupees, useLedgerRead,
  type Access, type Card } from '../ledgerRead';

type Read = ReturnType<typeof useLedgerRead<{ readAt: string; revision: string; accessKey: string }>>;
const button = 'btn border bg-white hover:bg-zinc-50 disabled:opacity-50 min-h-11';
const small = 'text-xs text-zinc-600';
const label = 'text-[11px] font-semibold uppercase tracking-wider text-zinc-600';
const panel = 'panel min-w-0 p-4 sm:p-5';
const labels = {
  totalDispatched: 'Dispatched', totalReceived: 'Received', outstanding: 'Outstanding', advance: 'Advance',
  totalAllocated: 'Allocated', netBalance: 'Net balance',
};

function Status({ view, name }: { view: Read; name: string }) {
  const { failed, loading, data, retry } = view;
  return <div className="flex flex-wrap items-center gap-2">
    {data && <time className={small} dateTime={data.readAt}>
      Read {new Date(data.readAt).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit',
      })} IST
    </time>}
    {failed && <p className="text-sm text-rose-800" role="alert">
      {data ? 'Showing previous results. Could not refresh ' : 'Could not load '}{name}.</p>}
    <button className={button} onClick={retry} disabled={loading}
      aria-label={(failed ? 'Retry ' : 'Refresh ') + name}>
      <RefreshCw size={14} className={loading ? 'motion-safe:animate-spin' : ''} />
      <span role="status">{loading ? 'Loading…' : failed ? 'Retry' : 'Refresh'}</span>
    </button>
  </div>;
}

function Pager({ view, data, name }: { view: Read; data: { rows: unknown[]; total: number | null; next: string | null }; name: string }) {
  const start = view.position.cursors.length * 50;
  const disabled = view.loading || view.failed;
  if (data.total === null) return null;
  return <div className="flex flex-wrap items-center justify-between gap-2 border-t mt-4 pt-3">
    <span role="status" className={small}>{data.rows.length
      ? (start + 1) + '–' + (start + data.rows.length) + ' of ' + data.total : 'No ' + name + ' on this page'}</span>
    <div className="flex gap-2">
      <button className={button} aria-label={'Previous ' + name} disabled={disabled || !start}
        onClick={() => view.move(null)}><ChevronLeft size={15}/> Previous</button>
      <button className={button} aria-label={'Next ' + name} disabled={disabled || !data.next}
        onClick={() => view.move(data.next)}>Next <ChevronRight size={15}/></button>
    </div>
  </div>;
}

function Warning({ issues, summary }: { issues: string[]; summary?: Card['summary'] }) {
  if (!issues.length && summary !== null) return null;
  return <div className="my-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950" role="alert">
    <strong className="flex gap-2 items-center"><TriangleAlert size={16}/> Discrepancy · verify before relying on these figures</strong>
    <p className="mt-1">{issues.map(code => code.replaceAll('_', ' ').toLowerCase()).join(' · ')}</p>
    {summary === null && <p>Incomplete projection. Totals unavailable.</p>}
    {summary && <p>Raw outstanding {rupees(summary.rawOutstanding)} · Raw advance {rupees(summary.rawAdvance)}</p>}
  </div>;
}

function Totals({ summary, detail = false }: { summary: Card['summary']; detail?: boolean }) {
  const keys = Object.keys(labels) as (keyof typeof labels)[];
  return <dl className={'grid grid-cols-2 gap-3 ' + (detail ? 'md:grid-cols-3 2xl:grid-cols-6' : 'md:grid-cols-4')}>
    {keys.slice(0, detail ? 6 : 4).map(k => <Highlight key={k}>
      <dt className={label}>{labels[k]}</dt>
      <dd className={'mt-2 text-lg xl:text-xl font-bold tabular-nums ' + (k === 'outstanding' ? 'text-brand' : '')}>
        {rupees(summary?.[k])}</dd>
    </Highlight>)}
  </dl>;
}

function AccountCard({ row, open, ...posting }: PostingProps & { row: Card; open: () => void }) {
  return <article className="py-5 grid items-center gap-4 md:grid-cols-[1fr_auto]">
    <div><h3 className="font-bold">{row.name}</h3>
      <p className={small}>{row.wholesalerId} · Recorded salesperson: {row.salesperson || '—'}{!row.active && ' · Inactive'}</p>
      <span className="status-badge waiting">Ownership {row.ownershipStatus ?? 'unverified'}</span>
      {row.mobile && <p className="text-sm">{row.mobile}</p>}
      {row.address && <p className={small}>{row.address}</p>}</div>
    <div className="flex flex-wrap gap-2">
      <button className={button + ' text-brand'} onClick={open} aria-label={'View account ' + row.name}>
        View account <ArrowRight size={15}/></button>
      <PostingActions row={row} {...posting}/>
    </div>
    <div className="md:col-span-2"><dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {(['totalDispatched', 'totalReceived', 'outstanding', 'advance'] as const).map(k =>
        <div key={k} className="rounded-xl bg-zinc-50 p-3"><dt className={small}>{labels[k]}</dt><dd className="text-sm font-semibold tabular-nums">{rupees(row.summary?.[k])}</dd></div>)}
    </dl><Warning {...row}/></div>
  </article>;
}

type Trace = { kind: 'dispatch' | 'payment'; id: string };
type Props = { path: string; access: Access };
function History({ path, access, section, active, select }: Props & {
  section: Section; active: boolean; select: (value: Trace) => void;
}) {
  const view = useLedgerRead(access, path + '?section=' + section, history, active);
  const data = view.data;
  return <section hidden={!active} aria-label={section} aria-busy={view.loading}>
    <div className="flex flex-wrap justify-between items-center gap-2 my-3">
      <h3 className="font-bold capitalize">{section}</h3><Status view={view} name={section}/>
    </div>
    {data && <>
      <Warning issues={data.issues}/>
      <div className="divide-y">{data.rows.map(row => {
        const dispatch = 'dispatchId' in row;
        const id = dispatch ? row.dispatchId : row.paymentId;
        const reference = dispatch ? row.invoiceNumber : row.reference;
        const date = dispatch ? row.dispatchDate : row.paymentDate;
        return <article key={id} className="py-4">
          <div className="grid md:grid-cols-[1.5fr_2fr_auto] items-center gap-3">
            <div><p className={small}>{day(date)}</p><strong>{reference || id}</strong>
              {reference && <p className={small}>{id}</p>}
              <p className="text-sm">{dispatch ? row.description : row.paymentMode}</p></div>
            <dl className="grid grid-cols-3 gap-2 text-sm tabular-nums">
              <div><dt className={small}>Amount</dt><dd className="font-semibold">{rupees(dispatch ? row.totalAmount : row.amount)}</dd></div>
              <div><dt className={small}>Allocated</dt><dd>{rupees(row.allocatedAmount)}</dd></div>
              <div><dt className={small}>{dispatch ? 'Outstanding' : 'Advance'}</dt>
                <dd>{rupees(dispatch ? row.outstanding : row.advanceAmount)}</dd></div>
            </dl>
            <button className={button} aria-label={'Allocations for ' + id}
              onClick={() => select({ kind: dispatch ? 'dispatch' : 'payment', id })}>Allocations <ArrowRight size={15}/></button>
          </div>
          <Warning issues={row.issues}/>
          {!!row.issues.length && <p className={small}>Raw remainder {rupees(row.rawResidual)}</p>}
        </article>;
      })}</div>
      <Pager view={view} data={data} name={section}/>
    </>}
  </section>;
}

function Breakdown({ access, path, trace, active }: Props & { trace: Trace; active: boolean }) {
  const view = useLedgerRead(access, path + '?section=allocations&' + trace.kind + '=' + encodeURIComponent(trace.id), allocations, active);
  const data = view.data;
  return <section hidden={!active} aria-label="allocations" aria-busy={view.loading}>
    <div className="flex flex-wrap items-center justify-between gap-2 my-3">
      <h3 className="font-bold">Allocations for {trace.kind} {trace.id}</h3><Status name="allocations" view={view}/>
    </div>
    {data && <>
      <p className={small}>Partial view of one posting only. These links do not verify the account balance.</p>
      {data.total === null && <p role="alert">Incomplete allocation breakdown. Links withheld.</p>}
      <Warning issues={data.issues}/>
      <ol className="divide-y">{data.rows.map(({ dispatch, payment, amount, issues }, i) =>
        <li className="py-3" key={i}>
          <div className="grid sm:grid-cols-3 gap-2 text-sm">
            <div><p className={small}>Payment</p>{payment.paymentId}</div>
            <div><p className={small}>Dispatch</p>{dispatch.dispatchId}{dispatch.invoiceNumber && ' · ' + dispatch.invoiceNumber}</div>
            <div><p className={small}>Allocated</p><strong>{rupees(amount)}</strong></div>
          </div><Warning issues={issues}/>
        </li>)}</ol>
      <Pager view={view} data={data} name="allocations"/>
    </>}
  </section>;
}

function Account({ path, access, back, saved, initial }: Props & {
  back: () => void; saved: PostingProps['saved']; initial: Section;
}) {
  const view = useLedgerRead(access, path, overview);
  const row = view.data?.account;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button className={button} onClick={back}><ArrowLeft size={15}/> Portfolio</button>
      <Status view={view} name="account"/>
    </div>
    <div className="flex flex-wrap justify-between items-center gap-2">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-bold">{row?.name ?? 'Account overview'}</h2>
      {row && <div className="flex flex-wrap gap-2">
        <PostingActions {...{row,access,saved}} disabled={view.loading || view.failed}/>
      </div>}
    </div>
    {row && view.data && <Snapshot key={view.data.revision} row={row} path={path} initial={initial}
      access={{ ...access, revision: view.data.revision, accountAccess: view.data.accessKey }}/>}
  </>;
}

function Snapshot({ path, access, row, initial }: Props & { row: Card; initial: Section }) {
  const [section, setSection] = useState<Section | 'allocations'>(initial);
  const [payments, setPayments] = useState(initial === 'payments');
  const [trace, setTrace] = useState<Trace>();
  const allocationButton = useRef<HTMLButtonElement>(null);
  function select(next: Trace) {
    setTrace(next);
    setSection('allocations');
    allocationButton.current?.focus();
    allocationButton.current?.scrollIntoView({ block: 'nearest' });
  }
  return <>
      <div className="text-sm text-zinc-700">
        <p>{row.wholesalerId} · Recorded salesperson: {row.salesperson || '—'}{!row.active && ' · Inactive'}</p>
        <span className="status-badge waiting">Ownership {row.ownershipStatus ?? 'unverified'}</span>
        <p>{[row.mobile, row.address].filter(Boolean).join(' · ')}</p>
        {row.notes && <p className="mt-2 whitespace-pre-wrap">{row.notes}</p>}
        <p className="font-semibold">{!row.summary ? 'Incomplete account projection' : row.issues.length
          ? 'Account reconciliation has discrepancies' : 'Full account projection · current records only'}</p>
        <Warning {...row}/>
      </div>
      <Totals summary={row.summary} detail/>
      <p className={small}>A negative net balance indicates credit. Each section refreshes independently.</p>
      <div className={panel}>
        <div className="flex gap-2 flex-wrap border-b pb-3">
          {(['dispatches', 'payments', 'allocations'] as const).map(k =>
            <button key={k} ref={k === 'allocations' ? allocationButton : undefined}
              className={'btn min-h-11 capitalize ' + (section === k ? 'btn-primary' : 'border')}
              aria-pressed={section === k} onClick={() => {
                if (k === 'payments') setPayments(true);
                setSection(k);
              }}>{k} {k === 'dispatches' ? row.dispatchCount : k === 'payments' ? row.paymentCount : ''}</button>)}
        </div>
        <History {...{ path, access, select }} section="dispatches" active={section === 'dispatches'}/>
        {payments && <History {...{ path, access, select }} section="payments" active={section === 'payments'}/>}
        {trace ? <Breakdown key={trace.kind + trace.id} {...{ access, path, trace }} active={section === 'allocations'}/>
          : section === 'allocations' && <p className="py-5">Choose Allocations beside a dispatch or payment to inspect its links.</p>}
      </div>
  </>;
}

function Portfolio({ access, notify }: { access: Access; notify: (message: string) => void }) {
  const [id, setId] = useState('');
  const [posted, setPosted] = useState<{section: Section; version: number}>();
  const saved: PostingProps['saved'] = (account, section) => {
    notify(section === 'payments' ? 'Payment received and saved.' : 'Dispatch saved.');
    setPosted(previous => ({section, version:(previous?.version ?? 0) + 1}));
    setId(account);
    window.scrollTo(0, 0);
  };
  const [inputError, setInputError] = useState(false);
  const [query, setQuery] = useState('');
  const view = useLedgerRead(access, 'wholesalers', portfolio, !id);
  const list = view.data;
  const input = useRef<HTMLInputElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (!id && returning.current) {
      returning.current = false;
      input.current?.focus();
    }
  }, [id]);
  if (id) return <Account key={id + ':' + (posted?.version ?? 0)} access={access}
    initial={posted?.section ?? 'dispatches'} saved={saved} path={'wholesalers/' + encodeURIComponent(id)}
    back={() => {
      returning.current = true;
      setPosted(undefined);
      notify('');
      setId('');
    }}/>;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">Portfolio {list && <span className="pill">{list.count} accounts</span>}</h2>
      <Status view={view} name="portfolio"/>
    </div>
    {list && <>
      <Warning issues={list.issues} summary={list.summary}/>
      <Totals summary={list.summary}/>
    </>}
    <section aria-label="Accounts" aria-busy={view.loading} className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b">
        <div><h2 className="font-bold">Accounts</h2>
          <p className={small}>Search filters accounts only. Totals cover your full portfolio.</p></div>
        <label className="flex sm:max-w-sm w-full items-center gap-2">
          <Search size={18} aria-hidden="true"/>
          <input ref={input} className="field" type="search" aria-label="Search accounts" maxLength={ledgerSearchLimit}
            placeholder="Name, contact, invoice or reference" value={query}
            onChange={e => { if (validSearch(e.target.value)) { setInputError(false); setQuery(e.target.value); view.search(e.target.value); } else setInputError(true); }}/>
        </label>
      </div>
      {inputError && <p role="alert">Use printable text up to 1,000 characters and 4,096 encoded bytes.</p>}
      {list && <>
        {view.position.query !== query && <p className="py-2 text-sm">Results for {view.position.query || 'all accounts'}</p>}
        {access.user.salesBinding && !list.count && <p className="pt-4 text-sm">
          Use Add Wholesaler to create an account before recording a dispatch or payment.</p>}
        <div className="divide-y">{list.rows.map(row =>
          <AccountCard row={row} key={row.wholesalerId} access={access} saved={saved} disabled={view.loading || view.failed}
            open={() => { setId(row.wholesalerId); window.scrollTo(0, 0); }}/>)}</div>
        <Pager name="accounts" view={view} data={list}/>
      </>}
    </section>
  </>;
}

export default function Wholesalers({ user, expire }: Omit<Access, 'unavailable'>) {
  const [missing, setMissing] = useState('');
  const [notice, notify] = useState('');
  const unavailable = useCallback((reason?: string) =>
    setMissing(reason || 'These records are unavailable. Reload your authorized portfolio.'), []);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => { if (event.persisted) expire(); };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, [expire]);
  return <div className="space-y-4 [overflow-wrap:anywhere]">
    {user.salesBinding ? <p className="text-sm text-zinc-600">Record dispatches and payments for your accounts. Payments clear the oldest dispatches first. Formal ownership review is separate.</p> : <header className="flex flex-wrap gap-3 items-center">
      <h1 className="text-2xl font-bold">Wholesaler Ledger</h1>
      <span className="rounded-full bg-red-50 text-brand px-3 py-1 text-xs font-semibold">Read only</span>
    </header>}
    {notice && <p role="status" className="text-emerald-800">{notice}</p>}
    {missing ? <section className={panel} role="alert">
      <p className="mb-3">{missing}</p>
      <button className={button} onClick={() => setMissing('')}>Retry portfolio</button>
    </section> : <Portfolio access={{ user, expire, unavailable }} notify={notify}/>}
  </div>;
}

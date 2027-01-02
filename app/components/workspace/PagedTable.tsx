import React, { useEffect, useRef, useState } from 'react';
import { salesPages, type RecentOrder, type SalesList, type SalesPage, type Viewer } from '@/lib/workspace/contracts';
import { privateJson } from './useModuleRead';
import { SessionChanged } from './commands';
import { Loading } from './ModuleStatus';
import { Count, Highlight, StatusBadge } from '@/components/WorkspaceVisuals';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const precise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export type SalesProps = {
  customer?: string; filter?: string; purchases?: (id:string, name:string) => void;
  user: Viewer; expire: () => void; query: string; refresh: number; orders: number;
  setDue: (n: number) => void; edit: (id: string) => void;
};
type ListProps = SalesProps & { section: SalesList; columns: string[]; title: string };

export function SalesListPanel(props: ListProps) {
  // Never carry retained results across identities, sections or different searches.
  const { section, query, user } = props;
  const filter = section==='customers' ? props.filter : undefined;
  return <List key={JSON.stringify([user.userId, user.role, user.fullName, section, query, props.customer,filter])}
    {...props} filter={filter}/>;
}

export async function fetchSalesPage(section: SalesList, after: string | undefined, query: string,
  user: Viewer, signal: AbortSignal, customer?: string, filter?:string) {
  const path = section + (after ? '?after=' + encodeURIComponent(after) : '');
  return salesPages[section].parse(await privateJson(path, user, signal, query, {customer,filter}));
}

function List({ section, columns, title, user, query, setDue, expire, edit, refresh, orders, purchases, customer, filter }: ListProps) {
  const [page, setPage] = useState<SalesPage>();
  const [history, setHistory] = useState<string[]>([]);
  // Refresh requests the first page, but the visible rows and cursor stay paired until success.
  const revision = section === 'orders' ? refresh + ':' + orders : String(refresh);
  const [request, setRequest] = useState({ revision, target: [] as string[] });
  const [settled, setSettled] = useState<typeof request>();
  const busy = settled !== request;
  const { target } = request;
  const [failed, setFailed] = useState(false);
  const retryLock = useRef(false);
  function load(stack: string[]) {
    setRequest({ revision, target: [...stack] });
  }
  if (request.revision !== revision) load([]);
  function retry() {
    if (busy || retryLock.current) return;
    retryLock.current = true;
    load(target);
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await fetchSalesPage(section, target[target.length - 1], query, user, controller.signal, customer, filter);
        if (controller.signal.aborted) return;
        if (!data.rows.length && target.length) return load([]);
        if ('due' in data) setDue(data.due);
        setPage(data);
        setHistory(target);
        setFailed(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof SessionChanged) return expire();
        setFailed(true);
      } finally {
        if (!controller.signal.aborted) {
          retryLock.current = false;
          setSettled(request);
        }
      }
    }, query && !target.length ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, user, query, section, expire, setDue, customer, filter]);
  return <section className="panel overflow-hidden mb-5" aria-busy={busy}>
    <h2 className="p-4 font-bold text-sm">{title}</h2>
    {section === 'team' && <p className="px-4 pb-3 text-xs text-zinc-500">Monthly targets and recorded sales across all dates</p>}
    {failed && <div role="alert" className="mx-4 mb-4 flex flex-wrap items-center gap-3 text-sm text-rose-700">
      <span>{page ? 'Could not refresh this section. Showing previous results.' : 'Could not load this section.'}</span>
      <button type="button" className="btn border" disabled={busy} onClick={retry}>
        {busy ? 'Retrying…' : 'Retry read'}
      </button>
    </div>}
    {busy && !page && <Loading />}
    {page && <SalesRows {...{ section, title, columns, page, edit, purchases }} personal={!!user.salesBinding} disabled={busy || failed} />}
    {page && (history.length > 0 || page.next) && <div className="flex items-center justify-end gap-3 p-3 text-xs">
      <button disabled={busy || !history.length} onClick={() => load(history.slice(0, -1))}>Previous</button>
      {history.length * 50 + 1} - {history.length * 50 + page.rows.length} of {page.total}
      <button disabled={busy || !page.next} onClick={() => page.next && load([...history, page.next])}>Next</button>
    </div>}
  </section>;
}

export function SalesRows({ section, title, columns, page, edit, disabled, purchases, personal }: Pick<ListProps, 'section' | 'title' | 'columns' | 'edit' | 'purchases'> &
  { page: SalesPage; disabled: boolean; personal?: boolean }) {
  const order = section === 'orders';
  return <>
    {'metrics' in page && <div className="grid gap-3 md:grid-cols-3 p-4">
      {Object.entries({ 'Repeat customers': page.metrics.repeat, 'High lifetime value': page.metrics.high,
        'Customer base': page.metrics.base }).map(([label, value]) =>
        <Highlight key={label}><p className="text-xs text-zinc-500">{label}</p>
          <strong className="text-xl"><Count value={value}/></strong></Highlight>)}
    </div>}
    <div className="overflow-x-auto"><table data-module={section} aria-label={title} className="table w-full">
      <thead><tr>{columns.map(key => <th key={key}>{key.replace(/([A-Z])/g, ' $1')}</th>)}{order && <th>Actions</th>}</tr></thead>
      <tbody>{page.rows.length ? page.rows.map((row: Record<string, string | number | null>) =>
        <tr data-sales={section === 'team' ? (Number(row.orders) > 0 ? 'recorded' : 'empty') : undefined}
            key={row.transactionId ?? row.customerId ?? row.name}>
          {columns.map(key => {
            const value = row[key];
            if (section !== 'team' && key === 'name' && value) return <td key={key}>
              {purchases ? <button type="button" className="text-brand font-semibold underline underline-offset-4"
                disabled={disabled} onClick={() => purchases(String(row.customerId),String(value))}>{value}</button> :
                <span className="person" data-initial={String(value).slice(0,1).toUpperCase()}>{value}</span>}</td>;
            if (personal && value != null && (key==='ltv' || key==='orderValue'))
              return <td key={key} className="tabular-nums">{precise.format(Number(value))}</td>;
            if (personal && typeof value==='string' && (key==='date' || key==='lastPurchase'))
              return <td key={key}>{value.slice(0,10)}</td>;
            const money = key === 'orderValue' || (['ltv', 'target', 'revenue'].includes(key) && typeof value === 'number');
            return <td key={key}>{['status', 'paymentStatus', 'type'].includes(key) && value
              ? <StatusBadge value={value}/> : money ? currency.format(Number(value)) : value ?? '—'}</td>;
          })}
          {order && <td><button disabled={disabled} onClick={() => edit(String(row.transactionId))}>Edit</button></td>}
        </tr>) : <tr><td colSpan={columns.length + Number(order)} className="text-center py-8">No records found</td></tr>}</tbody>
    </table></div>
  </>;
}

export default function PagedTable({ orders, personal }: { orders: RecentOrder[]; personal?: boolean }) {
  return <div className="overflow-x-auto"><table aria-label="Recent orders" className="table w-full">
    <thead><tr>{['transaction Id', 'date', 'customer Name', 'product', 'order Value', 'payment Status'].map(label =>
      <th key={label}>{label}</th>)}</tr></thead>
    <tbody>{orders.length ? orders.map(order => <tr key={order.transactionId}>
      <td className="break-all max-w-56">{order.transactionId}</td><td>{(personal ? order.date?.slice(0,10) : order.date) ?? '—'}</td><td>{order.customerName}</td>
      <td>{order.product ?? '—'}</td><td>{(personal ? precise : currency).format(Number(order.orderValue))}</td><td>{order.paymentStatus ?? '—'}</td>
    </tr>) : <tr><td colSpan={6} className="text-center">No records found</td></tr>}</tbody>
  </table></div>;
}

import React from 'react';
import { Count, Highlight } from '@/components/WorkspaceVisuals';
import { Bell, ChevronRight, Kanban, ShoppingBag, Users, Wallet } from 'lucide-react';
import type { DashboardData } from '@/lib/workspace/contracts';
import PagedTable from '../PagedTable';
import { Loading } from '../ModuleStatus';

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const ledger = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export default function Dashboard({ data, loading, retryOrders }: {
  data?: DashboardData; loading: boolean; retryOrders?: () => void;
}) {
  if (!data) return loading ? <Loading /> : null;
  const { summary: s, stageCounts, orders } = data;
  const sales = data.viewer.role === 'Salesperson';
  const format = data.performance ? ledger : money;
  const revenue = { title: sales ? 'My Revenue' : 'Total Revenue', value: format.format(s.revenue), icon: Wallet, hint: 'Value of recorded orders' };
  const leads = { title: sales ? 'My Active Leads' : 'Active Leads', value: s.activeLeads, icon: Kanban, hint: 'Excludes won and lost leads' };
  const count = { title: sales ? 'My Orders' : 'Orders', value: s.orders, icon: ShoppingBag, hint: 'Recorded sales transactions' };
  const cards = sales
    ? [leads, { title: 'Follow-ups Due', value: s.overdue + s.today, icon: Bell, hint: 'Due today or overdue' }, count, revenue]
    : [revenue, count, { title: 'Customers', value: s.customers, icon: Users, hint: 'Customer profiles' }, leads];
  return <div aria-busy={loading}>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-5">
      {cards.map(({ title, value, icon: Icon, hint }) => <Highlight key={title}>
        <div className="flex justify-between text-zinc-400 text-xs">{title}<Icon size={16} /></div>
        <div className="text-xl sm:text-2xl font-bold mt-3 tabular-nums">{typeof value === 'number' ? <Count value={value}/> : value}</div>
        <p className="text-[10px] text-zinc-400 mt-1">{hint}</p>
      </Highlight>)}
    </div>
    <section className="panel mb-5 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div><strong>{s.dispatched === null || s.dispatchCount === null ? 'Wholesaler dispatches unavailable' :
        <>Wholesaler dispatches: {s.dispatchCount} - {ledger.format(s.dispatched)}</>}</strong>
        <p className="mt-1 text-zinc-500">Dispatches and won lead estimates are tracked separately from order revenue.</p></div>
      <a className="btn border" href="/wholesalers">Open ledger <ChevronRight size={14} /></a>
    </section>
    <div className="grid xl:grid-cols-3 gap-4">
      <section className="panel p-5 xl:col-span-2">
        <div className="flex justify-between"><h2 className="font-bold">Lead funnel</h2>
          <span className="pill">{s.leads} {s.leads === 1 ? 'lead' : 'leads'}</span></div>
        <p className="text-xs text-zinc-400 mb-5">All leads by stage and estimated value</p>
        {stageCounts.map(row => <div key={row.stage} className="mb-3">
          <div className="flex justify-between text-xs mb-1"><span>{row.stage}</span><strong>{row.count} · {format.format(row.value)}</strong></div>
          <div className="h-2 bg-zinc-100 rounded-full overflow-hidden"><div className="h-full bg-brand"
            style={{ width: (s.leads ? row.count / s.leads * 100 : 0) + '%' }} /></div>
        </div>)}
      </section>
      <section className="panel p-5">
        <h2 className="font-bold">Follow-up attention</h2>
        <p className="text-xs text-zinc-400 mb-5">Open tasks requiring action</p>
        <div className="text-3xl font-bold">{s.overdue + s.today}</div>
        <p className="text-xs text-zinc-500">Due today or overdue</p>
        <div className="grid grid-cols-2 gap-2 mt-5 text-sm">
          <div className="rounded-xl bg-red-50 p-3">Overdue <strong className="block text-xl">{s.overdue}</strong></div>
          <div className="rounded-xl bg-amber-50 p-3">Today <strong className="block text-xl">{s.today}</strong></div>
        </div>
        <a href="/followups" className="btn border w-full mt-4">Open follow-ups <ChevronRight size={14} /></a>
      </section>
    </div>
    {data.performance && <section className="panel p-5 mt-4">
      <h2 className="font-bold">My sales performance</h2>
      <p className="text-xs text-zinc-500 mt-1">Recorded sales across all dates · {data.performance.orders} orders</p>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
        {Object.entries({ 'Monthly target': data.performance.target, 'Recorded revenue': data.performance.revenue,
          'Collected': s.paid, 'Pending': s.pending }).map(([label,value]) =>
          <div key={label}><dt className="text-xs text-zinc-500">{label}</dt>
            <dd className="font-bold tabular-nums break-words">{ledger.format(value)}</dd></div>)}
      </dl>
    </section>}
    <section className="panel p-5 mt-4">
      <h2 className="font-bold text-sm mb-3">Recent orders</h2>
      {retryOrders && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 text-sm text-rose-700">
        <span>Could not refresh recent orders. Showing previous results.</span>
        <button type="button" className="btn border" disabled={loading} onClick={retryOrders}>
          {loading ? 'Retrying…' : 'Retry orders'}
        </button>
      </div>}
      <PagedTable orders={orders} personal={!!data.performance} />
    </section>
  </div>;
}

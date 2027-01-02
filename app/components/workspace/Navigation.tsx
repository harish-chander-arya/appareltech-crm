import React from 'react';
import { Mark } from '@/components/WorkspaceVisuals';
import { LayoutDashboard, Kanban, Bell, Wallet, Target, Crown, Users, Shield, LogOut } from 'lucide-react';
import type { SalesTab, Viewer } from '@/lib/workspace/contracts';

export function Navigation({ user, due, logout, busy, tab = 'dashboard', navigate, visitSales }: {
  visitSales?: (tab: SalesTab) => boolean;
  navigate?: (tab: 'pipeline' | 'followups') => void;
  tab?: string;
  user: Viewer; due?: number; logout: () => void; busy: boolean;
}) {
  const staff = user.role !== 'Salesperson';
  const links = [
    { id: 'dashboard', label: 'Executive', icon: LayoutDashboard },
    { id: 'pipeline', label: 'Lead Pipeline', icon: Kanban },
    { id: 'followups', label: 'Follow-ups', icon: Bell },
    { id: 'wholesalers', label: 'Wholesaler Ledger', icon: Wallet },
    ...(staff ? [{ id: 'team', label: 'Sales Team', icon: Target }] : []),
    { id: 'vip', label: 'VIP & Repeat', icon: Crown },
    { id: 'customers', label: 'Customer 360°', icon: Users },
    ...(staff ? [{ id: 'admin', label: user.role === 'Manager' ? 'Add Salesperson' : 'Security & Admin', icon: Shield }] : []),
  ];
  function items(mobile: boolean) {
    return links.map(({ id, label, icon: Icon }) => {
      const active = id === tab;
      return <a key={id} href={'/' + id} aria-current={active ? 'page' : undefined}
        onClick={event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          if (active) {
            event.preventDefault();
            window.scrollTo(0, 0);
          } else if ((id === 'customers' || id === 'vip' || id === 'team') && visitSales?.(id)) {
            event.preventDefault();
          } else if (navigate && (id === 'pipeline' || id === 'followups')) {
            event.preventDefault();
            navigate(id);
          }
        }}
        className={`flex items-center rounded-xl font-semibold ${mobile
          ? user.salesBinding ? 'min-w-0 flex-col gap-1 px-0.5 py-2 text-center text-[10px] leading-tight [overflow-wrap:anywhere]'
            : 'min-w-[76px] shrink-0 flex-col gap-1 p-2 text-center text-[10px]'
          : 'gap-3 px-3 py-2.5 text-xs'} ${active ? 'bg-red-50 text-brand' : 'text-zinc-600 hover:bg-zinc-50'}`}>
        <Icon size={mobile ? 18 : 16} /><span>{label}</span>
        {id === 'followups' && due !== undefined && <span className={mobile ? 'sr-only' : 'ml-auto pill'}>{due}{mobile && ' due'}</span>}
      </a>;
    });
  }
  const exit = <button className="btn border text-rose-700 shrink-0" onClick={logout} disabled={busy}>
    <LogOut size={14} /> Sign out
  </button>;
  return <>
    {user.salesBinding && <div className="lg:hidden flex flex-wrap items-center justify-between gap-1 border-b bg-white px-4 py-2">
      <div><div className="crm-brand"><Mark/>APPARELTECH</div></div>
      {exit}
    </div>}
    <aside className="fixed inset-y-0 left-0 hidden w-[238px] border-r bg-white p-5 lg:flex flex-col overflow-y-auto">
      <div className="crm-brand"><Mark/>APPARELTECH</div>
      <p className="text-[10px] tracking-widest text-zinc-400 mb-9">WHOLESALE CRM</p>
      <nav aria-label="Workspace" className="space-y-1">{items(false)}</nav>
      <div className="mt-auto border-t pt-4 text-xs"><strong>{user.fullName}</strong><p className="mb-3">{user.role}</p>{exit}</div>
    </aside>
    <nav aria-label="Mobile CRM navigation" className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      {user.salesBinding ? <div className="grid grid-cols-[1fr_1fr_1fr_1.35fr_1fr_1.2fr] gap-0.5 px-1 py-1">{items(true)}</div> :
        <div className="flex items-stretch gap-1 overflow-x-auto overscroll-x-contain px-2 py-2">{items(true)}{exit}</div>}
    </nav>
  </>;
}

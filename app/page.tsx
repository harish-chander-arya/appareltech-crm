'use client';
import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3, Bell, Check, ChevronDown, ChevronRight, Clock, Download, Filter, Kanban, LayoutDashboard, LogOut, Plus, RefreshCw, Search, Shield, ShoppingBag, Target, Trash2, Users, Wallet, X, CalendarDays, Crown, Settings, Smartphone } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart, Bar } from 'recharts';
const stages = ['New Enquiry', 'Contacted', 'Requirement Understood', 'Product Demonstration / Details Shared', 'Quotation Sent', 'Negotiation', 'Follow-up Pending', 'Won / Converted', 'On Hold', 'Lost'];
const money = (v: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(v || 0);
type Data = any;
export default function Home() {
    const [data, setData] = useState<Data>(null), [tab, setTab] = useState('dashboard'), [loading, setLoading] = useState(true), [error, setError] = useState(''), [query, setQuery] = useState(''), [modal, setModal] = useState(''), [editing, setEditing] = useState<any>(null), [form, setForm] = useState<any>({}), [busy, setBusy] = useState(false), [login, setLogin] = useState({ username: '', password: '' }), [pw, setPw] = useState(''), [mustChange, setMustChange] = useState(false);
    const [employeeEditing, setEmployeeEditing] = useState<any>(null);
    const [wholesalerModal, setWholesalerModal] = useState('');
    const [wholesalerForm, setWholesalerForm] = useState<any>({});
    const [selectedWholesalerId, setSelectedWholesalerId] = useState('');
    const [employeeForm, setEmployeeForm] = useState<any>({
        username: '', fullName: '', role: 'Salesperson', monthlyTarget: 0, password: '',
    });
    async function load() {
        setLoading(true);
        try {
            const r = await fetch('/api/crm', { cache: 'no-store' });
            const j = await r.json();

            // A 401 on the first page load is expected for a visitor who
            // has not signed in yet. Keep the login screen clean in that case.
            if (r.status === 401) {
                setData(null);
                setError('');
                return;
            }

            if (!r.ok) {
                throw new Error(j.message || 'Unable to load CRM. Please try again.');
            }

            const wr = await fetch('/api/wholesalers', { cache: 'no-store' });
            const wj = wr.ok ? await wr.json() : { wholesalers: [] };
            setData({ ...j, wholesalers: wj.wholesalers || [], salespersons: wj.salespersons || [] });
            setError('');
        } catch (e: any) {
            setData(null);
            setError(e?.message || 'Unable to connect to the CRM. Please try again.');
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load() }, []);
    async function signIn(e: any) { e.preventDefault(); setBusy(true); try { const fp = localStorage.getItem('atcrm_fp') || crypto.randomUUID() + navigator.userAgent.slice(0, 24); localStorage.setItem('atcrm_fp', fp); const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...login, fingerprint: fp, deviceName: navigator.platform, browser: navigator.userAgent, os: navigator.platform }) }); const j = await r.json(); if (!r.ok) throw new Error(j.message); if (j.mustChangePassword) { setMustChange(true); return; } await load(); } catch (e: any) { setError(e.message); } finally { setBusy(false) } }
    async function logout() { await fetch('/api/auth/logout', { method: 'POST' }); setData(null); setMustChange(false); setError(''); }
    async function changePw(e: any) { e.preventDefault(); setBusy(true); try { const r = await fetch('/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) }); if (!r.ok) throw new Error('Password update failed'); setMustChange(false); await load(); } catch (e: any) { setError(e.message) } finally { setBusy(false) } }
    async function save(e: any) { e.preventDefault(); setBusy(true); try { const r = await fetch('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: modal, id: editing?.id, data: form }) }); const j = await r.json(); if (!r.ok) throw new Error(j.message); setModal(''); setEditing(null); await load(); } catch (e: any) { alert(e.message) } finally { setBusy(false) } }
    async function stageChange(id: string, stage: string) { const r = await fetch('/api/records', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'lead', id, data: { stage } }) }); if (!r.ok) alert((await r.json()).message); await load() }
    async function remove(type: string, id: string) { if (!confirm('Delete this record?')) return; const r = await fetch(`/api/records?type=${type}&id=${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok) alert((await r.json()).message); await load() }
    function open(type: string, row?: any) { setEditing(row || null); setForm(row ? { ...row } : type === 'lead' ? { stage: 'New Enquiry', temperature: 'Warm', salesperson: data.user.fullName, dateReceived: new Date().toISOString().slice(0, 10) } : type === 'followUp' ? { status: 'Upcoming', salesperson: data.user.fullName, date: new Date().toISOString().slice(0, 10) } : { date: new Date().toISOString().slice(0, 10), salesperson: data.user.fullName, qty: 1, amountPaid: 0 }); setModal(type) }

    function openWholesalerModal(action: string, account?: any) {
        setWholesalerForm({
            action,
            wholesalerId: account?.wholesalerId || '',
            name: '', mobile: '', address: '', notes: '', salesperson: data.user.fullName,
            dispatchDate: new Date().toISOString().slice(0, 10), invoiceNumber: '', description: '', totalAmount: '',
            paymentDate: new Date().toISOString().slice(0, 10), amount: '', paymentMode: 'Bank Transfer', reference: '',
        });
        setWholesalerModal(action);
    }

    async function saveWholesalerEntry(e: any) {
        e.preventDefault();
        setBusy(true);
        try {
            const response = await fetch('/api/wholesalers', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(wholesalerForm),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Unable to save ledger entry.');
            setWholesalerModal('');
            await load();
        } catch (error: any) {
            alert(error.message || 'Unable to save ledger entry.');
        } finally { setBusy(false); }
    }

    async function saveEmployee(e: any) {
        e.preventDefault();
        setBusy(true);
        try {
            const isEditing = Boolean(employeeEditing);
            const payload = {
                ...employeeForm,
                username: employeeForm.username.trim().toLowerCase(),
                fullName: employeeForm.fullName.trim(),
                monthlyTarget: Number(employeeForm.monthlyTarget || 0),
                ...(isEditing ? { action: 'updateUser', userId: employeeEditing.userId } : {}),
            };
            const response = await fetch('/api/admin/users', {
                method: isEditing ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Employee operation failed.');
            clearEmployeeForm();
            alert(result.message || 'Employee saved successfully.');
            await load();
        } catch (error: any) {
            alert(error.message || 'Unable to save employee.');
        } finally {
            setBusy(false);
        }
    }

    function clearEmployeeForm() {
        setEmployeeEditing(null);
        setEmployeeForm({ username: '', fullName: '', role: 'Salesperson', monthlyTarget: 0, password: '' });
    }

    function editEmployee(employee: any) {
        setEmployeeEditing(employee);
        setEmployeeForm({
            username: employee.username,
            fullName: employee.fullName,
            role: employee.role,
            monthlyTarget: Number(employee.monthlyTarget || 0),
            password: '',
        });
    }

    async function changeEmployeeStatus(employee: any) {
        const status = employee.status === 'Active' ? 'Inactive' : 'Active';
        if (!confirm(`${status} ${employee.fullName}?`)) return;
        try {
            const response = await fetch('/api/admin/users', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'setUserStatus', userId: employee.userId, status }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Status update failed.');
            alert(result.message || 'Employee status updated.');
            await load();
        } catch (error: any) {
            alert(error.message || 'Status update failed.');
        }
    }

    async function resetEmployeePassword(employee: any) {
        const newPassword = prompt(`Enter a new password for ${employee.fullName} (minimum 8 characters):`);
        if (newPassword === null) return;
        if (newPassword.length < 8) {
            alert('Password must contain at least 8 characters.');
            return;
        }
        if (!confirm(`Reset ${employee.fullName}'s password? Their active sessions will be signed out.`)) return;
        try {
            const response = await fetch('/api/admin/users', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'resetPassword', userId: employee.userId, newPassword }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Password reset failed.');
            alert(result.message || 'Password reset successfully.');
            await load();
        } catch (error: any) {
            alert(error.message || 'Password reset failed.');
        }
    }

    const isSp = data?.user?.role === 'Salesperson'; const isAdmin = data?.user?.role === 'Super Admin'; const isManager = data?.user?.role === 'Manager'; const filtered = (arr: any[]) => arr?.filter(x => JSON.stringify(x).toLowerCase().includes(query.toLowerCase())) || [];
    if (loading) return <div className="min-h-screen grid place-items-center text-sm text-zinc-500">Loading APPARELTECH CRM…</div>;
    if (mustChange) return <div className="min-h-screen grid place-items-center p-5"><form onSubmit={changePw} className="panel w-full max-w-sm p-7 space-y-4"><h1 className="text-xl font-bold">Set your personal password</h1><p className="text-xs text-zinc-500">Your administrator-issued password must be changed before continuing.</p>{error && <div className="text-xs text-red-700">{error}</div>}<input className="field" type="password" minLength={8} placeholder="New password (min. 8 characters)" value={pw} onChange={e => setPw(e.target.value)} required /><button className="btn btn-primary w-full" disabled={busy}>Update password</button></form></div>;
    if (!data) return <div className="min-h-screen grid place-items-center p-5"><form onSubmit={signIn} className="panel w-full max-w-sm p-7 space-y-5"><div className="text-[11px] font-bold tracking-[.18em] text-zinc-500">APPARELTECH · SECURE ACCESS</div><div><h1 className="text-2xl font-bold">Welcome back</h1><p className="text-xs text-zinc-500 mt-1">Sign in to your wholesale printing CRM.</p></div>{error && <div className="rounded-lg bg-red-50 text-red-700 p-3 text-xs">{error}</div>}<div><label className="text-xs font-semibold">Username</label><input className="field mt-1" value={login.username} onChange={e => setLogin({ ...login, username: e.target.value })} required autoComplete="username" /></div><div><label className="text-xs font-semibold">Password</label><input className="field mt-1" type="password" value={login.password} onChange={e => setLogin({ ...login, password: e.target.value })} required autoComplete="current-password" /></div><button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button><p className="text-[10px] text-zinc-400">New devices require administrator approval. Sessions expire after 12 hours.</p></form></div>;
    const nav = [['dashboard', 'Executive', LayoutDashboard], ['pipeline', 'Lead Pipeline', Kanban], ['followups', 'Follow-ups', Bell], ['wholesalers', 'Wholesaler Ledger', Wallet], ...(!isSp ? [['team', 'Sales Team', Target] as any] : []), ['vip', 'VIP & Repeat', Crown], ['customers', 'Customer 360°', Users], ...(isAdmin || isManager ? [['admin', isAdmin ? 'Security & Admin' : 'Add Salesperson', Shield] as any] : [])];
    const totalRevenue = data.summary.revenue, paid = data.summary.paid;
    return <div className="min-h-screen"><aside className="fixed inset-y-0 left-0 z-20 hidden w-[238px] border-r border-zinc-200 bg-white p-5 lg:block"><div className="mb-9"><div className="text-xl font-black tracking-tight">APPARELTECH<span className="text-brand">.</span></div><div className="text-[9px] tracking-[.2em] text-zinc-400 mt-1">WHOLESALE CRM</div></div><div className="text-[9px] uppercase tracking-widest font-bold text-zinc-400 mb-3">Workspace</div><nav className="space-y-1">{nav.map(([id, label, Icon]: any) => <button key={id} onClick={() => setTab(id)} className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold ${tab === id ? 'bg-red-50 text-brand' : 'text-zinc-600 hover:bg-zinc-50'}`}><Icon size={16} />{label}{id === 'followups' && <span className="ml-auto pill">{data.summary.overdue + data.summary.today}</span>}</button>)}</nav><div className="absolute bottom-5 left-5 right-5 border-t pt-4"><div className="text-xs font-semibold">{data.user.fullName}</div><div className="text-[10px] text-zinc-400">{data.user.role}</div><button onClick={logout} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 shadow-sm transition-all hover:border-rose-300 hover:bg-rose-100 hover:text-rose-800 active:scale-[0.98]"><LogOut size={14} /> Sign out</button></div></aside>
        <main className="lg:ml-[238px] p-4 sm:p-6 xl:p-8 max-w-[1800px]"><header className="flex flex-wrap items-center justify-between gap-3 mb-7"><div><div className="text-[10px] tracking-[.15em] uppercase text-zinc-400 font-bold">Wholesale Printing & Machinery CRM · {new Date().toLocaleDateString('en-IN')}</div><h1 className="text-2xl font-bold mt-1">{nav.find(n => n[0] === tab)?.[1] || 'CRM'}</h1></div><div className="flex items-center gap-2"><div className="relative"><Search size={14} className="absolute left-3 top-3 text-zinc-400" /><input className="field pl-9 w-48 sm:w-60" placeholder="Search records…" value={query} onChange={e => setQuery(e.target.value)} /></div><button onClick={load} className="btn border bg-white"><RefreshCw size={14} /></button>{tab === 'wholesalers' ? <button onClick={() => openWholesalerModal('createAccount')} className="btn btn-primary"><Plus size={15} /> Add Wholesaler</button> : <button onClick={() => open(tab === 'followups' ? 'followUp' : tab === 'customers' ? 'transaction' : 'lead')} className="btn btn-primary"><Plus size={15} /> Add {tab === 'followups' ? 'Follow-up' : tab === 'customers' ? 'Order' : 'Lead'}</button>}</div></header>
            {tab === 'dashboard' && <><div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-5">{(isSp ? [['My Leads', data.summary.leads, Kanban], ['Follow-ups Due', data.summary.overdue + data.summary.today, Bell], ['My Orders', data.summary.orders, ShoppingBag], ['My Revenue', totalRevenue, Wallet]] : [['Total Revenue', totalRevenue, Wallet], ['Orders', data.summary.orders, ShoppingBag], ['Customers', data.summary.customers, Users], ['Active Leads', data.summary.leads, Kanban]]).map(([label, value, Icon]: any) => <div className="panel p-4" key={label}><div className="flex justify-between text-zinc-400"><span className="text-xs font-semibold">{label}</span><Icon size={16} /></div><div className="text-xl sm:text-2xl font-bold mt-3 tabular-nums">{typeof value === 'number' && label.includes('Revenue') ? money(value) : value}</div><div className="text-[10px] text-zinc-400 mt-1">Updated from CRM records</div></div>)}</div><div className="grid xl:grid-cols-3 gap-4"><section className="panel p-5 xl:col-span-2"><div className="flex justify-between mb-4"><div><h2 className="font-bold text-sm">Lead funnel</h2><p className="text-[11px] text-zinc-400">Current opportunities by pipeline stage</p></div><span className="pill">{data.summary.leads} leads</span></div><div className="space-y-3">{data.stageCounts.map((s: any) => <div key={s.stage}><div className="flex justify-between text-[11px] mb-1"><span>{s.stage}</span><span className="font-semibold">{s.count} · {money(s.value)}</span></div><div className="h-2 bg-zinc-100 rounded-full overflow-hidden"><div className="h-full bg-brand rounded-full" style={{ width: `${data.summary.leads ? Math.max(2, s.count / data.summary.leads * 100) : 0}%` }} /></div></div>)}</div></section><section className="panel p-5"><h2 className="font-bold text-sm">Follow-up attention</h2><p className="text-[11px] text-zinc-400 mb-5">Open tasks requiring action</p><div className="text-3xl font-bold">{data.summary.overdue + data.summary.today}</div><div className="text-xs text-zinc-500">Due today or overdue</div><div className="grid grid-cols-2 gap-2 mt-5"><div className="rounded-xl bg-red-50 p-3"><div className="text-xs text-red-700">Overdue</div><div className="text-xl font-bold text-red-800">{data.summary.overdue}</div></div><div className="rounded-xl bg-amber-50 p-3"><div className="text-xs text-amber-700">Today</div><div className="text-xl font-bold text-amber-800">{data.summary.today}</div></div></div><button onClick={() => setTab('followups')} className="btn border w-full mt-4">Open follow-ups <ChevronRight size={14} /></button></section></div><section className="panel p-5 mt-4"><h2 className="font-bold text-sm mb-3">Recent orders</h2><RecordTable rows={data.transactions.slice(0, 6)} columns={['transactionId', 'date', 'customerName', 'product', 'orderValue', 'paymentStatus']} currency="orderValue" /></section></>}
            {tab === 'pipeline' && <div className="flex gap-3 overflow-x-auto pb-4">{stages.map(stage => <div key={stage} className="kanban rounded-xl bg-zinc-100/80 p-2.5"><div className="flex justify-between items-center p-2"><span className="text-[11px] font-bold">{stage}</span><span className="pill">{filtered(data.leads.filter((l: any) => l.stage === stage)).length}</span></div><div className="space-y-2 min-h-32" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('lead'); if (id) stageChange(id, stage) }}>{filtered(data.leads.filter((l: any) => l.stage === stage)).map((l: any) => <div key={l.leadId} draggable onDragStart={e => e.dataTransfer.setData('lead', l.leadId)} className="panel p-3 cursor-grab"><div className="flex justify-between"><b className="text-xs">{l.customerName}</b><button type="button" onClick={() => remove('lead', l.leadId)} title="Delete lead" aria-label={`Delete ${l.customerName}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-100 hover:text-rose-700">
                        <Trash2 size={13} />
                    </button></div><div className="text-[10px] text-zinc-400 mt-1">{l.mobile || 'No mobile'} · {l.salesperson}</div><div className="font-bold text-sm mt-3">{money(Number(l.estValue))}</div><div className="flex justify-between items-center mt-3"><span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold ${
                            String(l.temperature).toLowerCase() === 'hot'
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : String(l.temperature).toLowerCase() === 'warm'
                                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                                    : String(l.temperature).toLowerCase() === 'cold'
                                        ? 'border-sky-200 bg-sky-50 text-sky-700'
                                        : 'border-zinc-200 bg-zinc-100 text-zinc-600'
                        }`}>{l.temperature}</span><button type="button" onClick={() => open('lead', { ...l, id: l.leadId })}
                        className="inline-flex items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[10px] font-bold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-100">
                        Edit
                    </button></div></div>)}</div></div>)}</div>}
            {tab === 'followups' && <section className="panel overflow-hidden"><RecordTable rows={filtered(data.followUps)} columns={['customerName', 'mobile', 'nextDate', 'time', 'salesperson', 'method', 'outcome', 'status']} actions={(r: any) => <><button onClick={async () => { await fetch('/api/records', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'followUp', id: r.followUpId, data: { status: 'Completed' } }) }); load() }} className="text-emerald-700"><Check size={14} /></button><button onClick={() => open('followUp', { ...r, id: r.followUpId })}>Edit</button><button onClick={() => remove('followUp', r.followUpId)}><Trash2 size={13} /></button></>} /></section>}
            {tab === 'wholesalers' && <div className="space-y-4">
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                    {[
                        ['Wholesalers', (data.wholesalers || []).length],
                        ['Total Dispatched', money((data.wholesalers || []).reduce((n: number, w: any) => n + Number(w.summary?.totalDispatched || 0), 0))],
                        ['Amount Received', money((data.wholesalers || []).reduce((n: number, w: any) => n + Number(w.summary?.totalReceived || 0), 0))],
                        ['Outstanding', money((data.wholesalers || []).reduce((n: number, w: any) => n + Number(w.summary?.outstanding || 0), 0))],
                    ].map(([label, value]: any) => <div className="panel p-4" key={label}><div className="text-xs font-semibold text-zinc-500">{label}</div><div className="text-xl font-bold mt-2">{value}</div></div>)}
                </div>
                <section className="panel overflow-hidden">
                    <div className="p-5 border-b"><h2 className="font-bold text-sm">Wholesaler accounts</h2><p className="text-xs text-zinc-500 mt-1">Credit dispatches, receipts, outstanding balances and advance payments. Receipts are adjusted FIFO.</p></div>
                    <div className="divide-y">{filtered(data.wholesalers || []).map((w: any) => <div key={w.wholesalerId} className="p-4 sm:p-5">
                        <div className="flex flex-wrap justify-between gap-3"><div><div className="font-bold text-sm">{w.name}</div><div className="text-xs text-zinc-500 mt-1">{w.mobile || 'No mobile'} · Assigned: {w.salesperson}</div><div className="text-[10px] text-zinc-400 mt-1">{w.wholesalerId}{w.address ? ` · ${w.address}` : ''}</div></div>
                        <div className="flex flex-wrap gap-2"><button className="btn border" onClick={() => setSelectedWholesalerId(selectedWholesalerId === w.wholesalerId ? '' : w.wholesalerId)}>{selectedWholesalerId === w.wholesalerId ? 'Hide Ledger' : 'View Ledger'}</button><button className="btn border" onClick={() => openWholesalerModal('createDispatch', w)}><Plus size={13}/> Dispatch</button><button className="btn btn-primary" onClick={() => openWholesalerModal('receivePayment', w)}><Wallet size={13}/> Receive Payment</button></div></div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-4">{[['Dispatched', w.summary?.totalDispatched], ['Received', w.summary?.totalReceived], ['Outstanding', w.summary?.outstanding], ['Advance', w.summary?.advance]].map(([label, value]: any) => <div key={label} className="rounded-lg bg-zinc-50 p-3"><div className="text-[10px] text-zinc-500">{label}</div><div className="text-sm font-bold mt-1">{money(Number(value || 0))}</div></div>)}</div>
                        {selectedWholesalerId === w.wholesalerId && <div className="mt-5 grid xl:grid-cols-2 gap-4"><div><h3 className="font-bold text-xs mb-2">Dispatch history</h3><RecordTable rows={w.dispatches || []} columns={['dispatchId', 'dispatchDate', 'invoiceNumber', 'description', 'totalAmount', 'allocatedAmount', 'outstanding']} currency="totalAmount" /></div><div><h3 className="font-bold text-xs mb-2">Payment history</h3><RecordTable rows={w.payments || []} columns={['paymentId', 'paymentDate', 'amount', 'allocatedAmount', 'advanceAmount', 'paymentMode', 'reference']} currency="amount" /></div></div>}
                    </div>)}{!(data.wholesalers || []).length && <div className="p-10 text-center text-sm text-zinc-400">No wholesaler accounts yet. Add your first wholesaler to start tracking credit.</div>}</div>
                </section>
            </div>}
            {tab === 'customers' && <section className="panel overflow-hidden"><RecordTable rows={filtered(data.customers)} columns={['customerId', 'name', 'mobile', 'salesperson', 'type', 'totalOrders', 'ltv', 'lastPurchase']} /></section>}
            {tab === 'vip' && <div className="panel p-5"><h2 className="font-bold text-sm">VIP & Repeat customer intelligence</h2><p className="text-xs text-zinc-500 mt-1">Customer lifetime value, order frequency and inactive/VIP classifications from the imported Repeat Customers, VIP Customers and VIP Inactive Customers sheets.</p><div className="grid md:grid-cols-3 gap-3 mt-5"><Metric label="Repeat customers" value={data.customers.filter((c: any) => c.totalOrders > 1).length} /><Metric label="High lifetime value" value={data.customers.filter((c: any) => Number(c.ltv) >= 50000).length} /><Metric label="Customer base" value={data.customers.length} /></div><div className="mt-5"><RecordTable rows={filtered(data.customers.filter((c: any) => c.totalOrders > 1))} columns={['customerId', 'name', 'salesperson', 'totalOrders', 'ltv', 'lastPurchase', 'status']} /></div></div>}
            {tab === 'team' && <div className="panel overflow-hidden"><div className="p-5 border-b"><h2 className="font-bold text-sm">Sales team & targets</h2><p className="text-xs text-zinc-400">Monthly targets and recorded sales by salesperson</p></div><RecordTable rows={data.salespeople.map((s: any) => ({ ...s, orders: data.transactions.filter((t: any) => t.salesperson === s.name).length, revenue: data.transactions.filter((t: any) => t.salesperson === s.name).reduce((n: number, t: any) => n + Number(t.orderValue), 0) }))} columns={['name', 'target', 'orders', 'revenue']} /></div>}
            {tab === 'admin' && <div className="space-y-4">
                {isAdmin && <>
                <section className="panel p-5">
                    <h2 className="font-bold text-sm flex gap-2 items-center"><Smartphone size={16} /> Device approvals</h2>
                    <div className="mt-3">
                        <RecordTable rows={data.devices || []} columns={['deviceId', 'user.fullName', 'name', 'browser', 'os', 'status']}
                            actions={(d: any) => <div className="flex flex-wrap items-center gap-1.5">
                                {[
                                    { status: 'Approved', label: 'Approve', style: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' },
                                    { status: 'Rejected', label: 'Reject', style: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' },
                                    { status: 'Revoked', label: 'Revoke', style: 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100' },
                                ].map(action => <button key={action.status}
                                    onClick={async () => {
                                        if (!confirm(`${action.label} this device?`)) return;
                                        try {
                                            const response = await fetch('/api/admin/users', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: d.deviceId, status: action.status }) });
                                            const result = await response.json();
                                            if (!response.ok) throw new Error(result.message || 'Device update failed.');
                                            await load();
                                        } catch (error: any) { alert(error.message || 'Device update failed.'); }
                                    }}
                                    className={`inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-[10px] font-semibold transition-colors ${action.style}`}
                                >{action.label}</button>)}
                            </div>} />
                    </div>
                </section>
                <section className="panel p-5">
                    <h2 className="font-bold text-sm flex gap-2 items-center"><Activity size={16} /> Recent activity log</h2>
                    <div className="mt-3"><RecordTable rows={data.logs || []} columns={['timestamp', 'username', 'role', 'eventType', 'actionStatus', 'details']} /></div>
                </section>
                </>}
                <section className="panel p-5">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                        <div><h2 className="font-bold text-sm">{isAdmin ? 'Employee Management' : 'Add Salesperson'}</h2><p className="text-xs text-zinc-500 mt-1">{isAdmin ? 'Create accounts and manage employee roles, targets, status and passwords.' : 'Create a salesperson account for your team.'}</p></div>
                        {isAdmin && <button type="button" onClick={clearEmployeeForm} className="btn btn-primary"><Plus size={14} /> Add Employee</button>}
                    </div>
                    <form onSubmit={saveEmployee} className="mt-5 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                        <h3 className="text-xs font-bold mb-3">{isManager ? 'Create Salesperson Account' : employeeEditing ? `Edit Employee · ${employeeEditing.userId}` : 'Create New Employee'}</h3>
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="text-xs font-semibold">Full Name
                                <input className="field mt-1" value={employeeForm.fullName} onChange={e => setEmployeeForm({ ...employeeForm, fullName: e.target.value })} required maxLength={100} />
                            </label>
                            <label className="text-xs font-semibold">Username
                                <input className="field mt-1" value={employeeForm.username} onChange={e => setEmployeeForm({ ...employeeForm, username: e.target.value })} required minLength={2} maxLength={50} autoComplete="off" />
                            </label>
                            <label className="text-xs font-semibold">Role
                                <select className="field mt-1" value={isManager ? 'Salesperson' : employeeForm.role} disabled={isManager} onChange={e => setEmployeeForm({ ...employeeForm, role: e.target.value })}>
                                    <option value="Salesperson">Salesperson</option>{isAdmin && <><option value="Manager">Manager</option><option value="Super Admin">Super Admin</option></>}
                                </select>
                            </label>
                            <label className="text-xs font-semibold">Monthly Target (₹)
                                <input className="field mt-1" type="number" min="0" step="0.01" value={employeeForm.monthlyTarget} onChange={e => setEmployeeForm({ ...employeeForm, monthlyTarget: e.target.value })} />
                            </label>
                            {!employeeEditing && <label className="text-xs font-semibold sm:col-span-2">Initial Password
                                <input className="field mt-1" type="password" minLength={8} value={employeeForm.password} onChange={e => setEmployeeForm({ ...employeeForm, password: e.target.value })} placeholder="Minimum 8 characters" required autoComplete="new-password" />
                            </label>}
                        </div>
                        <div className="flex justify-end gap-2 mt-4">
                            {employeeEditing && <button type="button" onClick={clearEmployeeForm} className="btn border">Cancel</button>}
                            <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Saving…' : employeeEditing ? 'Update Employee' : 'Create Employee'}</button>
                        </div>
                    </form>
                    {isAdmin && <div className="mt-5">
                        <RecordTable rows={data.users || []} columns={['userId', 'username', 'fullName', 'role', 'status', 'monthlyTarget', 'lastLogin']}
                            actions={(employee: any) => <div className="flex flex-wrap items-center gap-1.5">
                                <button type="button" onClick={() => editEmployee(employee)}
                                    className="inline-flex items-center justify-center rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700 transition-colors hover:bg-blue-100">
                                    Edit
                                </button>
                                <button type="button" onClick={() => changeEmployeeStatus(employee)}
                                    className={`inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                                        employee.status === 'Active'
                                            ? 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
                                            : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    }`}>
                                    {employee.status === 'Active' ? 'Deactivate' : 'Activate'}
                                </button>
                                <button type="button" onClick={() => resetEmployeePassword(employee)}
                                    className="inline-flex items-center justify-center rounded-md border border-violet-200 bg-violet-50 px-2.5 py-1 text-[10px] font-semibold text-violet-700 transition-colors hover:bg-violet-100">
                                    Reset Password
                                </button>
                            </div>} />
                    </div>} 
                </section>
            </div>}
            <div className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t flex justify-around p-2">{nav.slice(0, 5).map(([id, label, Icon]: any) => <button key={id} onClick={() => setTab(id)} className={`flex flex-col items-center gap-1 text-[9px] ${tab === id ? 'text-brand' : 'text-zinc-500'}`}><Icon size={17} />{label}</button>)}</div>
        </main>
        {wholesalerModal && <div className="fixed inset-0 z-[60] bg-black/40 p-4 grid place-items-center"><form onSubmit={saveWholesalerEntry} className="panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-5"><div className="flex justify-between items-center mb-4"><h2 className="font-bold">{wholesalerModal === 'createAccount' ? 'Add Wholesaler' : wholesalerModal === 'createDispatch' ? 'Record Material Dispatch' : 'Receive Payment'}</h2><button type="button" onClick={() => setWholesalerModal('')}><X size={18}/></button></div>
            <div className="grid sm:grid-cols-2 gap-3">{(wholesalerModal === 'createAccount' ? ['name', 'mobile', 'address', 'salesperson', 'notes'] : wholesalerModal === 'createDispatch' ? ['dispatchDate', 'invoiceNumber', 'description', 'totalAmount', 'notes'] : ['paymentDate', 'amount', 'paymentMode', 'reference', 'notes']).map((key: string) => <label key={key} className="text-[11px] font-semibold text-zinc-600">{key.replace(/([A-Z])/g, ' $1').replace(/^./, x => x.toUpperCase())}{key === 'salesperson' ? <select className="field mt-1" value={wholesalerForm.salesperson || ''} onChange={e => setWholesalerForm({ ...wholesalerForm, salesperson: e.target.value })} required disabled={data.user?.role === 'Salesperson'}><option value="">Select Salesperson</option>{(data.salespersons || []).map((sp: any) => <option key={sp.fullName} value={sp.fullName}>{sp.fullName}</option>)}</select> : key === 'notes' || key === 'address' || key === 'description' ? <textarea className="field mt-1" rows={2} required={key === 'description'} value={wholesalerForm[key] || ''} onChange={e => setWholesalerForm({ ...wholesalerForm, [key]: e.target.value })}/> : <input className="field mt-1" type={['dispatchDate', 'paymentDate'].includes(key) ? 'date' : ['amount', 'totalAmount'].includes(key) ? 'number' : 'text'} min={['amount', 'totalAmount'].includes(key) ? '0.01' : undefined} step={['amount', 'totalAmount'].includes(key) ? '0.01' : undefined} value={wholesalerForm[key] ?? ''} onChange={e => setWholesalerForm({ ...wholesalerForm, [key]: e.target.value })} required={['name', 'dispatchDate', 'description', 'totalAmount', 'paymentDate', 'amount'].includes(key)} />}</label>)}</div>
            <p className="text-[10px] text-zinc-500 mt-3">{wholesalerModal === 'receivePayment' ? 'Payment will automatically clear the oldest pending dispatch first. Any extra amount is saved as advance.' : wholesalerModal === 'createDispatch' ? 'Available advance will automatically be adjusted against this dispatch.' : 'Select the salesperson responsible for this wholesaler account.'}</p>
            <div className="flex justify-end gap-2 mt-5"><button type="button" onClick={() => setWholesalerModal('')} className="btn border">Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div></form></div>}
        {modal && <div className="fixed inset-0 z-50 bg-black/40 p-4 grid place-items-center"><form onSubmit={save} className="panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-5"><div className="flex justify-between items-center mb-4"><h2 className="font-bold">{editing ? 'Edit' : 'New'} {modal === 'lead' ? 'Lead' : modal === 'followUp' ? 'Follow-up' : 'Transaction'}</h2><button type="button" onClick={() => setModal('')}><X size={18} /></button></div><div className="grid sm:grid-cols-2 gap-3">{(modal === 'lead' ? ['customerName', 'mobile', 'salesperson', 'source', 'category', 'product', 'estValue', 'temperature', 'stage', 'dateReceived', 'nextFollowUp', 'remarks'] : modal === 'followUp' ? ['customerName', 'mobile', 'salesperson', 'date', 'time', 'method', 'outcome', 'nextDate', 'nextAction', 'feedback', 'status'] : ['customerName', 'mobile', 'salesperson', 'date', 'category', 'product', 'qty', 'orderValue', 'amountPaid', 'paymentStatus', 'orderStatus', 'remarks']).map(k => <label key={k} className="text-[11px] font-semibold text-zinc-600">{k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}{k === 'remarks' || k === 'feedback' || k === 'nextAction' ? <textarea className="field mt-1" rows={2} value={form[k] || ''} onChange={e => setForm({ ...form, [k]: e.target.value })} /> : k === 'stage' ? <select className="field mt-1" value={form[k] || ''} onChange={e => setForm({ ...form, [k]: e.target.value })}>{stages.map(s => <option key={s}>{s}</option>)}</select> : k === 'temperature' ? <select className="field mt-1" value={form[k] || 'Warm'} onChange={e => setForm({ ...form, [k]: e.target.value })}>{['Hot', 'Warm', 'Cold'].map(s => <option key={s} value={s}>{s}</option>)}</select> : <input className="field mt-1" type={['date', 'nextDate', 'dateReceived', 'nextFollowUp'].includes(k) ? 'date' : 'text'} value={form[k] ?? ''} onChange={e => setForm({ ...form, [k]: e.target.value })} />}</label>)}</div><div className="flex justify-end gap-2 mt-5"><button type="button" onClick={() => setModal('')} className="btn border">Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save record'}</button></div></form></div>}
    </div>
}
function Metric({ label, value }: any) { return <div className="rounded-xl bg-zinc-50 p-4"><div className="text-xs text-zinc-500">{label}</div><div className="text-2xl font-bold mt-2">{value}</div></div> }
function RecordTable({ rows, columns, currency, actions }: any) { const val = (r: any, k: string) => k.split('.').reduce((a: any, b: string) => a?.[b], r); return <div className="overflow-x-auto"><table className="table w-full"><thead><tr>{columns.map((c: string) => <th key={c}>{c.replace(/([A-Z])/g, ' $1')}</th>)}{actions && <th>Actions</th>}</tr></thead><tbody>{rows.length ? rows.map((r: any, i: number) => <tr key={r.id || r.leadId || r.followUpId || r.transactionId || i}>{columns.map((c: string) => <td key={c}>{c === currency || ['ltv', 'target', 'revenue', 'orderValue', 'allocatedAmount', 'outstanding', 'advanceAmount'].includes(c) && typeof val(r, c) === 'number' ? money(Number(val(r, c))) : String(val(r, c) ?? '—')}</td>)}{actions && <td><div className="flex gap-3 items-center">{actions(r)}</div></td>}</tr>) : <tr><td colSpan={columns.length + 1} className="text-center text-zinc-400 py-8">No records found</td></tr>}</tbody></table></div> }

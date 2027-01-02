'use client';
import ApprovalDashboard from './ApprovalDashboard';
import { AccessAction, AccessFrame, AccessTitle, Count, DisplaySettings, DueDate, Highlight, Mark, PasswordField, SessionNote, StatusBadge } from '@/components/WorkspaceVisuals';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3, Bell, Check, ChevronDown, ChevronRight, Clock, Download, Filter, Kanban, LayoutDashboard, LogOut, Pencil, Plus, RefreshCw, Search, Shield, ShoppingBag, Target, Trash2, Users, Wallet, X, CalendarDays, Crown, Settings, Smartphone, Eye, EyeOff, Truck, type LucideIcon } from 'lucide-react';

const SalesWorkspace = lazy(() => import('./workspace/SalesWorkspace'));

const ledgerColors = {
    view: 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100',
    dispatch: 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100',
    edit: 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100',
    delete: 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100',
    payment: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
};

function LedgerButton({ label, icon: Icon, onClick, disabled, expanded, tone }: {
    label: string; icon: LucideIcon; onClick: () => void; disabled?: boolean;
    expanded?: boolean; tone: keyof typeof ledgerColors;
}) {
    const color = ledgerColors[tone];
    return <button type="button" title={label} aria-label={label} aria-expanded={expanded}
        disabled={disabled} onClick={onClick}
        className={'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:ring-2 focus-visible:ring-zinc-500 disabled:opacity-50 ' + color}>
        <Icon size={16} aria-hidden="true" />
    </button>;
}

const leadSources = ['Website', 'WhatsApp', 'Instagram', 'IndiaMART', 'Facebook', 'Google', 'Phone Call', 'Referral', 'Walk-in', 'Exhibition', 'Other'];
const stages = ['New Enquiry', 'Contacted', 'Requirement Understood', 'Product Demonstration / Details Shared', 'Quotation Sent', 'Negotiation', 'Follow-up Pending', 'Won / Converted', 'On Hold', 'Lost'];
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format;
const ledgerMoney = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format;
type Data = any;
type PersonalRecords = NonNullable<Awaited<ReturnType<typeof import('../../lib/ownership/legacy-dashboard').legacyDashboard>>>;

function PersonalSales({ records }: { records: PersonalRecords }) {
    const { summary, leads, sales, followUps, wholesalers, partial } = records;
    const when = (date: Date | null) => date && new Date(date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
    const groups = [
        { title:'Leads', partial:partial.leads, rows:leads.map(l => ({
            id:l.leadId, title:l.customerName, info:[l.stage, l.product, when(l.nextFollowUp)] })) },
        { title:'Follow-ups', partial:partial.followUps, rows:followUps.map(f => ({
            id:f.followUpId, title:f.customerName, info:[f.status, when(f.nextDate), f.nextAction] })) },
        { title:'Sales records', partial:partial.sales, rows:sales.map(s => ({
            id:s.transactionId, title:s.customerName, info:[when(s.date), s.product, ledgerMoney(s.orderValue),
                'Collected '+ledgerMoney(s.amountPaid), s.paymentStatus] })) },
        { title:'Wholesaler accounts', partial:partial.wholesalers, rows:wholesalers.map(w => ({
            id:w.wholesalerId, title:w.name, info:[] })) },
    ];
    return <>
        <section className="panel p-5 space-y-4">
            <h2 className="font-bold">My sales · All recorded dates</h2>
            {partial.sales && <p role="status">Totals include only the sales records you can view.</p>}
            <div className="grid gap-4 sm:grid-cols-3">
                {[['Revenue',ledgerMoney(summary.revenue)],['Collected',ledgerMoney(summary.paid)],
                    ['Pending',ledgerMoney(summary.pending)],['Active leads',summary.activeLeads],
                    ['Due today',summary.today],['Overdue',summary.overdue]].map(([label,value])=>
                    <div key={label}><p className="text-xs text-zinc-500">{label}</p><strong>{value}</strong></div>)}
            </div>
            <p className="border-t pt-3 text-sm">Sales team performance · {summary.performanceOrders} orders · {ledgerMoney(summary.performanceRevenue)} revenue · {money(summary.target)} monthly target</p>
        </section>
        {groups.map(group=><section key={group.title} className="panel p-5">
            <h2 className="font-bold">{group.title} <span className="pill">{group.rows.length}</span></h2>
            {group.partial && <p className="mt-2 text-sm text-amber-800">Some records need ownership review and are hidden.</p>}
            {!group.rows.length && !group.partial && <p className="mt-2 text-sm text-zinc-500">No matching records.</p>}
            <ul className="mt-2 max-h-80 overflow-auto divide-y">{group.rows.map(row=>
                <li key={row.id} className="py-3 text-sm break-words">
                    <strong>{row.title}</strong> <span className="text-xs text-zinc-500">{row.id}</span>
                    <p>{row.info.filter(Boolean).join(' · ')}</p>
                </li>)}</ul>
        </section>)}
    </>;
}
export default function CrmApp({ initialTab = 'dashboard', pilotTabs = [] }: { initialTab?: string; pilotTabs?: string[] }) {
    const [session, setSession] = useState(0);
    return <Workspace key={session} initialTab={initialTab} pilotTabs={pilotTabs} reset={() => setSession(n => n + 1)} />;
}
function Workspace({ initialTab, pilotTabs, reset }: { initialTab: string; pilotTabs: string[]; reset: () => void }) {
    const pathname = usePathname();
    const [data, setData] = useState<Data>(null), [tab, setTab] = useState(initialTab), [checkingSession, setCheckingSession] = useState(true), [error, setError] = useState(''), [query, setQuery] = useState(''), [modal, setModal] = useState(''), [editing, setEditing] = useState<any>(null), [form, setForm] = useState<any>({}), [busy, setBusy] = useState(false), [login, setLogin] = useState({ username: '', password: '' }), [pw, setPw] = useState(''), [mustChange, setMustChange] = useState(false);
    const [employeeEditing, setEmployeeEditing] = useState<any>(null);
    const [employeeFormOpen, setEmployeeFormOpen] = useState(false);
    const [employees, setEmployees] = useState<any[]>([]);
    const [employeePage, setEmployeePage] = useState(1);
    const [employeeTotal, setEmployeeTotal] = useState(0);
    const [employeesLoading, setEmployeesLoading] = useState(false);
    const [employeesError, setEmployeesError] = useState('');
    const [employeeReload, setEmployeeReload] = useState(0);
    const [activityLogs, setActivityLogs] = useState<any[]>([]);
    const [activityLogPage, setActivityLogPage] = useState(1);
    const [activityLogTotal, setActivityLogTotal] = useState(0);
    const [activityLogsLoading, setActivityLogsLoading] = useState(false);
    const [activityLogsError, setActivityLogsError] = useState('');
    const [activityLogReload, setActivityLogReload] = useState(0);
    const [deviceReload, setDeviceReload] = useState(0);
    const [wholesalerModal, setWholesalerModal] = useState('');
    const [wholesalerForm, setWholesalerForm] = useState<any>({});
    const [selectedWholesalerId, setSelectedWholesalerId] = useState('');
    const [employeeForm, setEmployeeForm] = useState<any>({
        username: '', fullName: '', role: 'Salesperson', monthlyTarget: 0, password: '',
    });
    const [signingOut, setSigningOut] = useState(false);
    const [notice, setNotice] = useState('');
    const [refreshing, setRefreshing] = useState(false);
    const [ledgerLoading, setLedgerLoading] = useState(false);
    const lock = useRef(false);
    const ledgerRequest = useRef(0);
    const [restricted, setRestricted] = useState(false);
    const [shielded, setShielded] = useState(false);
    const [ledgerRestricted, setLedgerRestricted] = useState(false);
    async function protectedFetch(url: string, options: RequestInit) {
        const response = await fetch(url, { ...options, cache: 'no-store' });
        if (response.status === 401 || response.status === 403) {
            reset();
            throw new Error('Access changed.');
        }
        return response;
    }
    function begin() {
        if (lock.current) return false;
        if (refreshing || ledgerLoading) {
            setError('Refresh in progress. Please try again when it finishes.');
            return false;
        }
        lock.current = true;
        setBusy(true);
        setNotice('');
        setError('');
        return true;
    }
    function finish() {
        lock.current = false;
        setBusy(false);
    }
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(''), 3500);
        return () => clearTimeout(timer);
    }, [notice]);

    async function load(scope = '', signal?: AbortSignal) {
        setRefreshing(true);
        try {
            const r = await fetch('/api/crm?scope=' + (scope || 'home&workspace=1'), { cache: 'no-store', signal });
            const j = await r.json();
            if (signal?.aborted) return;
            if (r.status === 401) {
                if (data) reset();
                else if (!signal) setError('Session expired. Please sign in again.');
                return;
            }
            if (j.mustChangePassword) { if (data) reset(); else setMustChange(true); return; }
            if (r.status === 403) { if (data) reset(); else setRestricted(true); return; }
            if (r.ok && !scope && j.personal === true && j.user?.role === 'Salesperson') {
                if (data && (data.user.userId !== j.user.userId || !data.personal)) { reset(); return; }
                if (!j.salesWorkspace || window.location.pathname === '/') window.history.replaceState(null, '', '/dashboard');
                setData(j);
                setError('');
                return;
            }
            const viewerId = j.viewerId ?? j.user?.userId;
            const viewerRole = j.viewerRole ?? j.user?.role;
            if (data && (data.user.userId !== viewerId || data.user.role !== viewerRole)) {
                reset();
                return;
            }
            if (!r.ok || !j.summary || (!scope && (!j.user || !Array.isArray(j.leads) ||
                !Array.isArray(j.followUps) || !Array.isArray(j.transactions) ||
                !Array.isArray(j.stageCounts) || !Array.isArray(j.customers) || !Array.isArray(j.salespeople)))) {
                throw new Error(j.message || 'Unable to refresh CRM. Please retry.');
            }
            if (scope) {
                setData((prev: Data) => prev && ({ ...prev, ...j, summary: { ...prev.summary, ...j.summary } }));
            } else {
                setData((prev: Data) => ({ ...j, ...(prev?.user.userId === j.user.userId && prev?.user.role === j.user.role && prev?.wholesalers
                    ? { wholesalers: prev.wholesalers, salespersons: prev.salespersons } : {}) }));
            }
            setError('');
        } catch (e: any) {
            if (!signal?.aborted && data) reset();
            else if (!signal?.aborted) setError((scope ? 'Saved, but refresh failed. ' : '') + e.message);
        } finally {
            if (!signal?.aborted) { setCheckingSession(false); setRefreshing(false); }
        }
    }
    async function loadLedger(account?: string) {
        const request = ++ledgerRequest.current;
        setLedgerLoading(true);
        try {
            const r = await fetch('/api/wholesalers' + (account ? '?account=' + encodeURIComponent(account) : ''), { cache: 'no-store' });
            if (request !== ledgerRequest.current) return;
            if (r.status === 401) { reset(); return; }
            if (r.status === 403) {
                setLedgerRestricted(true);
                setWholesalerModal('');
                setWholesalerForm({});
                setSelectedWholesalerId('');
                setData((prev: Data) => prev && ({ ...prev, wholesalers: undefined, salespersons: undefined,
                    summary: { ...prev.summary, dispatched: null, dispatchCount: null } }));
                return;
            }
            const j = await r.json();
            if (!r.ok || !Array.isArray(j.wholesalers)) throw new Error();
            if (request !== ledgerRequest.current) return;
            setLedgerRestricted(false);
            setData((prev: Data) => {
                if (!prev) return prev;
                const wholesalers = j.wholesalers;
                let dispatchCount = 0, paise = 0;
                for (const w of wholesalers) {
                    dispatchCount += w.dispatches.length;
                    paise += Math.round(w.summary.totalDispatched * 100);
                }
                return { ...prev, wholesalers, salespersons: j.salespersons || [],
                    summary: { ...prev.summary, dispatchCount, dispatched: paise / 100 } };
            });
            setError('');
        } catch {
            if (request === ledgerRequest.current) {
                if (data?.wholesalers) reset();
                else setError('Unable to refresh ledger. Use Refresh to retry.');
            }
        } finally {
            if (request === ledgerRequest.current) setLedgerLoading(false);
        }
    }
    useEffect(() => {
        const controller = new AbortController();
        const start = () => {
            if (document.hidden) return;
            document.removeEventListener('visibilitychange', start);
            void load('', controller.signal);
        };
        document.addEventListener('visibilitychange', start);
        start();
        return () => { controller.abort(); document.removeEventListener('visibilitychange', start); };
    }, []);
    const needsLedger = !!data && !ledgerRestricted && !data.wholesalers && tab === 'wholesalers';
    useEffect(() => {
        if (needsLedger && !busy && !refreshing) void loadLedger();
    }, [needsLedger, busy, refreshing]);
    function refresh() {
        if (tab === 'wholesalers') return loadLedger();
        if (tab === 'admin') {
            setDeviceReload(n => n + 1);
            setActivityLogReload(n => n + 1);
            setEmployeeReload(n => n + 1);
        }
        return load();
    }

    useEffect(() => {
        const pathTab = pathname?.slice(1);
        if (data?.user.role === 'Salesperson' && (pathTab === 'admin' || pathTab === 'team')) {
            window.history.replaceState(null, '', '/dashboard');
            setTab('dashboard');
            return;
        }
        setTab(pathTab || 'dashboard');
    }, [pathname, data?.user.role]);
    function selectTab(nextTab: string) {
        // Enabled destinations must run the server workspace and session checks.
        if (pilotTabs.includes(nextTab)) {
            window.location.assign(`/${nextTab}`);
            return;
        }
        setTab(nextTab);
        if (pathname !== `/${nextTab}`) window.history.pushState(null, '', `/${nextTab}`);
    }
    async function signIn(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (!begin()) return;
        try {
            const form = new FormData(e.currentTarget);
            const username = String(form.get('username') ?? '').trim();
            const password = String(form.get('password') ?? '');
            if (!username || !password) throw new Error('Enter your username or User ID and password.');
            const fingerprint = localStorage.getItem('atcrm_fp') || crypto.randomUUID() + navigator.userAgent.slice(0, 24);
            localStorage.setItem('atcrm_fp', fingerprint);
            const response = await fetch('/api/auth/login', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password, fingerprint,
                    deviceName: navigator.platform, browser: navigator.userAgent, os: navigator.platform }),
            });
            const result = await response.json();
            if (!response.ok || !result.success) {
                setError(result.message || 'Unable to sign in. Please retry.');
                return;
            }
            setLogin({ username: '', password: '' });
            setError('');
            if (result.mustChangePassword) { setMustChange(true); return; }
            await load();
        } catch (error) {
            setError(error instanceof TypeError ? 'Cannot reach the sign-in service. Please retry.'
                : error instanceof DOMException ? 'Allow browser storage for device verification.'
                : error instanceof Error ? error.message : 'Sign-in unavailable.');
        } finally { finish(); }
    }
    async function logout() {
        if (!begin()) return;
        try {
            setSigningOut(true);
            const response = await fetch('/api/auth/logout', { method: 'POST' });
            if (!response.ok) throw new Error();
            reset();
        } catch { setSigningOut(false); setError('Sign out failed. Please retry.'); }
        finally { finish(); }
    }
    async function changePw(e: any) { e.preventDefault(); if (!begin()) return; try { const r = await fetch('/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) }); if (!r.ok) throw new Error('Password update failed'); setMustChange(false); setPw(''); await load(); } catch (e: any) { setError(e.message) } finally { finish() } }
    async function record(method: string, type: string, id?: string, fields?: any) {
        if (!begin()) return;
        try {
            const deleting = method === 'DELETE';
            const response = await protectedFetch('/api/records' + (deleting ? '?' + new URLSearchParams({ type, id: id! }) : ''), {
                method, headers: { 'Content-Type': 'application/json' },
                body: deleting ? undefined : JSON.stringify({ type, id, data: fields }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Unable to save record.');
            if (method === 'POST') { setModal(''); setEditing(null); }
            setNotice(deleting ? 'Record deleted.' : 'Record saved.');
            await load(type);
        } catch (e: any) {
            setError(e.message);
        } finally { finish(); }
    }
    function save(e: React.FormEvent) {
        e.preventDefault();
        return record('POST', modal, editing?.id, form);
    }
    function stageChange(id: string, stage: string) { return record('PATCH', 'lead', id, { stage }); }
    function remove(type: string, id: string) {
        if (confirm('Delete this record?')) return record('DELETE', type, id);
    }



    function open(type: string, row?: any) { if (busy || refreshing || ledgerLoading) return; setError(''); setEditing(row || null); setForm(row ? Object.fromEntries(Object.entries(row).map(([key,value]) => [key, ['date','nextDate','dateReceived','nextFollowUp'].includes(key) && typeof value === 'string' ? value.slice(0,10) : value])) : type === 'lead' ? { stage: 'New Enquiry', temperature: 'Warm', salesperson: data.user.fullName, dateReceived: new Date().toISOString().slice(0, 10) } : type === 'followUp' ? { status: 'Upcoming', salesperson: data.user.fullName, date: new Date().toISOString().slice(0, 10) } : { date: new Date().toISOString().slice(0, 10), salesperson: data.user.fullName, qty: 1, amountPaid: 0 }); setModal(type) }

    function openWholesalerModal(action: string, account?: any) {
        if (busy || ledgerLoading || !data.wholesalers) return;
        setWholesalerForm({
            action,
            wholesalerId: account?.wholesalerId || '',
            name: '', mobile: '', address: '', notes: '', salesperson: data.user.fullName,
            dispatchDate: new Date().toISOString().slice(0, 10), invoiceNumber: '', description: '', totalAmount: '',
            paymentDate: new Date().toISOString().slice(0, 10), amount: '', paymentMode: 'Bank Transfer', reference: '',
        });
        setWholesalerModal(action);
    }

    function ledgerActions(account: any, kind: 'Account' | 'Dispatch' | 'Payment', row: any) {
        const target = { id: row.id, wholesalerId: account.wholesalerId };
        const action = kind === 'Account' ? 'createAccount' : kind === 'Dispatch' ? 'createDispatch' : 'receivePayment';
        function edit() {
            const fields = kind === 'Account'
                ? ['name', 'mobile', 'address', 'salesperson', 'notes']
                : kind === 'Dispatch' ? ['dispatchDate', 'invoiceNumber', 'description', 'totalAmount', 'notes']
                : ['paymentDate', 'amount', 'paymentMode', 'reference', 'notes'];
            const values = Object.fromEntries(fields.map(key => [key, key.endsWith('Date') ? row[key].slice(0, 10) : row[key] ?? '']));
            setWholesalerForm({ ...target, ...values, action: 'edit' + kind });
            setWholesalerModal(action);
        }
        function remove() {
            if (kind === 'Account' && (account.dispatches.length || account.payments.length)) {
                alert('Only empty accounts can be deleted. Use View Ledger to review individual entries.');
                return;
            }
            const detail = kind === 'Account' ? account.wholesalerId
                : (row.dispatchId || row.paymentId) + ' for INR ' + Number(row.totalAmount ?? row.amount).toFixed(2);
            if (confirm('Delete ' + kind.toLowerCase() + ' ' + detail + ' from ' + account.name + '? This cannot be undone.'))
                void submitLedger({ ...target, action: 'delete' + kind });
        }
        return <>
            <LedgerButton tone="edit" label={"Edit " + kind} icon={Pencil} disabled={busy || ledgerLoading} onClick={edit} />
            <LedgerButton label={"Delete " + kind}
                icon={Trash2} tone="delete" disabled={busy} onClick={remove} />
        </>;
    }

    async function submitLedger(payload: typeof wholesalerForm) {
        if (!begin()) return;
        try {
            const response = await protectedFetch('/api/wholesalers', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Unable to save ledger entry.');
            setWholesalerModal('');
            setNotice('Ledger saved.');
            await loadLedger(result.account?.wholesalerId || payload.wholesalerId);
        } catch (error: any) {
            setError(error.message || 'Unable to save ledger entry.');
        } finally { finish(); }
    }

    async function saveEmployee(e: any) {
        e.preventDefault();
        if (!begin()) return;
        try {
            const isEditing = Boolean(employeeEditing);
            const payload = {
                ...employeeForm,
                username: employeeForm.username.trim().toLowerCase(),
                fullName: employeeForm.fullName.trim(),
                monthlyTarget: Number(employeeForm.monthlyTarget || 0),
                ...(isEditing ? { action: 'updateUser', userId: employeeEditing.userId } : {}),
            };
            const response = await protectedFetch('/api/admin/users', {
                method: isEditing ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Employee operation failed.');
            clearEmployeeForm();
            if (!isEditing) setEmployeePage(1);
            setEmployeeReload(value => value + 1);
            setNotice(result.message || 'Employee saved successfully.');
            setActivityLogReload(n => n + 1);
            setData((prev: Data) => ({ ...prev, wholesalers: undefined, salespersons: undefined }));
            const affectsRecords = isEditing && (employeeEditing.fullName !== payload.fullName ||
                employeeEditing.userId === data.user.userId);
            await load(affectsRecords ? '' : 'team');
        } catch (error: any) {
            alert(error.message || 'Unable to save employee.');
        } finally {
            finish();
        }
    }

    function clearEmployeeForm() {
        setEmployeeEditing(null);
        setEmployeeForm({ username: '', fullName: '', role: 'Salesperson', monthlyTarget: 0, password: '' });
        setEmployeeFormOpen(false);
    }

    function editEmployee(employee: any) {
        setEmployeeEditing(employee);
        setEmployeeFormOpen(true);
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
        if (!begin()) return;
        try {
            const response = await protectedFetch('/api/admin/users', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'setUserStatus', userId: employee.userId, status }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Status update failed.');
            setNotice(result.message || 'Employee status updated.');
            setEmployeeReload(value => value + 1);
            setActivityLogReload(n => n + 1);
            setData((prev: Data) => ({ ...prev, wholesalers: undefined, salespersons: undefined }));
            await load('team');
        } catch (error: any) {
            alert(error.message || 'Status update failed.');
        } finally { finish(); }
    }

    async function resetEmployeePassword(employee: any) {
        const newPassword = prompt(`Enter a new password for ${employee.fullName} (minimum 8 characters):`);
        if (newPassword === null) return;
        if (newPassword.length < 8) {
            alert('Password must contain at least 8 characters.');
            return;
        }
        if (!confirm(`Reset ${employee.fullName}'s password? Their active sessions will be signed out.`)) return;
        if (!begin()) return;
        try {
            const response = await protectedFetch('/api/admin/users', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'resetPassword', userId: employee.userId, newPassword }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Password reset failed.');
            alert(result.message || 'Password reset successfully.');
            setEmployeeReload(value => value + 1);
            setActivityLogReload(n => n + 1);
        } catch (error: any) {
            alert(error.message || 'Password reset failed.');
        } finally { finish(); }
    }

    const isSp = data?.user?.role === 'Salesperson'; const isAdmin = data?.user?.role === 'Super Admin'; const isManager = data?.user?.role === 'Manager';
    const filtered = useMemo(() => {
        const needle = query.toLowerCase();
        return (rows: any[]) => needle ? rows.filter(row => JSON.stringify(row).toLowerCase().includes(needle)) : rows;
    }, [query]);
    const pipeline = useMemo(() => {
        const groups = new Map<string, any[]>(stages.map(stage => [stage, []]));
        if (tab === 'pipeline') for (const lead of filtered(data?.leads || [])) groups.get(lead.stage)?.push(lead);
        return groups;
    }, [data?.leads, filtered, tab]);
    const team = useMemo(() => {
        if (tab !== 'team' || !data || data.personal) return [];
        const totals = new Map<string, { orders: number; revenue: number }>();
        for (const sale of data.transactions) {
            const total = totals.get(sale.salesperson) || { orders: 0, revenue: 0 };
            total.orders++;
            total.revenue += Number(sale.orderValue);
            totals.set(sale.salesperson, total);
        }
        return data.salespeople.map((person: any) => ({ ...person, orders: 0, revenue: 0, ...totals.get(person.name) }));
    }, [tab, data?.transactions, data?.salespeople]);
    useEffect(() => {
        if (tab !== 'admin' || !isAdmin) return;

        const controller = new AbortController();
        async function loadActivityLogs() {
            setActivityLogsLoading(true);
            setActivityLogsError('');
            try {
                const response = await protectedFetch(`/api/admin/activity-logs?page=${activityLogPage}`, {
                    cache: 'no-store',
                    signal: controller.signal,
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.message || 'Unable to load activity logs.');
                setActivityLogs(result.logs);
                setActivityLogTotal(result.total);
            } catch (error) {
                if (!controller.signal.aborted) {
                    setActivityLogsError(error instanceof Error ? error.message : 'Unable to load activity logs.');
                }
            } finally {
                if (!controller.signal.aborted) setActivityLogsLoading(false);
            }
        }

        void loadActivityLogs();
        return () => controller.abort();
    }, [tab, isAdmin, activityLogPage, activityLogReload]);
    useEffect(() => {
        if (tab !== 'admin' || !isAdmin) return;

        const controller = new AbortController();
        async function loadEmployees() {
            setEmployeesLoading(true);
            setEmployeesError('');
            try {
                const response = await protectedFetch(`/api/admin/users?page=${employeePage}`, {
                    cache: 'no-store',
                    signal: controller.signal,
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.message || 'Unable to load employees.');
                setEmployees(result.users);
                setEmployeeTotal(result.total);
            } catch (error) {
                if (!controller.signal.aborted) {
                    setEmployeesError(error instanceof Error ? error.message : 'Unable to load employees.');
                }
            } finally {
                if (!controller.signal.aborted) setEmployeesLoading(false);
            }
        }

        void loadEmployees();
        return () => controller.abort();
    }, [tab, isAdmin, employeePage, employeeReload]);
    useEffect(() => {
        if (!data) return;
        const controller = new AbortController();
        let version = 0;
        const restore = (event: PageTransitionEvent) => { if (event.persisted) reset(); };
        const clear = async () => {
            const request = ++version;
            setShielded(true);
            if (document.hidden) return;
            try {
                const response = await fetch('/api/crm?scope=session', { cache: 'no-store', signal: controller.signal });
                const viewer = await response.json();
                if (request !== version || controller.signal.aborted) return;
                if (!response.ok || viewer.viewerId !== data.user.userId || viewer.viewerRole !== data.user.role) reset();
                else if (data.personal) reset();
                else setShielded(false);
            } catch {
                if (!controller.signal.aborted && request === version) reset();
            }
        };
        window.addEventListener('pageshow', restore);
        document.addEventListener('visibilitychange', clear);
        if (document.hidden) void clear();
        return () => {
            controller.abort();
            window.removeEventListener('pageshow', restore);
            document.removeEventListener('visibilitychange', clear);
        };
    }, [data?.user.userId, data?.user.role, reset]);
    if (restricted) return <main className="min-h-screen grid place-items-center p-5">
        <section className="panel p-6 max-w-sm space-y-4"><h1 className="font-bold">Access restricted</h1>
        <p role="alert">{error || 'Verified ownership or team access is unavailable. Contact your administrator.'}</p>
        <a className="btn border" href="/ownership">Ownership requests</a>
        <button className="btn border" onClick={reset}>Retry</button>
        <button className="btn border" disabled={busy} onClick={logout}>Sign out</button></section></main>;
    if (checkingSession || shielded) return <main className="min-h-screen grid place-items-center"><div role="status" className="panel skeleton p-6 font-semibold">APPARELTECH - Checking session...</div></main>;
    if (mustChange) return <AccessFrame>
        <form onSubmit={changePw} className="panel space-y-5">
            <AccessTitle>Set your personal password</AccessTitle>
            <p>Your administrator-issued password must be changed before continuing.</p>
            {error && <div role="alert" className="text-xs text-red-700">{error}</div>}
            <div><label htmlFor="new-password">New password</label>
                <PasswordField id="new-password" className="field" autoComplete="new-password" minLength={8}
                    placeholder="At least 8 characters" value={pw} onChange={e => setPw(e.target.value)} required /></div>
            <AccessAction busy={busy}>{busy ? 'Saving...' : 'Update password'}</AccessAction>
        </form>
    </AccessFrame>;
    if (!data) return <AccessFrame>
        <form method="post" onSubmit={signIn} className="panel space-y-5">
            <AccessTitle>Welcome back</AccessTitle>
            <p>Sign in to your wholesale printing CRM.</p>
            {error && <div role="alert" className="rounded-lg bg-red-50 text-red-700 p-3 text-xs">{error}</div>}
            <div><label htmlFor="username">Username or User ID</label>
                <input id="username" name="username" autoCapitalize="none" spellCheck={false} className="field" value={login.username} onChange={e => setLogin({ ...login, username: e.target.value })} required autoComplete="username" /></div>
            <div><label htmlFor="password">Password</label>
                <PasswordField id="password" name="password" className="field" value={login.password} onChange={e => setLogin({ ...login, password: e.target.value })} required autoComplete="current-password" /></div>
            <AccessAction busy={busy}>{busy ? 'Signing in...' : 'Sign in'}</AccessAction>
            <SessionNote/>
        </form>
    </AccessFrame>;
    if (data.personal && data.salesWorkspace && tab !== 'wholesalers') return <Suspense fallback={<main className="panel skeleton p-6" role="status">Loading your workspace…</main>}>
        <SalesWorkspace key={data.user.salesBinding} user={data.user} tab={tab} logout={logout}
            busy={busy} error={error} reset={reset}/>
    </Suspense>;
    if (data.personal) return <main className="max-w-3xl mx-auto p-5 sm:py-12 space-y-5">
        <header className="flex items-center justify-between gap-3">
            <div className="crm-brand"><Mark/>APPARELTECH</div>
            <div className="flex flex-wrap gap-2">
                <button className="btn border" disabled={busy || refreshing} onClick={reset}><RefreshCw size={16}/>Refresh</button>
                <button className="btn border" disabled={busy} onClick={logout}><LogOut size={16}/>Sign out</button>
            </div>
        </header>
        <section className="panel p-6 space-y-3">
            <h1 className="font-bold text-2xl">Salesperson dashboard</h1>
            <p>Welcome, {data.user.fullName}</p>
            <p className="text-sm text-zinc-600">User ID · {data.user.userId}</p>
            <Highlight><p className="text-sm">Monthly target</p>
                <strong className="text-2xl">{money(data.user.monthlyTarget)}</strong></Highlight>
            {!data.records && <div className="rounded-xl border p-4 space-y-2 text-sm" role="status">
                <h2 className="font-semibold">Wholesaler accounts</h2>
                <p>{data.ownershipState === 'verified' ? 'Ownership verified' :
                    data.ownershipState === 'pending' ? 'Ownership approval pending' :
                    data.ownershipState === 'verification' ? 'Ownership pending verification' :
                    data.ownershipState === 'unassigned' ? 'Ownership not assigned' : 'Access restricted'}</p>
                <p className="text-zinc-600">Your personal records could not be verified. Refresh or ask your administrator to check your salesperson profile.</p>
            </div>}
            {error && <p role="alert">{error}</p>}
        </section>
        {data.records && <PersonalSales records={data.records}/>}
    </main>;
    const leadAssignees = modal !== 'lead' || isSp ? [data.user.fullName] :
        Array.from(new Set<string>([
            data.user.fullName,
            ...data.salespeople.map((person: { name: string }) => person.name),
            editing?.salesperson,
        ].filter(Boolean)));
    const nav = [['dashboard', 'Executive', LayoutDashboard], ['pipeline', 'Lead Pipeline', Kanban], ['followups', 'Follow-ups', Bell], ['wholesalers', 'Wholesaler Ledger', Wallet], ...(!isSp ? [['team', 'Sales Team', Target] as any] : []), ['vip', 'VIP & Repeat', Crown], ['customers', 'Customer 360°', Users], ...(isAdmin || isManager ? [['admin', isAdmin ? 'Security & Admin' : 'Add Salesperson', Shield] as any] : [])];
    const totalRevenue = data.summary.revenue, paid = data.summary.paid;
    const employeeFormElement = <form onSubmit={saveEmployee} onClick={event => { if (isAdmin) event.stopPropagation(); }} role={isAdmin ? 'dialog' : undefined} aria-modal={isAdmin || undefined} aria-labelledby="employee-form-title" className={isAdmin ? 'panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-5' : 'mt-5 rounded-xl border border-zinc-200 bg-zinc-50 p-4'}>
        <div className="flex items-center justify-between gap-3 mb-3">
            <h3 id="employee-form-title" className="text-xs font-bold">{isManager ? 'Create Salesperson Account' : employeeEditing ? `Edit Employee · ${employeeEditing.userId}` : 'Create New Employee'}</h3>
            {isAdmin && <button type="button" aria-label="Close employee form" onClick={clearEmployeeForm}><X size={18} /></button>}
        </div>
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
        <div className="flex items-center justify-between gap-2 mt-4">
            {employeeEditing && <button type="button" onClick={() => resetEmployeePassword(employeeEditing)} className="btn border">Reset Password</button>}
            <div className="ml-auto flex justify-end gap-2">
            {(isAdmin || employeeEditing) && <button type="button" onClick={clearEmployeeForm} className="btn border">Cancel</button>}
            <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Saving...' : employeeEditing ? 'Update Employee' : 'Create Employee'}</button>
            </div>
        </div>
    </form>;
    return <div className="min-h-screen"><aside className="fixed inset-y-0 left-0 z-20 hidden w-[238px] border-r border-zinc-200 bg-white p-5 lg:block"><div className="mb-9"><div className="crm-brand"><Mark/>APPARELTECH</div><div className="text-[9px] tracking-[.2em] text-zinc-400 mt-1">WHOLESALE CRM</div></div><div className="text-[9px] uppercase tracking-widest font-bold text-zinc-400 mb-3">Workspace</div><nav className="space-y-1">{nav.map(([id, label, Icon]: any) => <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => selectTab(id)} className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold ${tab === id ? 'bg-red-50 text-brand' : 'text-zinc-600 hover:bg-zinc-50'}`}><Icon size={16} />{label}{id === 'followups' && <span className="ml-auto pill">{data.summary.overdue + data.summary.today}</span>}</button>)}</nav><div className="absolute bottom-5 left-5 right-5 border-t pt-4"><div className="text-xs font-semibold">{data.user.fullName}</div><div className="text-[10px] text-zinc-400">{data.user.role}</div><button disabled={busy || refreshing || ledgerLoading} onClick={logout} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 shadow-sm transition-all hover:border-rose-300 hover:bg-rose-100 hover:text-rose-800 active:scale-[0.98]"><LogOut size={14} /> Sign out</button></div></aside>
        <main data-module={tab} className="lg:ml-[238px] p-4 pb-24 sm:p-6 sm:pb-24 xl:p-8 xl:pb-8 max-w-[1800px]"><header className="flex flex-wrap items-center justify-between gap-3 mb-7"><div><div className="text-[10px] tracking-[.15em] uppercase text-zinc-400 font-bold">Wholesale Printing & Machinery CRM · {new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</div><h1 className="text-2xl font-bold mt-1">{nav.find(n => n[0] === tab)?.[1] || 'CRM'}</h1></div><div className="flex items-center gap-2"><div className="relative"><Search size={14} className="absolute left-3 top-3 text-zinc-400" /><input className="field !pl-9 w-48 sm:w-60" placeholder={tab === 'dashboard' ? 'Search orders...' : 'Search records...'} value={query} onChange={e => setQuery(e.target.value)} /></div><button aria-label="Refresh" disabled={busy || refreshing || ledgerLoading} onClick={refresh} className="btn border bg-white"><RefreshCw className={refreshing || ledgerLoading ? "animate-spin" : ""} size={14} /></button>{tab === 'wholesalers' ? <button disabled={!data.wholesalers || busy || ledgerLoading} onClick={() => openWholesalerModal('createAccount')} className="btn btn-primary"><Plus size={15} /> Add Wholesaler</button> : <button disabled={busy || refreshing || ledgerLoading} onClick={() => open(tab === 'followups' ? 'followUp' : tab === 'customers' ? 'transaction' : 'lead')} className="btn btn-primary"><Plus size={15} /> Add {tab === 'followups' ? 'Follow-up' : tab === 'customers' ? 'Order' : 'Lead'}</button>}</div></header>
            {(notice || busy || ledgerLoading) && <div role="status" className="fixed top-3 left-1/2 -translate-x-1/2 z-[80] rounded-lg shadow bg-zinc-900 text-white px-4 py-2 text-sm">{notice || (signingOut ? 'Signing out...' : ledgerLoading ? 'Loading ledger...' : 'Saving...')}</div>}
            {error && <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
            {tab === 'dashboard' && <><div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-5">{(isSp ? [['My Active Leads', data.summary.activeLeads, Kanban], ['Follow-ups Due', data.summary.overdue + data.summary.today, Bell], ['My Orders', data.summary.orders, ShoppingBag], ['My Revenue', totalRevenue, Wallet]] : [['Total Revenue', totalRevenue, Wallet], ['Orders', data.summary.orders, ShoppingBag], ['Customers', data.summary.customers, Users], ['Active Leads', data.summary.activeLeads, Kanban]]).map(([label, value, Icon]: any) => <Highlight key={label}><div className="flex justify-between text-zinc-400"><span className="text-xs font-semibold">{label}</span><Icon size={16} /></div><div className="text-xl sm:text-2xl font-bold mt-3 tabular-nums">{typeof value === 'number' && label.includes('Revenue') ? money(value) : <Count value={value}/>}</div><div className="text-[10px] text-zinc-400 mt-1">{label.includes('Revenue') ? 'Value of recorded orders' : label.includes('Leads') ? 'Excludes won and lost leads' : label === 'Customers' ? 'Customer profiles' : label.includes('Orders') ? 'Recorded sales transactions' : 'Due today or overdue'}</div></Highlight>)}</div><div className="panel mb-5 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                    <strong>{data.summary.dispatched === null ? 'Wholesaler dispatches unavailable' :
                        <>Wholesaler dispatches: {data.summary.dispatchCount} - {ledgerMoney(data.summary.dispatched)}</>}</strong>
                    <p className="mt-1 text-zinc-500">Dispatches and won lead estimates are tracked separately from order revenue.</p>
                </div>
                <button className="btn border" onClick={() => selectTab('wholesalers')}>Open ledger <ChevronRight size={14} /></button>
            </div>
            <div className="grid xl:grid-cols-3 gap-4"><section className="panel p-5 xl:col-span-2"><div className="flex justify-between mb-4"><div><h2 className="font-bold text-sm">Lead funnel</h2><p className="text-[11px] text-zinc-400">All leads by stage and estimated value</p></div><span className="pill">{data.summary.leads} {data.summary.leads === 1 ? 'lead' : 'leads'}</span></div><div className="space-y-3">{data.stageCounts.map((s: any) => <div key={s.stage}><div className="flex justify-between text-[11px] mb-1"><span>{s.stage}</span><span className="font-semibold">{s.count} · {money(s.value)}</span></div><div className="h-2 bg-zinc-100 rounded-full overflow-hidden"><div className="h-full bg-brand rounded-full" style={{ width: `${data.summary.leads ? s.count / data.summary.leads * 100 : 0}%` }} /></div></div>)}</div></section><section className="panel p-5"><h2 className="font-bold text-sm">Follow-up attention</h2><p className="text-[11px] text-zinc-400 mb-5">Open tasks requiring action</p><div className="text-3xl font-bold">{data.summary.overdue + data.summary.today}</div><div className="text-xs text-zinc-500">Due today or overdue</div><div className="grid grid-cols-2 gap-2 mt-5"><div className="rounded-xl bg-red-50 p-3"><div className="text-xs text-red-700">Overdue</div><div className="text-xl font-bold text-red-800">{data.summary.overdue}</div></div><div className="rounded-xl bg-amber-50 p-3"><div className="text-xs text-amber-700">Today</div><div className="text-xl font-bold text-amber-800">{data.summary.today}</div></div></div><button onClick={() => selectTab('followups')} className="btn border w-full mt-4">Open follow-ups <ChevronRight size={14} /></button></section></div><section className="panel p-5 mt-4"><h2 className="font-bold text-sm mb-3">Recent orders</h2><RecordTable rows={filtered(data.transactions).slice(0, 6)} columns={['transactionId', 'date', 'customerName', 'product', 'orderValue', 'paymentStatus']} currency="orderValue" /></section></>}
            {tab === 'pipeline' && <div className="flex gap-3 overflow-x-auto pb-4">{stages.map(stage => <div key={stage} className="kanban rounded-xl bg-zinc-100/80 p-2.5"><div className="flex justify-between items-center p-2"><span className="text-[11px] font-bold">{stage}</span><span className="pill">{pipeline.get(stage)!.length}</span></div><div className="space-y-2 min-h-32" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('lead'); if (id) stageChange(id, stage) }}>{pipeline.get(stage)!.map((l: any) => <div key={l.leadId} draggable onDragStart={e => e.dataTransfer.setData('lead', l.leadId)} className="panel p-3 cursor-grab"><div className="flex justify-between"><b className="text-xs">{l.customerName}</b><button type="button" onClick={() => remove('lead', l.leadId)} title="Delete lead" aria-label={`Delete ${l.customerName}`}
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
            {tab === 'followups' && <section className="panel overflow-hidden"><RecordTable rows={filtered(data.followUps)} columns={['customerName', 'mobile', 'nextDate', 'time', 'salesperson', 'method', 'outcome', 'status']} actions={(r: any) => <><button aria-label="Complete follow-up" disabled={busy} onClick={() => record('PATCH', 'followUp', r.followUpId, { status: 'Completed' })} className="text-emerald-700"><Check size={14} /></button><button onClick={() => open('followUp', { ...r, id: r.followUpId })}>Edit</button><button aria-label="Delete follow-up" onClick={() => remove('followUp', r.followUpId)}><Trash2 size={13} /></button></>} /></section>}
            {tab === 'wholesalers' && ledgerRestricted &&
                <div className="panel p-5" role="status">Wholesaler ledger unavailable. Refresh to retry.</div>}
            {tab === 'wholesalers' && !ledgerRestricted && data.wholesalers && <div className="space-y-4">
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                    {[
                        ['Wholesalers', (data.wholesalers || []).length],
                        ['Total Dispatched', ledgerMoney((data.wholesalers || []).reduce((n: number, w: any) => n + Number(w.summary?.totalDispatched || 0), 0))],
                        ['Amount Received', ledgerMoney((data.wholesalers || []).reduce((n: number, w: any) => n + Number(w.summary?.totalReceived || 0), 0))],
                        ['Outstanding', ledgerMoney((data.wholesalers || []).reduce((n: number, w: any) => n + Number(w.summary?.outstanding || 0), 0))],
                    ].map(([label, value]: any) => <Highlight key={label}><div className="text-xs font-semibold text-zinc-500">{label}</div><div className="text-xl font-bold mt-2">{value}</div></Highlight>)}
                </div>
                <section className="panel overflow-hidden">
                    <div className="p-5 border-b"><h2 className="font-bold text-sm">Wholesaler accounts</h2><p className="text-xs text-zinc-500 mt-1">Credit dispatches, receipts, outstanding balances and advance payments. Receipts are adjusted FIFO.</p></div>
                    <div className="divide-y">{filtered(data.wholesalers || []).map((w: any) => <div key={w.wholesalerId} className="p-4 sm:p-5">
                        <div className="flex flex-wrap justify-between gap-3"><div>
                            <div className="font-bold text-sm">{w.name}</div>
                            <div className="text-xs text-zinc-500 mt-1">{w.mobile || 'No mobile'} · Assigned: {w.salesperson}</div>
                            <div className="text-[10px] text-zinc-400 mt-1">{w.wholesalerId}{w.address ? ` · ${w.address}` : ''}</div>
                        </div>
                        <div className="flex items-center gap-1.5" role="group" aria-label={w.name}>
                            <LedgerButton tone="view" label={selectedWholesalerId === w.wholesalerId ? 'Hide Ledger' : 'View Ledger'}
                                icon={selectedWholesalerId === w.wholesalerId ? EyeOff : Eye}
                                expanded={selectedWholesalerId === w.wholesalerId}
                                onClick={() => setSelectedWholesalerId(selectedWholesalerId === w.wholesalerId ? '' : w.wholesalerId)} />
                            <LedgerButton tone="dispatch" label="Dispatch" icon={Truck} onClick={() => openWholesalerModal('createDispatch', w)} />
                            {ledgerActions(w, 'Account', w)}
                            <LedgerButton label="Receive Payment" icon={Wallet} tone="payment" onClick={() => openWholesalerModal('receivePayment', w)} />
                        </div></div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-4">{[['Dispatched', w.summary?.totalDispatched], ['Received', w.summary?.totalReceived], ['Outstanding', w.summary?.outstanding], ['Advance', w.summary?.advance]].map(([label, value]: any) => <div key={label} className="rounded-lg bg-zinc-50 p-3"><div className="text-[10px] text-zinc-500">{label}</div><div className="text-sm font-bold mt-1">{ledgerMoney(Number(value || 0))}</div></div>)}</div>
                        {selectedWholesalerId === w.wholesalerId && <div className="mt-5 space-y-5">
                            <div><h3 className="font-bold text-xs mb-2">Dispatch history</h3><RecordTable ledger actions={(row: any) => ledgerActions(w, 'Dispatch', row)} rows={w.dispatches || []} columns={['dispatchId', 'dispatchDate', 'invoiceNumber', 'description', 'totalAmount', 'allocatedAmount', 'outstanding']} currency="totalAmount" /></div>
                            <div><h3 className="font-bold text-xs mb-2">Payment history</h3><RecordTable ledger actions={(row: any) => ledgerActions(w, 'Payment', row)} rows={w.payments || []} columns={['paymentId', 'paymentDate', 'amount', 'allocatedAmount', 'advanceAmount', 'paymentMode', 'reference']} currency="amount" /></div>
                        </div>}
                    </div>)}{!(data.wholesalers || []).length && <div className="p-10 text-center text-sm text-zinc-400">No wholesaler accounts found.</div>}</div>
                </section>
            </div>}
            {tab === 'customers' && <section className="panel overflow-hidden"><RecordTable rows={filtered(data.customers)} columns={['customerId', 'name', 'mobile', 'salesperson', 'type', 'totalOrders', 'ltv', 'lastPurchase']} /><h2 className="p-4 font-bold text-sm">Orders</h2><RecordTable rows={filtered(data.transactions)} columns={['transactionId','date','customerName','orderValue','paymentStatus']} currency="orderValue" actions={(r: any) => <button onClick={() => open('transaction', {...r, id:r.transactionId})}>Edit</button>} /></section>}
            {tab === 'vip' && <div className="panel p-5"><h2 className="font-bold text-sm">VIP & Repeat customer intelligence</h2><p className="text-xs text-zinc-500 mt-1">Customer lifetime value, order frequency and inactive/VIP classifications from the imported Repeat Customers, VIP Customers and VIP Inactive Customers sheets.</p><div className="grid md:grid-cols-3 gap-3 mt-5"><Metric label="Repeat customers" value={data.customers.filter((c: any) => c.totalOrders > 1).length} /><Metric label="High lifetime value" value={data.customers.filter((c: any) => Number(c.ltv) >= 50000).length} /><Metric label="Customer base" value={data.customers.length} /></div><div className="mt-5"><RecordTable rows={filtered(data.customers.filter((c: any) => c.totalOrders > 1))} columns={['customerId', 'name', 'salesperson', 'totalOrders', 'ltv', 'lastPurchase', 'status']} /></div></div>}
            {tab === 'team' && !isSp && <div className="panel overflow-hidden"><div className="p-5 border-b"><h2 className="font-bold text-sm">Sales team & targets</h2><p className="text-xs text-zinc-400">Monthly targets and recorded sales by salesperson</p></div><RecordTable rows={team} columns={['name', 'target', 'orders', 'revenue']} /></div>}
            {tab === 'admin' && <div className="space-y-4">
                {isAdmin && <>
                <ApprovalDashboard viewerId={data.user.userId} expire={reset} reload={deviceReload}
                    updated={() => setActivityLogReload(n => n + 1)} />
                <DisplaySettings/>
                <section className="panel p-5">
                    <h2 className="font-bold text-sm flex gap-2 items-center"><Activity size={16} /> Recent activity log</h2>
                    <div className="mt-3">
                        {activityLogsError ? <div role="alert" className="flex items-center justify-between gap-3 py-3 text-xs text-red-700"><span>{activityLogsError}</span><button type="button" className="btn border" onClick={() => setActivityLogReload(value => value + 1)}>Retry</button></div>
                                : activityLogsLoading && !activityLogs.length ? <p className="skeleton" role="status">Loading...</p> : <RecordTable rows={activityLogs} columns={['timestamp', 'username', 'role', 'eventType', 'actionStatus', 'details']} />}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                            <span className="text-xs text-zinc-500">
                                Showing {activityLogTotal ? (activityLogPage - 1) * 10 + 1 : 0}–{Math.min(activityLogPage * 10, activityLogTotal)} of {activityLogTotal}
                            </span>
                            <div className="flex gap-2">
                                <button type="button" className="btn border" disabled={activityLogPage === 1 || activityLogsLoading} onClick={() => setActivityLogPage(page => page - 1)}>Previous</button>
                                <button type="button" className="btn border" disabled={activityLogPage * 10 >= activityLogTotal || activityLogsLoading} onClick={() => setActivityLogPage(page => page + 1)}>Next</button>
                            </div>
                        </div>
                    </div>
                </section>
                </>}
                <section className="panel p-5">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                        <div><h2 className="font-bold text-sm">{isAdmin ? 'Employee Management' : 'Add Salesperson'}</h2><p className="text-xs text-zinc-500 mt-1">{isAdmin ? 'Create accounts and manage employee roles, targets, status and passwords.' : 'Create a salesperson account for your team.'}</p></div>
                        {isAdmin && <button type="button" onClick={() => { clearEmployeeForm(); setEmployeeFormOpen(true); }} className="btn btn-primary"><Plus size={14} /> Create Employee</button>}
                    </div>
                    {!isAdmin && employeeFormElement}
                    {isAdmin && employeeFormOpen && <div className="fixed inset-0 z-[70] grid place-items-center bg-black/40 p-4" onClick={event => { if (event.target === event.currentTarget) clearEmployeeForm(); }}>{employeeFormElement}</div>}
                    {isAdmin && <div className="mt-5">
                        {employeesError ? <div role="alert" className="flex items-center justify-between gap-3 py-3 text-xs text-red-700"><span>{employeesError}</span><button type="button" className="btn border" onClick={() => setEmployeeReload(value => value + 1)}>Retry</button></div>
                                : employeesLoading && !employees.length ? <p className="skeleton" role="status">Loading...</p> : <RecordTable rows={employees} columns={['userId', 'username', 'fullName', 'role', 'status', 'monthlyTarget', 'lastLogin']}
                            actions={(employee: any) => <div className="flex flex-wrap items-center gap-1.5">
                                <button type="button" onClick={() => editEmployee(employee)} title={`Edit ${employee.fullName}`} aria-label={`Edit ${employee.fullName}`}
                                    className="inline-flex items-center justify-center rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700 transition-colors hover:bg-blue-100">
                                    <Pencil size={14} />
                                </button>
                                <button
                                    type="button"
                                    role="switch" disabled={busy}
                                    aria-checked={employee.status === 'Active'}
                                    aria-label={`${employee.status === 'Active' ? 'Deactivate' : 'Activate'} ${employee.fullName}`}
                                    title={employee.status === 'Active' ? 'Deactivate employee' : 'Activate employee'}
                                    onClick={() => changeEmployeeStatus(employee)}
                                    className={`inline-flex h-6 w-11 items-center rounded-full p-1 transition-colors ${employee.status === 'Active' ? 'bg-emerald-500' : 'bg-zinc-300'}`}
                                >
                                    <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${employee.status === 'Active' ? 'translate-x-5' : 'translate-x-0'}`} />
                                </button>
                            </div>} />}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                            <span className="text-xs text-zinc-500">
                                Showing {employeeTotal ? (employeePage - 1) * 10 + 1 : 0}–{Math.min(employeePage * 10, employeeTotal)} of {employeeTotal}
                            </span>
                            <div className="flex gap-2">
                                <button type="button" className="btn border" disabled={employeePage === 1 || employeesLoading} onClick={() => setEmployeePage(page => page - 1)}>Previous</button>
                                <button type="button" className="btn border" disabled={employeePage * 10 >= employeeTotal || employeesLoading} onClick={() => setEmployeePage(page => page + 1)}>Next</button>
                            </div>
                        </div>
                    </div>} 
                </section>
            </div>}
            <nav aria-label="Mobile CRM navigation" className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-zinc-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/90 pb-[env(safe-area-inset-bottom)]">
                <div className="flex items-stretch gap-1 overflow-x-auto overscroll-x-contain px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {nav.map(([id, label, Icon]: any) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => selectTab(id)}
                            aria-current={tab === id ? 'page' : undefined}
                            className={`flex min-w-[76px] shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-center text-[10px] leading-tight transition-colors ${tab === id ? 'bg-red-50 font-semibold text-brand' : 'text-zinc-500 hover:bg-zinc-50'}`}
                        >
                            <Icon size={18} strokeWidth={tab === id ? 2.4 : 1.8} />
                            <span className="max-w-[88px] whitespace-normal">{label}</span>
                            {id === 'followups' && <span className="sr-only">{data.summary.overdue + data.summary.today} due</span>}
                        </button>
                    ))}
                </div>
            </nav>
        </main>
        {wholesalerModal && <div className="fixed inset-0 z-[60] bg-black/40 p-4 grid place-items-center">
            <form onSubmit={e => { e.preventDefault(); void submitLedger(wholesalerForm); }}
                className="panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-5">
                <div className="flex justify-between items-center mb-4">
                    <h2 className="font-bold">{wholesalerForm.id ? (wholesalerModal === 'createAccount' ? 'Edit Wholesaler' : wholesalerModal === 'createDispatch' ? 'Edit Dispatch' : 'Edit Payment')
                        : wholesalerModal === 'createAccount' ? 'Add Wholesaler' : wholesalerModal === 'createDispatch' ? 'Record Material Dispatch' : 'Receive Payment'}</h2>
                    <button type="button" disabled={busy} onClick={() => setWholesalerModal('')} aria-label="Close dialog"><X size={18}/></button>
                </div>
                {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
                <div className="grid sm:grid-cols-2 gap-3">
                    {(wholesalerModal === 'createAccount' ? ['name', 'mobile', 'address', 'salesperson', 'notes']
                        : wholesalerModal === 'createDispatch' ? ['dispatchDate', 'invoiceNumber', 'description', 'totalAmount', 'notes']
                        : ['paymentDate', 'amount', 'paymentMode', 'reference', 'notes']).map((key: string) =>
                        <label key={key} className="text-[11px] font-semibold text-zinc-600">
                            {key.replace(/([A-Z])/g, ' $1').replace(/^./, x => x.toUpperCase())}
                            {key === 'salesperson' ? <select className="field mt-1" value={wholesalerForm.salesperson || ''}
                                onChange={e => setWholesalerForm({ ...wholesalerForm, salesperson: e.target.value })}
                                required disabled={data.user?.role === 'Salesperson'}>
                                <option value="">Select Salesperson</option>
                                {(data.salespersons || []).map((sp: any) => <option key={sp.fullName} value={sp.fullName}>{sp.fullName}</option>)}
                            </select> : key === 'notes' || key === 'address' || key === 'description'
                                ? <textarea className="field mt-1" rows={2}
                                    required={key === 'description'}
                                    value={wholesalerForm[key] || ''}
                                    onChange={e => setWholesalerForm({ ...wholesalerForm, [key]: e.target.value })}/>
                                : <input className="field mt-1"
                                    type={['dispatchDate', 'paymentDate'].includes(key) ? 'date' : ['amount', 'totalAmount'].includes(key) ? 'number' : 'text'}
                                    min={['amount', 'totalAmount'].includes(key) ? '0.01' : undefined}
                                    step={['amount', 'totalAmount'].includes(key) ? '0.01' : undefined}
                                    value={wholesalerForm[key] ?? ''}
                                    onChange={e => setWholesalerForm({ ...wholesalerForm, [key]: e.target.value })}
                                    required={['name', 'dispatchDate', 'description', 'totalAmount', 'paymentDate', 'amount'].includes(key)} />}
                        </label>)}
                </div>
                <p className="text-[10px] text-zinc-500 mt-3">{wholesalerModal === 'receivePayment' ? 'Payment clears the oldest pending dispatch first. Any extra amount is recorded as advance.'
                    : wholesalerModal === 'createDispatch' ? 'Available advance is adjusted against this dispatch.'
                    : wholesalerModal === 'createAccount' ? 'Select the salesperson responsible for this wholesaler account.'
                    : ''}</p>
                <div className="flex justify-end gap-2 mt-5">
                    <button type="button" disabled={busy} onClick={() => setWholesalerModal('')} className="btn border">Cancel</button>
                    <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
                </div>
            </form>
        </div>}
        {modal && <div className="fixed inset-0 z-50 bg-black/40 p-4 grid place-items-center"><form onSubmit={save} className="panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-5"><div className="flex justify-between items-center mb-4"><h2 className="font-bold">{editing ? 'Edit' : 'New'} {modal === 'lead' ? 'Lead' : modal === 'followUp' ? 'Follow-up' : 'Transaction'}</h2><button type="button" disabled={busy} onClick={() => setModal('')}><X size={18} /></button></div>{error && <p role="alert" className="text-red-700 text-sm">{error}</p>}<div className="grid sm:grid-cols-2 gap-3">{(modal === 'lead' ? ['customerName', 'mobile', 'salesperson', 'source', 'category', 'product', 'estValue', 'temperature', 'stage', 'dateReceived', 'nextFollowUp', 'remarks'] : modal === 'followUp' ? ['customerName', 'mobile', 'salesperson', 'date', 'time', 'method', 'outcome', 'nextDate', 'nextAction', 'feedback', 'status'] : ['customerName', 'mobile', 'salesperson', 'date', 'category', 'product', 'qty', 'orderValue', 'amountPaid', 'paymentStatus', 'orderStatus', 'remarks']).map(k => <label key={k} className="text-[11px] font-semibold text-zinc-600">{k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}{k === 'remarks' || k === 'feedback' || k === 'nextAction' ? <textarea className="field mt-1" rows={2} value={form[k] || ''} onChange={e => setForm({ ...form, [k]: e.target.value })} /> : modal === 'lead' && k === 'salesperson' ? (
                    <select className="field mt-1" required disabled={isSp}
                        value={isSp ? data.user.fullName : form.salesperson || ''}
                        onChange={e => setForm({ ...form, salesperson: e.target.value })}>
                        <option value="" disabled>Select salesperson</option>
                        {leadAssignees.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                ) : k === 'source' ? (
                    <select className="field mt-1" value={form.source || ''}
                        onChange={e => setForm({ ...form, source: e.target.value })}>
                        <option value="">Select source</option>
                        {editing?.source && !leadSources.includes(editing.source) &&
                            <option value={editing.source}>{editing.source}</option>}
                        {leadSources.map(source => <option key={source} value={source}>{source}</option>)}
                    </select>
                ) : k === 'stage' ? <select className="field mt-1" value={form[k] || ''} onChange={e => setForm({ ...form, [k]: e.target.value })}>{stages.map(s => <option key={s}>{s}</option>)}</select> : k === 'temperature' ? <select className="field mt-1" value={form[k] || 'Warm'} onChange={e => setForm({ ...form, [k]: e.target.value })}>{['Hot', 'Warm', 'Cold'].map(s => <option key={s} value={s}>{s}</option>)}</select> : <input className="field mt-1" type={['date', 'nextDate', 'dateReceived', 'nextFollowUp'].includes(k) ? 'date' : 'text'} value={form[k] ?? ''} onChange={e => setForm({ ...form, [k]: e.target.value })} />}</label>)}</div><div className="flex justify-end gap-2 mt-5"><button type="button" disabled={busy} onClick={() => setModal('')} className="btn border">Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save record'}</button></div></form></div>}
    </div>
}
function Metric({ label, value }: { label: string; value: number }) {
    return <Highlight><div className="text-xs text-zinc-500">{label}</div>
        <div className="text-2xl font-bold mt-2"><Count value={value}/></div></Highlight>;
}
function RecordTable({ rows, columns, currency, actions, ledger }: any) { const [offset, setOffset] = useState(0);
    const start = offset < rows.length ? offset : 0;
    const val = (r: any, k: string) => k.split('.').reduce((a: any, b: string) => a?.[b], r); return <div className="overflow-x-auto"><table className="table w-full"><thead><tr>{columns.map((c: string) => <th key={c}>{c.replace(/([A-Z])/g, ' $1')}</th>)}{actions && <th>Actions</th>}</tr></thead><tbody>{rows.length ? rows.slice(start, start + 50).map((r: any, i: number) => <tr data-sales={columns.includes("target") ? (r.orders > 0 ? "recorded" : "empty") : undefined} key={r.id || r.leadId || r.followUpId || r.transactionId || i}>{columns.map((c: string) => <td key={c}>{c === 'name' && columns.includes('customerId') && r.name
        ? <span className="person" data-initial={String(r.name).slice(0,1).toUpperCase()}>{r.name}</span>
        : c === 'nextDate' && r.nextDate ? <DueDate date={String(r.nextDate)} status={r.status}/>
        : ['status','paymentStatus','priority','type','actionStatus'].includes(c) && val(r,c)
        ? <StatusBadge value={String(val(r,c))}/> : c === currency || ['ltv', 'target', 'revenue', 'orderValue', 'allocatedAmount', 'outstanding', 'advanceAmount'].includes(c) && typeof val(r, c) === 'number' ? (ledger ? ledgerMoney : money)(Number(val(r, c))) : ledger && c.endsWith("Date") ? String(val(r, c)).slice(0, 10) : String(val(r, c) ?? '—')}</td>)}{actions && <td><div className="flex gap-3 items-center">{actions(r)}</div></td>}</tr>) : <tr><td colSpan={columns.length + 1} className="text-center text-zinc-400 py-8">No records found</td></tr>}</tbody></table>{rows.length > 50 && <div className="flex items-center justify-end gap-3 p-3 text-xs">
        <button disabled={!start} onClick={() => setOffset(start - 50)}>Previous</button>
        {start + 1} - {Math.min(rows.length, start + 50)} of {rows.length}
        <button disabled={start + 50 >= rows.length} onClick={() => setOffset(start + 50)}>Next</button>
    </div>}</div> }

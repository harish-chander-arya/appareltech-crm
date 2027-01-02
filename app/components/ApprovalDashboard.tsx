'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import OwnershipPanel from './OwnershipPanel';
import { StatusBadge } from '@/components/WorkspaceVisuals';

const filters = ['Pending', 'Approved', 'Rejected', 'Revoked', 'All'] as const;
type Status = Exclude<typeof filters[number], 'All'>;
type Device = {
  deviceId: string; name: string; browser?: string; os?: string; requestedAt: string; status: Status;
  user: { userId: string; username: string; fullName: string };
};
const decisions = { Approved: 'Approve', Rejected: 'Reject', Revoked: 'Revoke' } as const;
const pageSize = 10;

export default function ApprovalDashboard({ viewerId, expire, updated, reload }: {
  viewerId: string; expire: () => void; updated: () => void; reload: number;
}) {
  const [rows, setRows] = useState<Device[]>();
  const [filter, setFilter] = useState<typeof filters[number]>('Pending');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);
  const lock = useRef(false);
  const request = useRef<AbortController | null>(null);
  const onExpire = useRef(expire);
  onExpire.current = expire;

  useEffect(() => {
    async function read() {
      if (request.current || lock.current || document.hidden) return;
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      try {
        const response = await fetch('/api/crm?scope=devices', { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) return onExpire.current();
        if (!response.ok) throw Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.viewerId !== viewerId || data.viewerRole !== 'Super Admin') return onExpire.current();
        if (!Array.isArray(data.devices)) throw Error();
        setRows(data.devices);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) { setRows(undefined); setFailed(true); }
      } finally {
        if (request.current === controller) { request.current = null; setLoading(false); }
      }
    }
    void read();
    const timer = window.setInterval(read, 30000);
    window.addEventListener('focus', read);
    document.addEventListener('visibilitychange', read);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', read);
      document.removeEventListener('visibilitychange', read);
      request.current?.abort();
      request.current = null;
    };
  }, [viewerId, revision, reload]);

  async function decide(device: Device, status: keyof typeof decisions) {
    if (lock.current || !confirm(decisions[status] + ' ' + device.name + ' for ' + device.user.fullName + '?')) return;
    lock.current = true;
    request.current?.abort();
    request.current = null;
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch('/api/admin/users', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: device.deviceId, status }) });
      if (response.status === 401 || response.status === 403) return onExpire.current();
      const result = await response.json();
      if (!response.ok || !result.success) throw Error(result.message || 'Device decision failed.');
      setNotice(result.message);
      updated();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Check the refreshed device list before retrying.');
    } finally {
      lock.current = false;
      setBusy(false);
      setLoading(true);
      refresh(n => n + 1);
    }
  }

  const pending = rows?.filter(device => device.status === 'Pending').length;
  const visible = rows?.filter(device => filter === 'All' || device.status === filter) ?? [];
  const start = page < visible.length ? page : 0;
  return <>
    <section className="panel p-5" aria-label="Device approvals" aria-busy={loading || busy}>
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="font-bold text-sm flex gap-2 items-center"><Smartphone size={16}/>Device approvals
          <span className="pill" aria-live="polite">{pending ?? '—'} pending</span></h2>
        <button className="btn border" disabled={busy || loading} onClick={() => refresh(n => n + 1)}>
          {loading ? 'Refreshing…' : failed ? 'Retry' : 'Refresh requests'}</button>
      </div>
      <p className="mt-2 text-xs text-zinc-500">Each sign-in request applies to one employee and browser profile. Confirm the request with the employee before approving.</p>
      <div className="flex flex-wrap gap-2 my-4">{filters.map(option =>
        <button key={option} className="btn border" aria-pressed={filter === option}
          onClick={() => { setPage(0); setFilter(option); }}>{option}</button>)}</div>
      {notice && <p role="status" className="text-sm mb-2">{notice}</p>}
      {failed && <p role="alert">Device requests could not be loaded. Retry to check their current status.</p>}
      {rows && !visible.length && <p className="text-sm py-4">No {filter === 'All' ? '' : filter.toLowerCase()} device requests.</p>}
      {visible.slice(start, start + pageSize).map(device => <article key={device.deviceId}
        className="border-t py-4 grid gap-3 lg:grid-cols-[1fr_1fr_auto] items-center text-xs">
        <div className="break-words"><strong>Device sign-in · {device.name}</strong>
          <p className="mt-1">Employee / requester: {device.user.fullName}</p>
          <p>Account: {device.user.username} · {device.user.userId}</p>
          <p className="text-zinc-500">{device.deviceId}</p>
        </div>
        <div className="min-w-0"><StatusBadge value={device.status}/>
          <p className="my-1">Submitted <time dateTime={device.requestedAt}>{new Date(device.requestedAt).toLocaleString('en-IN',
            { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })} IST</time></p>
          <details><summary className="cursor-pointer">Browser and OS</summary>
            <p className="break-all">{device.browser || 'Unknown'} · {device.os || 'Unknown'}</p></details>
        </div>
        <div className="flex gap-2">{(device.status === 'Pending' ? ['Approved','Rejected'] as const :
          device.status === 'Approved' ? ['Revoked'] as const : []).map(status =>
          <button key={status} disabled={busy || loading} className={status === 'Approved' ? 'btn btn-primary' : 'btn border text-rose-700'}
            onClick={() => decide(device, status)}>{decisions[status]}</button>)}</div>
      </article>)}
      {visible.length > pageSize && <div className="flex gap-3 items-center justify-end text-xs">
        <button disabled={!start} onClick={() => setPage(start - pageSize)}>Previous</button>
        {start + 1}–{Math.min(start + pageSize, visible.length)} of {visible.length}
        <button disabled={start + pageSize >= visible.length} onClick={() => setPage(start + pageSize)}>Next</button>
      </div>}
    </section>
    <OwnershipPanel viewerId={viewerId} role="Super Admin" reload={reload} />
  </>;
}

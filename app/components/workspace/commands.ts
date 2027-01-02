export class SessionChanged extends Error {}
export class RecordUnavailable extends Error {}

export function salesIntent() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export async function saveSalesRecord(binding: string, payload: object, adminLedger = false) {
  const response = await fetch(adminLedger ? '/api/admin/ledger' : '/api/salesperson/records', {
    method: 'POST', cache: 'no-store', body: JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json', 'X-Sales-Session': binding },
  });
  if (response.status === 404) throw new RecordUnavailable('Record unavailable. Refresh and check access.');
  return checked(response);
}

export function fingerprint() {
  const key = 'atcrm_fp';
  const value = localStorage.getItem(key) || crypto.randomUUID() + navigator.userAgent.slice(0, 24);
  localStorage.setItem(key, value);
  return { fingerprint: value, deviceName: navigator.platform, browser: navigator.userAgent, os: navigator.platform };
}

// No automatic retry. A transport failure can follow a successful commit.
export async function command(path: 'auth/login' | 'auth/logout' | 'auth/change-password' | 'records', data?: object) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    ...(data && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  });
  return checked(response, path === 'auth/login');
}

async function checked(response: Response, login = false) {
  if ((response.status === 401 || response.status === 403) && !login) throw new SessionChanged();
  const result = await response.json();
  if (!response.ok || result.success !== true) {
    throw new Error(result.message || 'Request failed. Check the latest records before retrying.');
  }
  return result;
}

export async function changeRecord(type: 'lead' | 'followUp', id: string, data?: { stage: string } | { status: 'Completed' }) {
  return checked(await fetch('/api/records' + (data ? '' : '?' + new URLSearchParams({ type, id })),
    data ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, id, data }) }
      : { method: 'DELETE' }));
}

export async function runOnce(lock: { current: boolean }, action: () => Promise<void>) {
  if (lock.current) return;
  lock.current = true;
  try { await action(); } finally { lock.current = false; }
}

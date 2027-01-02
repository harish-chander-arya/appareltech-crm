'use client';

import React, { useRef, useState } from 'react';
import { command, fingerprint, SessionChanged } from './commands';
import { AccessAction, AccessFrame, AccessTitle, PasswordField, SessionNote } from '@/components/WorkspaceVisuals';

export default function SessionForms({ change, salesperson = false }: { change: boolean; salesperson?: boolean }) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      const password = form.get('password');
      const result = change ? await command('auth/change-password', { password })
        : await command('auth/login', { username: String(form.get('username') ?? '').trim(), password, ...fingerprint() });
      if (salesperson || result.user?.role === 'Salesperson') return window.location.replace('/dashboard');
      // Re-resolve the cookie and forced-change flag at the original URL.
      window.location.reload();
    } catch (err) {
      if (err instanceof SessionChanged) return window.location.reload();
      setError(err instanceof Error ? err.message : 'Unable to verify your session.');
      lock.current = false;
      setBusy(false);
    }
  }
  return <AccessFrame>
    <form method="post" onSubmit={submit} className="panel w-full max-w-sm p-7 space-y-5">
      <AccessTitle>{change ? 'Set your personal password' : 'Welcome back'}</AccessTitle>
      <p className="text-xs text-zinc-500">{change ? 'Change your administrator-issued password before continuing.' : 'Sign in to your wholesale printing CRM.'}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!change && <label className="block text-xs font-semibold">Username or User ID
        <input name="username" autoCapitalize="none" spellCheck={false} className="field mt-1" required autoComplete="username" />
      </label>}
      <div><label htmlFor="access-password">{change ? 'New password' : 'Password'}</label>
        <PasswordField id="access-password" name="password" className="field mt-1" required minLength={change ? 8 : undefined}
          autoComplete={change ? 'new-password' : 'current-password'} />
      </div>
      <AccessAction busy={busy}>
        {change ? busy ? 'Saving...' : 'Update password' : busy ? 'Signing in...' : 'Sign in'}
      </AccessAction>
      {!change && <SessionNote/>}
    </form>
  </AccessFrame>;
}

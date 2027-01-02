import React from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/security';
import { permitted } from '@/lib/ownership/runtime';
import { viewer, type SalesTab } from '@/lib/workspace/contracts';
import SessionForms from './SessionForms';
import PrivateShell from './PrivateShell';
import { dashboardEnabled } from '@/lib/workspace/mode';
import type { RecordTab } from '@/lib/workspace/recordPages';

export default async function WorkspaceEntry({ tab = 'dashboard' }: { tab?: RecordTab | SalesTab | 'dashboard' | 'wholesalers' } = {}) {
  // Keep the request boundary outside the session failure handler.
  await connection();
  let user;
  try {
    user = await currentUser();
  } catch {
    return <main className="p-6" role="alert">Session check failed. <a className="btn border" href={'/' + tab}>Retry</a></main>;
  }
  if (!user || user.mustChangePassword) return <SessionForms change={!!user} salesperson={user?.role === 'Salesperson'} />;
  const identity = viewer.safeParse(user);
  if (!identity.success) return <main role="alert">Workspace access denied.</main>;
  if (!permitted(user, tab === 'wholesalers' ? 'ledger' : 'crm')) {
    if (user.role === 'Salesperson' && tab !== 'team') {
      const { default: CrmApp } = await import('../crm-app');
      return <CrmApp initialTab={tab} />;
    }
    const { default: Restricted } = await import('./Restricted');
    return <Restricted />;
  }
  if (tab === 'team' && identity.data.role === 'Salesperson') redirect('/dashboard');
  return <PrivateShell key={identity.data.userId} user={identity.data} tab={tab}
    salesTabs={(['customers', 'vip', 'team'] as const).filter(id =>
      dashboardEnabled(id) && (id !== 'team' || identity.data.role !== 'Salesperson'))}
    paired={dashboardEnabled('pipeline') && dashboardEnabled('followups')} />;
}

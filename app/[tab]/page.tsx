import { notFound } from 'next/navigation';
import React from 'react';
import { dashboardEnabled } from '@/lib/workspace/mode';

const crmTabs = [
  'dashboard',
  'pipeline',
  'followups',
  'wholesalers',
  'team',
  'vip',
  'customers',
  'admin',
] as const;

export function generateStaticParams() {
  return crmTabs.filter(tab => !dashboardEnabled(tab)).map((tab) => ({ tab }));
}

export default async function CrmTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  if (!(crmTabs as readonly string[]).includes(tab)) notFound();

  if (dashboardEnabled(tab)) {
    const { default: WorkspaceEntry } = await import('../components/workspace/WorkspaceEntry');
    const destination = tab === 'pipeline' || tab === 'followups' || tab === 'customers' ||
      tab === 'vip' || tab === 'team' || tab === 'wholesalers' ? tab : 'dashboard';
    return <WorkspaceEntry tab={destination} />;
  }
  const { default: CrmApp } = await import('../components/crm-app');
  return <CrmApp initialTab={tab} pilotTabs={crmTabs.filter(dashboardEnabled)} />;
}

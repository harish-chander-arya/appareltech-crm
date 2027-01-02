import React from 'react';
import { dashboardEnabled } from '@/lib/workspace/mode';

export default async function Home() {
  if (dashboardEnabled()) {
    const { default: WorkspaceEntry } = await import('./components/workspace/WorkspaceEntry');
    return <WorkspaceEntry />;
  }
  const { default: CrmApp } = await import('./components/crm-app');
  return <CrmApp pilotTabs={['pipeline', 'followups', 'customers', 'vip', 'team', 'wholesalers'].filter(dashboardEnabled)} />;
}

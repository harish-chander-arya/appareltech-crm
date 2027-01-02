// Server-owned allowlist. Empty keeps every tab on the original workspace.
const enabled: readonly string[] = [];

export function dashboardEnabled(tab = 'dashboard') {
  return ['dashboard', 'pipeline', 'followups', 'customers', 'vip', 'team', 'wholesalers'].includes(tab) && enabled.includes(tab);
}

import { lazy } from 'react';

// Other modules are ordinary links to the unchanged workspace during the pilot.
export const Dashboard = lazy(() => import('./views/Dashboard'));
export const Wholesalers = lazy(() => import('./views/Wholesalers'));
export const Pipeline = lazy(() => import('./views/Pipeline'));
export const Followups = lazy(() => import('./views/Followups'));
export const salesViews = {
  customers: lazy(() => import('./views/Customers')),
  vip: lazy(() => import('./views/Vip')),
  team: lazy(() => import('./views/Team')),
};
// All Add and Edit actions need this form. Keep it in the workspace bundle so a
// missing on-demand chunk cannot disable every action for an open session.
export { default as RecordDialog } from './RecordDialog';

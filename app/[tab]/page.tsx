import { notFound } from 'next/navigation';
import CrmApp from '../components/crm-app';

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
  return crmTabs.map((tab) => ({ tab }));
}

export default async function CrmTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  if (!(crmTabs as readonly string[]).includes(tab)) notFound();

  return <CrmApp initialTab={tab} />;
}

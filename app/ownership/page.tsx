import { currentUser } from '@/lib/security';
import { active } from '@/lib/ownership/policy';
import OwnershipPanel from '../components/OwnershipPanel';

export const dynamic = 'force-dynamic';

export default async function OwnershipPage() {
  const user = await currentUser();
  const allowed = user && active(user) && (user.role === 'Manager' || user.role === 'Super Admin');
  return <main className="mx-auto max-w-4xl p-4 sm:p-8 space-y-4">
    <a href="/dashboard" className="btn border">Back to CRM</a>
    {allowed ? <OwnershipPanel viewerId={user.userId} role={user.role === 'Manager' ? 'Manager' : 'Super Admin'} />
      : <p role="alert">Access restricted. Sign in with an authorized Manager or Super Admin account.</p>}
  </main>;
}

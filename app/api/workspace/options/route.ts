import { InvalidRead, privateRead } from '@/lib/workspace/access';
import { leadOptions } from '@/lib/workspace/options';
import { dashboardEnabled } from '@/lib/workspace/mode';

export function GET(request: Request) {
  const tab = ['pipeline', 'dashboard', 'vip', 'team'].find(dashboardEnabled);
  return privateRead(user => {
    if (tab === 'team' && user.role === 'Salesperson') throw new Error('FORBIDDEN');
    if (new URL(request.url).search) throw new InvalidRead();
    return leadOptions(user);
  }, tab ?? 'dashboard');
}

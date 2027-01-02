import { InvalidRead, privateRead } from '@/lib/workspace/access';
import { dashboardTotals, recentOrders } from '@/lib/workspace/dashboard';

export function GET(request: Request) {
  return privateRead(async user => {
    const params = new URL(request.url).searchParams;
    const section = params.get('section');
    if (params.size && (params.size !== 1 || section !== 'orders')) throw new InvalidRead();
    let search = '';
    try {
      search = decodeURIComponent(request.headers.get('X-Order-Search') ?? '');
    } catch {
      throw new InvalidRead();
    }
    const rows = recentOrders(user, search, request.signal);
    if (section === 'orders') return { orders: await rows };
    const [totals, orders] = await Promise.all([dashboardTotals(user), rows]);
    return { ...totals, orders };
  });
}

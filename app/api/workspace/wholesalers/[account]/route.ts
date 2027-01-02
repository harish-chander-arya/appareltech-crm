import { ledgerRead } from '@/lib/workspace/wholesalers';

export async function GET(request: Request, context: { params: Promise<{ account: string }> }) {
  return ledgerRead(request, (await context.params).account);
}

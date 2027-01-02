import { ledgerRead } from '@/lib/workspace/wholesalers';

export function GET(request: Request) {
  return ledgerRead(request);
}

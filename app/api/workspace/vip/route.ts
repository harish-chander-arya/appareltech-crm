import { salesRead } from '@/lib/workspace/customers';
import { vip } from '@/lib/workspace/vip';

export function GET(request: Request) {
  return salesRead(request, 'vip', vip);
}

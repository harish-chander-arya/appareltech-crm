import { salesRead } from '@/lib/workspace/customers';
import { orders } from '@/lib/workspace/orders';

export function GET(request: Request) {
  return salesRead(request, 'orders', orders);
}

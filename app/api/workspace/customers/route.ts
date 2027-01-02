import { salesRead, customers } from '@/lib/workspace/customers';

export function GET(request: Request) {
  return salesRead(request, 'customers', customers);
}

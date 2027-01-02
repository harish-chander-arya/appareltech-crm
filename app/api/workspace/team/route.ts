import { salesRead } from '@/lib/workspace/customers';
import { team } from '@/lib/workspace/team';

export function GET(request: Request) {
  return salesRead(request, 'team', team);
}

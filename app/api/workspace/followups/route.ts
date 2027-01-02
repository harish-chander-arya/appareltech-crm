import { records } from '@/lib/workspace/recordRead';
import { followups } from '@/lib/workspace/followups';

export function GET(request: Request) {
  return records(request, 'followups', followups);
}

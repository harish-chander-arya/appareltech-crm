import { records } from '@/lib/workspace/recordRead';
import { pipeline } from '@/lib/workspace/pipeline';

export function GET(request: Request) {
  return records(request, 'pipeline', pipeline);
}

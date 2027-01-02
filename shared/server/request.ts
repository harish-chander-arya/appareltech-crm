import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const intent = z.string().min(1).max(200).regex(/^[!-~]+$/);

export function requestContext(headers: Pick<Headers, 'get'>, command: boolean) {
  const requestId = randomUUID();
  const key = command ? intent.parse(headers.get('Idempotency-Key')) : undefined;
  return { requestId, key, responseHeaders: { 'X-Request-ID': requestId, 'Cache-Control': 'private, no-store' } };
}

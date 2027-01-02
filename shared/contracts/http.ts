import { z } from 'zod';

export const errorStatus = {
  INVALID_INPUT: 400, INVALID_CURSOR: 400, SESSION_EXPIRED: 401, INVALID_LOGIN: 401,
  FORBIDDEN: 403, DEVICE_PENDING: 403, PASSWORD_CHANGE_REQUIRED: 403, NOT_FOUND: 404,
  STALE_VERSION: 409, KEY_REUSED: 409, DUPLICATE: 409, REVIEW_REQUIRED: 409,
  RULE_VIOLATION: 422, RATE_LIMITED: 429, INTERNAL: 500, RETRY_LATER: 503,
} as const;

export type ErrorCode = keyof typeof errorStatus;
export const pageInput = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().min(1).max(2048).optional(),
}).strict();

export type Meta = { requestId: string; asOf: string };
export type Success<T> = { data: T; meta: Meta };
export type Failure = {
  error: { code: ErrorCode; message: string; fields?: Record<string, string[]>; retryable: boolean };
  meta: Pick<Meta, 'requestId'>;
};

export function page<T>(data: T[], meta: Meta, nextCursor: string | null) {
  if (nextCursor !== null && !nextCursor.trim()) throw new Error('INVALID_CURSOR');
  return { data, meta: { ...meta, nextCursor, hasMore: nextCursor !== null } };
}

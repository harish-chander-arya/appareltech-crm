import type { ResultRef } from './idempotency';

export type AuditEvent = Readonly<{
  actorId: string;
  action: string;
  requestId: string;
  target: ResultRef;
}>;

// Minimal success-event port. Financial and admin adapters need additional evidence.
export interface AuditPort<Tx> {
  append(tx: Tx, event: AuditEvent): Promise<void>;
}

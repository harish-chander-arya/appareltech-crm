// Caller supplies a digest of canonical validated intent, excluding secrets and request IDs.
export type Intent = Readonly<{ actorId: string; operation: string; key: string; digest: string }>;
export type ResultRef = Readonly<{ id: string; version: number }>;
export type Receipt = Readonly<{ digest: string; result: ResultRef }>;

export function receiptKey({ actorId, operation, key }: Intent): string {
  return JSON.stringify([actorId, operation, key]);
}

export interface ReceiptPort<Tx> {
  // Atomically reserve a fresh tuple or return the committed receipt.
  // Contention must wait or abort the transaction. Never return an incomplete receipt.
  claim(tx: Tx, intent: Intent): Promise<Receipt | undefined>;
  complete(tx: Tx, intent: Intent, result: ResultRef): Promise<void>;
}

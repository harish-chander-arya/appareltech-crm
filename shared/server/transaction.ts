import type { AuditPort } from './audit';
import type { Intent, ReceiptPort, ResultRef } from './idempotency';

export interface TransactionPort<Tx> {
  run<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}

// Only the adapter may classify a confirmed rollback as retryable.
export class ConfirmedAbort extends Error {}

export interface CommandPorts<Tx> {
  transaction: TransactionPort<Tx>;
  receipts: ReceiptPort<Tx>;
  audit: AuditPort<Tx>;
  authorize(tx: Tx, intent: Intent, replay?: ResultRef): Promise<void>;
  backoff(attempt: number): Promise<void>;
}

export async function executeCommand<Tx>(
  ports: CommandPorts<Tx>, intent: Intent, requestId: string,
  apply: (tx: Tx) => Promise<ResultRef>,
): Promise<ResultRef> {
  if (![intent.actorId, intent.operation, intent.key, intent.digest, requestId].every(s => s.trim())) {
    throw new Error('INVALID_INPUT');
  }
  for (let attempt = 1; ; attempt++) {
    try {
      return await ports.transaction.run(async tx => {
        await ports.authorize(tx, intent);
        const prior = await ports.receipts.claim(tx, intent);
        if (prior) {
          if (prior.digest !== intent.digest) throw new Error('KEY_REUSED');
          await ports.authorize(tx, intent, prior.result);
          return prior.result;
        }
        const result = await apply(tx);
        await ports.audit.append(tx, {
          actorId: intent.actorId, action: intent.operation, requestId, target: result,
        });
        await ports.receipts.complete(tx, intent, result);
        return result;
      });
    } catch (error) {
      if (!(error instanceof ConfirmedAbort) || attempt >= 3) throw error;
      await ports.backoff(attempt);
    }
  }
}

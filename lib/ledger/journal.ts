import { Prisma } from '@prisma/client';
import { db } from '../db';

export function journalSnapshot(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value, (_key, item) =>
    item instanceof Date ? item.toISOString() : item instanceof Prisma.Decimal ? item.toString() : item,
  )) as Prisma.InputJsonValue;
}

export async function correctionJournalAvailable() {
  const [result] = await db.$queryRaw<{ ready:boolean }[]>`
    SELECT to_regclass('public."WholesalerLedgerCorrection"') IS NOT NULL
      AND EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='WholesalerDispatch' AND column_name='voidedAt')
      AND EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='WholesalerPayment' AND column_name='voidedAt')
      AS ready`;
  return result?.ready === true;
}

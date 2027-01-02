import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const migration = readFileSync(
  'prisma/migrations/20270102000000_wholesaler_correction_journal/migration.sql',
  'utf8',
);
const schema = readFileSync('prisma/schema.prisma', 'utf8');

describe('wholesaler correction journal migration', () => {
  test('adds nullable void markers and an account-scoped append-only journal', () => {
    assert.match(migration, /ALTER TABLE "WholesalerDispatch" ADD COLUMN "voidedAt" TIMESTAMPTZ\(3\)/);
    assert.match(migration, /ALTER TABLE "WholesalerPayment" ADD COLUMN "voidedAt" TIMESTAMPTZ\(3\)/);
    assert.match(migration, /"operationId" TEXT NOT NULL/);
    assert.match(migration, /"payloadDigest" TEXT NOT NULL/);
    assert.match(migration, /"beforeAllocations" JSONB/);
    assert.match(migration, /"afterAllocations" JSONB/);
    assert.match(migration, /ON DELETE RESTRICT ON UPDATE RESTRICT/);
    assert.match(migration, /BEFORE UPDATE OR DELETE ON "WholesalerLedgerCorrection"/);
    assert.match(migration, /BEFORE TRUNCATE ON "WholesalerLedgerCorrection"/);
    assert.match(schema, /model WholesalerLedgerCorrection \{/);
    assert.match(schema, /voidedAt\s+DateTime\?/);
  });

  test('keeps existing ledger rows untouched and requires reasons for non-create events', () => {
    assert.match(migration, /length\(trim\(coalesce\("reason", ''\)\)\) BETWEEN 5 AND 1000/);
    assert.doesNotMatch(migration, /\b(DROP TABLE|DELETE FROM|UPDATE "Wholesaler(?:Dispatch|Payment|PaymentAllocation)")\b/i);
    assert.match(migration, /SET LOCAL lock_timeout = '5s'/);
    assert.match(migration, /SET LOCAL statement_timeout = '60s'/);
  });
});

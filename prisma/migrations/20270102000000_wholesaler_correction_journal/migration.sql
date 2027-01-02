BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE "WholesalerDispatch" ADD COLUMN "voidedAt" TIMESTAMPTZ(3);
ALTER TABLE "WholesalerPayment" ADD COLUMN "voidedAt" TIMESTAMPTZ(3);
CREATE INDEX "WholesalerDispatch_wholesalerId_voidedAt_idx"
    ON "WholesalerDispatch"("wholesalerId", "voidedAt");
CREATE INDEX "WholesalerPayment_wholesalerId_voidedAt_idx"
    ON "WholesalerPayment"("wholesalerId", "voidedAt");

CREATE TABLE "WholesalerLedgerCorrection" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "actorId" TEXT NOT NULL,
    "actorUsername" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "payloadDigest" TEXT NOT NULL,
    "beforeData" JSONB,
    "afterData" JSONB,
    "beforeAllocations" JSONB,
    "afterAllocations" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WholesalerLedgerCorrection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WholesalerLedgerCorrection_action_check"
        CHECK ("action" IN (
            'CREATE_ACCOUNT', 'EDIT_ACCOUNT', 'ARCHIVE_ACCOUNT', 'RESTORE_ACCOUNT',
            'CREATE_DISPATCH', 'EDIT_DISPATCH', 'VOID_DISPATCH',
            'RESTORE_DISPATCH', 'CREATE_PAYMENT', 'EDIT_PAYMENT',
            'VOID_PAYMENT', 'RESTORE_PAYMENT'
        )),
    CONSTRAINT "WholesalerLedgerCorrection_target_check"
        CHECK ("targetType" IN ('ACCOUNT', 'DISPATCH', 'PAYMENT')),
    CONSTRAINT "WholesalerLedgerCorrection_reason_check"
        CHECK (
            "action" LIKE 'CREATE_%'
            OR length(trim(coalesce("reason", ''))) BETWEEN 5 AND 1000
        ),
    CONSTRAINT "WholesalerLedgerCorrection_digest_check"
        CHECK ("payloadDigest" ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX "WholesalerLedgerCorrection_operationId_key"
    ON "WholesalerLedgerCorrection"("operationId");
CREATE INDEX "WholesalerLedgerCorrection_accountId_createdAt_id_idx"
    ON "WholesalerLedgerCorrection"("accountId", "createdAt", "id");
CREATE INDEX "WholesalerLedgerCorrection_targetType_targetId_createdAt_idx"
    ON "WholesalerLedgerCorrection"("targetType", "targetId", "createdAt");

ALTER TABLE "WholesalerLedgerCorrection"
    ADD CONSTRAINT "WholesalerLedgerCorrection_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "Wholesaler"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION reject_wholesaler_correction_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Wholesaler correction history is append-only'
        USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "WholesalerLedgerCorrection_no_update_delete"
    BEFORE UPDATE OR DELETE ON "WholesalerLedgerCorrection"
    FOR EACH ROW EXECUTE FUNCTION reject_wholesaler_correction_mutation();

CREATE TRIGGER "WholesalerLedgerCorrection_no_truncate"
    BEFORE TRUNCATE ON "WholesalerLedgerCorrection"
    FOR EACH STATEMENT EXECUTE FUNCTION reject_wholesaler_correction_mutation();

COMMIT;

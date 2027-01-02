-- Empty ownership structures only. No seed data or legacy table changes.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
-- Refuse to install into a different namespace from the qualified trigger relations.
DO $$
BEGIN
  IF current_schema IS DISTINCT FROM 'public' OR
     to_regclass('public."User"') IS NULL OR to_regclass('public."Wholesaler"') IS NULL OR
     to_regclass('public."Session"') IS NULL OR to_regclass('public."Device"') IS NULL THEN
    RAISE EXCEPTION 'Expected CRM schema unavailable';
  END IF;
END;
$$;
SET LOCAL search_path = public, pg_temp;

-- CreateTable
CREATE TABLE "OwnershipTeam" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "revision" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "OwnershipTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipMembership" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "authorityRef" TEXT NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "OwnershipMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipManagerGrant" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "authorityRef" TEXT NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "OwnershipManagerGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipAccess" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "policyVersion" BIGINT NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "OwnershipAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipCase" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "sourceCutoff" TIMESTAMPTZ(3) NOT NULL,
    "legacyRef" TEXT NOT NULL,
    "evidenceDigest" TEXT NOT NULL,
    "supersedesId" TEXT,
    "revision" BIGINT NOT NULL DEFAULT 1,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipEvidence" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "caseRevision" BIGINT NOT NULL,
    "kind" TEXT NOT NULL,
    "restrictedRef" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "candidateId" TEXT,
    "observedAt" TIMESTAMPTZ(3) NOT NULL,
    "validFrom" TIMESTAMPTZ(3),
    "validTo" TIMESTAMPTZ(3),
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipScope" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "teamId" TEXT,
    "teamAuthorityRef" TEXT,
    "classification" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "currentEventId" TEXT,
    "revision" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "OwnershipScope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipRequest" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "previousOwnerId" TEXT,
    "targetId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestedEffectiveAt" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "scopeRevision" BIGINT NOT NULL,
    "caseRevision" BIGINT NOT NULL,
    "authorityDigest" TEXT NOT NULL,
    "evidenceDigest" TEXT NOT NULL,
    "intentKey" TEXT NOT NULL,
    "payloadDigest" TEXT NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "OwnershipRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipDecision" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "effectiveAt" TIMESTAMPTZ(3),
    "authorityRef" TEXT NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipEvent" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "priorId" TEXT,
    "decisionId" TEXT NOT NULL,
    "sequence" BIGINT NOT NULL,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipAudit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "accountId" TEXT,
    "requestId" TEXT,
    "subjectRef" TEXT NOT NULL,
    "beforeRevision" BIGINT,
    "afterRevision" BIGINT,
    "outcome" TEXT NOT NULL,
    "authorityRef" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipTeam_publicId_key" ON "OwnershipTeam"("publicId");

-- CreateIndex
CREATE INDEX "OwnershipMembership_teamId_employeeId_validFrom_idx" ON "OwnershipMembership"("teamId", "employeeId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipMembership_employeeId_teamId_validFrom_key" ON "OwnershipMembership"("employeeId", "teamId", "validFrom");

-- CreateIndex
CREATE INDEX "OwnershipManagerGrant_teamId_employeeId_validFrom_idx" ON "OwnershipManagerGrant"("teamId", "employeeId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipManagerGrant_employeeId_teamId_validFrom_key" ON "OwnershipManagerGrant"("employeeId", "teamId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipAccess_employeeId_key" ON "OwnershipAccess"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipCase_supersedesId_key" ON "OwnershipCase"("supersedesId");

-- CreateIndex
CREATE INDEX "OwnershipCase_accountId_state_idx" ON "OwnershipCase"("accountId", "state");

-- CreateIndex
CREATE INDEX "OwnershipEvidence_reviewId_caseRevision_idx" ON "OwnershipEvidence"("reviewId", "caseRevision");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipScope_accountId_key" ON "OwnershipScope"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipScope_currentEventId_key" ON "OwnershipScope"("currentEventId");

-- CreateIndex
CREATE INDEX "OwnershipScope_teamId_classification_idx" ON "OwnershipScope"("teamId", "classification");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipRequest_publicId_key" ON "OwnershipRequest"("publicId");

-- CreateIndex
CREATE INDEX "OwnershipRequest_teamId_status_submittedAt_id_idx" ON "OwnershipRequest"("teamId", "status", "submittedAt", "id");

-- CreateIndex
CREATE INDEX "OwnershipRequest_status_submittedAt_id_idx" ON "OwnershipRequest"("status", "submittedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipRequest_managerId_intentKey_key" ON "OwnershipRequest"("managerId", "intentKey");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipDecision_requestId_key" ON "OwnershipDecision"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipEvent_priorId_key" ON "OwnershipEvent"("priorId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipEvent_decisionId_key" ON "OwnershipEvent"("decisionId");

-- CreateIndex
CREATE INDEX "OwnershipEvent_ownerId_accountId_idx" ON "OwnershipEvent"("ownerId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipEvent_accountId_sequence_key" ON "OwnershipEvent"("accountId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipEvent_accountId_effectiveAt_key" ON "OwnershipEvent"("accountId", "effectiveAt");

-- CreateIndex
CREATE INDEX "OwnershipAudit_accountId_recordedAt_idx" ON "OwnershipAudit"("accountId", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipAudit_correlationId_ordinal_key" ON "OwnershipAudit"("correlationId", "ordinal");

-- AddForeignKey
ALTER TABLE "OwnershipMembership" ADD CONSTRAINT "OwnershipMembership_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "OwnershipTeam"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipMembership" ADD CONSTRAINT "OwnershipMembership_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipManagerGrant" ADD CONSTRAINT "OwnershipManagerGrant_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "OwnershipTeam"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipManagerGrant" ADD CONSTRAINT "OwnershipManagerGrant_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipAccess" ADD CONSTRAINT "OwnershipAccess_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipCase" ADD CONSTRAINT "OwnershipCase_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Wholesaler"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipCase" ADD CONSTRAINT "OwnershipCase_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "OwnershipCase"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipEvidence" ADD CONSTRAINT "OwnershipEvidence_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "OwnershipCase"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipEvidence" ADD CONSTRAINT "OwnershipEvidence_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipScope" ADD CONSTRAINT "OwnershipScope_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Wholesaler"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipScope" ADD CONSTRAINT "OwnershipScope_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "OwnershipTeam"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipScope" ADD CONSTRAINT "OwnershipScope_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "OwnershipCase"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipScope" ADD CONSTRAINT "OwnershipScope_currentEventId_fkey" FOREIGN KEY ("currentEventId") REFERENCES "OwnershipEvent"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipRequest" ADD CONSTRAINT "OwnershipRequest_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Wholesaler"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipRequest" ADD CONSTRAINT "OwnershipRequest_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "OwnershipCase"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipRequest" ADD CONSTRAINT "OwnershipRequest_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "OwnershipTeam"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipRequest" ADD CONSTRAINT "OwnershipRequest_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipRequest" ADD CONSTRAINT "OwnershipRequest_previousOwnerId_fkey" FOREIGN KEY ("previousOwnerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipRequest" ADD CONSTRAINT "OwnershipRequest_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipDecision" ADD CONSTRAINT "OwnershipDecision_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "OwnershipRequest"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipDecision" ADD CONSTRAINT "OwnershipDecision_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipEvent" ADD CONSTRAINT "OwnershipEvent_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Wholesaler"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipEvent" ADD CONSTRAINT "OwnershipEvent_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "OwnershipTeam"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipEvent" ADD CONSTRAINT "OwnershipEvent_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipEvent" ADD CONSTRAINT "OwnershipEvent_priorId_fkey" FOREIGN KEY ("priorId") REFERENCES "OwnershipEvent"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipEvent" ADD CONSTRAINT "OwnershipEvent_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "OwnershipDecision"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipAudit" ADD CONSTRAINT "OwnershipAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipAudit" ADD CONSTRAINT "OwnershipAudit_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Wholesaler"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OwnershipAudit" ADD CONSTRAINT "OwnershipAudit_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "OwnershipRequest"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- PostgreSQL invariants outside the Prisma 6 datamodel.
CREATE UNIQUE INDEX "OwnershipRequest_one_live_account"
ON "OwnershipRequest" ("accountId")
WHERE "status" IN ('PENDING','DISPUTED','SCHEDULED');
ALTER TABLE "OwnershipRequest"
  ADD CHECK ("status" IN ('PENDING','APPROVED','REJECTED','STALE','DISPUTED','SCHEDULED')),
  ADD CHECK (("operation" = 'ASSIGN' AND "previousOwnerId" IS NULL)
          OR ("operation" = 'TRANSFER' AND "previousOwnerId" IS NOT NULL AND "previousOwnerId" <> "targetId")),
  ADD CHECK (length(btrim("reason")) > 0 AND "managerId" <> "targetId");
ALTER TABLE "OwnershipDecision"
  ADD CHECK ("actorRole" = 'Super Admin'),
  ADD CHECK (("outcome" = 'APPROVED' AND "effectiveAt" IS NOT NULL)
          OR ("outcome" = 'REJECTED' AND "effectiveAt" IS NULL));
ALTER TABLE "OwnershipMembership" ADD CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "OwnershipManagerGrant" ADD CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "OwnershipEvent" ADD CHECK ("sequence" > 0);
ALTER TABLE "OwnershipScope" ADD CHECK ("classification" IN
  ('verified','vacant','missing','ambiguous','conflict','unassigned','inactive','historical')),
  ADD CHECK ("classification" NOT IN ('verified','vacant') OR
    ("teamId" IS NOT NULL AND "teamAuthorityRef" IS NOT NULL)),
  ADD CHECK ("classification" <> 'verified' OR "currentEventId" IS NOT NULL),
  ADD CHECK ("classification" <> 'vacant' OR "currentEventId" IS NULL);

ALTER TABLE "OwnershipTeam" ADD CHECK ("revision" > 0);
ALTER TABLE "OwnershipAccess" ADD CHECK ("revision" > 0 AND "policyVersion" > 0);
ALTER TABLE "OwnershipManagerGrant" ADD CHECK ("revision" > 0);
ALTER TABLE "OwnershipMembership" ADD CHECK ("revision" > 0);
ALTER TABLE "OwnershipScope" ADD CHECK ("revision" > 0);
ALTER TABLE "OwnershipCase" ADD CHECK ("revision" > 0);
ALTER TABLE "OwnershipRequest" ADD CHECK ("revision" > 0 AND "scopeRevision" > 0 AND "caseRevision" > 0);
ALTER TABLE "OwnershipEvidence" ADD CHECK ("caseRevision" > 0);
ALTER TABLE "OwnershipAudit" ADD CHECK ("beforeRevision" > 0 AND "afterRevision" > 0);
ALTER TABLE "OwnershipDecision" ADD CHECK ("effectiveAt" >= "recordedAt");
ALTER TABLE "OwnershipEvidence" ADD CHECK ("validTo" > "validFrom");

-- Scheduling records a decision, never a future current event.
ALTER TABLE "OwnershipScope" ADD CHECK ("teamAuthorityRef" IS NULL OR "teamAuthorityRef" ~ '[^[:space:]]');
ALTER TABLE "OwnershipRequest" ADD CHECK (reason ~ '[^[:space:]]');
ALTER TABLE "OwnershipEvent" ADD CHECK ("effectiveAt" <= "recordedAt");

CREATE FUNCTION public.ownership_guard_history() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') OR TG_TABLE_NAME IN ('OwnershipDecision','OwnershipEvent','OwnershipEvidence','OwnershipAudit') THEN
    RAISE EXCEPTION 'Immutable ownership record' USING ERRCODE = '23514';
  END IF;
  IF NEW.id <> OLD.id OR NEW.revision <> OLD.revision + 1 THEN
    RAISE EXCEPTION 'Invalid identity or revision' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'OwnershipRequest' THEN
    IF (to_jsonb(NEW) - 'status' - 'revision') <> (to_jsonb(OLD) - 'status' - 'revision') THEN
      RAISE EXCEPTION 'Immutable request payload' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME IN ('OwnershipCase','OwnershipScope') THEN
    IF NEW."accountId" <> OLD."accountId" THEN
      RAISE EXCEPTION 'Cannot rebind account' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'OwnershipCase' THEN
      IF NEW."supersedesId" IS DISTINCT FROM OLD."supersedesId" THEN
        RAISE EXCEPTION 'Immutable predecessor' USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME IN ('OwnershipMembership','OwnershipManagerGrant','OwnershipAccess') THEN
    IF NEW."employeeId" <> OLD."employeeId" OR
       to_jsonb(NEW)->>'teamId' IS DISTINCT FROM to_jsonb(OLD)->>'teamId' THEN
      RAISE EXCEPTION 'Cannot rebind grant' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ownership_guard_history() FROM PUBLIC;

CREATE FUNCTION public.ownership_verify_writer() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  actor text;
  actor_role text;
  req public."OwnershipRequest"%ROWTYPE;
  scope_row public."OwnershipScope"%ROWTYPE;
  checked_at timestamptz;
  expected_actor text;
BEGIN
  -- Only the separately provisioned, trusted server writer may assert a session.
  -- No database role, grant or session context is provisioned here.
  IF CURRENT_USER <> 'appareltech_ownership_writer'
     OR current_setting('transaction_isolation') <> 'serializable' THEN
    RAISE EXCEPTION 'Ownership writer unavailable' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'OwnershipAudit' THEN
    IF pg_trigger_depth() <> 2 THEN
      RAISE EXCEPTION 'Direct audit write denied' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  SELECT u.id, u.role INTO actor, actor_role
  FROM public."Session" s JOIN public."User" u ON u.id = s."userId"
  WHERE s.id = current_setting('app.ownership_session', true)
    AND s."expiresAt" > clock_timestamp() AND u.status = 'Active' AND NOT u."mustChangePassword"
    AND (SELECT count(*) = 1 AND bool_and(d.status = 'Approved')
         FROM public."Device" d WHERE d."userId" = u.id AND d."fingerprintHash" = s."fingerprintHash")
  FOR SHARE OF u, s;
  IF actor IS NULL THEN
    RAISE EXCEPTION 'Invalid ownership session' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'OwnershipRequest' AND TG_OP = 'INSERT' THEN
    IF actor_role <> 'Manager' OR actor <> NEW."managerId" OR NEW.status <> 'PENDING' OR NEW.revision <> 1 THEN
      RAISE EXCEPTION 'Invalid proposer' USING ERRCODE = '42501';
    END IF;
  ELSIF actor_role <> 'Super Admin' THEN
    RAISE EXCEPTION 'Super Admin required' USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'OwnershipRequest' THEN
    req := NEW;
    IF TG_OP = 'UPDATE' THEN
      IF actor = NEW."managerId" OR NOT (
        (OLD.status = 'PENDING' AND NEW.status IN ('APPROVED','SCHEDULED','REJECTED','STALE'))
        OR (OLD.status = 'SCHEDULED' AND NEW.status = 'APPROVED')
      ) THEN
        RAISE EXCEPTION 'Invalid request transition' USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'OwnershipDecision' THEN
    SELECT * INTO STRICT req FROM public."OwnershipRequest" WHERE id = NEW."requestId" FOR UPDATE;
    IF NEW."actorId" <> actor OR actor = req."managerId" OR NEW."actorRole" <> actor_role THEN
      RAISE EXCEPTION 'Invalid decision actor' USING ERRCODE = '42501';
    END IF;
    -- An immediate approval may use the same database statement instant.
    NEW."recordedAt" := date_trunc('milliseconds', statement_timestamp());
  ELSIF TG_TABLE_NAME = 'OwnershipEvent' THEN
    SELECT r.* INTO STRICT req FROM public."OwnershipRequest" r
      JOIN public."OwnershipDecision" d ON d."requestId" = r.id
      WHERE d.id = NEW."decisionId" AND d.outcome = 'APPROVED' FOR UPDATE OF r;
    IF NEW."effectiveAt" > clock_timestamp() OR actor = req."managerId" THEN
      RAISE EXCEPTION 'Premature or unauthorized application' USING ERRCODE = '23514';
    END IF;
    NEW."recordedAt" := clock_timestamp();
  END IF;

  IF TG_TABLE_NAME = 'OwnershipCase' THEN
    IF NEW."supersedesId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public."OwnershipCase" c WHERE c.id = NEW."supersedesId"
        AND c."accountId" = NEW."accountId" AND c.id <> NEW.id
    ) THEN
      RAISE EXCEPTION 'Invalid predecessor case' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'OwnershipMembership' THEN
    IF EXISTS (SELECT 1 FROM public."OwnershipMembership" g
      WHERE g."employeeId" = NEW."employeeId" AND g."teamId" = NEW."teamId" AND g.id <> NEW.id
        AND tstzrange(g."validFrom", g."validTo", '[)') && tstzrange(NEW."validFrom", NEW."validTo", '[)')) THEN
      RAISE EXCEPTION 'Overlapping authority interval' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'OwnershipManagerGrant' THEN
    IF EXISTS (SELECT 1 FROM public."OwnershipManagerGrant" g
      WHERE g."employeeId" = NEW."employeeId" AND g."teamId" = NEW."teamId" AND g.id <> NEW.id
        AND tstzrange(g."validFrom", g."validTo", '[)') && tstzrange(NEW."validFrom", NEW."validTo", '[)')) THEN
      RAISE EXCEPTION 'Overlapping authority interval' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF req.id IS NOT NULL THEN
    SELECT * INTO STRICT scope_row FROM public."OwnershipScope"
      WHERE "accountId" = req."accountId" FOR UPDATE;
    checked_at := clock_timestamp();
    -- A denial or stale disposition must remain possible after a grant expires.
    IF NOT (TG_TABLE_NAME = 'OwnershipRequest' AND req.status IN ('STALE','REJECTED'))
       AND NOT (TG_TABLE_NAME = 'OwnershipDecision' AND to_jsonb(NEW)->>'outcome' = 'REJECTED') THEN
      IF scope_row."teamId" IS DISTINCT FROM req."teamId"
        OR scope_row."reviewId" <> req."reviewId" OR scope_row.revision <> req."scopeRevision"
        OR scope_row.classification <> (CASE WHEN req.operation = 'TRANSFER' THEN 'verified' ELSE 'vacant' END)
        OR NOT EXISTS (SELECT 1 FROM public."OwnershipCase" c
             WHERE c.id = req."reviewId" AND c."accountId" = req."accountId"
               AND c.revision = req."caseRevision" AND c."evidenceDigest" = req."evidenceDigest")
        OR NOT EXISTS (SELECT 1 FROM public."OwnershipTeam" WHERE id = req."teamId" AND active)
        OR NOT EXISTS (SELECT 1 FROM public."Wholesaler" WHERE id = req."accountId" AND active)
        OR NOT EXISTS (SELECT 1 FROM public."User" u JOIN public."OwnershipAccess" a ON a."employeeId" = u.id
             WHERE u.id = req."managerId" AND u.role = 'Manager' AND u.status = 'Active' AND NOT u."mustChangePassword")
        OR NOT EXISTS (SELECT 1 FROM public."User" u JOIN public."OwnershipAccess" a ON a."employeeId" = u.id
             WHERE u.id = req."targetId" AND u.role = 'Salesperson' AND u.status = 'Active' AND NOT u."mustChangePassword")
        OR 1 <> (SELECT count(*) FROM public."OwnershipManagerGrant" g WHERE g."employeeId" = req."managerId"
             AND g."teamId" = req."teamId" AND g."validFrom" <= checked_at AND (g."validTo" IS NULL OR checked_at < g."validTo"))
        OR 1 <> (SELECT count(*) FROM public."OwnershipMembership" m WHERE m."employeeId" = req."targetId"
             AND m."teamId" = req."teamId" AND m."validFrom" <= checked_at AND (m."validTo" IS NULL OR checked_at < m."validTo"))
      THEN
        RAISE EXCEPTION 'Stale or unauthorized ownership scope' USING ERRCODE = '42501';
      END IF;
      SELECT e."ownerId" INTO expected_actor FROM public."OwnershipEvent" e WHERE e.id = scope_row."currentEventId";
      IF expected_actor IS DISTINCT FROM req."previousOwnerId" THEN
        RAISE EXCEPTION 'Prior owner mismatch' USING ERRCODE = '23514';
      END IF;
      IF TG_TABLE_NAME = 'OwnershipEvent' THEN
        IF NEW."priorId" IS DISTINCT FROM scope_row."currentEventId" THEN
          RAISE EXCEPTION 'Prior event mismatch' USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ownership_verify_writer() FROM PUBLIC;

CREATE FUNCTION public.ownership_record_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  payload jsonb := to_jsonb(NEW);
  request_key text;
  account_key text := payload->>'accountId';
  actor text;
  actor_role text;
BEGIN
  SELECT u.id, u.role INTO STRICT actor, actor_role FROM public."Session" s
    JOIN public."User" u ON u.id = s."userId"
    WHERE s.id = current_setting('app.ownership_session', true);
  IF TG_TABLE_NAME = 'OwnershipRequest' THEN
    request_key := NEW.id;
  ELSIF TG_TABLE_NAME = 'OwnershipDecision' THEN
    request_key := NEW."requestId";
    SELECT "accountId" INTO STRICT account_key FROM public."OwnershipRequest" WHERE id = request_key;
  ELSIF TG_TABLE_NAME = 'OwnershipEvent' THEN
    SELECT "requestId" INTO STRICT request_key FROM public."OwnershipDecision" WHERE id = NEW."decisionId";
  ELSIF TG_TABLE_NAME = 'OwnershipEvidence' THEN
    SELECT "accountId" INTO STRICT account_key FROM public."OwnershipCase" WHERE id = NEW."reviewId";
  END IF;
  INSERT INTO public."OwnershipAudit" (
    id, "actorId", "actorRole", operation, "accountId", "requestId", "subjectRef",
    "beforeRevision", "afterRevision", outcome, "authorityRef", "correlationId", ordinal, "recordedAt"
  ) VALUES (
    gen_random_uuid()::text, actor, actor_role, TG_TABLE_NAME || '.' || TG_OP, account_key, request_key, NEW.id,
    (to_jsonb(OLD)->>'revision')::bigint, (payload->>'revision')::bigint,
    coalesce(payload->>'status', payload->>'outcome', payload->>'classification', 'RECORDED'),
    coalesce(payload->>'authorityRef', payload->>'authorityDigest', payload->>'teamAuthorityRef', actor),
    gen_random_uuid()::text, 1, clock_timestamp()
  );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Required audit missing' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.ownership_record_change() FROM PUBLIC;

CREATE FUNCTION public.ownership_check_chain() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  request_key text;
  scope_row public."OwnershipScope"%ROWTYPE;
  head public."OwnershipEvent"%ROWTYPE;
BEGIN
  -- Queued row images identify keys only. Intermediate heads can have successors.
  IF TG_TABLE_NAME IN ('OwnershipScope','OwnershipEvent') THEN
    SELECT * INTO STRICT scope_row FROM public."OwnershipScope"
      WHERE "accountId" = NEW."accountId" FOR UPDATE;
    SELECT * INTO head FROM public."OwnershipEvent"
      WHERE "accountId" = NEW."accountId" ORDER BY sequence DESC LIMIT 1;
    IF NOT EXISTS (
      SELECT 1 FROM public."OwnershipCase" c
      WHERE c.id = scope_row."reviewId" AND c."accountId" = scope_row."accountId"
    ) OR scope_row."currentEventId" IS DISTINCT FROM head.id
      OR (head.id IS NOT NULL AND (head."teamId" IS DISTINCT FROM scope_row."teamId"
        OR head."effectiveAt" > clock_timestamp())) THEN
      RAISE EXCEPTION 'Invalid final ownership projection' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'OwnershipScope' THEN RETURN NULL; END IF;
    SELECT d."requestId" INTO STRICT request_key FROM public."OwnershipDecision" d WHERE d.id = NEW."decisionId";
  ELSIF TG_TABLE_NAME = 'OwnershipDecision' THEN
    request_key := NEW."requestId";
  ELSE
    request_key := NEW.id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."OwnershipRequest" r
    JOIN public."OwnershipCase" c ON c.id = r."reviewId" AND c."accountId" = r."accountId"
    LEFT JOIN public."OwnershipDecision" d ON d."requestId" = r.id
    LEFT JOIN public."OwnershipEvent" e ON e."decisionId" = d.id
    LEFT JOIN public."OwnershipEvent" p ON p.id = e."priorId"
    WHERE r.id = request_key
      AND ((r.status IN ('PENDING','DISPUTED','STALE') AND d.id IS NULL)
        OR (d."actorId" <> r."managerId" AND (
          (r.status = 'REJECTED' AND d.outcome = 'REJECTED' AND e.id IS NULL)
          OR (r.status = 'SCHEDULED' AND d.outcome = 'APPROVED' AND e.id IS NULL)
          OR (r.status = 'APPROVED' AND d.outcome = 'APPROVED'
            AND e."accountId" = r."accountId" AND e."teamId" = r."teamId"
            AND e."ownerId" = r."targetId" AND e."effectiveAt" = d."effectiveAt"
            AND ((r.operation = 'ASSIGN' AND e."priorId" IS NULL AND e.sequence = 1)
              OR (r.operation = 'TRANSFER' AND p."accountId" = e."accountId"
                AND p."ownerId" = r."previousOwnerId" AND p.sequence + 1 = e.sequence
                AND p."effectiveAt" < e."effectiveAt")))
        )))
  ) THEN
    RAISE EXCEPTION 'Invalid ownership decision chain' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.ownership_check_chain() FROM PUBLIC;

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipTeam"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipTeam"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipTeam"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipMembership"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipMembership"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipMembership"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipManagerGrant"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipManagerGrant"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipManagerGrant"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipAccess"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipAccess"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipAccess"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipCase"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipCase"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipCase"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipEvidence"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipEvidence"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipEvidence"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipScope"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipScope"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipScope"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipRequest"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipRequest"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipRequest"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipDecision"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipDecision"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipDecision"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipEvent"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipEvent"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON public."OwnershipEvent"
FOR EACH ROW EXECUTE FUNCTION public.ownership_record_change();

CREATE TRIGGER guard_history BEFORE UPDATE OR DELETE ON public."OwnershipAudit"
FOR EACH ROW EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER verify_writer BEFORE INSERT OR UPDATE ON public."OwnershipAudit"
FOR EACH ROW EXECUTE FUNCTION public.ownership_verify_writer();

CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipTeam"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipMembership"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipManagerGrant"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipAccess"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipCase"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipEvidence"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipScope"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipRequest"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipDecision"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipEvent"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();
CREATE TRIGGER guard_truncate BEFORE TRUNCATE ON public."OwnershipAudit"
FOR EACH STATEMENT EXECUTE FUNCTION public.ownership_guard_history();

CREATE CONSTRAINT TRIGGER check_ownership_chain
AFTER INSERT OR UPDATE ON public."OwnershipRequest"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.ownership_check_chain();
CREATE CONSTRAINT TRIGGER check_ownership_chain
AFTER INSERT ON public."OwnershipDecision"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.ownership_check_chain();
CREATE CONSTRAINT TRIGGER check_ownership_chain
AFTER INSERT ON public."OwnershipEvent"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.ownership_check_chain();
CREATE CONSTRAINT TRIGGER check_ownership_chain
AFTER INSERT OR UPDATE ON public."OwnershipScope"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.ownership_check_chain();

-- A due but unapplied decision must never extend outgoing access.
-- This projection is a necessary condition only, not a permission grant.
CREATE VIEW public."OwnershipEffectiveHead" WITH (security_invoker = true) AS
SELECT s."accountId", s."teamId", e."ownerId", e.id AS "eventId", s.revision
FROM public."OwnershipScope" s
JOIN public."OwnershipEvent" e ON e.id = s."currentEventId"
  AND e."accountId" = s."accountId" AND e."teamId" = s."teamId"
WHERE s.classification = 'verified' AND e."effectiveAt" <= clock_timestamp()
  AND NOT EXISTS (
    SELECT 1 FROM public."OwnershipRequest" r
    JOIN public."OwnershipDecision" d ON d."requestId" = r.id
    WHERE r."accountId" = s."accountId" AND r.status = 'SCHEDULED'
      AND d."effectiveAt" <= clock_timestamp()
  );

REVOKE ALL ON TABLE
  public."OwnershipTeam",
  public."OwnershipMembership",
  public."OwnershipManagerGrant",
  public."OwnershipAccess",
  public."OwnershipCase",
  public."OwnershipEvidence",
  public."OwnershipScope",
  public."OwnershipRequest",
  public."OwnershipDecision",
  public."OwnershipEvent",
  public."OwnershipAudit",
  public."OwnershipEffectiveHead"
FROM PUBLIC;

COMMIT;

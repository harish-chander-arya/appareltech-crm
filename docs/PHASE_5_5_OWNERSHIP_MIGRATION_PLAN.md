# Phase 5.5 database approval gate

**Proposal only. No runtime or database change.** Review the [exact Prisma delta](PHASE_5_5_OWNERSHIP_SCHEMA_PROPOSAL.md), [confirmed policy](PHASE_5_4K_BUSINESS_APPROVAL_REGISTER.md), [open register](PHASE_5_4L_APPROVAL_REGISTER.md) and [earlier design](PHASE_5_4I_SCHEMA_AND_MIGRATION_DESIGN.md).

## Why the existing store cannot support this

Wholesaler.salesperson is a mutable label. User.userId is public. Device and Session already use User.id. Dispatch and payment point to Wholesaler.id and allocations link the postings. None records a servicing decision. The schema has no trustworthy account-to-team map or effective approved owner. Never derive either from names, transaction authors, device approvals or ActivityLog. No ownership submission, decision or listing API exists. ApprovalDashboard reports unavailable. lib/ownership/policy.ts evaluates supplied facts, while runtime.ts denies team access without those facts. A role check alone cannot safely unlock the Manager workspace.

## Proposed database work requiring explicit authorization

1. Confirm target identity and restore capability. Compare deployed schema, migration history, physical delete paths and existing FK types with source, under separately authorized access. Capture counts, account links and financial checksums at a consistent cutoff. Stop on drift. Restrictive FKs will prevent hard deletion of referenced users/accounts. Agree on retirement behavior before loading references.
2. Create empty OwnershipTeam, OwnershipAccess, OwnershipMembership and OwnershipManagerGrant, then OwnershipCase and OwnershipEvidence, OwnershipRequest, OwnershipDecision, OwnershipEvent, OwnershipScope and OwnershipAudit. Install self references after table creation. The two existing models receive inverse Prisma fields only. No legacy updates, implicit grants, new financial columns or default team. Generate and review migration SQL only after authorization. Include the following PostgreSQL constraints alongside Prisma indexes.

```sql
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
```

3. Require positive revisions. Restrict direct writes to trusted transaction paths. Protect immutable submission fields and append-only decisions, evidence, events and audit via database privileges or triggers. Validate cross-table invariants below in the transaction and deferred constraint triggers before release. Prisma FKs alone cannot prove account consistency. Apply interval overlap checks under team/user locks on every grant edit. No disputed or scheduled processing until policies and enforcement exist. This increment proposes one final decision per request. Appeals, shared servicing and cross-team moves remain disabled pending separate designs. Never reuse a device decision as an ownership decision.
4. Separately authorize controlled, independently evidenced employee and team enrollment, Manager grants, account team proof and review cases. Store restricted references only. Missing proof stays reviewer-only. A verified vacant servicing position is distinct from an unassigned legacy account. Managers must not see unresolved cases. Initial confirmed ownership requires an approved baseline process or an independently verified vacancy followed by an approved assignment. Never invent an effective date or treat a known historical owner as vacant. No automatic backfill.
5. Rehearse on an approved isolated target with synthetic records before cutover. Verify unaffected account links, posting totals, allocations, FIFO, original labels and historical records. Reconcile manager/account sets independently. Keep all new access off until enforcement, acceptance and rollback gates pass.

## Server and UI contract for later implementation

- Separate ownership routes for scoped account/eligible member lists, proposal creation, status/history, details and decision. Revalidate active session, approved device, password state and live role on every call. Use opaque public IDs and server-resolved internal actors. Manager screens show only authorized team accounts, eligible targets and scoped requests. Security & Admin shows separate assignment/transfer counts and details with ID, account, previous and proposed owners, Manager, reason, submission, outcome, rationale and effective instant. No evidence payloads in lists. Refresh affected queues after decisions.
- In one serializable transaction lock affected principals in stable ID order, then team, account and request. Re-read live grants, eligibility, classification, evidence and versions. Reject missing or overlapping authority. Manager and active target must have explicit grant and membership respectively in that account's team at submission, approval and application. Bind authority digest to exact grants, access revisions, team revision, target, actor and policy version. Capture previous owner from current event. Manager can only submit. Same intent and payload returns the original authorized request, changed payload or duplicate live request returns conflict. No access change on submission.
- Only a distinct active Super Admin can decide a pending request. Compare actor ID with proposer even after role changes. Guard status and revision, recheck all proofs and fail closed on drift. Rejection records rationale without changing ownership. Approval requires approved time rules. Never defer an effective boundary to an unreliable background job. Block scheduling until atomic enforcement at the effective instant is proven. Late or stale requests confer no new rights.
- At application require case, scope, request, decision and event to agree on account, team, target and previous owner. Require the approved decision time no later than the effective instant. Link the prior current event and increment sequence with strictly increasing instants. Append event, advance scope pointer, increment access revisions and write audit in one commit. Roll back the entire command on failure. Retry serialization conflicts only with bounded, idempotent handling. Audit actor, authority, target, revisions and outcome. Keep original historical evidence separate from current service. No ledger rewrite.
- At T use [start,end) intervals. Incoming owner sees all statements, dispatches, payments and allocations regardless of posting date. Outgoing owner loses all access at T. Invalidate stale grants and shared links. Shared servicing needs explicit Super Admin approval and a separate revision-bound grant design. Fence legacy assignment/rename routes in admin/users and wholesalers, CRM aggregates, workspace dashboard, ledger list/detail/history, reports, search, exports, nested allocation links and logs. Recheck authority before returning responses. Evict protected browser state across tabs and navigation, cancel stale requests and deny cached/offline views without current authority. Polling alone cannot guarantee immediate revocation. Require H12 evidence before enabling transfers.

## Acceptance and rollback

Test real transaction races on an authorized disposable database, including duplicate proposals, simultaneous approve/reject, idempotent replay, audit failure rollback and stale grants. Test direct calls by all roles, self-approval after promotion, cross-team IDs, inactive employees, unresolved accounts, historical attribution, T minus one millisecond/T/T plus one millisecond, delayed responses, dashboard leakage, mobile and desktop queues and device separation. These are future acceptance tests.

Before cutover stop new commands and retain side tables. After cutover freeze changes and deny affected scoped reads while preserving reviewer access. Never roll back to name-based authorization. Rebuild projections from approved events only under separate authority. Correct mistakes by approved superseding events. Never restore stale access or delete history.

Database approval does not resolve H02 independence and appeals, H03 proof, H06 time and employee moves, H09 restricted review, H11 attribution, H12 revocation, H13 retention or H14 release authority. Record explicit terms before the affected controls go live.

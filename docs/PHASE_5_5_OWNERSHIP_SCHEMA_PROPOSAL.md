# Phase 5.5 ownership persistence proposal

**Blocked pending database approval.** Proposed delta against [the existing schema](../prisma/schema.prisma). Apply the first two snippets inside the named models and append the rest only in an authorized implementation. No existing column changes. All employee FKs reference internal User.id. Public IDs are lookup keys only. See [migration and enforcement gates](PHASE_5_5_OWNERSHIP_MIGRATION_PLAN.md) for mandatory SQL constraints and cross-row rules beyond this Prisma representation.

### Insert inside User

```prisma
  viaOwnershipMembership_employee OwnershipMembership[] @relation("OwnershipMembership_employee")
  viaOwnershipManagerGrant_employee OwnershipManagerGrant[] @relation("OwnershipManagerGrant_employee")
  viaOwnershipAccess_employee OwnershipAccess? @relation("OwnershipAccess_employee")
  viaOwnershipEvidence_candidate OwnershipEvidence[] @relation("OwnershipEvidence_candidate")
  viaOwnershipRequest_manager OwnershipRequest[] @relation("OwnershipRequest_manager")
  viaOwnershipRequest_previousOwner OwnershipRequest[] @relation("OwnershipRequest_previousOwner")
  viaOwnershipRequest_target OwnershipRequest[] @relation("OwnershipRequest_target")
  viaOwnershipDecision_actor OwnershipDecision[] @relation("OwnershipDecision_actor")
  viaOwnershipEvent_owner OwnershipEvent[] @relation("OwnershipEvent_owner")
  viaOwnershipAudit_actor OwnershipAudit[] @relation("OwnershipAudit_actor")
```

### Insert inside Wholesaler

```prisma
  viaOwnershipCase_account OwnershipCase[] @relation("OwnershipCase_account")
  viaOwnershipScope_account OwnershipScope? @relation("OwnershipScope_account")
  viaOwnershipRequest_account OwnershipRequest[] @relation("OwnershipRequest_account")
  viaOwnershipEvent_account OwnershipEvent[] @relation("OwnershipEvent_account")
  viaOwnershipAudit_account OwnershipAudit[] @relation("OwnershipAudit_account")
```

### Append OwnershipTeam

```prisma
model OwnershipTeam {
  id String @id @default(cuid())
  publicId String @unique @default(uuid())
  name String
  active Boolean @default(false)
  revision BigInt @default(1)
  viaOwnershipMembership_team OwnershipMembership[] @relation("OwnershipMembership_team")
  viaOwnershipManagerGrant_team OwnershipManagerGrant[] @relation("OwnershipManagerGrant_team")
  viaOwnershipScope_team OwnershipScope[] @relation("OwnershipScope_team")
  viaOwnershipRequest_team OwnershipRequest[] @relation("OwnershipRequest_team")
  viaOwnershipEvent_team OwnershipEvent[] @relation("OwnershipEvent_team")
}
```

### Append OwnershipMembership

```prisma
model OwnershipMembership {
  id String @id @default(cuid())
  teamId String
  team OwnershipTeam @relation("OwnershipMembership_team", fields: [teamId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  employeeId String
  employee User @relation("OwnershipMembership_employee", fields: [employeeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  validFrom DateTime @db.Timestamptz(3)
  validTo DateTime? @db.Timestamptz(3)
  authorityRef String
  revision BigInt @default(1)
  @@unique([employeeId, teamId, validFrom])
  @@index([teamId, employeeId, validFrom])
}
```

### Append OwnershipManagerGrant

```prisma
model OwnershipManagerGrant {
  id String @id @default(cuid())
  teamId String
  team OwnershipTeam @relation("OwnershipManagerGrant_team", fields: [teamId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  employeeId String
  employee User @relation("OwnershipManagerGrant_employee", fields: [employeeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  validFrom DateTime @db.Timestamptz(3)
  validTo DateTime? @db.Timestamptz(3)
  authorityRef String
  revision BigInt @default(1)
  @@unique([employeeId, teamId, validFrom])
  @@index([teamId, employeeId, validFrom])
}
```

### Append OwnershipAccess

```prisma
model OwnershipAccess {
  id String @id @default(cuid())
  employeeId String @unique
  employee User @relation("OwnershipAccess_employee", fields: [employeeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  policyVersion BigInt
  revision BigInt @default(1)
}
```

### Append OwnershipCase

```prisma
model OwnershipCase {
  id String @id @default(cuid())
  accountId String
  account Wholesaler @relation("OwnershipCase_account", fields: [accountId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  classification String
  question String
  state String
  sourceCutoff DateTime @db.Timestamptz(3)
  legacyRef String
  evidenceDigest String
  supersedesId String? @unique
  supersedes OwnershipCase? @relation("OwnershipCase_supersedes", fields: [supersedesId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  revision BigInt @default(1)
  recordedAt DateTime @default(now()) @db.Timestamptz(3)
  viaOwnershipCase_supersedes OwnershipCase? @relation("OwnershipCase_supersedes")
  viaOwnershipEvidence_review OwnershipEvidence[] @relation("OwnershipEvidence_review")
  viaOwnershipScope_review OwnershipScope[] @relation("OwnershipScope_review")
  viaOwnershipRequest_review OwnershipRequest[] @relation("OwnershipRequest_review")
  @@index([accountId, state])
}
```

### Append OwnershipEvidence

```prisma
model OwnershipEvidence {
  id String @id @default(cuid())
  reviewId String
  review OwnershipCase @relation("OwnershipEvidence_review", fields: [reviewId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  caseRevision BigInt
  kind String
  restrictedRef String
  issuer String
  digest String
  candidateId String?
  candidate User? @relation("OwnershipEvidence_candidate", fields: [candidateId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  observedAt DateTime @db.Timestamptz(3)
  validFrom DateTime? @db.Timestamptz(3)
  validTo DateTime? @db.Timestamptz(3)
  recordedAt DateTime @default(now()) @db.Timestamptz(3)
  @@index([reviewId, caseRevision])
}
```

### Append OwnershipScope

```prisma
model OwnershipScope {
  id String @id @default(cuid())
  accountId String @unique
  account Wholesaler @relation("OwnershipScope_account", fields: [accountId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  teamId String?
  team OwnershipTeam? @relation("OwnershipScope_team", fields: [teamId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  teamAuthorityRef String?
  classification String
  reviewId String
  review OwnershipCase @relation("OwnershipScope_review", fields: [reviewId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  currentEventId String? @unique
  currentEvent OwnershipEvent? @relation("OwnershipScope_currentEvent", fields: [currentEventId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  revision BigInt @default(1)
  @@index([teamId, classification])
}
```

### Append OwnershipRequest

```prisma
model OwnershipRequest {
  id String @id @default(cuid())
  publicId String @unique @default(uuid())
  accountId String
  account Wholesaler @relation("OwnershipRequest_account", fields: [accountId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  reviewId String
  review OwnershipCase @relation("OwnershipRequest_review", fields: [reviewId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  teamId String
  team OwnershipTeam @relation("OwnershipRequest_team", fields: [teamId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  managerId String
  manager User @relation("OwnershipRequest_manager", fields: [managerId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  previousOwnerId String?
  previousOwner User? @relation("OwnershipRequest_previousOwner", fields: [previousOwnerId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  targetId String
  target User @relation("OwnershipRequest_target", fields: [targetId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  operation String
  reason String
  submittedAt DateTime @default(now()) @db.Timestamptz(3)
  requestedEffectiveAt DateTime? @db.Timestamptz(3)
  status String @default("PENDING")
  scopeRevision BigInt
  caseRevision BigInt
  authorityDigest String
  evidenceDigest String
  intentKey String
  payloadDigest String
  revision BigInt @default(1)
  viaOwnershipDecision_request OwnershipDecision? @relation("OwnershipDecision_request")
  viaOwnershipAudit_request OwnershipAudit[] @relation("OwnershipAudit_request")
  @@unique([managerId, intentKey])
  @@index([teamId, status, submittedAt, id])
  @@index([status, submittedAt, id])
}
```

### Append OwnershipDecision

```prisma
model OwnershipDecision {
  id String @id @default(cuid())
  requestId String @unique
  request OwnershipRequest @relation("OwnershipDecision_request", fields: [requestId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  actorId String
  actor User @relation("OwnershipDecision_actor", fields: [actorId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  actorRole String
  outcome String
  rationale String
  effectiveAt DateTime? @db.Timestamptz(3)
  authorityRef String
  recordedAt DateTime @default(now()) @db.Timestamptz(3)
  viaOwnershipEvent_decision OwnershipEvent? @relation("OwnershipEvent_decision")
}
```

### Append OwnershipEvent

```prisma
model OwnershipEvent {
  id String @id @default(cuid())
  accountId String
  account Wholesaler @relation("OwnershipEvent_account", fields: [accountId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  teamId String
  team OwnershipTeam @relation("OwnershipEvent_team", fields: [teamId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  ownerId String
  owner User @relation("OwnershipEvent_owner", fields: [ownerId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  priorId String? @unique
  prior OwnershipEvent? @relation("OwnershipEvent_prior", fields: [priorId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  decisionId String @unique
  decision OwnershipDecision @relation("OwnershipEvent_decision", fields: [decisionId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  sequence BigInt
  effectiveAt DateTime @db.Timestamptz(3)
  recordedAt DateTime @default(now()) @db.Timestamptz(3)
  viaOwnershipScope_currentEvent OwnershipScope? @relation("OwnershipScope_currentEvent")
  viaOwnershipEvent_prior OwnershipEvent? @relation("OwnershipEvent_prior")
  @@unique([accountId, sequence])
  @@unique([accountId, effectiveAt])
  @@index([ownerId, accountId])
}
```

### Append OwnershipAudit

```prisma
model OwnershipAudit {
  id String @id @default(cuid())
  actorId String
  actor User @relation("OwnershipAudit_actor", fields: [actorId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  actorRole String
  operation String
  accountId String?
  account Wholesaler? @relation("OwnershipAudit_account", fields: [accountId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  requestId String?
  request OwnershipRequest? @relation("OwnershipAudit_request", fields: [requestId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  subjectRef String
  beforeRevision BigInt?
  afterRevision BigInt?
  outcome String
  authorityRef String
  correlationId String
  ordinal Int
  recordedAt DateTime @default(now()) @db.Timestamptz(3)
  @@unique([correlationId, ordinal])
  @@index([accountId, recordedAt])
}
```

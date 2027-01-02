import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const schema = read('prisma/schema.prisma');
const sql = read('prisma/migrations/20270101000000_add_ownership/migration.sql');
const models = [...schema.matchAll(/^model (Ownership\w+) \{\n([\s\S]*?)\n\}/gm)];
const tables = models.map(m => m[1]);

test('ownership expansion matches the approved model and inverse relation snippets', () => {
  const proposal = read('docs/PHASE_5_5_OWNERSHIP_SCHEMA_PROPOSAL.md');
  const blocks = proposal.split('\x60\x60\x60prisma\n').slice(1).map(x => x.split('\x60\x60\x60')[0].trim());
  assert.equal(blocks.length, 13);
  assert.equal(models.length, 11);
  const normalize = (s: string) => s.replace(/\s+/g, ' ');
  for (const block of blocks) assert(normalize(schema).includes(normalize(block)));
});

test('migration creates empty ownership tables only and does not alter legacy tables', () => {
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map(m => m[1]), tables);
  // Allow only the trigger's audit append and the explicit truncation guards.
  const ddl = sql.replace(/--[^\n]*/g, '')
    .replace(/BEFORE TRUNCATE ON public\."Ownership\w+"/g, '')
    .replace("TG_OP IN ('DELETE','TRUNCATE')", '')
    .replace('INSERT INTO public."OwnershipAudit" (', '');
  assert.doesNotMatch(ddl, /\b(?:DROP|TRUNCATE|CASCADE)\b|\b(?:INSERT\s+INTO|DELETE\s+FROM|MERGE\s+INTO)\b|\bUPDATE\s+(?:public\.)?"/i);
  assert.equal(sql.match(/INSERT INTO public\."OwnershipAudit"/g)?.length, 1);
  for (const m of sql.matchAll(/ALTER TABLE "(\w+)"/g)) assert(tables.includes(m[1]));
  assert.match(sql, /BEGIN;[\s\S]*COMMIT;\s*$/);
  let depth = 0;
  // PostgreSQL range bounds such as '[)' are literals, not SQL parentheses.
  const structure = sql.replace(/--[^\n]*|'(?:''|[^'])*'/g, '');
  for (const bracket of structure.match(/[()]/g) ?? []) {
    depth += bracket === '(' ? 1 : -1;
    assert(depth >= 0);
  }
  assert.equal(depth, 0);
});

test('every ownership FK uses an internal ID and restrictive actions', () => {
  let count = 0;
  for (const [, name, body] of models) {
    for (const [, target, key] of body.matchAll(/\s(\w+)\?? @relation\("[^"]+", fields: \[(\w+)\], references: \[id\]/g)) {
      assert(tables.includes(target) || ['User','Wholesaler'].includes(target));
      assert(sql.includes('ALTER TABLE "' + name + '" ADD CONSTRAINT "' + name + '_' + key +
        '_fkey" FOREIGN KEY ("' + key + '") REFERENCES "' + target + '"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;'));
      count++;
    }
  }
  assert.equal(count, 29);
  assert.equal(sql.match(/FOREIGN KEY/g)?.length, count);
});

test('SQL retains planned constraints, immutable history and deferred decision checks', () => {
  const checks = read('docs/PHASE_5_5_OWNERSHIP_MIGRATION_PLAN.md').split('\x60\x60\x60sql\n')[1].split('\x60\x60\x60')[0];
  assert(sql.includes(checks.trim()));
  assert.equal(sql.match(/CREATE TRIGGER guard_history/g)?.length, 11);
  assert.equal(sql.match(/DEFERRABLE INITIALLY DEFERRED/g)?.length, 4);
  for (const condition of ['d."actorId" <> r."managerId"', 'e."ownerId" = r."targetId"',
    'p."ownerId" = r."previousOwnerId"', 'e."accountId" = r."accountId"', 'p."effectiveAt" < e."effectiveAt"']) {
    assert(sql.includes(condition));
  }
});

function requires(...conditions: string[]) {
  for (const condition of conditions) assert(sql.includes(condition), condition);
}

test('future events cannot activate and a late scheduled handoff suppresses the old head', () => {
  requires('NEW."effectiveAt" > clock_timestamp()', 'head."effectiveAt" > clock_timestamp()',
    "r.status = 'SCHEDULED' AND d.outcome = 'APPROVED' AND e.id IS NULL",
    "OLD.status = 'SCHEDULED' AND NEW.status = 'APPROVED'",
    'CREATE VIEW public."OwnershipEffectiveHead" WITH (security_invoker = true)',
    'e."effectiveAt" <= clock_timestamp()', "r.status = 'SCHEDULED'\n      AND d.\"effectiveAt\" <= clock_timestamp()");
});

test('deferred checks re-read the terminal projection for every intermediate event', () => {
  const chain = sql.split('CREATE FUNCTION public.ownership_check_chain()')[1].split('$$;')[0];
  assert.doesNotMatch(chain, /NEW\."currentEventId"|s\."currentEventId" = NEW.id/);
  requires('WHERE "accountId" = NEW."accountId" FOR UPDATE',
    'ORDER BY sequence DESC LIMIT 1', 'scope_row."currentEventId" IS DISTINCT FROM head.id',
    'NEW."priorId" IS DISTINCT FROM scope_row."currentEventId"',
    'p.sequence + 1 = e.sequence', 'e.sequence = 1', 'NEW."accountId" <> OLD."accountId"',
    'CREATE UNIQUE INDEX "OwnershipEvent_priorId_key"');
});

test('writer requires independent live authority and rejects self approval', () => {
  requires("CURRENT_USER <> 'appareltech_ownership_writer'", "current_setting('transaction_isolation') <> 'serializable'",
    'FROM public."Session" s JOIN public."User" u', 's."expiresAt" > clock_timestamp()',
    "count(*) = 1 AND bool_and(d.status = 'Approved')", "u.status = 'Active' AND NOT u.\"mustChangePassword\"",
    "actor_role <> 'Super Admin'", 'NEW."actorId" <> actor OR actor = req."managerId"',
    'actor <> NEW."managerId"', 'scope_row.revision <> req."scopeRevision"',
    'FROM public."OwnershipManagerGrant" g WHERE', 'FROM public."OwnershipMembership" m WHERE',
    'g."validFrom" <= checked_at', 'm."validFrom" <= checked_at', 'Overlapping authority interval');
  assert.match(read('lib/ownership/runtime.ts'), /surface === 'ledgerWrite'\) return false/);
});

test('every protected write requires same-transaction audit and all history rejects destructive actions', () => {
  for (const name of tables) {
    requires('guard_history BEFORE UPDATE OR DELETE ON public."' + name + '"',
      'guard_truncate BEFORE TRUNCATE ON public."' + name + '"',
      'verify_writer BEFORE INSERT OR UPDATE ON public."' + name + '"');
    if (name !== 'OwnershipAudit') requires('record_change AFTER INSERT OR UPDATE ON public."' + name + '"');
  }
  requires('IF pg_trigger_depth() <> 2', 'INSERT INTO public."OwnershipAudit"', 'IF NOT FOUND THEN',
    "RAISE EXCEPTION 'Required audit missing'", "RAISE EXCEPTION 'Immutable ownership record'");
  assert.doesNotMatch(sql, /EXCEPTION\s+WHEN|ON CONFLICT DO NOTHING/i);
});

test('duplicate live requests and legacy deletion conflicts are explicit', () => {
  requires('CREATE UNIQUE INDEX "OwnershipRequest_one_live_account"\nON "OwnershipRequest" ("accountId")',
    "WHERE \"status\" IN ('PENDING','DISPUTED','SCHEDULED')", "SET LOCAL lock_timeout = '5s'");
  assert.equal(sql.match(/REFERENCES "Wholesaler"\("id"\) ON DELETE RESTRICT ON UPDATE RESTRICT/g)?.length, 5);
  assert.doesNotMatch(sql, /ALTER TABLE (?:public\.)?"(?:Wholesaler|User)"/);
});

test('invoker-only execution, pinned namespaces and transaction failure propagation', () => {
  assert.equal(sql.match(/SECURITY INVOKER\nSET search_path = pg_catalog, pg_temp/g)?.length, 4);
  assert.equal(sql.match(/REVOKE ALL ON FUNCTION public\.ownership_\w+\(\) FROM PUBLIC/g)?.length, 4);
  assert.doesNotMatch(sql, /SECURITY DEFINER|^\s*GRANT\s|^\s*CREATE ROLE/im);
  assert.doesNotMatch(sql.slice(sql.indexOf('CREATE FUNCTION')), /\b(?:FROM|JOIN|INTO)\s+"/);
  assert.equal(sql.match(/^BEGIN;$/gm)?.length, 1);
  assert.equal(sql.match(/^COMMIT;$/gm)?.length, 1);
  assert(sql.trimEnd().endsWith('COMMIT;'));
  requires("RAISE EXCEPTION 'Invalid final ownership projection'", "RAISE EXCEPTION 'Invalid ownership decision chain'");
});

test('synthetic A to B to C history grants the whole account only to the effective owner at each boundary', async () => {
  const { canReadHistory } = await import('../../lib/ownership/policy');
  const history = ['A','B','C'].map((userId, i) => ({
    userId, priorOwnerId: ['A','B'][i-1] ?? null, accountId: 'account', teamId: 'team',
    from: 100 + i * 100, until: i === 2 ? null : 200 + i * 100, revision: String(i+1),
    approval: { eventId: 'event-' + i, approvedBy: 'reviewer', approvedRole: 'Super Admin', approvedAt: 90 },
  }));
  const facts = { accountId: 'account', history, classification: 'verified' as const, memberships: [], shared: [] };
  for (const now of [199,200,201,299,300,301]) {
    for (const id of ['A','B','C']) {
      const actor = { id, role: 'Salesperson', status: 'Active', mustChangePassword: false };
      const expected = now < 200 ? 'A' : now < 300 ? 'B' : 'C';
      assert.equal(canReadHistory(actor, 'account', 'account', facts, now), id === expected);
      assert(!canReadHistory(actor, 'account', 'other', facts, now));
    }
  }
});

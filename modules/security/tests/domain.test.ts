import assert from 'node:assert/strict';
import test from 'node:test';
import { actor } from '../../../tests/fixtures/actors';
import { resolveActor } from '../../../shared/server/actor';
import { matchesOwnership, scopeFor } from '../domain/AccessPolicy';
import type { Capability, Ownership, Role } from '../contracts/types';

const roles: Role[] = ['Super Admin', 'Manager', 'Salesperson'];
const matrix: Record<Capability, string[]> = {
  'crm.read': ['company', 'teams', 'owner'],
  'employee.createSalesperson': ['company', 'teams', 'deny'],
  'employee.manage': ['company', 'deny', 'deny'],
  'device.review': ['company', 'deny', 'deny'],
  'audit.read': ['company', 'deny', 'deny'],
  'ledger.correct': ['deny', 'deny', 'deny'],
  export: ['deny', 'deny', 'deny'],
};

for (const action of Object.keys(matrix) as Capability[]) {
  test(action, () => {
    roles.forEach((role, i) => {
      assert.equal(scopeFor(actor(role), action, 3, 10).kind, matrix[action][i]);
      assert.equal(scopeFor(actor(role), action, 4, 10).kind, 'deny');
    });
  });
}

test('effective grants and confirmed internal identities only', () => {
  const manager = actor('Manager');
  for (const time of [9, 20]) assert.equal(scopeFor(manager, 'crm.read', 3, time).kind, 'deny');
  const team = scopeFor(manager, 'crm.read', 3, 15);
  const self = scopeFor(actor('Salesperson'), 'crm.read', 3, 15);
  const row: Ownership = { state: 'confirmed', ownerUserId: 'internal', teamId: 'north', membershipVerified: true };
  for (const scope of [self, team]) {
    assert(matchesOwnership(scope, row));
    assert(!matchesOwnership(scope, { state: 'ambiguous' }));
    assert(!matchesOwnership(scope, { state: 'unmatched' }));
  }
  assert(!matchesOwnership(self, { ...row, ownerUserId: 'public' }));
  assert(!matchesOwnership(team, { ...row, membershipVerified: false }));
  for (const teamId of [null, 'south']) assert(!matchesOwnership(team, { ...row, teamId }));
});

test('guard and actor projection reject unknown roles, forced changes and inactive accounts', async () => {
  const input = { ...actor('Manager'), status: 'Active', mustChangePassword: false, privateField: 'omit' };
  const access = async (id: string) => {
    assert.equal(id, input.id);
    return { grants: input.grants, revision: input.revision };
  };
  assert.deepEqual(await resolveActor(async () => input, access), actor('Manager'));
  for (const patch of [{ role: 'unknown' }, { status: 'Inactive' }, { mustChangePassword: true }]) {
    await assert.rejects(resolveActor(async () => ({ ...input, ...patch }), access));
  }
});

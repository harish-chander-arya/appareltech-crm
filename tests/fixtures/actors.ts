import type { Actor, Role } from '../../modules/security/contracts/types';

export function actor(role: Role): Actor {
  return { id: 'internal', userId: 'public', role, revision: 3,
    grants: [{ teamId: 'north', from: 10, until: 20 }] };
}

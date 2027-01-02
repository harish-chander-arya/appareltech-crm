export type Role = 'Super Admin' | 'Manager' | 'Salesperson';
export type Grant = Readonly<{ teamId: string; from: number; until: number | null }>;
export type Actor = Readonly<{
  id: string; userId: string; role: Role; revision: number; grants: readonly Grant[];
}>;

export type Capability = 'crm.read' | 'employee.createSalesperson' | 'employee.manage'
  | 'device.review' | 'audit.read' | 'export' | 'ledger.correct';
export type Scope = { kind: 'deny' } | { kind: 'company' } | { kind: 'owner'; id: string }
  | { kind: 'teams'; ids: readonly string[] };
export type Ownership = { state: 'ambiguous' | 'unmatched' }
  | { state: 'confirmed'; ownerUserId: string; teamId: string | null; membershipVerified: boolean };

// PostgreSQL case-insensitive comparison uses ILIKE. Login identifiers are literals.
export function loginIdentifier(input: string) {
  const value = { equals: input.trim().replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
  return { OR: [{ username: value }, { userId: value }] };
}

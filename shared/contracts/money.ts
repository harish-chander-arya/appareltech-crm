// Decimal(14,2) wire amounts. Sign restrictions belong to individual commands.
export function parsePaise(value: string): bigint {
  if (typeof value !== 'string' || !/^-?\d{1,12}(?:\.\d{1,2})?$/.test(value)) {
    throw new RangeError('Invalid decimal amount');
  }
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  const absolute = BigInt(whole + fraction.padEnd(2, '0'));
  return value.startsWith('-') ? -absolute : absolute;
}

// Aggregates may exceed the single-entry bound.
export function formatPaise(value: bigint): string {
  const digits = value.toString().replace(/^-/, '').padStart(3, '0');
  return (value < BigInt(0) ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2);
}

export const ledgerSearchLimit = 1000;
export function validSearch(text: string) {
  try {
    return text.length <= ledgerSearchLimit && encodeURIComponent(text).length <= 4096 &&
      !/[\u0000-\u001f\u007f]/.test(text);
  } catch { return false; }
}

// Decimal faces are JSON strings in the original Prisma response. Derived
// amounts are numeric JSON literals. Emit those directly without Number().
export function legacyJson(value: unknown, key = ''): string {
  if (typeof value === 'string' && ['allocatedAmount', 'outstanding', 'advanceAmount',
      'totalDispatched', 'totalReceived', 'advance'].includes(key) && /^-?\d+\.\d{2}$/.test(value)) {
    return value.replace(/0$/, '').replace(/\.0$/, '');
  }
  if (Array.isArray(value)) return '[' + value.map(v => legacyJson(v)).join(',') + ']';
  if (value && typeof value === 'object' && !('toJSON' in value)) {
    return '{' + Object.entries(value).filter(([, v]) => v !== undefined)
      .map(([k, v]) => JSON.stringify(k) + ':' + legacyJson(v, k)).join(',') + '}';
  }
  return JSON.stringify(value);
}

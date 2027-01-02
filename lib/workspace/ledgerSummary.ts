// Units stay in paise until the JSON boundary, including portfolio rollups.
export const ledgerLimit = 60000;
export const dispatchOrder = [{ dispatchDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] as const;
export const paymentOrder = [{ paymentDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] as const;
export const zero = BigInt(0);
export function paise(value: { toString(): string }) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.toString());
  if (!match) throw new InvalidAmount();
  return BigInt(match[1] + match[2] + (match[3] || '').padEnd(2, '0'));
}
export class InvalidAmount extends Error {}
export function money(n: bigint) {
  const digits = (n < zero ? -n : n).toString().padStart(3, '0');
  return (n < zero ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2);
}
export const positive = (n: bigint) => n > zero ? n : zero;
export const empty = () => ({
  totalDispatched: zero, totalReceived: zero, totalAllocated: zero,
  outstanding: zero, advance: zero, netBalance: zero, rawOutstanding: zero, rawAdvance: zero,
});
export function amounts(values: ReturnType<typeof empty>) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, money(value)]));
}

type Face = { id: string; face: bigint };
type Link = { dispatchId: string; paymentId: string; amount: bigint };

// Inputs come in oldest-first order. Compare stored pairs against cumulative
// FIFO intersections without substituting replayed amounts for actual links.
export function reconcile(dispatches: Face[], payments: Face[], links: Link[]) {
  const totals = empty();
  const issues = new Set<string>();
  const applied = new Map<string, bigint>();
  const pairs = new Map<string, bigint>();
  const key = (d: string, p: string) => JSON.stringify([d, p]);
  for (const link of links) {
    const pair = key(link.dispatchId, link.paymentId);
    if (pairs.has(pair)) issues.add('DUPLICATE_PAIR');
    if (link.amount <= zero) issues.add('NONPOSITIVE_LINK');
    pairs.set(pair, (pairs.get(pair) ?? zero) + link.amount);
    for (const id of ['d' + link.dispatchId, 'p' + link.paymentId])
      applied.set(id, (applied.get(id) ?? zero) + link.amount);
    totals.totalAllocated += link.amount;
  }
  for (const d of dispatches) {
    const due = d.face - (applied.get('d' + d.id) ?? zero);
    if (due < zero) issues.add('DISPATCH_OVERDRAWN');
    totals.outstanding += positive(due);
    totals.totalDispatched += d.face;
  }
  for (const p of payments) {
    if (p.face < (applied.get('p' + p.id) ?? zero)) issues.add('PAYMENT_OVERDRAWN');
    totals.totalReceived += p.face;
  }
  totals.rawOutstanding = totals.totalDispatched - totals.totalAllocated;
  totals.rawAdvance = totals.totalReceived - totals.totalAllocated;
  totals.advance = positive(totals.rawAdvance);
  totals.netBalance = totals.outstanding - totals.advance;
  if (dispatches.some(d => d.face <= zero) || payments.some(p => p.face <= zero)) {
    issues.add('NONPOSITIVE_FACE');
  } else {
    let i = 0, j = 0, used = zero, endD = zero, endP = zero;
    while (i < dispatches.length && j < payments.length) {
      const d = dispatches[i], p = payments[j];
      if (endD === used) endD += d.face;
      if (endP === used) endP += p.face;
      const end = endD < endP ? endD : endP;
      const pair = key(d.id, p.id);
      if (pairs.get(pair) !== end - used) issues.add('FIFO_MISMATCH');
      pairs.delete(pair);
      if (end === endD) i++;
      if (end === endP) j++;
      used = end;
    }
    if (pairs.size) issues.add('FIFO_MISMATCH');
  }
  return { totals, issues: [...issues], applied };
}

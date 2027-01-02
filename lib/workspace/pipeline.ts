import type { Lead, Prisma } from '@prisma/client';
import { stages } from './contracts';
import type { Query } from './recordRead';

const fields = { id: true, leadId: true, updatedAt: true, stage: true, customerName: true,
  mobile: true, salesperson: true, temperature: true, estValue: true } as const;
type Card = Pick<Lead, keyof typeof fields>;

export async function pipeline(tx: Prisma.TransactionClient, q: Query) {
  if (q.detail) return { detail: await tx.lead.findFirst({ where: { ...q.where, leadId: q.detail },
    select: { customerName: true, mobile: true, salesperson: true, source: true, category: true,
      product: true, estValue: true, temperature: true, stage: true, dateReceived: true, nextFollowUp: true,
      lastContacted: true, conversionStatus: true, remarks: true } }) };
  const columns = stages.filter(s => !q.stage || s === q.stage).map(stage => ({
    stage, total: q.after?.seen ?? 0, rows: [] as Card[], next: null as string | null,
  }));
  const where = { ...q.where, ...(q.stage && { stage: q.stage }) };
  if (!q.search) {
    const groups = await tx.lead.groupBy({ by: ['stage'], where, _count: { _all: true } });
    for (const col of columns) col.total = groups.find(g => g.stage === col.stage)?._count._all ?? 0;
  }
  // Scan only unfinished columns. Search uses full serialized rows for legacy parity.
  let key = q.after && { id: q.after.id, updatedAt: new Date(q.after.date!) };
  for (;;) {
    q.signal.throwIfAborted();
    const pending = columns.filter(c => q.search || (c.total && !c.next && c.rows.length < c.total));
    if (!pending.length) break;
    const take = q.search ? 200 : pending.length * 11;
    const rows: Card[] = await tx.lead.findMany({
      where: { ...q.where, stage: { in: pending.map(c => c.stage) },
        ...(key && { OR: [{ updatedAt: { lt: key.updatedAt } }, { updatedAt: key.updatedAt, id: { gt: key.id } }] }) },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take,
      ...(!q.search && { select: fields }),
    });
    for (const row of rows) {
      const col = columns.find(c => c.stage === row.stage);
      if (!col || (q.search && !JSON.stringify(row).toLowerCase().includes(q.search))) continue;
      if (q.search) col.total++;
      if (col.rows.length < 10) col.rows.push(row);
      else if (!col.next) {
        const last = col.rows[9];
        col.next = q.cursor(last.id, last.updatedAt, 10, col.stage);
      }
    }
    if (rows.length < take) break;
    key = rows[rows.length - 1];
  }
  return { columns: columns.map(c => ({ ...c, rows: c.rows.map(
    ({ leadId, customerName, mobile, salesperson, temperature, estValue }) =>
      ({ leadId, customerName, mobile, salesperson, temperature, estValue })) })) };
}

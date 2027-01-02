import type { FollowUp, Prisma } from '@prisma/client';
import type { Query } from './recordRead';

const fields = { followUpId: true, customerName: true, mobile: true, nextDate: true, time: true,
  salesperson: true, method: true, outcome: true, status: true } as const;
type Task = Pick<FollowUp, keyof typeof fields | 'id'>;

export async function followups(tx: Prisma.TransactionClient, q: Query) {
  if (q.detail) return { detail: await tx.followUp.findFirst({ where: { ...q.where, followUpId: q.detail },
    select: { ...fields, date: true, nextAction: true, feedback: true } }) };
  let total = q.search ? q.after?.seen ?? 0 : await tx.followUp.count({ where: q.where });
  const page: Task[] = [];
  let key = q.after && { id: q.after.id, nextDate: q.after.date ? new Date(q.after.date) : null };
  for (;;) {
    q.signal.throwIfAborted();
    const tail = !key ? {} : key.nextDate === null ? { nextDate: null, id: { gt: key.id } } :
      { OR: [{ nextDate: { gt: key.nextDate } }, { nextDate: key.nextDate, id: { gt: key.id } }, { nextDate: null }] };
    const take = q.search ? 200 : 51;
    const rows: Task[] = await tx.followUp.findMany({
      where: { ...q.where, ...tail }, orderBy: [{ nextDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      take, ...(!q.search && { select: { ...fields, id: true } }),
    });
    for (const row of rows) {
      if (q.search && !JSON.stringify(row).toLowerCase().includes(q.search)) continue;
      if (q.search) total++;
      if (page.length < 51) page.push(row);
    }
    if (rows.length < take || !q.search) break;
    key = rows[rows.length - 1];
  }
  const next = page.length > 50 ? q.cursor(page[49].id, page[49].nextDate, 50) : null;
  return { total, next, rows: page.slice(0, 50).map(({ followUpId, customerName, mobile, nextDate,
    time, salesperson, method, outcome, status }) =>
    ({ followUpId, customerName, mobile, nextDate, time, salesperson, method, outcome, status })) };
}

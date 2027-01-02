import { db } from '../db';
import type { Prisma } from '@prisma/client';
import { dispatchScope } from '../ownership/runtime';
import { ownerScope } from './access';
import { stages, type Viewer } from './contracts';
import { newest, orderColumns, recentLimit, searchBatch } from './pagination';

export async function dashboardTotals(user: Viewer, now = new Date(), client: Prisma.TransactionClient = db,
  where = ownerScope(user), tasks: Prisma.FollowUpWhereInput = where,
  ledger: Prisma.WholesalerDispatchWhereInput | null = dispatchScope(user)) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(now);
  const start = new Date(day + 'T00:00:00Z');
  const end = new Date(start.getTime() + 86400000);
  const open = { ...tasks, status: { notIn: ['Completed', 'Cancelled'] } };
  const [groups, customers, orders, overdue, today, dispatch] = await Promise.all([
    client.lead.groupBy({ by: ['stage'], where, _count: { _all: true }, _sum: { estValue: true } }),
    client.customer.count({ where }),
    client.transaction.aggregate({ where, _count: true, _sum: { orderValue: true, amountPaid: true } }),
    client.followUp.count({ where: { ...open, nextDate: { lt: start } } }),
    client.followUp.count({ where: { ...open, nextDate: { gte: start, lt: end } } }),
    ledger ? client.wholesalerDispatch.aggregate({
      where: ledger,
      _count: true, _sum: { totalAmount: true },
    }) : null,
  ]);
  const revenue = Number(orders._sum.orderValue ?? 0);
  const paid = Number(orders._sum.amountPaid ?? 0);
  const byStage = new Map(groups.map(row => [row.stage, row]));
  let leads = 0, activeLeads = 0;
  for (const row of groups) {
    leads += row._count._all;
    if (row.stage !== 'Won / Converted' && row.stage !== 'Lost') activeLeads += row._count._all;
  }
  return {
    summary: {
      leads, activeLeads, customers, overdue, today, orders: orders._count,
      revenue, paid, pending: revenue - paid,
      dispatchCount: dispatch?._count ?? null, dispatched: dispatch ? Number(dispatch._sum.totalAmount ?? 0) : null,
    },
    stageCounts: stages.map(stage => {
      const row = byStage.get(stage);
      return { stage, count: row?._count._all ?? 0, value: Number(row?._sum.estValue ?? 0) };
    }),
  };
}

export async function recentOrders(user: Viewer, search: string, signal: AbortSignal,
  client: Prisma.TransactionClient = db, where = ownerScope(user)) {
  if (!search) return client.transaction.findMany({
    where, select: orderColumns, orderBy: newest, take: recentLimit,
  });

  // Preserve legacy JSON substring matching, including remarks, dates and decimal strings.
  // Scan only on explicit search, with bounded memory and a private, server-side cursor.
  const needle = search.toLowerCase();
  const matches = [];
  let after: string | undefined;
  for (;;) {
    signal.throwIfAborted();
    const rows = await client.transaction.findMany({
      where, orderBy: newest, take: searchBatch,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    });
    for (const row of rows) {
      if (!JSON.stringify(row).toLowerCase().includes(needle)) continue;
      const { transactionId, date, customerName, product, orderValue, paymentStatus } = row;
      matches.push({ transactionId, date, customerName, product, orderValue, paymentStatus });
      if (matches.length === recentLimit) return matches;
    }
    if (rows.length < searchBatch) return matches;
    after = rows[rows.length - 1].id;
  }
}

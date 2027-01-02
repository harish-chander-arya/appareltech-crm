import { customerOrder, profileFields, salesPage, type SalesRead } from './customers';

export const vip: SalesRead = async (tx, q) => {
  const where = { ...q.where, totalOrders: { gt: 1 } };
  const repeat = await tx.customer.count({ where });
  const high = await tx.customer.count({ where: { ...q.where, ltv: { gte: 50000 } } });
  const base = await tx.customer.count({ where: q.where });
  const page = await salesPage(q, async () => repeat, args => tx.customer.findMany({
    ...args, where, orderBy: customerOrder, ...(!q.search && { select: { ...profileFields, status: true } }),
  }));
  return { ...page, metrics: { repeat, high, base },
    rows: page.rows.map(({ customerId, name, salesperson, totalOrders, ltv, lastPurchase, status }) =>
      ({ customerId, name, salesperson, totalOrders, ltv, lastPurchase, status })) };
};

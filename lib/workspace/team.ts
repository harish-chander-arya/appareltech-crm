import { salesPage, type SalesRead } from './customers';
import { newest } from './pagination';

export const team: SalesRead = async (tx, q) => {
  const where = { active: true };
  const page = await salesPage(q, () => tx.salespersonSetting.count({ where }), args =>
    tx.salespersonSetting.findMany({ ...args, where, select: { id: true, name: true, target: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }] }));
  const names = page.rows.map(p => p.name);
  // Preserve legacy Number addition in order history order, including half-rupee rounding.
  // Only the current page's active names participate, across all dates.
  const byName = new Map<string, { orders: number; revenue: number }>();
  let cursor: string | undefined;
  const take = 500;
  while (names.length) {
    q.signal.throwIfAborted();
    const batch = await tx.transaction.findMany({
      where: { salesperson: { in: names } }, orderBy: newest, take,
      select: { id: true, salesperson: true, orderValue: true },
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    for (const sale of batch) {
      const group = byName.get(sale.salesperson) ?? { orders: 0, revenue: 0 };
      group.orders++;
      group.revenue += Number(sale.orderValue);
      byName.set(sale.salesperson, group);
    }
    if (batch.length < take) break;
    cursor = batch[batch.length - 1].id;
  }
  return { ...page, rows: page.rows.map(({ name, target }) => {
    const group = byName.get(name);
    return { name, target, orders: group?.orders ?? 0, revenue: group?.revenue ?? 0 };
  }) };
};

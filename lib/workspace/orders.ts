import { salesPage, type SalesRead } from './customers';
import { newest } from './pagination';

export const orders: SalesRead = async (tx, q) => {
  if (q.detail) return { detail: await tx.transaction.findFirst({
    where: { ...q.where, transactionId: q.detail },
    select: { customerName: true, mobile: true, customerId: true, salesperson: true, date: true,
      category: true, product: true, qty: true, orderValue: true, amountPaid: true,
      paymentStatus: true, orderStatus: true, remarks: true },
  }) };
  const page = await salesPage(q, () => tx.transaction.count({ where: q.where }), args =>
    tx.transaction.findMany({ ...args, where: q.where, orderBy: newest,
      ...(!q.search && { select: { id: true, transactionId: true, date: true, customerName: true,
        orderValue: true, paymentStatus: true } }) }));
  return { ...page, rows: page.rows.map(({ transactionId, date, customerName, orderValue, paymentStatus }) =>
    ({ transactionId, date, customerName, orderValue, paymentStatus })) };
};

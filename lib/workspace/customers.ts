import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { db } from '../db';
import { InvalidRead, ownerScope, privateRead } from './access';
import type { SalesList } from './contracts';

type Row = { id: string };
type PageArgs = { take: number; cursor?: { id: string }; skip?: number };
export type SalesQuery = {
  where: ReturnType<typeof ownerScope>; search: string; detail: string | null;
  after?: string; encode: (id: string) => string; signal: AbortSignal;
};
export type SalesRead = (tx: Prisma.TransactionClient, query: SalesQuery) => Promise<object>;

export function salesQuery(req: Request, section: SalesList, user: Parameters<typeof ownerScope>[0]): SalesQuery {
    if (section === 'team' && user.role === 'Salesperson') throw new Error('FORBIDDEN');
    const params = new URL(req.url).searchParams;
    const detail = params.get('detail');
    const token = params.get('after');
    let search: string;
    try { search = decodeURIComponent(req.headers.get('X-Record-Search') || '').toLowerCase(); }
    catch { throw new InvalidRead(); }
    if (params.size > 1 || (params.size && detail === null && token === null) ||
        search.length > 1000 || (section === 'team' && search) ||
        (detail !== null && (section !== 'orders' || !detail || detail.length > 256 || search))) throw new InvalidRead();

    // Bind continuation to the same user, section and search. Every query reapplies server scope.
    const context: unknown[] = [user, section, search];
    if (req.headers.has('X-Customer') || req.headers.has('X-Sales-Filter'))
      context.push(req.headers.get('X-Customer'), req.headers.get('X-Sales-Filter'));
    const encode = (id: string) => Buffer.from(id).toString('base64url') + '.' +
      createHash('sha256').update(JSON.stringify([...context, id])).digest('base64url');
    let after: string | undefined;
    if (token !== null) {
      if (token.length > 512) throw new InvalidRead();
      after = Buffer.from(token.split('.')[0], 'base64url').toString();
      if (!after || encode(after) !== token) throw new InvalidRead();
    }
    const where = ownerScope(user);
    return { where, search, after, encode, detail, signal: req.signal };
}

export function salesRead(req: Request, section: SalesList, read: SalesRead) {
  return privateRead(async user => {
    const query = salesQuery(req, section, user);
    const { where, detail } = query;
    return db.$transaction(async tx => {
      const data = await read(tx, query);
      if (detail || section === 'orders') return data;
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
      const end = new Date(Date.parse(day + 'T00:00:00Z') + 86400000);
      const due = await tx.followUp.count({ where: { ...where, status: { notIn: ['Completed', 'Cancelled'] },
        nextDate: { lt: end } } });
      return { ...data, due };
    }, { isolationLevel: 'RepeatableRead' });
  }, section === 'orders' ? 'customers' : section);
}

export async function salesPage<T extends Row>(q: SalesQuery, count: () => Promise<number>,
  fetchRows: (page: PageArgs) => Promise<T[]>) {
  // Exact hidden-field searches need the full serialized row and a count across all batches.
  let total = q.search ? 0 : await count();
  let cursor = q.search ? undefined : q.after;
  let collecting = !q.search || !q.after;
  const rows: T[] = [];
  for (;;) {
    q.signal.throwIfAborted();
    const take = q.search ? 200 : 51;
    const batch = await fetchRows({ take, ...(cursor && { cursor: { id: cursor }, skip: 1 }) });
    for (const row of batch) {
      const matches = !q.search || JSON.stringify(row).toLowerCase().includes(q.search);
      if (q.search && matches) total++;
      if (matches && collecting && rows.length < 51) rows.push(row);
      if (row.id === q.after) collecting = true;
    }
    if (!q.search || batch.length < take) break;
    cursor = batch[batch.length - 1].id;
  }
  return { total, next: rows.length > 50 ? q.encode(rows[49].id) : null, rows: rows.slice(0, 50) };
}

export const profileFields = { id: true, customerId: true, name: true, salesperson: true,
  totalOrders: true, ltv: true, lastPurchase: true } as const;
export const customerOrder: Prisma.CustomerOrderByWithRelationInput[] = [{ name: 'asc' }, { id: 'asc' }];

export const customers: SalesRead = async (tx, q) => {
  const where = q.where;
  const page = await salesPage(q, () => tx.customer.count({ where }), args => tx.customer.findMany({
    ...args, where, orderBy: customerOrder, ...(!q.search && { select: { ...profileFields, mobile: true, type: true } }),
  }));
  return { ...page, rows: page.rows.map(({ customerId, name, mobile, salesperson, type, totalOrders, ltv, lastPurchase }) =>
    ({ customerId, name, mobile, salesperson, type, totalOrders, ltv, lastPurchase })) };
};

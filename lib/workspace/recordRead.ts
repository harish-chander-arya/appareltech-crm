import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../db';
import { privateRead, ownerScope, InvalidRead } from './access';
import { stages, type Viewer } from './contracts';
import type { RecordTab } from './recordPages';

const key = z.object({ id: z.string().min(1), date: z.string().datetime().nullable(), scope: z.string(),
  seen: z.number().int().positive().max(2147483647) });
export function recordQuery(req: Request, tab: RecordTab, user: Viewer) {
  const params = new URL(req.url).searchParams;
  const detail = params.get('detail');
  const stage = params.get('stage');
  const token = params.get('after');
  let search: string;
  try { search = decodeURIComponent(req.headers.get('X-Record-Search') || '').toLowerCase(); }
  catch { throw new InvalidRead(); }
  if ([...params.keys()].some(k => !['detail', 'stage', 'after'].includes(k) || params.getAll(k).length !== 1)
    || (detail !== null && (!detail || params.size !== 1 || search))
    || (stage !== null && (tab !== 'pipeline' || !stages.some(s => s === stage)))
    || (tab === 'pipeline' && token !== null && !stage)) throw new InvalidRead();
  const filter = req.headers.get('X-Sales-Filter');
  const scopeFor = (column: string | null) =>
    createHash('sha256').update(JSON.stringify([tab, column, user, search, ...(filter ? [filter] : [])])).digest('hex');
  let after: z.infer<typeof key> | undefined;
  if (token !== null) {
    try {
      after = key.parse(JSON.parse(Buffer.from(token, 'base64url').toString()));
      if (after.scope !== scopeFor(stage) || after.seen % (tab === 'pipeline' ? 10 : 50) ||
        (tab === 'pipeline' && !after.date)) throw new InvalidRead();
    } catch { throw new InvalidRead(); }
  }
  return { detail, stage, after, search, where: ownerScope(user), signal: req.signal,
    cursor: (id: string, date: Date | null, size: number, column = stage) =>
      Buffer.from(JSON.stringify({ id, date, scope: scopeFor(column), seen: (after?.seen ?? 0) + size })).toString('base64url') };
}
export type Query = ReturnType<typeof recordQuery>;

export function records(req: Request, tab: RecordTab, read: (tx: Prisma.TransactionClient, query: Query) => Promise<object>) {
  return privateRead(async user => {
    const query = recordQuery(req, tab, user);
    return db.$transaction(async tx => {
      const data = await read(tx, query);
      if (query.detail) return data;
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
      const start = new Date(day + 'T00:00:00Z');
      const open = { ...query.where, status: { notIn: ['Cancelled', 'Completed'] } };
      const overdue = await tx.followUp.count({ where: { ...open, nextDate: { lt: start } } });
      const today = await tx.followUp.count({ where: { ...open, nextDate: { gte: start, lt: new Date(+start + 86400000) } } });
      return { tab, overdue, today, ...data };
    }, { isolationLevel: 'RepeatableRead' });
  }, tab);
}

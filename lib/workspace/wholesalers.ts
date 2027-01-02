import { createHash } from 'node:crypto';
import { legacyJson, validSearch } from './ledgerSearch';
import type { Prisma, WholesalerDispatch, WholesalerPayment, WholesalerPaymentAllocation } from '@prisma/client';
import { db } from '../db';
import { correctionJournalAvailable } from '../ledger/journal';
import { requireUser } from '../security';
import { ownershipReview } from '../ownership/policy';
import { serviceableAccounts } from '../salesperson/ledgerAccess';
import { cardAmounts, cardSummaries } from './ledgerCards';
import { roles, viewer, type Viewer } from './contracts';
import { InvalidRead, LedgerSchemaUnavailable, ownerScope, privateRead, UnavailableRead } from './access';
import { amounts, empty, InvalidAmount, money, paise, positive, reconcile, zero,
  dispatchOrder, paymentOrder, ledgerLimit as limit } from './ledgerSummary';

type Tx = Prisma.TransactionClient;
type Scope = ReturnType<typeof ownerScope>;
const size = 50;
const batch = 100;
const accountFields = { id: true, wholesalerId: true, name: true, salesperson: true,
  mobile: true, address: true, active: true };
type Page = { offset: number };

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('base64url');
class ProjectionLimit extends Error {}
class PageChanged extends Error {}

// Continuations are scoped change detectors, never grants. Recheck the ordered
// projection in the same repeatable read before releasing any offset page.
function continuation(token: string | null, context: unknown[]) {
  const sign = (n: number, expiry: number, version: string) => digest([...context, n, expiry, version]);
  const parts = token?.split('.') ?? [];
  const offset = token === null ? 0 : Number(parts[0]);
  const expiry = token === null ? Date.now() + 900000 : Number(parts[1]);
  if (token !== null) {
    if (token.length > 160 || parts.length !== 4 || !Number.isInteger(offset) || offset <= 0 ||
      offset % size || offset > 2147483500 || !Number.isSafeInteger(expiry) ||
      token !== [offset, expiry, parts[2], sign(offset, expiry, parts[2])].join('.')) throw new InvalidRead();
    if (expiry <= Date.now()) throw new PageChanged();
  }
  return {
    offset,
    finish(version: string, total?: number | null) {
      if (token !== null && (parts[2] !== version || total == null || offset >= total)) throw new PageChanged();
      const n = offset + size;
      return total != null && n < total ? [n, expiry, version, sign(n, expiry, version)].join('.') : null;
    },
  };
}

// Revalidate the exact scope before allowing stale data after a failed
// business read. Failure to establish this proof must evict protected state.
async function scopeProof(tx: Tx, scope: Scope, account: string | undefined, viewer: unknown) {
  const hash = createHash('sha256').update(JSON.stringify(viewer));
  for (let skip = 0; ; skip += batch) {
    const rows = await tx.wholesaler.findMany({
      where: { ...scope, ...(account ? { wholesalerId: account } : {}) },
      orderBy: [{ name: 'asc' }, { id: 'asc' }], skip, take: batch, select: { id: true },
    });
    if (account && !rows.length) throw new UnavailableRead();
    if (rows.length) hash.update(JSON.stringify(rows.map(p => p.id)));
    if (rows.length < batch) return hash.digest('base64url');
  }
}

type AuthorizedLedger = (user: Viewer, filter?: (tx: Tx) => Promise<Prisma.WholesalerWhereInput>) => Promise<object>;

export async function ledgerRead(request: Request, account?: string,
  personal?: (read: AuthorizedLedger) => Promise<Response>) {
  let proof: string | undefined;
  let problem: 'LIMIT' | 'CHANGED' | undefined;
  const read: AuthorizedLedger = async (user, filter) => {
    if (personal && !filter) throw new Error('FORBIDDEN');
    if (!(await correctionJournalAvailable())) throw new LedgerSchemaUnavailable();
    const params = new URL(request.url).searchParams;
    const section = params.get('section') ?? (account === undefined ? 'list' : 'overview');
    const dispatch = params.get('dispatch');
    const payment = params.get('payment');
    const trace = section === 'allocations';
    const header = request.headers.get('X-Record-Search') ?? '';
    const validId = (s: string) => !!s.trim() && s.length <= 256;
    if (account === undefined ? params.has('section') :
        !validId(account) || !['overview', 'dispatches', 'payments', 'allocations', ...(personal ? ['links'] : [])].includes(section) || header)
      throw new InvalidRead();
    const keys = ['after', 'section', ...(trace ? ['dispatch', 'payment'] : [])];
    if ([...params.keys()].some(k => !keys.includes(k) || params.getAll(k).length !== 1) ||
        (trace && ((dispatch === null) === (payment === null) || !validId(dispatch ?? payment ?? ''))) ||
        (section === 'overview' && params.has('after')) || header.length > 4096) throw new InvalidRead();
    let search: string;
    try { search = decodeURIComponent(header); } catch { throw new InvalidRead(); }
    if (!validSearch(search)) throw new InvalidRead();
    search = search.toLowerCase();
    const scope = ownerScope(user);
    try {
      const page = continuation(params.get('after'), [user, account, section, dispatch, payment, search]);
      return await db.$transaction(async tx => {
        const readAt = new Date().toISOString();
        const permissions = createHash('sha256').update(JSON.stringify(user));
        const version = createHash('sha256');
        const authorized = filter ? { ...scope, AND: [await filter(tx)] } : scope;
        const snapshot = await portfolio(tx, authorized, account, search, account ? { offset: 0 } : page,
          request.signal, permissions, version, section !== 'overview' && section !== 'list', !!personal);
        const revision = version.digest('base64url');
        const common = { readAt, section, revision, accessKey: permissions.digest('base64url'),
          accountId: account ?? null, dispatch, payment, after: params.get('after') };
        if (snapshot.parentId !== undefined) {
          if (section === 'overview') return { ...common, account: snapshot.account };
          if (!snapshot.inputs) throw new UnavailableRead();
          const data = trace || section==='links' ? breakdown(snapshot.inputs, dispatch, payment, page, !!personal)
            : history(snapshot.inputs, section === 'dispatches', page, !!personal);
          return { ...common, ...data, next: page.finish(revision, data.total) };
        }
        return { ...common, ...snapshot, next: page.finish(revision, snapshot.total) };
      }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
    } catch (error) {
      if (error instanceof ProjectionLimit) problem = 'LIMIT';
      else if (error instanceof PageChanged) problem = 'CHANGED';
      else if (!personal && !(error instanceof InvalidRead || error instanceof UnavailableRead) && !request.signal.aborted) {
        const current = viewer.parse(await requireUser([...roles], 'ledger'));
        if (digest(current) !== digest(user)) throw new UnavailableRead();
        proof = await db.$transaction(tx => scopeProof(tx, scope, account, user), { isolationLevel: 'RepeatableRead' });
      }
      throw error;
    }
  };
  const response = await (personal ? personal(read) : privateRead(read, 'wholesalers'));
  if (problem) return Response.json({ code: problem === 'LIMIT' ? 'INCOMPLETE_PROJECTION' : 'PAGE_CHANGED' },
    { status: problem === 'LIMIT' ? 422 : 409, headers: response.headers });
  if (proof && response.status === 500) response.headers.set('X-Ledger-Access', proof);
  return response;
}

function grouped<T>(rows: T[], owner: (row: T) => string | undefined) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = owner(row);
    if (id === undefined) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  return (id: string) => groups.get(id) ?? [];
}

// Bound each query and fail the whole read if a projection exceeds the
// safety budget. Never return a partial total or filter a single page.
async function portfolio(tx: Tx, scope: Scope, account: string | undefined, search: string, page: Page, signal: AbortSignal,
  permissions: ReturnType<typeof createHash>, version: ReturnType<typeof createHash>, revisionOnly: boolean, managed: boolean) {
  let parentId: string | undefined;
  const rows = [];
  const totals = empty();
  const warnings = new Set<string>();
  let count = 0, total = 0, dispatchCount = 0, paymentCount = 0, incomplete = false;
  while (true) {
    signal.throwIfAborted();
    const parents = await tx.wholesaler.findMany({
      where: { ...scope, ...(account ? { wholesalerId: account } : {}) },
      select: { ...accountFields, notes: managed || !!search || !!account, createdAt: managed || !!search || !!account, updatedAt: managed || !!search || !!account },
      orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: count, take: batch,
    });
    if (!parents.length) break;
    count += parents.length;
    parentId = parents[0].id;
    permissions.update(JSON.stringify(parents.map(p => p.id)));
    version.update(JSON.stringify(parents));
    const allowed = managed ? await serviceableAccounts(tx, parents) : undefined;
    if (managed) version.update(JSON.stringify([...allowed!]));
    if (managed && !account) {
      const summaries = await cardSummaries(tx,parents.map(p=>p.id),search);
      for (const {id,...card} of parents) {
        const data=summaries.get(id)!;
        version.update(JSON.stringify(data));
        dispatchCount+=data.dispatches;
        paymentCount+=data.payments;
        const summary=cardAmounts(data,totals);
        const issues=summary ? [] : ['RECONCILIATION_REQUIRED'];
        if (!summary) {incomplete=true;warnings.add(issues[0]);}
        if (search && !data.matched && !JSON.stringify({...card,summary}).toLowerCase().includes(search)) continue;
        if (total++>=page.offset && rows.length<size) rows.push({
          ...card, ownershipStatus:ownershipReview(card.salesperson), serviceable:allowed!.has(id),
          dispatchCount:data.dispatches,paymentCount:data.payments,summary,issues,
        });
      }
      if (parents.length<batch) break;
      continue;
    }
    const where = { wholesalerId: { in: parents.map(p => p.id) }, voidedAt: null };
    const ds = await tx.wholesalerDispatch.findMany({ where, take: limit + 1, orderBy: [...dispatchOrder],
      select: { id: true, wholesalerId: true, totalAmount: true, voidedAt: true, dispatchId: !!search || !!account, dispatchDate: true,
        createdAt: !!search || !!account, description: !!search || !!account, invoiceNumber: !!search || !!account, notes: !!search || !!account } });
    if (ds.length > limit) throw new ProjectionLimit();
    const ps = await tx.wholesalerPayment.findMany({ where, take: limit + 1, orderBy: [...paymentOrder],
      select: { id: true, wholesalerId: true, amount: true, voidedAt: true, paymentId: !!search || !!account, paymentDate: true,
        createdAt: !!search || !!account, paymentMode: !!search || !!account, reference: !!search || !!account, notes: !!search || !!account } });
    if (ps.length > limit) throw new ProjectionLimit();
    const links = await tx.wholesalerPaymentAllocation.findMany({
      where: { OR: [{ dispatch: where }, { payment: where }] }, take: limit + 1,
      orderBy: { id: 'asc' }, select: { id: true, dispatchId: true, paymentId: true, amount: true, createdAt:managed },
    });
    if (links.length > limit) throw new ProjectionLimit();
    // Hash deterministic posting order and link identities, including edits
    // that preserve all totals. No timestamps are used as a revision clock.
    for (const group of [ds, ps, links]) {
      version.update('[');
      // Bounded chunks amortize calls into the hash implementation. Encode
      // selected fields in fixed positions, dates as exact JS milliseconds.
      const chunk: unknown[][] = [];
      let used = 0;
      for (const row of group) {
        const tuple = chunk[used] ??= [];
        tuple[0] = row.id;
        if ('wholesalerId' in row) {
          const dispatch = 'dispatchDate' in row;
          tuple[1] = row.wholesalerId;
          tuple[2] = dispatch ? row.totalAmount : row.amount;
          tuple[3] = dispatch ? row.dispatchId : row.paymentId;
          tuple[4] = (dispatch ? row.dispatchDate : row.paymentDate).getTime();
          tuple[5] = row.createdAt?.getTime();
          tuple[6] = dispatch ? row.description : row.paymentMode;
          tuple[7] = dispatch ? row.invoiceNumber : row.reference;
          tuple[8] = row.notes;
        } else {
          tuple[1] = row.dispatchId;
          tuple[2] = row.paymentId;
          tuple[3] = row.amount;
          if (managed) tuple[4] = row.createdAt?.getTime();
        }
        if (++used === 128) {
          version.update(JSON.stringify(chunk));
          used = 0;
        }
      }
      if (used) version.update(JSON.stringify(chunk.slice(0, used)));
      version.update(']');
    }
    if (revisionOnly) return { parentId, account: undefined, inputs: { ds, ps, links } };
    dispatchCount += ds.length;
    paymentCount += ps.length;
    const dispatches = grouped(ds, d => d.wholesalerId);
    const payments = grouped(ps, p => p.wholesalerId);
    const dById = new Map(ds.map(d => [d.id, d]));
    const pById = new Map(ps.map(p => [p.id, p]));
    const blocked = new Set<string>();
    const allocations = grouped(links, l => {
      const d = dById.get(l.dispatchId), p = pById.get(l.paymentId);
      if (d && p && d.wholesalerId === p.wholesalerId) return d.wholesalerId;
      if (d) blocked.add(d.wholesalerId);
      if (p) blocked.add(p.wholesalerId);
    });
    for (const { id, notes, createdAt, updatedAt, ...card } of parents) {
      const d = dispatches(id), p = payments(id), a = allocations(id);
      const issues: string[] = [];
      let summary = null;
      let matches = !search;
      if (blocked.has(id)) issues.push('INVALID_ENDPOINT');
      else try {
        const result = reconcile(d.map(r => ({ id: r.id, face: paise(r.totalAmount) })),
          p.map(r => ({ id: r.id, face: paise(r.amount) })),
          a.map(r => ({ ...r, amount: paise(r.amount) })));
        issues.push(...result.issues);
        if (d.some(r => !Number.isFinite(r.dispatchDate.getTime())) ||
            p.some(r => !Number.isFinite(r.paymentDate.getTime()))) issues.push('INVALID_DATE');
        summary = amounts(result.totals);
        for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += result.totals[k];
        if (search) {
          const byD = grouped(a, l => l.dispatchId), byP = grouped(a, l => l.paymentId);
          const applied = (key: string) => result.applied.get(key) ?? zero;
          const dispatchRows = d.slice().reverse().map(r => {
            const paid = applied('d' + r.id);
            const { id, dispatchId, wholesalerId, dispatchDate, invoiceNumber, description, totalAmount, notes, createdAt } = r;
            return { id, dispatchId, wholesalerId, dispatchDate, invoiceNumber, description, totalAmount, notes, createdAt,
              allocations: byD(r.id).map(l => ({ amount: l.amount })),
              allocatedAmount: money(paid), outstanding: money(positive(paise(r.totalAmount) - paid)) };
          });
          const paymentRows = p.slice().reverse().map(r => {
            const paid = applied('p' + r.id);
            const { id, paymentId, wholesalerId, paymentDate, amount, paymentMode, reference, notes, createdAt } = r;
            return { id, paymentId, wholesalerId, paymentDate, amount, paymentMode, reference, notes, createdAt,
              allocations: byP(r.id).map(l => {
              const { dispatchId, invoiceNumber } = dById.get(l.dispatchId)!;
              return { amount: l.amount, dispatch: { dispatchId, invoiceNumber } };
            }), allocatedAmount: money(paid), advanceAmount: money(positive(paise(r.amount) - paid)) };
          });
          // New diagnostic fields must not turn into legacy search hits.
          const { totalDispatched, totalReceived, outstanding, advance } = summary;
          const { wholesalerId, name, mobile, address, salesperson, active } = card;
          matches = legacyJson({ id, wholesalerId, name, mobile, address, salesperson, notes, active, createdAt, updatedAt,
            dispatches: dispatchRows, payments: paymentRows,
            summary: { totalDispatched, totalReceived, outstanding, advance } }).toLowerCase().includes(search);
        }
      } catch (error) {
        if (!(error instanceof InvalidAmount)) throw error;
        issues.push('INVALID_PRECISION');
      }
      if (!summary) {
        incomplete = true;
        matches = !search || JSON.stringify({ id, ...card, notes, createdAt, updatedAt,
          dispatches: d, payments: p }).toLowerCase().includes(search);
      }
      issues.forEach(code => warnings.add(code));
      if (!matches) continue;
      if (total++ >= page.offset && rows.length < size) rows.push({
        ...card, ownershipStatus: ownershipReview(card.salesperson),
        ...(managed && {createdAt,updatedAt,serviceable:allowed!.has(id)}),
        ...(account ? { notes } : {}), dispatchCount: d.length, paymentCount: p.length, summary, issues,
      });
    }
    if (parents.length < batch) break;
  }
  if (account) {
    if (!rows.length || !parentId) throw new UnavailableRead();
    return { parentId, account: rows[0] };
  }
  return { count, dispatchCount, paymentCount, summary: incomplete ? null : amounts(totals),
    issues: [...warnings], rows, total };
}

// These arrays are the same bounded, authorized rows used for the revision.
// Never expose the raw projection, which includes internal keys and notes.
type Snapshot = {
  ds: WholesalerDispatch[];
  ps: WholesalerPayment[];
  links: WholesalerPaymentAllocation[];
};

function history({ ds, ps, links }: Snapshot, dispatch: boolean, page: Page, managed: boolean) {
  const faces = dispatch ? ds : ps;
  const total = faces.length;
  // Ascending business date, creation time and ID are all reversed together.
  const end = Math.max(0, total - page.offset);
  const records = faces.slice(Math.max(0, end - size), end).reverse();
  const ids = new Set(records.map(r => r.id));
  const safe = links.filter(l => ids.has(dispatch ? l.dispatchId : l.paymentId));
  const unresolved = new Set(safe.map(l => dispatch ? l.paymentId : l.dispatchId));
  for (const row of dispatch ? ps : ds) {
    if (!unresolved.size) break;
    unresolved.delete(row.id);
  }
  const issues = unresolved.size ? ['INVALID_ENDPOINT'] : [];
  const forRow = grouped(safe, l => dispatch ? l.dispatchId : l.paymentId);
  const rows = records.map(record => {
    const { id } = record;
    const fields = { ...(managed && {notes:record.notes,createdAt:record.createdAt}), ...('totalAmount' in record
      ? { dispatchId: record.dispatchId, dispatchDate: record.dispatchDate, invoiceNumber: record.invoiceNumber,
          description: record.description, totalAmount: record.totalAmount }
      : { paymentId: record.paymentId, paymentDate: record.paymentDate, paymentMode: record.paymentMode,
          reference: record.reference, amount: record.amount }) };
    const errors = new Set(issues);
    const face = 'totalAmount' in record ? record.totalAmount : record.amount;
    const pairs = new Set<string>();
    try {
      const value = paise(face);
      if (value <= zero) errors.add('NONPOSITIVE_FACE');
      const allocated = forRow(id).reduce((sum, link) => {
        const key = dispatch ? link.paymentId : link.dispatchId;
        if (pairs.has(key)) errors.add('DUPLICATE_PAIR');
        pairs.add(key);
        const amount = paise(link.amount);
        if (amount <= zero) errors.add('NONPOSITIVE_LINK');
        return sum + amount;
      }, zero);
      if (!issues.length) {
        if (allocated > value) errors.add('OVERDRAWN');
        return { ...fields, [dispatch ? 'totalAmount' : 'amount']: money(value),
          allocatedAmount: money(allocated), rawResidual: money(value - allocated),
          [dispatch ? 'outstanding' : 'advanceAmount']: money(positive(value - allocated)), issues: [...errors] };
      }
    } catch (error) {
      if (!(error instanceof InvalidAmount)) throw error;
      errors.add('INVALID_PRECISION');
    }
    return { ...fields, allocatedAmount: null, rawResidual: null,
      [dispatch ? 'outstanding' : 'advanceAmount']: null, issues: [...errors] };
  });
  return { rows, issues, total };
}

function breakdown({ ds, ps, links }: Snapshot, dispatchId: string | null, paymentId: string | null, page: Page, managed: boolean) {
  const dispatch = dispatchId !== null ? ds.find(d => d.dispatchId === dispatchId) : undefined;
  const payment = paymentId !== null ? ps.find(p => p.paymentId === paymentId) : undefined;
  const all = dispatchId===null && paymentId===null;
  if (!all && !dispatch && !payment) throw new UnavailableRead();

  // Preserve database ordering, including its ID collation. Links arrive in
  // ascending ID order, so ties within a counterpart keep that order.
  const matches = links.filter(l => all || (dispatch ? l.dispatchId === dispatch.id : l.paymentId === payment!.id));
  const counterpart = (l: Snapshot['links'][number]) => dispatch ? l.paymentId : l.dispatchId;
  const dispatches = new Map(ds.map((d,i)=>[d.id,i]));
  const payments = new Map(ps.map((p,i)=>[p.id,i]));
  const rank = dispatch ? payments : dispatches;
  if (matches.some(l => !dispatches.has(l.dispatchId) || !payments.has(l.paymentId))) {
    return { rows: [], issues: ['INVALID_ENDPOINT'], total: null };
  }
  matches.sort((a, b) => all ? b.createdAt.getTime()-a.createdAt.getTime() : rank.get(counterpart(a))! - rank.get(counterpart(b))!);
  const total = matches.length;
  const records = matches.slice(page.offset, page.offset + size).map(l => {
    const d = ds[dispatches.get(l.dispatchId)!];
    const p = ps[payments.get(l.paymentId)!];
    return { amount: l.amount, dispatch: { dispatchId: d.dispatchId, invoiceNumber: d.invoiceNumber },
      ...(managed && {createdAt:l.createdAt}),payment: { paymentId: p.paymentId, ...(managed && {reference:p.reference}) } };
  });
  const rows = records.map(r => {
    try {
      const amount = paise(r.amount);
      return { ...r, amount: money(amount), issues: amount <= zero ? ['NONPOSITIVE_LINK'] : [] };
    } catch (error) {
      if (!(error instanceof InvalidAmount)) throw error;
      return { ...r, amount: null, issues: ['INVALID_PRECISION'] };
    }
  });
  return { rows, total, issues: [] };
}

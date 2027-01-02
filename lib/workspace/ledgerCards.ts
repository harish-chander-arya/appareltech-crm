import type { Prisma } from '@prisma/client';
import { amounts, empty, paise } from './ledgerSummary';

type Rollup = {
  id:string; shipped:string; received:string; allocated:string; dispatches:number; payments:number;
  invalid:boolean; matched:boolean;
};

// One result per authorized parent. A FIFO pair must equal the intersection of
// the two cumulative ranges. Check total coverage, duplicate pairs and BOTH
// directions of a foreign link before presenting any money on a card.
export async function cardSummaries(tx: Prisma.TransactionClient, ids: string[], search: string) {
  const rows = await tx.$queryRaw<Rollup[]>`
    WITH scope AS (SELECT unnest(${ids}::text[]) AS id),
    d AS (
      SELECT x.id, s.id AS account, x."totalAmount" AS face,
        sum(x."totalAmount") OVER (PARTITION BY s.id ORDER BY x."dispatchDate",x."createdAt",x.id) AS finish,
        CASE WHEN ${search}::text='' THEN false ELSE
          strpos(lower(concat_ws(' ',x."dispatchId",x."invoiceNumber",x.description,x.notes,
            x."dispatchDate"::date,x."totalAmount")), ${search})>0 END AS hit
      FROM scope s JOIN "WholesalerDispatch" x ON x."wholesalerId"=s.id AND x."voidedAt" IS NULL
    ), p AS (
      SELECT x.id, s.id AS account, x.amount AS face,
        sum(x.amount) OVER (PARTITION BY s.id ORDER BY x."paymentDate",x."createdAt",x.id) AS finish,
        CASE WHEN ${search}::text='' THEN false ELSE
          strpos(lower(concat_ws(' ',x."paymentId",x.reference,x."paymentMode",x.notes,
            x."paymentDate"::date,x.amount)), ${search})>0 END AS hit
      FROM scope s JOIN "WholesalerPayment" x ON x."wholesalerId"=s.id AND x."voidedAt" IS NULL
    ), invoices AS (
      SELECT account,sum(face) AS shipped,count(*)::int AS n,bool_or(hit) AS hit,bool_or(face<=0) AS bad FROM d GROUP BY account
    ), receipts AS (
      SELECT account,sum(face) AS received,count(*)::int AS n,bool_or(hit) AS hit,bool_or(face<=0) AS bad FROM p GROUP BY account
    ), links AS (
      SELECT d.account, sum(a.amount) AS allocated,
        count(*)<>count(DISTINCT (a."dispatchId",a."paymentId")) OR
        bool_or(p.id IS NULL OR a.amount<=0 OR
          a.amount<>least(d.finish,p.finish)-greatest(d.finish-d.face,p.finish-p.face)) AS bad
      FROM d JOIN "WholesalerPaymentAllocation" a ON a."dispatchId"=d.id
        LEFT JOIN p ON p.id=a."paymentId" AND p.account=d.account GROUP BY d.account
    ), foreign_links AS (
      SELECT DISTINCT p.account FROM p JOIN "WholesalerPaymentAllocation" a ON a."paymentId"=p.id
        LEFT JOIN d ON d.id=a."dispatchId" AND d.account=p.account WHERE d.id IS NULL
    )
    SELECT s.id, coalesce(i.shipped,0)::text AS shipped, coalesce(r.received,0)::text AS received,
      coalesce(l.allocated,0)::text AS allocated, coalesce(i.n,0) AS dispatches,coalesce(r.n,0) AS payments,
      coalesce(i.hit OR r.hit,false) AS matched,
      (coalesce(i.bad,false) OR coalesce(r.bad,false) OR coalesce(l.bad,false) OR f.account IS NOT NULL OR
       coalesce(l.allocated,0)<>least(coalesce(i.shipped,0),coalesce(r.received,0))) AS invalid
    FROM scope s LEFT JOIN invoices i ON i.account=s.id LEFT JOIN receipts r ON r.account=s.id
      LEFT JOIN links l ON l.account=s.id LEFT JOIN foreign_links f ON f.account=s.id`;
  const result = new Map(rows.map(r=>[r.id,r]));
  if (result.size!==ids.length || rows.length!==ids.length || ids.some(id=>!result.has(id)))
    throw new Error('Missing ledger summary');
  return result;
}

export function cardAmounts(row: Rollup, totals: ReturnType<typeof empty>) {
  const totalDispatched=paise(row.shipped), totalReceived=paise(row.received), totalAllocated=paise(row.allocated);
  const outstanding=totalDispatched-totalAllocated, advance=totalReceived-totalAllocated;
  if (row.invalid!==false || [outstanding,advance,totalAllocated].some(value=>value<BigInt(0))) return null;
  const values={totalDispatched,totalReceived,totalAllocated,outstanding,advance,
    rawOutstanding:outstanding,rawAdvance:advance,netBalance:outstanding-advance};
  for (const key of Object.keys(values) as (keyof typeof values)[]) totals[key]+=values[key];
  return amounts(values);
}

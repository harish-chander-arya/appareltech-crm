import { db } from '../db';
import { viewer } from '../workspace/contracts';
import { dashboardTotals, recentOrders } from '../workspace/dashboard';
import { InvalidRead, UnavailableRead } from '../workspace/access';
import { recordQuery } from '../workspace/recordRead';
import { pipeline } from '../workspace/pipeline';
import { followups } from '../workspace/followups';
import { customers, salesQuery } from '../workspace/customers';
import { vip } from '../workspace/vip';
import { orders } from '../workspace/orders';
import { OwnershipUnavailable, salesRequest, salesScope, type SalesScope, type Tx } from './access';

function search(req: Request, header: string) {
  const value = req.headers.get(header) || '';
  if (value.length > 4096) throw new InvalidRead();
  try {
    const text = decodeURIComponent(value);
    if (text.length <= 1000 && !text.includes('\0')) return text;
  } catch { /* malformed encoding */ }
  throw new InvalidRead();
}

async function readModule(tx: Tx, scope: SalesScope, tab: string, req: Request) {
  const { actor, where, tasks, setting } = scope;
  const user = viewer.parse(actor);
  const params = new URL(req.url).searchParams;
  const now = new Date();
  const start = new Date(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(now)+'T00:00:00Z');
  const end = new Date(+start + 86400000);
  const open = { ...tasks, status: { notIn: ['Cancelled','Completed'] } };
  const filter = req.headers.get('X-Sales-Filter') || '';
  if (filter && !(tab==='followups' && ['today','overdue','open','completed'].includes(filter)) &&
      !(tab==='customers' && ['repeat','high'].includes(filter))) throw new InvalidRead();
  if (tab === 'dashboard') {
    if (params.size && (params.size !== 1 || params.get('section') !== 'orders')) throw new InvalidRead();
    const recent = await recentOrders(user, search(req,'X-Order-Search'), req.signal, tx, where);
    if (params.has('section')) return { orders: recent };
    const totals = await dashboardTotals(user, now, tx, where, tasks, null);
    const sales = await tx.transaction.aggregate({where:{...where,salesperson:setting.name},
      _count:true, _sum:{orderValue:true}});
    return { ...totals, orders:recent, performance:{ target:Number(setting.target),
      orders:sales._count, revenue:Number(sales._sum.orderValue ?? 0) } };
  }

  const needle = search(req,'X-Record-Search');
  if (tab === 'choices') {
    if (params.size !== 1 || !['lead','customer'].includes(params.get('type') || '')) throw new InvalidRead();
    const filter = { contains:needle.replace(/[\\%_]/g, '\\$&'), mode:'insensitive' as const };
    if (params.get('type') === 'lead') {
      const rows = await tx.lead.findMany({where:{...where,followUp:null,OR:[{customerName:filter},{leadId:filter},{mobile:filter}]},
        orderBy:[{updatedAt:'desc'},{id:'asc'}],take:20,select:{leadId:true,customerName:true,mobile:true}});
      return { choices:rows.map(r=>({id:r.leadId,name:r.customerName,mobile:r.mobile})) };
    }
    const rows = await tx.customer.findMany({where:{...where,OR:[{name:filter},{customerId:filter},{mobile:filter}]},
      orderBy:[{name:'asc'},{id:'asc'}],take:20,select:{customerId:true,name:true,mobile:true}});
    return { choices:rows.map(r=>({id:r.customerId,name:r.name,mobile:r.mobile})) };
  }
  if (tab === 'pipeline' || tab === 'followups') {
    const query = recordQuery(req, tab, user);
    if (query.detail && query.detail.length > 256) throw new InvalidRead();
    const period = filter==='overdue' ? { ...open,nextDate:{lt:start} }
      : filter==='today' ? { ...open,nextDate:{gte:start,lt:end} }
      : filter==='open' ? open : filter==='completed' ? { ...tasks,status:'Completed' } : tasks;
    const data = tab === 'pipeline' ? await pipeline(tx,{ ...query,where }) : await followups(tx,{ ...query,where:period });
    if ('detail' in data) {
      if (!data.detail) throw new UnavailableRead();
      return data;
    }
    const overdue = await tx.followUp.count({where:{...open,nextDate:{lt:start}}});
    const today = await tx.followUp.count({where:{...open,nextDate:{gte:start,lt:end}}});
    return {tab, ...data, overdue, today};
  }
  if (tab === 'orders' || tab === 'customers' || tab === 'vip') {
    const query = salesQuery(req, tab, user);
    const customerId = search(req,'X-Customer');
    if (customerId && (tab !== 'orders' || query.detail || customerId.length > 256 ||
        !await tx.customer.findFirst({where:{...where,customerId},select:{id:true}}))) throw new UnavailableRead();
    const criteria = customerId ? { ...where,customerId } : filter==='repeat' ? {...where,totalOrders:{gt:1}}
      : filter==='high' ? {...where,ltv:{gte:50000}} : where;
    if (query.after) {
      const anchor = tab === 'orders'
        ? await tx.transaction.findFirst({where:{ ...where,...(customerId && {customerId}),id:query.after },select:{id:true}})
        : await tx.customer.findFirst({where:{ ...criteria,id:query.after },select:{id:true}});
      if (!anchor) throw new InvalidRead();
    }
    if (tab === 'orders' && query.detail) {
      const detail = await tx.transaction.findFirst({where:{...where,transactionId:query.detail},
        select:{customerName:true,mobile:true,salesperson:true,date:true,category:true,product:true,qty:true,
          orderValue:true,amountPaid:true,paymentStatus:true,orderStatus:true,remarks:true}});
      if (!detail) throw new UnavailableRead();
      // Treat customer linkage as server-owned. Edits never replace or disclose a foreign customer ID.
      return {detail:{...detail,customerId:null}};
    }
    const page = await ({ orders, customers, vip })[tab](tx,{ ...query,where:criteria });
    if (tab === 'orders') return page;
    return { ...page,due:await tx.followUp.count({where:{...open,nextDate:{lt:end}}}) };
  }
  throw new UnavailableRead();
}

export function salesGet(req: Request, path: string[]) {
  const [tab] = path;
  if (tab === 'wholesalers' && path.length <= 2) {
    return salesRequest(req, async () => { throw new OwnershipUnavailable(); });
  }
  return salesRequest(req, async actor => {
    if (path.length !== 1) throw new UnavailableRead();
    return db.$transaction(async tx => readModule(tx,await salesScope(tx,actor),tab,req),
      {isolationLevel:'RepeatableRead',timeout:15000});
  });
}

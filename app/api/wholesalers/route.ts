import { allocateFIFO } from '@/lib/ledger';
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireUser, canSeeSalesperson, audit } from '@/lib/security';

const accountInput = z.object({
  action: z.literal('createAccount'),
  name: z.string().trim().min(2).max(120),
  mobile: z.string().trim().max(30).optional().nullable(),
  address: z.string().trim().max(500).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  salesperson: z.string().trim().max(100).optional(),
});
const dispatchInput = z.object({
  action: z.literal('createDispatch'),
  wholesalerId: z.string().min(1),
  dispatchDate: z.string().min(1),
  invoiceNumber: z.string().trim().max(100).optional().nullable(),
  description: z.string().trim().min(1).max(1000),
  totalAmount: z.coerce.number().min(0.01).multipleOf(0.01).max(999999999999),
  notes: z.string().trim().max(2000).optional().nullable(),
});
const paymentInput = z.object({
  action: z.literal('receivePayment'),
  wholesalerId: z.string().min(1),
  paymentDate: z.string().min(1),
  amount: z.coerce.number().min(0.01).multipleOf(0.01).max(999999999999),
  paymentMode: z.string().trim().max(50).optional().nullable(),
  reference: z.string().trim().max(150).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

// Work in paise to avoid JavaScript floating-point rounding in ledger allocation.
const toPaise = (value: Prisma.Decimal | number | string) => Math.round(Number(value) * 100);
const fromPaise = (value: number) => new Prisma.Decimal((value / 100).toFixed(2));
const makeId = (prefix: string) => `${prefix}-${randomUUID().slice(0, 12).toUpperCase()}`;

const target = z.object({ wholesalerId: z.string().min(1), id: z.string().min(1) });
const correction = z.discriminatedUnion('action', [
  accountInput.merge(target).extend({ action: z.literal('editAccount') }),
  dispatchInput.merge(target).extend({ action: z.literal('editDispatch') }),
  paymentInput.merge(target).extend({ action: z.literal('editPayment') }),
  target.extend({ action: z.literal('deleteAccount') }),
  target.extend({ action: z.literal('deleteDispatch') }),
  target.extend({ action: z.literal('deletePayment') }),
]);

async function rebuildLedger(tx: Prisma.TransactionClient, wholesalerId: string) {
  const dispatches = await tx.wholesalerDispatch.findMany({
    select: { id: true, totalAmount: true },
    where: { wholesalerId }, orderBy: [{ dispatchDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  const payments = await tx.wholesalerPayment.findMany({
    select: { id: true, amount: true },
    where: { wholesalerId }, orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  const rows = allocateFIFO(
    dispatches.map(d => ({ id: d.id, paise: toPaise(d.totalAmount) })),
    payments.map(p => ({ id: p.id, paise: toPaise(p.amount) })),
  );
  if (rows.length) await tx.wholesalerPaymentAllocation.createMany({
    data: rows.map(({ dispatchId, paymentId, paise }) => ({ dispatchId, paymentId, amount: fromPaise(paise) })),
  });
}

export async function GET() {
  try {
    const user = await requireUser();
    const where = user.role === 'Salesperson'
      ? { salesperson: { equals: user.fullName, mode: 'insensitive' as const } }
      : {};
    const accounts = await db.wholesaler.findMany({
      where,
      select: {
        id: true,
        wholesalerId: true,
        name: true,
        mobile: true,
        address: true,
        salesperson: true,
        notes: true,
        active: true,
        createdAt: true,
        updatedAt: true,
        dispatches: {
          select: {
            id: true,
            dispatchId: true,
            wholesalerId: true,
            dispatchDate: true,
            invoiceNumber: true,
            description: true,
            totalAmount: true,
            notes: true,
            createdAt: true,
            allocations: { select: { amount: true } },
          },
          orderBy: [{ dispatchDate: 'desc' }, { createdAt: 'desc' }],
        },
        payments: {
          select: {
            id: true,
            paymentId: true,
            wholesalerId: true,
            paymentDate: true,
            amount: true,
            paymentMode: true,
            reference: true,
            notes: true,
            createdAt: true,
            allocations: {
              select: {
                amount: true,
                dispatch: {
                  select: { dispatchId: true, invoiceNumber: true },
                },
              },
            },
          },
          orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
        },
      },
      orderBy: { name: 'asc' },
    });

    const salespersons = await db.user.findMany({
      where: { role: 'Salesperson', status: 'Active' },
      select: { fullName: true },
      orderBy: { fullName: 'asc' },
    });
    const result = accounts.map((account) => {
      const dispatchedPaise = account.dispatches.reduce((sum, d) => sum + toPaise(d.totalAmount), 0);
      const receivedPaise = account.payments.reduce((sum, p) => sum + toPaise(p.amount), 0);
      const allocatedPaise = account.payments.reduce((sum, p) => sum + p.allocations.reduce((n, a) => n + toPaise(a.amount), 0), 0);
      const outstandingPaise = account.dispatches.reduce((sum, d) => {
        const allocated = d.allocations.reduce((n, a) => n + toPaise(a.amount), 0);
        return sum + Math.max(0, toPaise(d.totalAmount) - allocated);
      }, 0);
      const dispatchRows = account.dispatches.map((dispatch) => {
        const allocated = dispatch.allocations.reduce((sum, a) => sum + toPaise(a.amount), 0);
        return { ...dispatch, allocatedAmount: allocated / 100, outstanding: Math.max(0, toPaise(dispatch.totalAmount) - allocated) / 100 };
      });
      const paymentRows = account.payments.map((payment) => {
        const allocated = payment.allocations.reduce((sum, a) => sum + toPaise(a.amount), 0);
        return { ...payment, allocatedAmount: allocated / 100, advanceAmount: Math.max(0, toPaise(payment.amount) - allocated) / 100 };
      });
      return {
        ...account,
        dispatches: dispatchRows,
        payments: paymentRows,
        summary: {
          totalDispatched: dispatchedPaise / 100,
          totalReceived: receivedPaise / 100,
          outstanding: outstandingPaise / 100,
          advance: Math.max(0, receivedPaise - allocatedPaise) / 100,
        },
      };
    });
    return NextResponse.json({ success: true, wholesalers: result, salespersons });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return NextResponse.json({ success: false, message: message === 'UNAUTHORIZED' ? 'Session expired.' : 'Unable to load wholesaler ledger.' }, { status: message === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await req.json();

    if (body?.action === 'createAccount') {
      const input = accountInput.parse(body);
      let salesperson = user.fullName;
      if (user.role === 'Salesperson') {
        salesperson = user.fullName;
      } else {
        if (!input.salesperson) {
          return NextResponse.json({ message: 'Please select a salesperson.' }, { status: 400 });
        }
        const selected = await db.user.findFirst({
          where: { fullName: input.salesperson, role: 'Salesperson', status: 'Active' },
          select: { fullName: true },
        });
        if (!selected) {
          return NextResponse.json({ message: 'Selected salesperson is not active or does not exist.' }, { status: 400 });
        }
        salesperson = selected.fullName;
      }
      const account = await db.wholesaler.create({
        data: {
          wholesalerId: makeId('WH'), name: input.name, mobile: input.mobile || null,
          address: input.address || null, notes: input.notes || null, salesperson,
        },
      });
      await audit(user, 'WHOLESALER_CREATED', 'Success', account.wholesalerId);
      return NextResponse.json({ success: true, account });
    }

    const input = body?.action === 'createDispatch' ? dispatchInput.parse(body)
      : body?.action === 'receivePayment' ? paymentInput.parse(body) : correction.parse(body);
    return await db.$transaction(async tx => {
      const account = await tx.wholesaler.findUnique({ where: { wholesalerId: input.wholesalerId } });
      if (!account || !canSeeSalesperson(user, account.salesperson))
        return NextResponse.json({ message: 'Wholesaler not found or access denied.' }, { status: 403 });

      const where = { wholesalerId: account.id };
      let details = account.wholesalerId;
      let result = {};
      if (input.action === 'editAccount' || input.action === 'deleteAccount') {
        if (account.id !== input.id) return NextResponse.json({ message: 'Account mismatch.' }, { status: 400 });
        if (input.action === 'deleteAccount') {
          if (await tx.wholesalerDispatch.count({ where }) || await tx.wholesalerPayment.count({ where }))
            return NextResponse.json({ message: 'Only empty accounts can be deleted. Review the ledger first.' }, { status: 409 });
          await tx.wholesaler.delete({ where: { id: account.id } });
        } else {
          const salesperson = user.role === 'Salesperson' ? account.salesperson : input.salesperson;
          if (!salesperson || (salesperson !== account.salesperson && !await tx.user.findFirst({
            where: { fullName: salesperson, role: 'Salesperson', status: 'Active' },
          }))) return NextResponse.json({ message: 'Select an active salesperson.' }, { status: 400 });
          await tx.wholesaler.update({ where: { id: account.id }, data: {
            name: input.name, mobile: input.mobile || null, address: input.address || null,
            notes: input.notes || null, salesperson,
          } });
        }
      } else {
        // Restrictive foreign keys require clearing allocations before deleting an entry.
        await tx.wholesalerPaymentAllocation.deleteMany({ where: { payment: where } });
        if (input.action === 'deleteDispatch' || input.action === 'deletePayment') {
          const match = { ...where, id: input.id };
          if (input.action === 'deleteDispatch') {
            const old = await tx.wholesalerDispatch.delete({ where: match, select: { dispatchId: true, totalAmount: true } });
            details += ' ' + old.dispatchId + ' INR ' + old.totalAmount;
          } else {
            const old = await tx.wholesalerPayment.delete({ where: match, select: { paymentId: true, amount: true } });
            details += ' ' + old.paymentId + ' INR ' + old.amount;
          }
        } else if (input.action === 'createDispatch' || input.action === 'editDispatch') {
          const data = {
            dispatchDate: new Date(z.string().date().parse(input.dispatchDate)),
            invoiceNumber: input.invoiceNumber || null, description: input.description,
            totalAmount: fromPaise(toPaise(input.totalAmount)), notes: input.notes || null,
          };
          const dispatch = input.action === 'createDispatch'
            ? await tx.wholesalerDispatch.create({ data: { ...where, ...data, dispatchId: makeId('DSP') }, select: { dispatchId: true, totalAmount: true } })
            : await tx.wholesalerDispatch.update({ where: { ...where, id: input.id }, data, select: { dispatchId: true, totalAmount: true } });
          details += ' ' + dispatch.dispatchId + ' INR ' + dispatch.totalAmount;
          result = { dispatch };
        } else if (input.action === 'receivePayment' || input.action === 'editPayment') {
          const data = {
            paymentDate: new Date(z.string().date().parse(input.paymentDate)),
            amount: fromPaise(toPaise(input.amount)), paymentMode: input.paymentMode || null,
            reference: input.reference || null, notes: input.notes || null,
          };
          const payment = input.action === 'receivePayment'
            ? await tx.wholesalerPayment.create({ data: { ...where, ...data, paymentId: makeId('PAY') }, select: { paymentId: true, amount: true } })
            : await tx.wholesalerPayment.update({ where: { ...where, id: input.id }, data, select: { paymentId: true, amount: true } });
          details += ' ' + payment.paymentId + ' INR ' + payment.amount;
          result = { payment };
        }
        await rebuildLedger(tx, account.id);
      }
      await tx.activityLog.create({ data: {
        logId: makeId('LOG'), userId: user.userId, username: user.username, role: user.role,
        eventType: 'WHOLESALER_' + input.action.replace(/([A-Z])/g, '_$1').toUpperCase(),
        actionStatus: 'Success', details,
      } });
      return NextResponse.json({ success: true, ...result });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2025', 'P2034', 'P2003'].includes(error.code))
      return NextResponse.json({ message: 'The ledger changed or the entry is unavailable. Refresh and try again.' }, { status: 409 });
    console.error('Wholesaler ledger POST error:', error);
    const message = error instanceof Error ? error.message : 'Save failed';
    const status = message === 'UNAUTHORIZED' ? 401 : error instanceof z.ZodError ? 400 : 500;
    return NextResponse.json({ success: false, message: error instanceof z.ZodError ? error.issues[0]?.message : message === 'UNAUTHORIZED' ? 'Session expired.' : 'Unable to save ledger entry.' }, { status });
  }
}

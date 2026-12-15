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
  totalAmount: z.coerce.number().positive().max(999999999999),
  notes: z.string().trim().max(2000).optional().nullable(),
});
const paymentInput = z.object({
  action: z.literal('receivePayment'),
  wholesalerId: z.string().min(1),
  paymentDate: z.string().min(1),
  amount: z.coerce.number().positive().max(999999999999),
  paymentMode: z.string().trim().max(50).optional().nullable(),
  reference: z.string().trim().max(150).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

// Work in paise to avoid JavaScript floating-point rounding in ledger allocation.
const toPaise = (value: Prisma.Decimal | number | string) => Math.round(Number(value) * 100);
const fromPaise = (value: number) => new Prisma.Decimal((value / 100).toFixed(2));
const makeId = (prefix: string) => `${prefix}-${randomUUID().slice(0, 12).toUpperCase()}`;

async function allocatePaymentToDispatches(tx: Prisma.TransactionClient, paymentId: string, wholesalerId: string, amountPaise: number, paymentDate: Date) {
  let remaining = amountPaise;
  const dispatches = await tx.wholesalerDispatch.findMany({
    where: { wholesalerId, dispatchDate: { lte: paymentDate } },
    include: { allocations: true },
    orderBy: [{ dispatchDate: 'asc' }, { createdAt: 'asc' }],
  });
  for (const dispatch of dispatches) {
    if (remaining <= 0) break;
    const allocated = dispatch.allocations.reduce((sum, a) => sum + toPaise(a.amount), 0);
    const due = Math.max(0, toPaise(dispatch.totalAmount) - allocated);
    const applied = Math.min(due, remaining);
    if (applied > 0) {
      await tx.wholesalerPaymentAllocation.create({
        data: { paymentId, dispatchId: dispatch.id, amount: fromPaise(applied) },
      });
      remaining -= applied;
    }
  }
  return remaining; // Any remainder is account advance.
}

async function applyExistingAdvanceToDispatch(tx: Prisma.TransactionClient, dispatchId: string, wholesalerId: string, dispatchAmountPaise: number) {
  let due = dispatchAmountPaise;
  const payments = await tx.wholesalerPayment.findMany({
    where: { wholesalerId },
    include: { allocations: true },
    orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
  });
  for (const payment of payments) {
    if (due <= 0) break;
    const allocated = payment.allocations.reduce((sum, a) => sum + toPaise(a.amount), 0);
    const availableAdvance = Math.max(0, toPaise(payment.amount) - allocated);
    const applied = Math.min(availableAdvance, due);
    if (applied > 0) {
      await tx.wholesalerPaymentAllocation.create({
        data: { paymentId: payment.id, dispatchId, amount: fromPaise(applied) },
      });
      due -= applied;
    }
  }
}

export async function GET() {
  try {
    const user = await requireUser();
    const where = user.role === 'Salesperson'
      ? { salesperson: { equals: user.fullName, mode: 'insensitive' as const } }
      : {};
    const accounts = await db.wholesaler.findMany({
      where,
      include: {
        dispatches: {
          include: { allocations: true },
          orderBy: [{ dispatchDate: 'desc' }, { createdAt: 'desc' }],
        },
        payments: {
          include: {
            allocations: {
              include: {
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

    if (body?.action === 'createDispatch') {
      const input = dispatchInput.parse(body);
      const account = await db.wholesaler.findUnique({ where: { wholesalerId: input.wholesalerId } });
      if (!account || !canSeeSalesperson(user, account.salesperson)) return NextResponse.json({ message: 'Wholesaler not found or access denied.' }, { status: 403 });
      const date = new Date(input.dispatchDate);
      if (Number.isNaN(date.getTime())) return NextResponse.json({ message: 'Invalid dispatch date.' }, { status: 400 });
      const dispatch = await db.$transaction(async (tx) => {
        const created = await tx.wholesalerDispatch.create({
          data: {
            dispatchId: makeId('DSP'), wholesalerId: account.id, dispatchDate: date,
            invoiceNumber: input.invoiceNumber || null, description: input.description,
            totalAmount: new Prisma.Decimal(input.totalAmount.toFixed(2)), notes: input.notes || null,
          },
        });
        await applyExistingAdvanceToDispatch(tx, created.id, account.id, toPaise(created.totalAmount));
        return created;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      await audit(user, 'WHOLESALER_DISPATCH_CREATED', 'Success', `${account.wholesalerId}: ${dispatch.dispatchId}`);
      return NextResponse.json({ success: true, dispatch });
    }

    if (body?.action === 'receivePayment') {
      const input = paymentInput.parse(body);
      const account = await db.wholesaler.findUnique({ where: { wholesalerId: input.wholesalerId } });
      if (!account || !canSeeSalesperson(user, account.salesperson)) return NextResponse.json({ message: 'Wholesaler not found or access denied.' }, { status: 403 });
      const date = new Date(input.paymentDate);
      if (Number.isNaN(date.getTime())) return NextResponse.json({ message: 'Invalid payment date.' }, { status: 400 });
      const payment = await db.$transaction(async (tx) => {
        const created = await tx.wholesalerPayment.create({
          data: {
            paymentId: makeId('PAY'), wholesalerId: account.id, paymentDate: date,
            amount: new Prisma.Decimal(input.amount.toFixed(2)), paymentMode: input.paymentMode || null,
            reference: input.reference || null, notes: input.notes || null,
          },
        });
        await allocatePaymentToDispatches(tx, created.id, account.id, toPaise(created.amount), date);
        return created;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      await audit(user, 'WHOLESALER_PAYMENT_RECEIVED', 'Success', `${account.wholesalerId}: ${payment.paymentId}`);
      return NextResponse.json({ success: true, payment });
    }

    return NextResponse.json({ message: 'Unsupported wholesaler action.' }, { status: 400 });
  } catch (error) {
    console.error('Wholesaler ledger POST error:', error);
    const message = error instanceof Error ? error.message : 'Save failed';
    const status = message === 'UNAUTHORIZED' ? 401 : error instanceof z.ZodError ? 400 : 500;
    return NextResponse.json({ success: false, message: error instanceof z.ZodError ? error.issues[0]?.message : message === 'UNAUTHORIZED' ? 'Session expired.' : 'Unable to save ledger entry.' }, { status });
  }
}

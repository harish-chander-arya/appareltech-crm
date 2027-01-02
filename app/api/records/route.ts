
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireUser, canSeeSalesperson, audit } from '@/lib/security';
import { syncLeadFollowUp } from '@/lib/workspace/syncLead';

const input = z.object({
    type: z.enum(['lead', 'followUp', 'transaction']),
    id: z.string().optional(),
    data: z.record(z.any())
});

const stages = [
    'New Enquiry',
    'Contacted',
    'Requirement Understood',
    'Product Demonstration / Details Shared',
    'Quotation Sent',
    'Negotiation',
    'Follow-up Pending',
    'Won / Converted',
    'On Hold',
    'Lost'
];

const date = (v: any) => v ? new Date(v) : null;
const num = (v: any) => Number(v) || 0;

// CREATE / EDIT RECORDS
export async function POST(req: Request) {
    try {
        const u = await requireUser();
        const b = input.parse(await req.json());
        const d = b.data;

        if (
            u.role === 'Salesperson' &&
            d.salesperson &&
            !canSeeSalesperson(u, String(d.salesperson))
        ) {
            return NextResponse.json(
                { message: 'Forbidden' },
                { status: 403 }
            );
        }

        // LEAD
        if (b.type === 'lead') {
            if (d.stage && !stages.includes(d.stage)) {
                return NextResponse.json(
                    { message: 'Invalid lead stage' },
                    { status: 400 }
                );
            }

            if (b.id) {
                const old = await db.lead.findUnique({
                    select: { salesperson: true, stage: true },
                    where: { leadId: b.id }
                });

                if (!old || !canSeeSalesperson(u, old.salesperson)) {
                    return NextResponse.json(
                        { message: 'Forbidden' },
                        { status: 403 }
                    );
                }
            }

            const payload = {
                customerName: String(d.customerName || ''),
                mobile: d.mobile || null,
                salesperson: u.role === 'Salesperson'
                    ? u.fullName
                    : String(d.salesperson || u.fullName),
                dateReceived: date(d.dateReceived),
                source: d.source,
                category: d.category,
                product: d.product,
                estValue: num(d.estValue),
                temperature: d.temperature || 'Warm',
                stage: d.stage || 'New Enquiry',
                lastContacted: date(d.lastContacted),
                nextFollowUp: date(d.nextFollowUp),
                remarks: d.remarks,
                conversionStatus: d.conversionStatus
            };

            const row = b.id
                ? await db.lead.update({
                    where: { leadId: b.id },
                    data: payload
                })
                : await db.lead.create({
                    data: {
                        ...payload,
                        leadId: `LEAD-${Date.now()}`
                    }
                });

            await syncLeadFollowUp(row, db);

            await audit(
                u,
                b.id ? 'LEAD_UPDATED' : 'LEAD_CREATED',
                'Success',
                row.leadId
            );

        // FOLLOW-UP
        } else if (b.type === 'followUp') {
            if (b.id) {
                const old = await db.followUp.findUnique({
                    select: { salesperson: true, },
                    where: { followUpId: b.id }
                });

                if (!old || !canSeeSalesperson(u, old.salesperson)) {
                    return NextResponse.json(
                        { message: 'Forbidden' },
                        { status: 403 }
                    );
                }
            }

            const payload = {
                customerName: String(d.customerName || ''),
                mobile: d.mobile || null,
                date: date(d.date),
                time: d.time,
                salesperson: u.role === 'Salesperson'
                    ? u.fullName
                    : String(d.salesperson || u.fullName),
                method: d.method,
                outcome: d.outcome,
                nextDate: date(d.nextDate),
                nextAction: d.nextAction,
                feedback: d.feedback,
                status: d.status || 'Upcoming'
            };

            const row = b.id
                ? await db.followUp.update({
                    where: { followUpId: b.id },
                    data: payload
                })
                : await db.followUp.create({
                    data: {
                        ...payload,
                        followUpId: `FU-${Date.now()}`
                    }
                });

            await audit(
                u,
                b.id ? 'FOLLOWUP_UPDATED' : 'FOLLOWUP_CREATED',
                'Success',
                row.followUpId
            );

        // TRANSACTION
        } else {
            const payload = {
                date: date(d.date),
                customerId: d.customerId,
                mobile: d.mobile,
                customerName: String(d.customerName || ''),
                category: d.category,
                product: d.product,
                qty: num(d.qty),
                orderValue: num(d.orderValue),
                paymentStatus: d.paymentStatus,
                amountPaid: num(d.amountPaid),
                orderStatus: d.orderStatus,
                salesperson: u.role === 'Salesperson'
                    ? u.fullName
                    : String(d.salesperson || u.fullName),
                pendingAmount: Math.max(
                    0,
                    num(d.orderValue) - num(d.amountPaid)
                ),
                remarks: d.remarks
            };

            if (b.id) {
                const old = await db.transaction.findUnique({
                    where: { transactionId: b.id }, select: { salesperson: true }
                });
                if (!old || !canSeeSalesperson(u, old.salesperson)) {
                    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
                }
            }
            const row = b.id
                ? await db.transaction.update({
                    where: { transactionId: b.id, ...(u.role === 'Salesperson' && {
                        salesperson: { equals: u.fullName, mode: 'insensitive' as const }
                    }) },
                    data: payload, select: { transactionId: true }
                })
                : await db.transaction.create({
                    data: { ...payload, transactionId: `TXN-${Date.now()}` },
                    select: { transactionId: true }
                });

            await audit(
                u,
                b.id ? 'TRANSACTION_UPDATED' : 'TRANSACTION_CREATED',
                'Success',
                row.transactionId
            );
        }

        return NextResponse.json({ success: true });

    } catch (e) {
        if (e instanceof Error && ['FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED', 'UNAUTHORIZED'].includes(e.message))
            return NextResponse.json({ message: 'Access denied.' }, { status: e.message === 'UNAUTHORIZED' ? 401 : 403 });
        console.error('Record POST error:');

        return NextResponse.json(
            {
                message: 'Unable to save record. Check the fields and try again.'
            },
            { status: 400 }
        );
    }
}

// UPDATE RECORDS
export async function PATCH(req: Request) {
    try {
        const u = await requireUser();

        const b = z.object({
            type: z.enum(['lead', 'followUp']),
            id: z.string(),
            data: z.record(z.any())
        }).parse(await req.json());

        // LEAD STAGE CHANGE
        if (b.type === 'lead') {
            const old = await db.lead.findUnique({
                select: { salesperson: true, stage: true },
                where: { leadId: b.id }
            });

            if (!old || !canSeeSalesperson(u, old.salesperson)) {
                return NextResponse.json(
                    { message: 'Forbidden' },
                    { status: 403 }
                );
            }

            if (!stages.includes(b.data.stage)) {
                return NextResponse.json(
                    { message: 'Invalid lead stage' },
                    { status: 400 }
                );
            }

            const updatedLead = await db.lead.update({
                where: { leadId: b.id },
                data: {
                    stage: b.data.stage
                }
            });

            await syncLeadFollowUp(updatedLead, db);

            await audit(
                u,
                'LEAD_STAGE_CHANGED',
                'Success',
                `${b.id}: ${old.stage} → ${b.data.stage}`
            );

        // FOLLOW-UP UPDATE
        } else {
            const old = await db.followUp.findUnique({
                select: { salesperson: true, },
                where: { followUpId: b.id }
            });

            if (!old || !canSeeSalesperson(u, old.salesperson)) {
                return NextResponse.json(
                    { message: 'Forbidden' },
                    { status: 403 }
                );
            }

            await db.followUp.update({
                where: { followUpId: b.id },
                data: {
                    status: b.data.status,
                    outcome: b.data.outcome,
                    nextDate: b.data.nextDate
                        ? new Date(b.data.nextDate)
                        : undefined
                }
            });

            await audit(
                u,
                'FOLLOWUP_UPDATED',
                'Success',
                b.id
            );
        }

        return NextResponse.json({ success: true });

    } catch (e) {
        if (e instanceof Error && ['FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED', 'UNAUTHORIZED'].includes(e.message))
            return NextResponse.json({ message: 'Access denied.' }, { status: e.message === 'UNAUTHORIZED' ? 401 : 403 });
        console.error('Record PATCH error:');

        return NextResponse.json(
            { message: 'Update failed' },
            { status: 400 }
        );
    }
}

// DELETE RECORDS
export async function DELETE(req: Request) {
    try {
        const u = await requireUser();

        const url = new URL(req.url);
        const type = url.searchParams.get('type');
        const id = url.searchParams.get('id') || '';

        if (type === 'lead') {
            const x = await db.lead.findUnique({
                select: { salesperson: true, stage: true },
                where: { leadId: id }
            });

            if (!x || !canSeeSalesperson(u, x.salesperson)) {
                return NextResponse.json(
                    { message: 'Forbidden' },
                    { status: 403 }
                );
            }

            // Cancel the linked follow-up before deleting the lead.
            await db.followUp.updateMany({
                where: {
                    sourceLeadId: id,
                    status: {
                        notIn: ['Completed', 'Cancelled']
                    }
                },
                data: {
                    status: 'Cancelled'
                }
            });

            await db.lead.delete({
                where: { leadId: id }
            });

            await audit(
                u,
                'LEAD_DELETED',
                'Success',
                id
            );

        } else if (type === 'followUp') {
            const x = await db.followUp.findUnique({
                select: { salesperson: true, },
                where: { followUpId: id }
            });

            if (!x || !canSeeSalesperson(u, x.salesperson)) {
                return NextResponse.json(
                    { message: 'Forbidden' },
                    { status: 403 }
                );
            }

            await db.followUp.delete({
                where: { followUpId: id }
            });

            await audit(
                u,
                'FOLLOWUP_DELETED',
                'Success',
                id
            );

        } else {
            return NextResponse.json(
                { message: 'Unsupported' },
                { status: 400 }
            );
        }

        return NextResponse.json({ success: true });

    } catch (e) {
        if (e instanceof Error && ['FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED', 'UNAUTHORIZED'].includes(e.message))
            return NextResponse.json({ message: 'Access denied.' }, { status: e.message === 'UNAUTHORIZED' ? 401 : 403 });
        console.error('Record DELETE error:');

        return NextResponse.json(
            { message: 'Delete failed' },
            { status: 400 }
        );
    }
}

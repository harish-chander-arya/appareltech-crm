import type { Lead, Prisma } from '@prisma/client';

// Automatically synchronize a lead with its linked follow-up.
export async function syncLeadFollowUp(lead: Lead, db: Pick<Prisma.TransactionClient,'followUp'>) {
    const existing = await db.followUp.findUnique({
        select: { status: true },
        where: {
            sourceLeadId: lead.leadId
        }
    });

    if (lead.stage === 'Follow-up Pending') {
        const payload = {
            customerName: lead.customerName,
            mobile: lead.mobile,
            salesperson: lead.salesperson,
            date: lead.dateReceived || new Date(),
            nextDate: lead.nextFollowUp,
            nextAction: 'Follow up with lead'
        };

        if (existing) {
            await db.followUp.update({
                where: {
                    sourceLeadId: lead.leadId
                },
                data: payload
            });
        } else {
            await db.followUp.create({
                data: {
                    ...payload,
                    followUpId: `FU-${lead.leadId}`,
                    sourceLeadId: lead.leadId,
                    status: 'Upcoming'
                }
            });
        }
    } else if (
        existing &&
        existing.status !== 'Completed' &&
        existing.status !== 'Cancelled'
    ) {
        await db.followUp.update({
            where: {
                sourceLeadId: lead.leadId
            },
            data: {
                status: 'Cancelled'
            }
        });
    }
}

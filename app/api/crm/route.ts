
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/security';

export async function GET() {
  try {
    const u = await requireUser();

    const isSalesperson = u.role === 'Salesperson';
    const isSuperAdmin = u.role === 'Super Admin';

    // Salespersons can only access records assigned to their own name.
    const salespersonFilter = isSalesperson
      ? {
          equals: u.fullName,
          mode: 'insensitive' as const,
        }
      : undefined;

    const [
      leads,
      customers,
      transactions,
      followUps,
      settings,
      devices,
      users,
      logs,
    ] = await Promise.all([
      db.lead.findMany({
        where: salespersonFilter
          ? { salesperson: salespersonFilter }
          : {},
        orderBy: { updatedAt: 'desc' },
      }),

      db.customer.findMany({
        where: salespersonFilter
          ? { salesperson: salespersonFilter }
          : {},
        orderBy: { name: 'asc' },
      }),

      db.transaction.findMany({
        where: salespersonFilter
          ? { salesperson: salespersonFilter }
          : {},
        orderBy: { date: 'desc' },
      }),

      db.followUp.findMany({
        where: salespersonFilter
          ? { salesperson: salespersonFilter }
          : {},
        orderBy: { nextDate: 'asc' },
      }),

      // Salespersons only receive their own target setting.
      db.salespersonSetting.findMany({
        where: isSalesperson
          ? {
              name: {
                equals: u.fullName,
                mode: 'insensitive',
              },
              active: true,
            }
          : { active: true },
      }),

      // Device management data is Super Admin only.
      isSuperAdmin
        ? db.device.findMany({
            include: { user: true },
            orderBy: { requestedAt: 'desc' },
          })
        : [],

      // Employee account information is Super Admin only.
      isSuperAdmin
        ? db.user.findMany({
            select: {
              id: true,
              userId: true,
              username: true,
              fullName: true,
              role: true,
              status: true,
              monthlyTarget: true,
              mustChangePassword: true,
              lastLogin: true,
            },
            orderBy: { createdAt: 'desc' },
          })
        : [],

      // All employee activity logs are Super Admin only.
      isSuperAdmin
        ? db.activityLog.findMany({
            take: 100,
            orderBy: { timestamp: 'desc' },
          })
        : [],
    ]);

    const activeFollowUps = followUps.filter(
      (f) => f.status !== 'Completed' && f.status !== 'Cancelled'
    );

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setDate(tomorrowStart.getDate() + 1);

    const overdue = activeFollowUps.filter(
      (f) => f.nextDate && f.nextDate < todayStart
    ).length;

    const today = activeFollowUps.filter(
      (f) =>
        f.nextDate &&
        f.nextDate >= todayStart &&
        f.nextDate < tomorrowStart
    ).length;

    const revenue = transactions.reduce(
      (sum, t) => sum + Number(t.orderValue),
      0
    );

    const paid = transactions.reduce(
      (sum, t) => sum + Number(t.amountPaid),
      0
    );

    const stageNames = [
      'New Enquiry',
      'Contacted',
      'Requirement Understood',
      'Product Demonstration / Details Shared',
      'Quotation Sent',
      'Negotiation',
      'Follow-up Pending',
      'Won / Converted',
      'On Hold',
      'Lost',
    ];

    const stageCounts = stageNames.map((stage) => {
      const stageLeads = leads.filter((lead) => lead.stage === stage);

      return {
        stage,
        count: stageLeads.length,
        value: stageLeads.reduce(
          (sum, lead) => sum + Number(lead.estValue),
          0
        ),
      };
    });

    return NextResponse.json({
      success: true,

      user: {
        userId: u.userId,
        username: u.username,
        fullName: u.fullName,
        role: u.role,
        monthlyTarget: Number(u.monthlyTarget),
      },

      leads,
      customers,
      transactions,
      followUps,
      salespeople: settings,
      devices,
      users,
      logs,

      summary: {
        revenue,
        paid,
        pending: revenue - paid,
        orders: transactions.length,
        customers: customers.length,
        leads: leads.length,
        overdue,
        today,
      },

      stageCounts,
    });
  } catch (error) {
    console.error('CRM API GET error:', error);

    const message =
      error instanceof Error ? error.message : 'Unknown error';

    if (message === 'UNAUTHORIZED') {
      return NextResponse.json(
        {
          success: false,
          message: 'Session expired. Please log in again.',
          code: 'UNAUTHORIZED',
        },
        { status: 401 }
      );
    }

    if (message === 'FORBIDDEN') {
      return NextResponse.json(
        {
          success: false,
          message: 'You do not have permission to access this data.',
          code: 'FORBIDDEN',
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: 'Unable to load CRM data.',
      },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/security';

const pageSize = 10;
const pageSchema = z.coerce.number().int().min(1).max(100000);

export async function GET(request: Request) {
  try {
    const actor = await requireUser(['Super Admin'], 'administration');

    const parsedPage = pageSchema.safeParse(
      new URL(request.url).searchParams.get('page') ?? '1'
    );
    if (!parsedPage.success) {
      return NextResponse.json(
        { success: false, message: 'Invalid activity log page.' },
        { status: 400 }
      );
    }

    const page = parsedPage.data;
    const [logs, total] = await Promise.all([
      db.activityLog.findMany({
        select: { timestamp:true, username:true, role:true, eventType:true, actionStatus:true, details:true },
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { timestamp: 'desc' },
      }),
      db.activityLog.count(),
    ]);

    if ((await requireUser(['Super Admin'], 'administration')).id !== actor.id) throw Error('FORBIDDEN');
    const safe = logs.map(row => row.eventType.startsWith('WHOLESALER')
      ? { ...row, details: null } : row);
    return NextResponse.json({ success: true, logs: safe, page, pageSize, total },
      { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'UNAUTHORIZED' || message === 'FORBIDDEN') {
      return NextResponse.json(
        { success: false, message: 'Not authorized.' },
        { status: message === 'UNAUTHORIZED' ? 401 : 403 }
      );
    }

    console.error('Activity logs API GET error:');
    return NextResponse.json(
      { success: false, message: 'Unable to load activity logs.' },
      { status: 500 }
    );
  }
}

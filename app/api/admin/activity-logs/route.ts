import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/security';

const pageSize = 10;
const pageSchema = z.coerce.number().int().min(1).max(100000);

export async function GET(request: Request) {
  try {
    await requireUser(['Super Admin']);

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
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { timestamp: 'desc' },
      }),
      db.activityLog.count(),
    ]);

    return NextResponse.json({ success: true, logs, page, pageSize, total });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'UNAUTHORIZED' || message === 'FORBIDDEN') {
      return NextResponse.json(
        { success: false, message: 'Not authorized.' },
        { status: message === 'UNAUTHORIZED' ? 401 : 403 }
      );
    }

    console.error('Activity logs API GET error:', error);
    return NextResponse.json(
      { success: false, message: 'Unable to load activity logs.' },
      { status: 500 }
    );
  }
}

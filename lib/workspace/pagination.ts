import type { Prisma } from '@prisma/client';

export const recentLimit = 6;
export const searchBatch = 100;
export const newest: Prisma.TransactionOrderByWithRelationInput[] = [
  { date: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' },
];

// Search must include hidden fields, but only these six fields leave the server.
export const orderColumns = {
  transactionId: true, date: true, customerName: true,
  product: true, orderValue: true, paymentStatus: true,
} as const;

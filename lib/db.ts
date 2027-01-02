import { PrismaClient } from '@prisma/client';

function createClient() {
  const client = new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? [{ emit: 'event', level: 'query' }] : [],
  });
  if (process.env.NODE_ENV === 'development') {
    client.$on('query', ({ duration }) => console.info('[db]', duration, 'ms'));
  }
  return client;
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };
export const db = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db;

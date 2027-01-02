import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { db } from './db';
import type { Prisma } from '@prisma/client';
import { permitted, type Surface } from './ownership/runtime';
export const hash = (s:string) => createHash('sha256').update(s).digest('hex');
export const randomToken = () => randomBytes(32).toString('hex');
export async function passwordHash(password:string) { return bcrypt.hash(password, 12); }
export async function verifyPassword(password:string, stored:string, salt?:string|null) {
  if (stored.startsWith('$2')) return bcrypt.compare(password, stored);
  if (!salt) return false;
  return hash(`${salt}${password}`) === stored;
}
// Device has a non-unique index. Serialize registration and review for one employee
// across application instances, then read the fingerprint under READ COMMITTED.
export async function lockEmployee(tx: Prisma.TransactionClient, userId: string) {
  const rows = await tx.$queryRaw<{id: string}[]>`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  if (rows.length !== 1) throw new Error('UNAUTHORIZED');
}

export async function deviceStatus(client: Pick<Prisma.TransactionClient, 'device'>, userId: string, fingerprintHash: string) {
  const rows = await client.device.findMany({
    where: { userId, fingerprintHash }, select: { status: true }, take: 2,
  });
  if (rows.length > 1) return 'Conflict';
  return rows[0]?.status;
}

// Bind a tab's requests to its original session, without exposing the cookie or its stored hash.
export async function salesBinding() {
  const token = (await cookies()).get('atcrm_session')?.value;
  if (!token) throw new Error('UNAUTHORIZED');
  return hash('sales-workspace:' + token);
}

export async function currentUser(client: Pick<Prisma.TransactionClient, 'session' | 'device'> = db) {
  const jar = await cookies(); const token = jar.get('atcrm_session')?.value;
  if (!token) return null;
  const session = await client.session.findUnique({ where:{tokenHash:hash(token)}, select: {
    expiresAt: true, fingerprintHash: true,
    user: { select: { id:true, userId:true, username:true, fullName:true, role:true,
      status:true, monthlyTarget:true, mustChangePassword:true } }
  } });
  if (!session || !(session.expiresAt > new Date()) || session.user.status !== 'Active') return null;
  if (!session.fingerprintHash || await deviceStatus(client, session.user.id, session.fingerprintHash) !== 'Approved') return null;
  return session.user;
}
export async function requireUser(roles?:string[], surface?: Surface) {
  const user = await currentUser();
  if (!user) throw new Error('UNAUTHORIZED');
  if (user.mustChangePassword) throw new Error('PASSWORD_CHANGE_REQUIRED');
  if (roles && !roles.includes(user.role)) throw new Error('FORBIDDEN');
  if (surface && !permitted(user, surface)) throw new Error('FORBIDDEN');
  return user;
}
export function canSeeSalesperson(user:{role:string;fullName:string}, salesperson:string) {
  return user.role !== 'Salesperson' || salesperson.trim().toLowerCase() === user.fullName.trim().toLowerCase();
}
export async function audit(user:any,eventType:string,status='Success',details='',client: Pick<Prisma.TransactionClient, 'activityLog'> = db) {
  await client.activityLog.create({data:{logId:`LOG-${randomBytes(16).toString('hex')}`,userId:user?.userId,username:user?.username,role:user?.role,eventType,actionStatus:status,details}});
}

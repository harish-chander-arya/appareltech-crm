import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { db } from './db';
export const hash = (s:string) => createHash('sha256').update(s).digest('hex');
export const randomToken = () => randomBytes(32).toString('hex');
export async function passwordHash(password:string) { return bcrypt.hash(password, 12); }
export async function verifyPassword(password:string, stored:string, salt?:string|null) {
  if (stored.startsWith('$2')) return bcrypt.compare(password, stored);
  if (!salt) return false;
  return hash(`${salt}${password}`) === stored;
}
export async function currentUser() {
  const jar = await cookies(); const token = jar.get('atcrm_session')?.value;
  if (!token) return null;
  const session = await db.session.findUnique({ where:{tokenHash:hash(token)}, include:{user:true} });
  if (!session || session.expiresAt < new Date() || session.user.status !== 'Active') return null;
  return session.user;
}
export async function requireUser(roles?:string[]) {
  const user = await currentUser();
  if (!user) throw new Error('UNAUTHORIZED');
  if (roles && !roles.includes(user.role)) throw new Error('FORBIDDEN');
  return user;
}
export function canSeeSalesperson(user:{role:string;fullName:string}, salesperson:string) {
  return user.role !== 'Salesperson' || salesperson.trim().toLowerCase() === user.fullName.trim().toLowerCase();
}
export async function audit(user:any,eventType:string,status='Success',details='') {
  const count = await db.activityLog.count();
  await db.activityLog.create({data:{logId:`LOG-${String(count+1).padStart(4,'0')}`,userId:user?.userId,username:user?.username,role:user?.role,eventType,actionStatus:status,details}});
}

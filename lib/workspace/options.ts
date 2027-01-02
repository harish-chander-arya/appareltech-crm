import { db } from '../db';
import type { Viewer } from './contracts';

export async function leadOptions(user: Viewer) {
  if (user.role === 'Salesperson') return { names: [user.fullName] };
  const active = await db.salespersonSetting.findMany({ where: { active: true }, select: { name: true } });
  return { names: [...new Set([user.fullName, ...active.map(row => row.name)].filter(Boolean))] };
}

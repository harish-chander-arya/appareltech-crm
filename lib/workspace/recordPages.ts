import { z } from 'zod';
import { stages, viewer } from './contracts';

export type RecordTab = 'pipeline' | 'followups';
const person = { customerName: z.string(), mobile: z.string().nullish(), salesperson: z.string() };
const card = z.object({ ...person, leadId: z.string(), temperature: z.string(), estValue: z.union([z.string(), z.number()]) });
const count = z.number().int().nonnegative();
const page = { total: count, next: z.string().nullable() };
const column = z.object({ ...page, stage: z.enum(stages), rows: z.array(card).max(10) });
const nullable = z.string().nullish();
const task = z.object({ ...person, followUpId: z.string(), nextDate: nullable, time: nullable,
  method: nullable, outcome: nullable, status: z.string() });
export const taskFields = ['customerName', 'mobile', 'nextDate', 'time', 'salesperson', 'method', 'outcome', 'status'] as const;
const common = { viewer, overdue: count, today: count };
export const recordPage = z.discriminatedUnion('tab', [
  z.object({ ...common, tab: z.literal('pipeline'), columns: z.array(column).min(1).max(10) }),
  z.object({ ...common, tab: z.literal('followups'), ...page, rows: z.array(task).max(50) }),
]);
export type RecordPage = z.infer<typeof recordPage>;
export type Board = Extract<RecordPage, { tab: 'pipeline' }>;
export type Tasks = Extract<RecordPage, { tab: 'followups' }>;

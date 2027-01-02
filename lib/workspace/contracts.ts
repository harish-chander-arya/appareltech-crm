import { z } from 'zod';

export const roles = ['Super Admin', 'Manager', 'Salesperson'] as const;
export const stages = [
  'New Enquiry', 'Contacted', 'Requirement Understood', 'Product Demonstration / Details Shared',
  'Quotation Sent', 'Negotiation', 'Follow-up Pending', 'Won / Converted', 'On Hold', 'Lost',
] as const;

export const viewer = z.object({ userId: z.string(), fullName: z.string(), role: z.enum(roles) });
export type Viewer = z.infer<typeof viewer> & { salesBinding?: string; ledgerBinding?: string };

export type SalesTab = 'customers' | 'vip' | 'team';
export type SalesList = SalesTab | 'orders';
const amount = z.union([z.number(), z.string()]);
const text = z.string().nullable();
const count = z.number().int().nonnegative();
const profile = z.object({
  customerId: z.string(), name: z.string(), salesperson: text, totalOrders: count, ltv: amount, lastPurchase: text,
});
const list = z.object({ viewer, total: count, next: text, due: count });
export const salesPages = {
  customers: list.extend({ rows: profile.extend({ mobile: text, type: text }).array().max(50) }),
  vip: list.extend({ rows: profile.extend({ status: text }).array().max(50),
    metrics: z.object({ repeat: count, high: count, base: count }) }),
  orders: list.omit({ due: true }).extend({ rows: z.object({ transactionId: z.string(), date: text, customerName: z.string(),
    orderValue: amount, paymentStatus: text }).array().max(50) }),
  team: list.extend({ rows: z.object({ name: z.string(), target: amount, orders: count, revenue: z.number() }).array().max(50) }),
};
export type SalesPage = z.infer<(typeof salesPages)[SalesList]>;
export const orderDetail = z.object({
  customerName: z.string(), mobile: text, customerId: text, salesperson: z.string(), date: text,
  category: text, product: text, qty: amount, orderValue: amount, amountPaid: amount,
  paymentStatus: text, orderStatus: text, remarks: text,
});

export const recent = z.object({
  viewer,
  orders: z.array(z.object({
    transactionId: z.string(), date: z.string().nullable(), customerName: z.string(),
    product: z.string().nullable(), orderValue: z.union([z.number(), z.string()]),
    paymentStatus: z.string().nullable(),
  })).max(6),
});
export type RecentOrder = z.infer<typeof recent>['orders'][number];

export const dashboard = recent.extend({
  performance: z.object({ target: z.number(), orders: count, revenue: z.number() }).optional(),
  summary: z.object({
    leads: z.number(), activeLeads: z.number(), customers: z.number(),
    overdue: z.number(), today: z.number(), orders: z.number(),
    revenue: z.number(), paid: z.number(), pending: z.number(),
    dispatchCount: z.number().nullable(), dispatched: z.number().nullable(),
  }),
  stageCounts: z.array(z.object({ stage: z.string(), count: z.number(), value: z.number() })).length(stages.length),
});
export type DashboardData = z.infer<typeof dashboard>;
export const options = z.object({ viewer, names: z.array(z.string()) });

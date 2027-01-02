export const stages = [
  'New Enquiry', 'Contacted', 'Requirement Understood', 'Product Demonstration / Details Shared',
  'Quotation Sent', 'Negotiation', 'Follow-up Pending', 'Won / Converted', 'On Hold', 'Lost',
];

export const tasks = [
  ['Upcoming', '2025-12-30'], ['Upcoming', '2025-12-31'], ['Upcoming', '2026-01-01'],
  ['Upcoming', '2026-01-02'], ['Completed', '2025-12-30'], ['Cancelled', '2026-01-01'],
  ['Upcoming', ''],
].map(([status, date]) => ({ status, nextDate: date ? new Date(date + 'T00:00:00Z') : null }));

export const orders = [
  { salesperson: 'Example', date: '2026-01-01', orderValue: '100.25', amountPaid: '110.25' },
  { salesperson: 'example', date: '2025-10-01', orderValue: '40.75', amountPaid: '0' },
  { salesperson: 'Example', date: '2024-12-01', orderValue: '99.75', amountPaid: '20' },
];

export const customers = [
  { customerId: 'single', totalOrders: 1, ltv: '50000.00' },
  { customerId: 'repeat', totalOrders: 2, ltv: '49999.99' },
  { customerId: 'frequent', totalOrders: 3, ltv: '50000.01' },
  { customerId: 'none', totalOrders: 0, ltv: '0' },
];

export function orderRows(size: number) {
  return Array.from({ length: size }, (_, i) => ({
    transactionId: 'REF-' + i, customerName: 'Synthetic', product: 'Fixture',
    remarks: i % 2 ? 'Hidden Needle' : 'Other', orderValue: '10.25', amountPaid: '5.00',
    salesperson: 'Example', date: '2026-01-01',
  }));
}

export const login = { username: 'sample', password: 'synthetic', fingerprint: 'fixture-device' };
export const hire = { username: 'newhire', fullName: 'New Hire', password: 'synthetic', role: 'Salesperson' };

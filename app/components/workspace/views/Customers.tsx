import React from 'react';
import { SalesListPanel, type SalesProps } from '../PagedTable';

export default function Customers(props: SalesProps) {
  return <>
    <SalesListPanel {...props} section="customers" title="Customers"
      columns={['customerId', 'name', 'mobile', 'salesperson', 'type', 'totalOrders', 'ltv', 'lastPurchase']} />
    <SalesListPanel {...props} section="orders" title="Orders"
      columns={['transactionId', 'date', 'customerName', 'orderValue', 'paymentStatus']} />
  </>;
}

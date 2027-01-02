import React from 'react';
import { SalesListPanel, type SalesProps } from '../PagedTable';

export default function Vip(props: SalesProps) {
  return <>
    <SalesListPanel {...props} section="vip" title="VIP & Repeat customer intelligence"
      columns={['customerId', 'name', 'salesperson', 'totalOrders', 'ltv', 'lastPurchase', 'status']} />
  </>;
}

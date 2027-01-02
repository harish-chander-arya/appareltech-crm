import React from 'react';
import { SalesListPanel, type SalesProps } from '../PagedTable';

export default function Team(props: SalesProps) {
  return <>
    <SalesListPanel {...props} section="team" title="Sales team & targets"
      columns={['name', 'target', 'orders', 'revenue']} />
  </>;
}

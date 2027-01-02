import React from 'react';
import type { Board } from '@/lib/workspace/recordPages';
import type { RecordActions } from '../RecordWorkspace';

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const precise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const colors: Record<string, string> = {
  hot: 'bg-rose-50 text-rose-700', warm: 'bg-amber-50 text-amber-700', cold: 'bg-sky-50 text-sky-700',
};

export default function Pipeline({ board, actions, more, personal }: {
  personal?: boolean;
  board: Board; actions: RecordActions; more: (stage: string, after: string) => void;
}) {
  return <div className="flex gap-3 overflow-x-auto pb-4">
    {board.columns.map(({ stage, total, rows, next }) => <section key={stage}
      className="kanban rounded-xl bg-zinc-100/80 p-2.5"
      onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault();
        const id = e.dataTransfer.getData('lead');
        if (!actions.busy && board.columns.some(c => c.rows.some(r => r.leadId === id))) actions.change(id, stage);
      }}>
      <h2 className="flex justify-between items-center p-2 text-xs font-bold">{stage}<span className="pill">{total}</span></h2>
      <div className="space-y-2 min-h-32">{rows.map(row => <article key={row.leadId}
        draggable={!actions.busy} onDragStart={e => e.dataTransfer.setData('lead', row.leadId)}
        className="panel p-3 cursor-grab text-xs">
        <div className="flex justify-between gap-2"><b>{row.customerName}</b>
          <button disabled={actions.busy} aria-label={'Delete ' + row.customerName} className="text-rose-700"
            onClick={() => actions.remove(row.leadId)}>Delete</button></div>
        <p className="text-zinc-500 mt-1">{row.mobile || 'No mobile'} · {row.salesperson}</p>
        <p className="font-bold text-sm mt-3">{(personal?precise:money).format(Number(row.estValue))}</p>
        <div className="flex justify-between items-center mt-3">
          <span className={'pill ' + (colors[row.temperature.toLowerCase()] || '')}>{row.temperature}</span>
          <button disabled={actions.busy} onClick={() => actions.edit(row.leadId)}>Edit</button>
        </div>
      </article>)}</div>
      {next && <button className="btn border w-full" disabled={actions.busy} onClick={() => more(stage, next)}>
        Load more
      </button>}
    </section>)}
  </div>;
}

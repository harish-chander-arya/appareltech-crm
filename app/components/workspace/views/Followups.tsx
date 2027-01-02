import React from 'react';
import { DueDate, StatusBadge } from '@/components/WorkspaceVisuals';
import { taskFields, type Tasks } from '@/lib/workspace/recordPages';
import type { RecordActions } from '../RecordWorkspace';

export default function Followups({ tasks, actions, page, previous, next }: {
  tasks: Tasks; actions: RecordActions; page: number; previous: () => void; next: () => void;
}) {
  return <section className="panel overflow-x-auto">
    <table className="table w-full"><thead><tr>
      {taskFields.map(field => <th key={field}>{field.replace(/([A-Z])/g, ' $1')}</th>)}<th>Actions</th>
    </tr></thead><tbody>
      {tasks.rows.map(row => <tr key={row.followUpId}>
        {taskFields.map(field => <td key={field}>{field === 'status' && row[field]
          ? <StatusBadge value={row[field]}/> : field === 'nextDate' && row.nextDate
            ? <DueDate date={row.nextDate} status={row.status ?? ''}/> : row[field] ?? '—'}</td>)}
        <td><div className="flex gap-3">
          <button disabled={actions.busy} className="text-emerald-700" onClick={() => actions.change(row.followUpId)}>Complete</button>
          <button disabled={actions.busy} onClick={() => actions.edit(row.followUpId)}>Edit</button>
          <button disabled={actions.busy} className="text-rose-700" onClick={() => actions.remove(row.followUpId)}>Delete</button>
        </div></td>
      </tr>)}
      {!tasks.rows.length && <tr><td colSpan={9} className="text-center py-8">No records found</td></tr>}
    </tbody></table>
    {(page > 0 || tasks.next) && <div className="flex justify-end items-center gap-3 p-3 text-xs">
      <button disabled={actions.busy || !page} onClick={previous}>Previous</button>
      {page * 50 + 1} - {page * 50 + tasks.rows.length} of {tasks.total}
      <button disabled={actions.busy || !tasks.next} onClick={next}>Next</button>
    </div>}
  </section>;
}

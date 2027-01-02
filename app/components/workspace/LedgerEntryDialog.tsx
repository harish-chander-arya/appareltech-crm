'use client';

import React, { useRef, useState } from 'react';
import { Truck, Wallet } from 'lucide-react';
import { RecordUnavailable, runOnce, salesIntent, saveSalesRecord, SessionChanged } from './commands';
import { rupees, type Access, type Card } from './ledgerRead';
import SalesDialog from './SalesDialog';

type Kind = 'createDispatch' | 'receivePayment';
export type Section = 'dispatches' | 'payments';
export type PostingProps = {
  access: Access; disabled: boolean; saved: (account: string, section: Section) => void;
};

export function PostingActions({ row, access, disabled, saved }: PostingProps & { row: Card }) {
  const [type, open] = useState<Kind>();
  const binding = access.user.salesBinding;
  if (!binding || access.user.role !== 'Salesperson') return null;
  if (!row.active || !row.summary || row.issues.length) {
    return <span className="text-xs text-amber-900">{!row.active
      ? 'Inactive account' : 'Entries paused until the ledger is reviewed.'}</span>;
  }
  return <>
    <button type="button" disabled={disabled} aria-label={'Dispatch for ' + row.name}
      className="btn min-h-11 border border-violet-200 bg-violet-50 text-violet-900 disabled:opacity-50"
      onClick={() => open('createDispatch')}><Truck size={16}/> Dispatch</button>
    <button type="button" disabled={disabled} aria-label={'Receive Payment for ' + row.name}
      className="btn min-h-11 border border-emerald-200 bg-emerald-50 text-emerald-900 disabled:opacity-50"
      onClick={() => open('receivePayment')}><Wallet size={16}/> Receive Payment</button>
    {type && <LedgerEntryDialog {...{type,binding,row,access,disabled,saved}} close={() => open(undefined)}/>}
  </>;
}

function LedgerEntryDialog({ type, binding, row, access, disabled, saved, close }: PostingProps & {
  type: Kind; binding: string; row: Card; close: () => void;
}) {
  const dispatch = type === 'createDispatch';
  const [today] = useState(() => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const intent = useRef<string | null>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || disabled) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    void runOnce(lock, async () => {
      setBusy(true);
      setError('');
      try {
        intent.current ??= salesIntent();
        await saveSalesRecord(binding, {type, key:intent.current, wholesalerId:row.wholesalerId, data});
        saved(row.wholesalerId, dispatch ? 'dispatches' : 'payments');
      } catch (reason) {
        if (reason instanceof SessionChanged) return access.expire();
        if (reason instanceof RecordUnavailable) return access.unavailable();
        setError(reason instanceof Error && !(reason instanceof TypeError || reason instanceof SyntaxError)
          ? reason.message : 'Save not confirmed. Retry here with the same details or check the ledger before starting again.');
        setBusy(false);
      }
    });
  }

  return <SalesDialog titleId="entry-title" busy={busy} close={close}>
    <form className="panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 space-y-4 text-left" onSubmit={submit}>
      <div>
        <h2 id="entry-title" className="font-bold text-lg">{dispatch ? 'Add Dispatch' : 'Receive Payment'}</h2>
        <p className="text-sm font-semibold mt-1">{row.name} · {row.wholesalerId}</p>
        <p className="text-xs text-zinc-600">Outstanding {rupees(row.summary?.outstanding)} · Advance {rupees(row.summary?.advance)}</p>
      </div>
      <fieldset disabled={busy} className="grid sm:grid-cols-2 gap-3 text-xs font-semibold text-zinc-700">
        <label>{dispatch ? 'Dispatch date' : 'Payment date'} *
          <input className="field mt-1" name={dispatch ? 'dispatchDate' : 'paymentDate'}
            type="date" defaultValue={today} required/></label>
        <label>{dispatch ? 'Total amount' : 'Amount received'} (₹) *
          <input className="field mt-1" name={dispatch ? 'totalAmount' : 'amount'} type="number"
            min="0.01" max="999999999999" step="0.01" inputMode="decimal" required/></label>
        {dispatch ? <>
          <label>Invoice number<input className="field mt-1" name="invoiceNumber" maxLength={100}/></label>
          <label>Description *<input className="field mt-1" name="description" maxLength={1000} required/></label>
        </> : <>
          <label>Payment mode<input className="field mt-1" name="paymentMode" maxLength={50}
            placeholder="Cash, UPI, bank transfer…" list="payment-modes"/></label>
          <datalist id="payment-modes">{['Cash','UPI','Bank Transfer','Cheque'].map(mode => <option key={mode}>{mode}</option>)}</datalist>
          <label>Reference<input className="field mt-1" name="reference" maxLength={150}/></label>
        </>}
        <label className="sm:col-span-2">Notes<textarea className="field mt-1" name="notes" maxLength={2000} rows={2}/></label>
      </fieldset>
      <p className="text-xs text-zinc-600">{dispatch ? 'Available advance will be applied automatically.'
        : 'Payments clear the oldest outstanding dispatch first. Extra funds stay on account as advance.'}</p>
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
      <div className="flex flex-wrap gap-2 justify-end">
        <button type="button" className="btn border" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy || disabled}>
          {busy ? 'Saving…' : dispatch ? 'Save dispatch' : 'Save payment'}</button>
      </div>
    </form>
  </SalesDialog>;
}

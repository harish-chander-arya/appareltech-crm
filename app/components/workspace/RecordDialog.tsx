'use client';

import React, { useEffect, useRef, useState } from 'react';
import { options, orderDetail, stages, type Viewer } from '@/lib/workspace/contracts';
import { command, runOnce, salesIntent, saveSalesRecord, SessionChanged } from './commands';
import SalesDialog from './SalesDialog';
import { privateJson } from './useModuleRead';
import { ReadError } from './ModuleStatus';

const sources = ['Website', 'WhatsApp', 'Instagram', 'IndiaMART', 'Facebook', 'Google', 'Phone Call',
  'Referral', 'Walk-in', 'Exhibition', 'Other'];
const fields = ['customerName', 'mobile', 'salesperson', 'source', 'category', 'product',
  'estValue', 'temperature', 'stage', 'dateReceived', 'nextFollowUp', 'remarks'];

const taskFields = ['customerName', 'mobile', 'salesperson', 'date', 'time', 'method', 'outcome',
  'nextDate', 'nextAction', 'feedback', 'status'];
const dates = ['dateReceived', 'nextFollowUp', 'date', 'nextDate'];
const orderFields = ['customerName', 'mobile', 'salesperson', 'date', 'category', 'product', 'qty',
  'orderValue', 'amountPaid', 'paymentStatus', 'orderStatus', 'remarks'];

export function editValues(task: boolean, detail: Record<string, unknown>, order = false) {
  const values: Record<string, string> = {};
  const keys = order ? [...orderFields, 'customerId'] : task ? taskFields : [...fields, 'lastContacted', 'conversionStatus'];
  for (const key of keys) {
    if (detail[key] == null) continue;
    const value = String(detail[key]);
    values[key] = dates.includes(key) ? value.slice(0, 10) : value;
  }
  return values;
}

export default function RecordDialog({ user, close, saved, expire, recheck, task = false, order = false, id,
  wholesaler = false, customer }: {
  wholesaler?: boolean; customer?: {id:string;name:string};
  task?: boolean; order?: boolean; id?: string;
  user: Viewer; close: () => void; saved: () => void; expire: () => void; recheck: () => void;
}) {
  const own = user.role === 'Salesperson';
  const personal = !!user.salesBinding;
  const title = (id ? 'Edit ' : personal ? 'Add ' : 'New ') + (wholesaler ? 'Wholesaler' : order ? (personal?'Order':'Transaction') : task ? 'Follow-up' : 'Lead');
  const lead = !task && !order && !wholesaler;
  const intent = useRef<string | null>(null);
  const today = personal ? new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(new Date())
    : new Date().toISOString().slice(0,10);
  const [names, setNames] = useState<string[]>(own || !lead ? [user.fullName] : []);
  const [ready, setReady] = useState(!id);
  const [originalSource, setOriginalSource] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const [form, setForm] = useState<Record<string, string>>(() => wholesaler ? {} as Record<string,string> : order ? {
    salesperson: user.fullName, date: today, qty: '1', amountPaid: '0',
    ...(customer && !id && {customerName:customer.name,customerId:customer.id}),
  } as Record<string, string> : task ? {
    status: 'Upcoming', salesperson: user.fullName, date: today,
  } as Record<string, string> : ({
    stage: 'New Enquiry', temperature: 'Warm', salesperson: user.fullName,
    dateReceived: today,
  }));
  useEffect(() => {
    if (!id && (own || !lead)) return;
    const controller = new AbortController();
    setFailed(false);
    const path = order ? 'orders' : task ? 'followups' : 'pipeline';
    Promise.all([
      own || !lead ? Promise.resolve([user.fullName]) :
        privateJson('options', user, controller.signal).then(json => options.parse(json).names),
      id ? privateJson(path + '?detail=' + encodeURIComponent(id), user, controller.signal) : null,
    ]).then(([assignees, result]) => {
      if (controller.signal.aborted) return;
      if (id) {
        if (!result?.detail || typeof result.detail.customerName !== 'string') throw new Error();
        const values = editValues(task, order ? orderDetail.parse(result.detail) : result.detail, order);
        if (personal && lead && values.remarks?.startsWith('Business: ')) {
          const [line,...notes] = values.remarks.split('\n');
          values.company = line.slice(10);
          values.remarks = notes.join('\n');
        }
        if (!own && lead && values.salesperson && !assignees.includes(values.salesperson)) assignees.push(values.salesperson);
        setOriginalSource(values.source || '');
        setForm(values);
        setReady(true);
      }
      setNames(assignees);
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof SessionChanged) expire();
      else setFailed(true);
    });
    return () => controller.abort();
  }, [user, own, attempt, expire, task, order, lead, id, personal]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !ready || !names.length) return;
    await runOnce(lock, save);
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const type = wholesaler ? 'wholesaler' : order ? 'transaction' : task ? 'followUp' : 'lead';
      if (user.salesBinding) {
        const {salesperson,company,...data} = form;
        if (lead) delete data.lastContacted;
        if (lead && company?.trim()) data.remarks = ['Business: '+company.trim(),data.remarks].filter(Boolean).join('\n');
        intent.current ??= salesIntent();
        await saveSalesRecord(user.salesBinding,{key:intent.current,type,id,data});
      } else await command('records', { type, id, data: form });
      saved();
    } catch (reason) {
      if (reason instanceof SessionChanged) return expire();
      // The legacy records endpoint can map an expired session to HTTP 400.
      recheck();
      setError(personal && reason instanceof Error && !(reason instanceof TypeError) ? reason.message :
        'Save could not be confirmed. Check the latest records before trying again.');
      setBusy(false);
    }
  }

  const choices: Record<string, readonly string[]> = { salesperson: names, source: sources, stage: stages, temperature: ['Hot', 'Warm', 'Cold'] };
  const labels:Record<string,string> = {company:'Business name (saved in notes)',feedback:'Notes',remarks:'Notes',
    qty:'Quantity',source:'Lead source',product:lead?'Product requirement':'Product',estValue:'Estimated value (₹)',
    amountPaid:'Amount paid (₹)',orderValue:'Order value (₹)',nextFollowUp:'Next follow-up'};
  const visible = wholesaler?['name','mobile','address','notes']:order?orderFields:task?taskFields:
    personal?[...fields.slice(0,2),'company',...fields.slice(2)]:fields;
  const content =
    <form role={personal?undefined:'dialog'} aria-modal={personal?undefined:true} aria-label={title} onSubmit={submit}
      className="panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-5">
      <h2 className="font-bold mb-4" id="record-title">{title}</h2>
      {personal && <p className="text-xs text-zinc-600 mb-4">Salesperson · {user.fullName}</p>}
      {personal && !id && (task || order) && <RelatedRecord {...{user,expire,task}} disabled={busy}
        selected={form[task?'sourceLeadId':'customerId']} select={choice=>setForm(current=>{
          const next = {...current};
          const field = task?'sourceLeadId':'customerId';
          if (!choice) delete next[field];
          else {next[field]=choice.id;next.customerName=choice.name;next.mobile=choice.mobile || '';}
          return next;
        })}/>}
      {!ready && !failed && <p role="status">Loading record…</p>}
      {failed && <ReadError retry={() => setAttempt(n => n + 1)} />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <fieldset disabled={busy || !ready} className="grid sm:grid-cols-2 gap-3">
        {visible.filter(field=>!personal || field!=='salesperson').map(field => {
          const numeric = personal && ['qty','orderValue','amountPaid','estValue'].includes(field);
          const props = {
            className: 'field mt-1', value: form[field] ?? '',
            name:field, required:personal && ['customerName','name','orderValue'].includes(field),
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
              setForm({ ...form, [field]: e.target.value }),
          };
          return <label key={field} className="text-[11px] font-semibold text-zinc-600">
            {(personal && labels[field]) || field.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())}
            {props.required && ' *'}
            {lead && choices[field] ? <select {...props} disabled={field === 'salesperson' && own} required={field === 'salesperson'}>
              {field === 'source' && <option value="">Select source</option>}
              {field === 'source' && originalSource && !sources.includes(originalSource) && <option>{originalSource}</option>}
              {choices[field].map(value => <option key={value}>{value}</option>)}
            </select> : ['remarks', 'feedback', 'nextAction','address','notes'].includes(field) ? <textarea {...props} rows={2} /> :
              <input {...props} type={dates.includes(field) ? 'date' : numeric ? 'number' : field==='mobile'?'tel':'text'}
                min={numeric?0:undefined} step={numeric?'0.01':undefined} list={personal && field==='status'?'task-status':undefined}/>}
          </label>;
        })}
      </fieldset>
      {personal && task && <datalist id="task-status">{['Upcoming','Completed','Cancelled'].map(s=><option key={s} value={s}/>)}</datalist>}
      <div className="flex justify-end gap-2 mt-5">
        <button type="button" disabled={busy} className="btn border" onClick={close}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !ready || !names.length}>{busy ? 'Saving...' : 'Save record'}</button>
      </div>
    </form>;
  return personal ? <SalesDialog titleId="record-title" busy={busy} close={close}>{content}</SalesDialog> :
    <div className="fixed inset-0 z-50 bg-black/40 p-4 grid place-items-center">{content}</div>;
}

type Choice = {id:string;name:string;mobile:string|null};
function RelatedRecord({user,expire,task,selected,select,disabled}:{
  user:Viewer;expire:()=>void;task:boolean;selected?:string;select:(choice?:Choice)=>void;disabled:boolean;
}) {
  const [text,search] = useState('');
  const [choices,setChoices] = useState<Choice[]>();
  const [failed,setFailed] = useState(false);
  const [attempt,retry] = useState(0);
  const type = task?'lead':'customer';
  useEffect(()=>{
    setChoices(undefined);
    setFailed(false);
    if (selected) return;
    const controller = new AbortController();
    const timer = setTimeout(()=>{
      privateJson('choices?type='+type,user,controller.signal,text).then(data=>{
        if (!controller.signal.aborted) setChoices(data.choices);
      }).catch(e=>{
        if (!controller.signal.aborted) {
          if (e instanceof SessionChanged) expire();
          else setFailed(true);
        }
      });
    },200);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[text,user,type,selected,attempt,expire]);
  return <fieldset className="bg-zinc-50 rounded-xl p-3 text-xs mb-3" disabled={disabled}>
    {selected ? <div className="flex flex-wrap gap-2 items-center">Linked {type} · {selected}
      <button className="btn border" type="button" onClick={()=>select()}>Unlink</button></div> : <>
      <label>Related {type} (optional)
        <input className="field mt-1" type="search" placeholder="Search name, mobile or ID" value={text}
          onChange={e=>search(e.target.value)} /></label>
      {failed ? <ReadError retry={()=>retry(n=>n+1)}/> : !choices ? <p role="status">Loading choices…</p> :
        <select className="field mt-2" aria-label={'Choose '+type} value="" onChange={e=>select(choices.find(c=>c.id===e.target.value))}>
          <option value="">{choices.length?'Select a matching '+type:'No eligible matches'}</option>
          {choices.map(c=><option key={c.id} value={c.id}>{c.name} · {c.id}</option>)}
        </select>}
    </>}
  </fieldset>;
}

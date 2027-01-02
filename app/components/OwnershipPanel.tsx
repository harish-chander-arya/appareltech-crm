'use client';

import React, {useEffect, useRef, useState} from 'react';

type Employee = {userId:string; fullName:string};
type Account = {wholesalerId:string; name:string};
type Item = {
  publicId:string; operation:string; status:string; submittedAt:string; account:Account;
  manager:Employee; previousOwner:Employee|null; target:Employee; reason:string;
  decision:null|{recordedAt:string; outcome:string; effectiveAt:string|null; actor?:Employee; rationale?:string};
};
type Queue = {
  requests:Item[]; more:boolean; pendingCount:number;
  accounts:(Account & {owner:Employee|null; candidates:Employee[]})[];
};
type LegacyReview = {
  accounts:{
    accountId:string; name:string; recordedSalesperson:string; active:boolean;
    verificationStatus:'unverified'; matchingEmployee:Employee|null; matchingEmployeeCount:number;
    creationMatches:boolean; conflictingEvidence:boolean; reasons:string[];
  }[];
  viewerId:string; viewerRole:'Super Admin';
};
const date = (s:string) => new Date(s).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})+' IST';
const employee = (p:Employee|null) => p ? p.fullName+' · '+p.userId : 'Unassigned';

export default function OwnershipPanel({viewerId,role,reload=0}:{
  viewerId:string; role:'Manager'|'Super Admin'; reload?:number;
}) {
  const manager = role==='Manager';
  const [pending,setPending] = useState(!manager);
  const [page,setPage] = useState(0);
  const [tick,refresh] = useState(0);
  const [queue,setQueue] = useState<Queue>();
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [selected,select] = useState('');
  const [review,setReview] = useState<LegacyReview>();
  const [reviewError,setReviewError] = useState('');
  const [reviewLoading,setReviewLoading] = useState(!manager);
  const locked = useRef(false);
  const account = queue?.accounts.find(a=>a.wholesalerId===selected);

  useEffect(()=>{
    const controller=new AbortController();
    setQueue(undefined);
    setError('');
    fetch('/api/ownership?page='+page+'&pending='+Number(pending),{cache:'no-store',signal:controller.signal})
      .then(async r=>{
        const data=await r.json();
        if (controller.signal.aborted) return;
        if (!r.ok) throw Error(data.message || 'Ownership requests unavailable.');
        if (data.viewerRole!==role || data.viewerId!==viewerId) throw Error('Session changed. Reload the CRM.');
        setQueue(data);
      }).catch(e=>{if(!controller.signal.aborted) setError(e.message || 'Ownership requests unavailable.');});
    return ()=>controller.abort();
  },[pending,page,tick,viewerId,role,reload]);

  useEffect(()=>{
    if (manager) return;
    const controller=new AbortController();
    setReview(undefined);
    setReviewError('');
    setReviewLoading(true);
    fetch('/api/ownership/review',{cache:'no-store',signal:controller.signal})
      .then(async r=>{
        const data=await r.json();
        if (controller.signal.aborted) return;
        if (!r.ok) throw Error(data.message || 'Ownership evidence unavailable.');
        if (data.viewerRole!=='Super Admin' || data.viewerId!==viewerId || !Array.isArray(data.accounts))
          throw Error('Session changed. Reload the CRM.');
        setReview(data);
      })
      .catch(e=>{if(!controller.signal.aborted) setReviewError(e.message || 'Ownership evidence unavailable.');})
      .finally(()=>{if(!controller.signal.aborted) setReviewLoading(false);});
    return ()=>controller.abort();
  },[manager,viewerId,reload]);

  useEffect(()=>{
    function clear() {
      setQueue(undefined);
      select('');
      setNotice('');
      if (!document.hidden) refresh(n=>n+1);
    }
    document.addEventListener('visibilitychange',clear);
    window.addEventListener('pageshow',clear);
    return ()=>{document.removeEventListener('visibilitychange',clear);window.removeEventListener('pageshow',clear);};
  },[]);

  async function send(body:object) {
    if (locked.current) return;
    locked.current=true;
    setBusy(true);
    setNotice('');
    try {
      const r=await fetch('/api/ownership',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const data=await r.json();
      if (!r.ok) throw Error(data.message);
      setNotice('Request '+data.request+' · '+data.status);
      select('');
    } catch {
      setNotice('Action could not be confirmed. Check the refreshed history before retrying.');
    } finally {
      locked.current=false;
      setBusy(false);
      setQueue(undefined);
      refresh(n=>n+1);
    }
  }
  return <>
    {!manager && <section className="panel p-5 space-y-4" aria-label="Ownership verification review">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">Unverified wholesaler assignments</h2>
        <button className="btn border" disabled={reviewLoading} onClick={()=>refresh(n=>n+1)}>
          {reviewLoading?'Loading…':'Refresh review'}</button>
      </div>
      <p className="text-sm text-zinc-600">Recorded names and creation audits are review evidence only; they do not grant salesperson access. Device approval is separate.</p>
      {reviewError && <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">{reviewError}</p>}
      {!review && !reviewError && <p role="status">Loading ownership evidence…</p>}
      {review && <div className="space-y-3">
        {!review.accounts.length && <p>No wholesaler assignments need review.</p>}
        {review.accounts.map(item=><article key={item.accountId} className="rounded-xl border p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="font-semibold">{item.name}</h3>
              <p className="text-xs text-zinc-500">Account ID · {item.accountId} · {item.active?'Active':'Inactive'}</p></div>
            <span className="pill">Ownership unverified</span>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-zinc-500">Recorded salesperson</dt><dd>{item.recordedSalesperson || 'Not recorded'}</dd></div>
            <div><dt className="text-zinc-500">Matching active employee</dt><dd>{item.matchingEmployee
              ? employee(item.matchingEmployee)
              : item.matchingEmployeeCount===0?'No matching active employee':`Ambiguous · ${item.matchingEmployeeCount} matches`}</dd></div>
            <div><dt className="text-zinc-500">Verification status</dt><dd>Unverified · restricted</dd></div>
            <div><dt className="text-zinc-500">Conflicting ownership evidence</dt><dd>{item.conflictingEvidence
              ? 'Yes · conflicting create/edit audit entries are present.'
              : 'No conflict in available audit records; formal ownership history is unavailable.'}</dd></div>
            <div><dt className="text-zinc-500">Evidence</dt><dd><ul className="list-disc pl-5">
              {item.reasons.map((reason,index)=><li key={index}>{reason}</li>)}</ul></dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled title="Ownership storage is not installed. No approval can be saved.">Verify assignment</button>
            <button type="button" className="btn border" disabled title="A restricted decision cannot be audited until ownership storage is installed.">Reject / keep restricted</button>
          </div>
        </article>)}
      </div>}
      <p className="text-xs text-amber-800">Ownership storage and its authorized writer are unavailable. Verification/rejection cannot be persisted, so both actions remain disabled and every account stays restricted.</p>
    </section>}
    <section className="panel p-5 space-y-4" aria-label="Ownership approvals">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-bold">{manager?'Ownership requests':'Ownership approvals'}
        {queue && <span className="pill ml-2">{queue.pendingCount} pending</span>}</h2>
      <button className="btn border" disabled={busy||(!queue&&!error)} onClick={()=>refresh(n=>n+1)}>Refresh</button>
    </div>
    <p className="text-xs text-zinc-600">Wholesaler assignments and transfers require Super Admin approval. Device access is managed separately.</p>
    {notice && <p role="status">{notice}</p>}
    {error ? <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">{error}</p> :
      !queue ? <p role="status">Checking ownership availability…</p> : <>
      {manager && <form className="grid gap-3 text-sm" onSubmit={e=>{
        e.preventDefault();
        const form=new FormData(e.currentTarget);
        if (account) void send({action:'propose',account:selected,candidate:form.get('candidate'),
          reason:form.get('reason'),intent:crypto.randomUUID()});
      }}>
        <label>Team account<select required className="field mt-1" value={selected} onChange={e=>select(e.target.value)}>
          <option value="">Select an authorized account</option>
          {queue.accounts.map(a=><option key={a.wholesalerId} value={a.wholesalerId}>{a.name} · {a.wholesalerId}</option>)}
        </select></label>
        {account && <fieldset key={selected} className="grid gap-3" disabled={busy}>
          <p>Current owner: {employee(account.owner)}</p>
          <label>Proposed salesperson<select required className="field" name="candidate" defaultValue="">
            <option value="">Select a team member</option>
            {account.candidates.map(c=><option key={c.userId} value={c.userId}>{employee(c)}</option>)}
          </select></label>
          <label>Reason<textarea required maxLength={2000} name="reason" className="field"/></label>
          <button className="btn btn-primary">{account.owner?'Propose transfer':'Propose assignment'}</button>
        </fieldset>}
      </form>}
      <div className="flex gap-2">{[true,false].map(p=><button key={String(p)} className="btn border" disabled={busy}
        aria-pressed={pending===p} onClick={()=>{setPending(p);setPage(0);}}>{p?'Pending':'All requests'}</button>)}</div>
      {!queue.requests.length && <p>No requests on this page.</p>}
      {queue.requests.map(r=><details className="border-t py-3 text-sm break-words" key={r.publicId}>
        <summary className="cursor-pointer font-semibold">{r.account.name} · {r.operation} · {r.status}</summary>
        <div className="mt-3 space-y-2">
          <p>Request {r.publicId} · Account {r.account.wholesalerId}</p>
          <p>Submitted by {employee(r.manager)} · {date(r.submittedAt)}</p>
          <p>Owner at submission: {employee(r.previousOwner)}</p><p>Proposed owner: {employee(r.target)}</p>
          <p className="whitespace-pre-wrap">Reason: {r.reason}</p>
          {r.decision && <div><p>{r.decision.outcome} {r.decision.actor && 'by '+employee(r.decision.actor)} · {date(r.decision.recordedAt)}</p>
            {r.decision.effectiveAt && <p>Effective date: {date(r.decision.effectiveAt)}</p>}
            {r.decision.rationale && <p>{r.decision.rationale}</p>}</div>}
          {!manager && r.status==='PENDING' && <form onSubmit={e=>{
            e.preventDefault();
            const action=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null)?.value;
            if (action && confirm((action==='approve'?'Approve':'Reject')+' this request for '+r.account.name+'?'))
              void send({action,request:r.publicId,reason:new FormData(e.currentTarget).get('reason')});
          }}>
            <label>Decision reason<textarea required maxLength={2000} name="reason" className="field"/></label>
            <div className="flex gap-2 mt-2"><button className="btn btn-primary" value="approve" disabled={busy}>Approve</button>
              <button className="btn border" value="reject" disabled={busy}>Reject</button></div>
          </form>}
        </div>
      </details>)}
      {(page>0||queue.more) && <div className="flex gap-2">
        <button className="btn border" disabled={!page||busy} onClick={()=>setPage(page-1)}>Previous</button>
        <button className="btn border" disabled={!queue.more||busy} onClick={()=>setPage(page+1)}>Next</button></div>}
    </>}
    </section>
  </>;
}

'use client';

import React, { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react';
import GradientText from './GradientText';
import SpotlightCard from './SpotlightCard';

const CountUp = lazy(() => import('./CountUp'));
const ink = ['#102f38', '#08776b', '#174757'];

export function Mark() {
  return <svg width="34" height="34" aria-hidden="true" viewBox="0 0 40 40" className="shrink-0">
    <path fill="#19b9a3" d="M1 35 17 5h8L10 35z"/>
    <path fill="currentColor" d="m24 9 15 26H29l-10-17z"/>
    <path fill="#46cdb6" d="M16 25h8l-5 10h-8z"/>
  </svg>;
}

const fabric = <svg viewBox="0 0 600 600" preserveAspectRatio="none" className="fabric" aria-hidden="true">
  {Array.from({length: 82}, (_, i) => <path key={i} fill="none" strokeWidth={i % 12 ? 1 : 1.7}
    stroke={i % 12 ? '#71edd0' : '#d4f8df'} opacity={0.22 + (i % 12) / 30}
    d={`M-30 ${156+i*5} C220 ${50+i*8} 310 ${735-i*6} 640 ${34+i*3.6}`} />)}
  {Array.from({length: 40}, (_, i) => <path key={i} fill="none" stroke="#ffdf97" opacity=".48"
    d={`M-20 ${470+i*4} C170 ${182+i*5} 350 ${234+i*6} 640 ${480-i*3}`} />)}
</svg>;

export function AccessFrame({children}: {children: ReactNode}) {
  return <main className="access-frame">
    <div className="access-art">
      <div className="flex items-center gap-2 text-xl font-extrabold tracking-tight"><Mark/>APPARELTECH</div>
      <div className="access-title">Wholesale printing<br/>&amp; machinery<span>.</span></div>
      {fabric}
    </div>
    <div className="access-body">{children}</div>
  </main>;
}

export function AccessTitle({children}: {children: ReactNode}) {
  return <>
    <div className="access-label"><LockKeyhole size={15} aria-hidden="true"/>Secure access</div>
    <h1><GradientText colors={ink} animationSpeed={9} pauseOnHover>{children}</GradientText></h1>
  </>;
}

export function PasswordField(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [visible, show] = useState(false);
  return <span className="password-field">
    <input {...props} type={visible ? 'text' : 'password'}/>
    <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible}
      onClick={() => show(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
  </span>;
}

export function AccessAction({busy, children}: {busy: boolean; children: ReactNode}) {
  return <button className="btn btn-primary w-full" disabled={busy} aria-busy={busy}>
    {children}<ArrowRight size={17} aria-hidden="true"/>
  </button>;
}

export function SessionNote() {
  return <p className="session-note"><ShieldCheck size={19} aria-hidden="true"/>
    New devices require administrator approval. Sessions expire after 12 hours.</p>;
}

export function Highlight({children, className = ''}: {children: ReactNode; className?: string}) {
  return <SpotlightCard theme="light" spotlightColor="#079783" intensity={0.32} flare={false}
    proximity={0} className={'panel highlight ' + className}>{children}</SpotlightCard>;
}

// Only animate whole counts. Use the final value during SSR, for assistive technology
// and while the animation chunk loads. Never interpolate currency or account balances.
export function Count({value}: {value: number}) {
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setAnimate(!query.matches && 'IntersectionObserver' in window);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  if (!animate || !Number.isSafeInteger(value) || value <= 0) return <>{value}</>;
  return <span className="inline-block tabular-nums" style={{minWidth: String(value).length + 'ch'}}>
    <span className="sr-only">{value}</span>
    <span aria-hidden="true"><Suspense fallback={value}>
      <CountUp to={value} duration={0.46} trigger="load" decimals={0}/>
    </Suspense></span>
  </span>;
}

export function StatusBadge({value}: {value: ReactNode}) {
  const key = String(value).toLowerCase();
  const tone = ['completed','approved','active','paid','vip','success'].includes(key) ? 'good'
    : ['overdue','inactive','rejected','revoked','failed','unpaid'].includes(key) ? 'critical'
    : ['pending','partial','scheduled','open','today'].includes(key) ? 'waiting' : 'neutral';
  return <span className={'status-badge ' + tone}>{value}</span>;
}

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' });
export function DueDate({date, status}: {date: string; status: string}) {
  const day = date.slice(0, 10);
  const today = calendar.format(new Date());
  const open = status !== 'Completed' && status !== 'Cancelled';
  return <span className="inline-flex flex-wrap gap-2 items-center">{date}
    {open && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today &&
      <StatusBadge value={day === today ? 'Today' : 'Overdue'}/>}
  </span>;
}

export function DisplaySettings() {
  const [compact, setCompact] = useState(false);
  const [borders, setBorders] = useState(false);
  useEffect(() => {
    setCompact(document.body.classList.contains('compact-tables'));
    setBorders(document.body.classList.contains('strong-borders'));
  }, []);
  return <Highlight>
    <h2 className="font-bold text-sm">CRM display settings</h2>
    <p className="text-xs text-zinc-500 mt-1">Applies to this tab until you reload.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="display-option">Compact table rows
        <input type="checkbox" role="switch" checked={compact} onChange={e => {
          setCompact(e.target.checked);
          document.body.classList.toggle('compact-tables', e.target.checked);
        }}/>
      </label>
      <label className="display-option">Stronger panel borders
        <input type="checkbox" role="switch" checked={borders} onChange={e => {
          setBorders(e.target.checked);
          document.body.classList.toggle('strong-borders', e.target.checked);
        }}/>
      </label>
    </div>
  </Highlight>;
}

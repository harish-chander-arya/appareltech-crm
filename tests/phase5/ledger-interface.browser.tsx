// Synthetic browser harness only. Replaces fetch before mounting the real private shell.
import React from 'react';
import { createRoot } from 'react-dom/client';
import PrivateShell from '../../app/components/workspace/PrivateShell';

const root = createRoot(document.getElementById('root')!);
const sleep = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms));
const summary = { totalDispatched: '90.01', totalReceived: '100.01', totalAllocated: '90.01',
  outstanding: '0.00', advance: '10.00', netBalance: '-10.00', rawOutstanding: '0.00', rawAdvance: '10.00' };
let viewer = { userId: 'synthetic', role: 'Manager' as 'Salesperson' | 'Super Admin' | 'Manager', fullName: 'Fixture' };
const calls: string[] = [];
let wide = 0, payload = 0;
let failure = '', violation = false, revision = 'one';
const card = (name: string) => ({ name, wholesalerId: name, salesperson: 'Fixture', active: true, mobile: 'Synthetic contact',
  address: 'Synthetic address', issues: [], summary, dispatchCount: 51, paymentCount: 51 });
window.fetch = async (input, options) => {
  if (!String(input).startsWith('/api/workspace/wholesalers') || (options?.method ?? 'GET') !== 'GET') {
    violation = true;
    throw new Error('Unexpected request');
  }
  const url = new URL(String(input), 'https://fixture.invalid');
  const query = decodeURIComponent(new Headers(options?.headers).get('X-Record-Search') ?? '');
  const account = url.pathname.split('/')[4];
  const section = url.searchParams.get('section') || (account ? 'overview' : 'list');
  calls.push(section);
  if (failure === section) return new Response(null, { status: 500, headers: { 'X-Ledger-Access': 'same' } });
  if (failure === 'lost-scope') return new Response(null, { status: 500 });
  if (failure === 'cap') return new Response(null, { status: 422 });
  if (failure === 'expired') return new Response(null, { status: 409 });
  if (failure === 'gone') return new Response(null, { status: 404 });
  // Ignore cancellation intentionally to force out-of-order completions.
  if (query === 'slow' || (section === 'overview' && account === 'Slow')) await sleep(900);
  const second = url.searchParams.has('after');
  const page = { viewer, section, revision, accessKey: 'same', accountId: failure === 'wrong-account' ? 'Other' : account ?? null,
    after: url.searchParams.get('after'), dispatch: url.searchParams.get('dispatch'), payment: url.searchParams.get('payment'), readAt: '2026-01-01T00:00:00Z', total: 51, next: second ? null : 'continue', issues: [] };
  if (section === 'list') return Response.json({ ...page, summary, count: 51,
    total: query ? Number(query !== 'none') : 51, next: query ? null : page.next,
    rows: query === 'none' ? [] : query ? [card(query)] : second ? [card('Last')] :
      Array.from({ length: 50 }, (_, i) => card(['Alpha', 'Slow', 'Beta'][i] ?? 'Example' + i)) });
  if (section === 'overview') return Response.json({ ...page, account: card(account) });
  if (failure === 'partial' && section === 'allocations')
    return Response.json({ ...page, total: null, next: null, issues: ['INVALID_ENDPOINT'], rows: [] });
  const rows = Array.from({ length: second ? 1 : 50 }, (_, index) => {
    const n = second ? 51 : index + 1;
    const row = { issues: [], amount: '1.15', rawResidual: '0.00', allocatedAmount: '1.15' };
    if (section === 'dispatches') return { ...row, dispatchId: 'D' + n, dispatchDate: '2026-01-31',
      invoiceNumber: 'Invoice-' + n, description: wide ? 'स'.repeat(980) + ' Batch-' + wide : 'Synthetic shipment', totalAmount: '1.15',
      issues: n === 1 ? ['OVERDRAWN'] : [], rawResidual: n === 1 ? '-0.01' : '0.00', outstanding: '0.00' };
    if (section === 'payments') return { ...row, paymentId: 'P' + n, paymentDate: '2026-01-31',
      reference: 'Receipt-' + n, advanceAmount: '0.00' };
    return { ...row, dispatch: { dispatchId: 'Linked-' + n }, payment: { paymentId: 'P51' } };
  });
  const result = { ...page, rows };
  if (wide) payload = new TextEncoder().encode(JSON.stringify(result)).length;
  return Response.json(result);
};

function check(ok: unknown, message: string) {
  if (!ok) throw new Error(message + ' / ' + calls.slice(-6).join(','));
}
const visible = (text: string) => document.body.innerText.includes(text);
function button(label: string) {
  const el = [...document.querySelectorAll('button')].find(b =>
    b.offsetWidth && (b.getAttribute('aria-label') === label || b.textContent?.trim().startsWith(label)));
  if (!el || el.disabled) throw new Error('Missing action ' + label + ' / ' + document.body.innerText.slice(0, 210));
  return el;
}
async function click(label: string) { button(label).click(); await sleep(90); }
async function search(text: string) {
  const el = document.querySelector('input')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(320);
  if (text !== 'slow') {
    for (let i = 0; i < 30 && document.querySelector('[aria-label="Accounts"]')?.getAttribute('aria-busy') === 'true'; i++)
      await sleep();
  }
}
async function recover(name: string, section: string, retained: string) {
  failure = section;
  await click('Refresh ' + name);
  check(visible('Showing previous results') && visible(retained), 'retention ' + name);
  const retry = button('Retry ' + name);
  failure = '';
  const before = calls.length;
  retry.click(); retry.click();
  await sleep(100);
  check(calls.length === before + 1 && calls.at(-1) === section && !visible('Showing previous results'), 'retry ' + name);
}
function layout() {
  check(document.documentElement.scrollWidth <= innerWidth, 'horizontal overflow ' + innerWidth);
  const mobile = document.querySelector<HTMLElement>('nav[aria-label="Mobile CRM navigation"]')!;
  check((mobile.offsetWidth > 0) === (innerWidth < 1024), 'navigation breakpoint');
  check(!/Add Lead|Record Payment|Create Dispatch|Delete|Edit/.test(document.body.innerText), 'mutation control');
}
async function measurePage() {
  const samples: number[] = [];
  for (wide = 1; wide <= 12; wide++) {
    const refresh = button('Refresh dispatches');
    const start = performance.now();
    refresh.click();
    for (let i = 0; i < 90; i++) {
      await new Promise(requestAnimationFrame);
      if (document.querySelector('[aria-label="dispatches"] article')?.textContent?.includes(' Batch-' + wide)) break;
    }
    const rows = document.querySelectorAll('[aria-label="dispatches"] article');
    check(rows.length === 50 && rows[49].textContent?.includes(' Batch-' + wide), 'wide history render');
    document.body.getBoundingClientRect();
    if (wide > 1) samples.push(performance.now() - start);
    layout();
  }
  wide = 0;
  samples.sort((a,b) => a-b);
  return ' bytes=' + payload + ' median=' + samples[5].toFixed(1) + ' p95=' + samples[10].toFixed(1);
}
async function run() {
  for (const role of ['Super Admin', 'Manager', 'Salesperson'] as const) {
    viewer = { ...viewer, role };
    root.render(<PrivateShell key={role} user={viewer} tab="wholesalers"/>);
    await sleep(750);
    check(visible('Alpha') && visible('Read only'), 'portfolio ' + role + ' ' + document.body.innerText.slice(0, 250));
    layout();
  }
  check(calls.join() === 'list,list,list', 'unexpected preload');
  await recover('portfolio', 'list', 'Alpha');
  await click('Next accounts');
  check(visible('Last'), 'next account');
  await click('Previous accounts');
  await search('slow'); await search('fast'); await sleep(950);
  check(visible('fast') && !visible('slow'), 'search race');
  await search('none');
  check(visible('No accounts'), 'empty results');
  await search('');
  await click('View account Slow'); await click('Portfolio');
  await sleep(200);
  check(document.activeElement?.getAttribute('aria-label') === 'Search accounts', 'focus return');
  await click('View account Alpha');
  await sleep(950);
  check(visible('Alpha') && !visible('Slow') && visible('−₹10.00'), 'account race');
  check(visible('Discrepancy') && visible('−₹0.01') && !calls.includes('payments'), 'warning and lazy loading');
  layout();
  await recover('account', 'overview', 'Alpha');
  await recover('dispatches', 'dispatches', 'Invoice-1');
  const renderStats = await measurePage();
  await click('Next dispatches');
  check(visible('Invoice-51'), 'dispatch paging');
  failure = 'payments';
  await click('payments');
  check(visible('Could not load') && !visible('Showing previous'), 'initial failure');
  failure = '';
  await click('Retry payments');
  await click('Next payments');
  await recover('payments', 'payments', 'Receipt-51');
  await click('Allocations for P51');
  check(document.activeElement?.getAttribute('aria-pressed') === 'true', 'trace focus');
  await click('Next allocations');
  await recover('allocations', 'allocations', 'Linked-51');
  layout();
  await click('dispatches');
  check(visible('Invoice-51'), 'independent dispatch cursor');
  await click('payments');
  check(visible('Receipt-51'), 'independent payment cursor');
  failure = 'gone';
  await click('Refresh account');
  check(visible('unavailable') && !document.body.textContent?.includes('Alpha'), 'scope eviction');
  failure = '';
  await click('Retry portfolio');
  await click('View account Beta');
  check(visible('Beta') && !violation && !location.href.includes('Beta'), 'read-only recovery');
  revision = 'two';
  failure = 'dispatches';
  await click('Refresh account');
  check(!visible('Invoice-1') && visible('Could not load'), 'old history evicted on new revision');
  failure = '';
  await click('Retry dispatches');
  check(visible('Invoice-1'), 'recover new revision');
  revision = 'three';
  await click('Refresh dispatches');
  check(visible('ledger changed') && !visible('Beta'), 'history cannot replace snapshot');
  await click('Retry portfolio');
  await click('View account Alpha');
  failure = 'partial';
  await click('Allocations for D1');
  check(visible('Incomplete allocation breakdown') && visible('one posting only'), 'incomplete trace');
  failure = 'wrong-account';
  await click('Refresh account');
  check(visible('unavailable') && !visible('Alpha'), 'wrong identity');
  failure = '';
  await click('Retry portfolio');
  failure = 'expired';
  await click('Next accounts');
  check(visible('page expired') && !visible('Alpha'), 'continuation reset');
  failure = '';
  await click('Retry portfolio');
  failure = 'cap';
  await click('Refresh portfolio');
  check(visible('Incomplete projection') && !visible('Alpha'), 'cap');
  failure = '';
  await click('Retry portfolio');
  failure = 'lost-scope';
  await click('Refresh portfolio');
  check(visible('unavailable') && !visible('Alpha') && !violation, 'unverified session failure');
  return 'PASS ' + innerWidth + 'px ' + calls.length + ' GETs' + renderStats;
}
run().then(result => parent.postMessage(result, '*')).catch(e => parent.postMessage('FAIL ' + e.message, '*'));

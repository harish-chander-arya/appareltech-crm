'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function SalesDialog({ titleId, busy, close, children }: React.PropsWithChildren<{
  titleId: string; busy: boolean; close: () => void;
}>) {
  const ref = useRef<HTMLDialogElement>(null);
  const [fallback, setFallback] = useState(false);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    try {
      if (!dialog.open) dialog.showModal();
    } catch {
      setFallback(true);
      return;
    }
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  useLayoutEffect(() => {
    if (!fallback) return;
    const previous = document.activeElement;
    const overlay = document.getElementById(titleId)?.closest<HTMLElement>('[role="dialog"]');
    overlay?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, [fallback]);

  if (fallback) return createPortal(
    <div role="dialog" aria-modal="true" tabIndex={-1} aria-labelledby={titleId}
      className="fixed inset-0 z-50 bg-black/40 p-4 grid place-items-center"
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) close();
        if (event.key !== 'Tab') return;
        const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(
          'input:enabled,select:enabled,textarea:enabled,button:enabled')];
        const first = focusable[0], last = focusable.at(-1);
        if (event.target === event.currentTarget || event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}>{children}</div>, document.body);
  return <dialog ref={ref} aria-labelledby={titleId}
    className="rounded-2xl w-[92vw] max-w-xl p-0 backdrop:bg-black/40"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>{children}</dialog>;
}

import React from 'react';

export function Loading() {
  return <div role="status" className="panel skeleton p-6 text-sm">Loading workspace…</div>;
}

export function ReadError({ retry }: { retry: () => void }) {
  return <div role="alert" className="panel p-3 text-sm text-rose-700 mb-4">
    Could not refresh this view. <button type="button" className="btn border" onClick={retry}>Retry read</button>
  </div>;
}

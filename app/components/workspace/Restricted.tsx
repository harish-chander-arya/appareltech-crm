'use client';

import React, { useState } from 'react';
import { command } from './commands';

export default function Restricted() {
  const [failed, setFailed] = useState(false);
  return <main className="panel m-6 space-y-4 p-6">
    <p role="alert">{failed ? 'Sign out failed. Please retry.' : 'Verified account access unavailable.'}</p>
    <a className="btn border" href="/dashboard">Dashboard</a>
    <a className="btn border" href="/ownership">Ownership requests</a>
    <button className="btn border" onClick={async () => {
      try { await command('auth/logout'); window.location.replace('/'); }
      catch { setFailed(true); }
    }}>Sign out</button>
  </main>;
}

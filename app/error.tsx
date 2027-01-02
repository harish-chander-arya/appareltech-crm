'use client';

export default function CrmError({ reset }: { reset: () => void }) {
  return <main className="min-h-screen grid place-items-center p-5">
    <section role="alert" className="panel p-6 space-y-3">
      <h1 className="font-bold">Unable to display this CRM page</h1>
      <p>Check the latest records before repeating a save.</p>
      <button className="btn btn-primary" onClick={reset}>Try again</button>
    </section>
  </main>;
}

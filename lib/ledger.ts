type Entry = { id: string; paise: number };

// Both lists must be oldest first. Unused payments carry forward as advances.
export function allocateFIFO(dispatches: Entry[], payments: Entry[]) {
  const allocations: { dispatchId: string; paymentId: string; paise: number }[] = [];
  let index = 0;
  let due = dispatches[index]?.paise;
  for (const payment of payments) {
    let credit = payment.paise;
    while (credit > 0 && index < dispatches.length) {
      const paise = Math.min(credit, due);
      if (paise > 0) allocations.push({ dispatchId: dispatches[index].id, paymentId: payment.id, paise });
      credit -= paise;
      due -= paise;
      if (!due) due = dispatches[++index]?.paise;
    }
  }
  return allocations;
}

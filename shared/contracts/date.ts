export function businessDate(value: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    throw new RangeError('Expected YYYY-MM-DD');
  }
  const utc = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) {
    throw new RangeError('Invalid calendar date');
  }
  return value;
}

const india = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function indiaDay(instant: Date): string {
  return businessDate(india.format(instant));
}

export function period(from: string, to: string) {
  if (businessDate(from) >= businessDate(to)) throw new RangeError('Empty or reversed period');
  return { from, to }; // Half-open calendar interval
}

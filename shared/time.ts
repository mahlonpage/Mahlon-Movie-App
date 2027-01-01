import type { LocalTime } from './types.ts';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

export function nyNow(d = new Date()): LocalTime {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Calendar-day number, independent of time zone. */
export const dayNumber = (date: string) => Date.parse(date.slice(0, 10) + 'T00:00Z') / 86_400_000;
export const addDays = (date: string, n: number) =>
  new Date((dayNumber(date) + n) * 86_400_000).toISOString().slice(0, 10);
/** 0 = Sunday */
export const weekday = (date: string) => new Date(date.slice(0, 10) + 'T00:00Z').getUTCDay();

/** Updates run from 8am until 8pm in New York; theaters rarely post anything overnight. */
export const isOpen = (d: Date) => { const h = +nyNow(d).slice(11, 13); return h >= 8 && h < 20; };
/** Hours between two moments, counting only those when updates run, so the night never looks like an outage. */
export function openHours(from: number, to: number): number {
  const step = 900_000, start = Math.max(from, to - 14 * 86_400_000);
  let n = 0;
  for (let t = start; t < to; t += step) if (isOpen(new Date(t))) n += Math.min(step, to - t);
  return n / 3_600_000;
}

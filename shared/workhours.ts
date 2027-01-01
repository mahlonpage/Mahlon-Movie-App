import { addDays, weekday } from './time.ts';
import type { Schedule } from './types.ts';

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

function nth(y: number, m: number, wd: number, n: number): string {
  const first = weekday(iso(y, m, 1));
  return iso(y, m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
}
function lastMonday(y: number, m: number): string {
  const last = iso(y, m + 1, 0);
  return addDays(last, -((weekday(last) + 6) % 7));
}
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return iso(y, Math.floor(n / 31), (n % 31) + 1);
}
function observed(date: string, saturdayMoves = true): string | null {
  const w = weekday(date);
  if (w === 0) return addDays(date, 1);
  if (w === 6) return saturdayMoves ? addDays(date, -1) : null;
  return date;
}

const cache = new Map<number, Set<string>>();
/** Full-day NYSE closures. A Saturday New Year's Day is not observed on the Friday before. */
export function marketHolidays(y: number): Set<string> {
  let s = cache.get(y);
  if (!s) {
    s = new Set([
      observed(iso(y, 1, 1), false), nth(y, 1, 1, 3), nth(y, 2, 1, 3), addDays(easter(y), -2),
      lastMonday(y, 5), observed(iso(y, 6, 19)), observed(iso(y, 7, 4)), nth(y, 9, 1, 1),
      nth(y, 11, 4, 4), observed(iso(y, 12, 25)),
    ].filter((x): x is string => x !== null));
    cache.set(y, s);
  }
  return s;
}

const minute = (date: string, time: string) => Date.parse(`${date}T${time}Z`) / 60_000;

/** Whether any of a film falls during work. Without a runtime, only its start counts. */
export function inWorkHours(start: string, runtime: number | null, { on, holidays, days }: Schedule): boolean {
  if (!on) return false;
  const begins = minute(start.slice(0, 10), start.slice(11)), ends = begins + (runtime || 1);
  // A night shift belongs to the day it starts, and a late film can run into the next day's work.
  return [-1, 0, 1].some((n) => {
    const day = addDays(start, n), shift = days[weekday(day)];
    if (!shift || (holidays && marketHolidays(+day.slice(0, 4)).has(day))) return false;
    const from = minute(day, shift.from), to = minute(shift.to > shift.from ? day : addDays(day, 1), shift.to);
    return begins < to && ends > from;
  });
}

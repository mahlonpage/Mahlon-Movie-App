import { addDays, weekday } from './time.ts';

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

/** Starts Mon-Fri from 9:00am up to, not including, 5:00pm, unless the market is closed that day. */
export function inWorkHours(start: string): boolean {
  const w = weekday(start), t = start.slice(11);
  return w >= 1 && w <= 5 && t >= '09:00' && t < '17:00' && !marketHolidays(+start.slice(0, 4)).has(start.slice(0, 10));
}

import type { Screening } from './types.ts';
import { addDays, weekday } from './time.ts';

/** '' = any day, 'weekend', or one date (YYYY-MM-DD) */
export type When = string;

/** The current or next weekend: Friday from 5pm through Sunday. */
export function inWeekend(start: string, now: string): boolean {
  const w = weekday(now), saturday = addDays(now, w === 0 ? -1 : 6 - w), day = start.slice(0, 10);
  return day === saturday || day === addDays(saturday, 1) || (day === addDays(saturday, -1) && start.slice(11) >= '17:00');
}
export const inWhen = (start: string, when: When, now: string) =>
  !when || (when === 'weekend' ? inWeekend(start, now) : start.startsWith(when));

/** Tickets can still be had, online or at the box office. */
export const canGo = (s: Screening) => s.availability === 'available' || s.availability === 'boxoffice';

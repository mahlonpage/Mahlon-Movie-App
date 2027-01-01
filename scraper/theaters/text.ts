import { createHash } from 'node:crypto';
import type { LocalTime } from '../../shared/types.ts';
import { dayNumber, weekday } from '../../shared/time.ts';

/** Reading dates, times and special attributes out of theater listings. */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
/** A short fingerprint, to notice when a listing changes. */
export const fingerprint = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);

/** "Fri Jan 1" has no year: choose the nearest one, preferring the year whose weekday agrees. */
export function parseDate(text: string, now: LocalTime): string | null {
  const m = text.toLowerCase().match(/(?:\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+)?\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/);
  if (!m) return null;
  const make = (y: number) => `${y}-${String(MONTHS.indexOf(m[2]!) + 1).padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  if (m[4]) return make(+m[4]);
  const y = +now.slice(0, 4);
  const cost = (d: string) =>
    Math.abs(dayNumber(d) - dayNumber(now)) + (m[1] && weekday(d) !== DAYS.indexOf(m[1]) ? 200 : 0);
  return [y - 1, y, y + 1].map(make).filter((d) => !Number.isNaN(dayNumber(d))).sort((a, b) => cost(a) - cost(b))[0] ?? null;
}

/** "at 7:00" in event blurbs omits am/pm; the theater's day runs from about 10am to midnight. */
export function parseTime(text: string): string | null {
  const m = text.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?/i);
  if (!m) return null;
  let h = +m[1]! % 12;
  const pm = m[3] ? m[3].toLowerCase() === 'pm' : +m[1]! < 10 || +m[1]! === 12;
  if (pm) h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** Puts up with the odd gap, but a source missing many showtimes counts as broken, so its last good copy is kept. */
export function checkGaps(name: string, missing: string[], all: number): void {
  if (missing.length > all / 10) throw new Error(`${name}: ${missing.length} of ${all} listed showtimes could not be read; its site may have changed`);
  if (missing.length) console.warn(`${name}: could not read ${missing.join(', ')}`);
}

export function attrsFrom(text: string): string[] {
  const has: [string, RegExp][] = [
    ['35mm', /\b35\s?mm\b/i], ['70mm', /\b70\s?mm\b/i], ['16mm', /\b16\s?mm\b/i],
    ['4K', /\b4K\b/i], ['IMAX', /\bimax\b/i], ['3D', /\b3-?D\b/],
    ['Q&A', /\bQ\s?(&|and)\s?A\b/i], ['Intro', /\bintro(duction|duced)?\b/i],
    ['Guest', /\bin[- ]person\b/i], ['Open captions', /\bopen[- ]caption/i],
    ['Live music', /\blive (piano|music|score|accompaniment|organ)\b|\b(piano|musical) accompaniment\b/i], ['Atmos', /\batmos\b/i],
    ['Free', /\b(complimentary tickets|free (screening|admission)|for free)\b/i],
  ];
  return has.filter(([, re]) => re.test(text)).map(([a]) => a);
}

/** "Friday, January 8 - Saturday, January 9, 2027": only the last date carries the year. */
export function openingDate(text: string, now: LocalTime): string | null {
  const year = text.match(/\b(20\d{2})\b/)?.[1];
  const first = parseDate(text.split(/\s[-–]\s/)[0]!, now);
  if (!first || !year) return first;
  const guess = `${year}${first.slice(4)}`;
  const end = parseDate(text.split(/\s[-–]\s/).at(-1)!, now);
  return end && guess > end ? `${+year - 1}${first.slice(4)}` : guess;
}

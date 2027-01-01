import type { Alert } from './notify.ts';

export interface Status { checkedAt: string | null; error: string | null; warned: boolean }

/**
 * Records whether a source worked. Returns one alert once it has gone `graceHours` without working,
 * and one more when it recovers. Measuring from the last success means a weekly schedule warns on
 * its first failure, while a 15-minute one rides out short outages.
 */
export function report(all: Record<string, Status>, id: string, name: string, error: string | null, opts: {
  graceHours: number; now?: number; okAt?: string; click?: string;
}): Alert[] {
  const now = opts.now ?? Date.now();
  const s = (all[id] ??= { checkedAt: null, error: null, warned: false });
  s.error = error;
  if (!error) {
    const recovered = s.warned;
    s.checkedAt = opts.okAt ?? new Date(now).toISOString();
    s.warned = false;
    return recovered ? [{ title: `${name} is working again`, message: 'No action needed.', click: opts.click }] : [];
  }
  console.warn(`${name}: ${error}`);
  const hours = s.checkedAt ? (now - Date.parse(s.checkedAt)) / 3_600_000 : Infinity;
  if (s.warned || hours < opts.graceHours) return [];
  s.warned = true;
  const last = s.checkedAt ? `Last worked ${new Date(s.checkedAt).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })}.` : 'It has not worked yet.';
  return [{ title: `Movie app problem: ${name}`, message: `${error}\n${last}`, click: opts.click }];
}

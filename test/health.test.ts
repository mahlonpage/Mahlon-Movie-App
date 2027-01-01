import { expect, it } from 'vitest';
import { report, type Status } from '../scraper/health.ts';
import { isOpen, openHours } from '../shared/time.ts';

// New York times on a winter day; "+1" is the next day.
const at = (s: string) => Date.parse(`2027-01-0${s.startsWith('+1') ? 6 : 5}T${s.replace('+1 ', '')}:00-05:00`);
const run = (s: Record<string, Status>, error: string | null, when: string) => report(s, 'ifc', 'IFC', error, { graceHours: 3, now: at(when) }).map((a) => a.title);

it('rides out short outages, warns once, then reports recovery once', () => {
  const s: Record<string, Status> = {};
  expect([run(s, null, '09:00'), run(s, 'down', '10:00'), run(s, 'down', '12:15'), run(s, 'down', '13:00'), run(s, null, '14:00'), run(s, null, '15:00')])
    .toEqual([[], [], ['Movie app problem: IFC'], [], ['IFC is working again'], []]);
});
it('does not mistake the night for an outage', () => {
  const s: Record<string, Status> = {};
  run(s, null, '19:49');
  expect(run(s, 'down', '+1 08:04')).toEqual([]);
  expect(run(s, 'down', '+1 11:04')).toHaveLength(1);
});
it('warns at once if it never worked', () => {
  expect(run({}, 'down', '09:00')).toHaveLength(1);
});
it('knows the day in winter and summer', () => {
  const open = (s: string) => isOpen(new Date(s));
  expect(['2027-01-05T12:49Z', '2027-01-05T13:04Z', '2027-01-06T00:49Z', '2027-01-06T01:04Z'].map(open)).toEqual([false, true, true, false]);
  expect(['2027-07-05T11:49Z', '2027-07-05T12:04Z', '2027-07-05T23:49Z', '2027-07-06T00:04Z'].map(open)).toEqual([false, true, true, false]);
  expect(openHours(at('19:00'), at('+1 09:00'))).toBeCloseTo(2);
});

import { expect, it } from 'vitest';
import { inWeekend, inWhen } from '../shared/when.ts';

it('counts Friday evening to Sunday as the weekend, seen from any day', () => {
  const shows = ['2027-01-08T16:59', '2027-01-08T17:00', '2027-01-09T11:00', '2027-01-10T21:00', '2027-01-11T19:00'];
  for (const now of ['2027-01-04T09:00', '2027-01-08T12:00', '2027-01-09T12:00', '2027-01-10T12:00'])
    expect(shows.map((s) => inWeekend(s, now))).toEqual([false, true, true, true, false]);
  expect(inWeekend('2027-01-09T11:00', '2027-01-11T09:00')).toBe(false);
});
it('filters by any day or one day', () => {
  expect(['', '2027-01-09', '2027-01-10'].map((w) => inWhen('2027-01-09T11:00', w, '2027-01-04T09:00'))).toEqual([true, true, false]);
});

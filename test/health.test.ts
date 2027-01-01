import { expect, it } from 'vitest';
import { report, type Status } from '../scraper/health.ts';

const H = 3_600_000;
const run = (s: Record<string, Status>, error: string | null, hours: number) => report(s, 'ifc', 'IFC', error, { graceHours: 6, now: hours * H }).map((a) => a.title);

it('rides out short outages, warns once, then reports recovery once', () => {
  const s: Record<string, Status> = {};
  expect([run(s, null, 0), run(s, 'down', 1), run(s, 'down', 7), run(s, 'down', 8), run(s, null, 9), run(s, null, 10)])
    .toEqual([[], [], ['Movie app problem: IFC'], [], ['IFC is working again'], []]);
});
it('warns on the first failure when runs are weekly, or it never worked', () => {
  const s: Record<string, Status> = {};
  run(s, null, 0);
  expect(run(s, 'down', 168)).toHaveLength(1);
  expect(run({}, 'down', 0)).toHaveLength(1);
});

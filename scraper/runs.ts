import type { Film, LocalTime } from '../shared/types.ts';
import { addDays } from '../shared/time.ts';

/** When each film's current run was first listed, and when it was last still listed, by film key and source id. */
export type Runs = Record<string, { since: LocalTime; last: LocalTime }>;
/** A run is over once nothing has been listed for this many days. */
const GAP = 30;

/** Marks each film with the start of its current run, so hiding it lasts for that run only. */
export function trackRuns(films: Film[], runs: Runs | undefined, now: LocalTime): Runs {
  const over = addDays(now, -GAP);
  const next: Runs = Object.fromEntries(Object.entries(runs ?? {}).filter(([, r]) => r.last.slice(0, 10) >= over));
  for (const f of films) {
    if (!f.screenings.some((s) => s.start >= now)) continue;
    // A film's key changes once TMDB knows it, and its page can move, so any one of them carries the run on.
    const ids = [f.key, ...f.sources.map((s) => s.id)];
    // Nothing was tracked before the first time, so what is playing then has been since it was first seen.
    f.runSince = ids.flatMap((id) => next[id]?.since ?? []).sort()[0] ?? (runs ? now : f.firstSeen);
    for (const id of ids) next[id] = { since: f.runSince, last: now };
  }
  return next;
}

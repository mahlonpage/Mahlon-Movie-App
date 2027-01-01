import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Config, FilmsFile, LetterboxdFile, ListsFile } from '../shared/types.ts';
import { withDefaults } from '../shared/config.ts';
import { personal } from '../shared/rules.ts';
import { addDays, nyNow } from '../shared/time.ts';
import { updateLists } from './mdblist.ts';
import { merge, sourceId } from './merge.ts';
import { detect, send, summarize, type Alert, type Seen } from './notify.ts';
import { theaters, type PageCache } from './theaters/index.ts';
import { hasTmdb, match, type TmdbMatch } from './tmdb.ts';

interface Status { checkedAt: string | null; error: string | null; failingSince: string | null; warned: boolean }
interface State {
  pages: Record<string, PageCache>;
  tmdb: Record<string, TmdbMatch & { override?: number }>;
  seen: Seen;
  /** Theaters whose first, silent run is done. */
  seeded: string[];
  status: Record<string, Status>;
  outbox: Alert[];
  /** source id -> when it first appeared but could not yet be looked up */
  waiting: Record<string, string>;
}

const DIR = process.env.DATA_DIR ?? '.data';
const APP_URL = process.env.APP_URL;
mkdirSync(DIR, { recursive: true });
const load = <T>(name: string): T | null => {
  const p = join(DIR, name);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) as T : null;
};
const save = (name: string, v: unknown) => writeFileSync(join(DIR, name), JSON.stringify(v, null, 1) + '\n');
const hoursSince = (iso?: string | null) => (iso ? (Date.now() - Date.parse(iso)) / 3_600_000 : Infinity);

const savedConfig = load<Config>('config.json');
const config = withDefaults(savedConfig);
if (!savedConfig) save('config.json', config);

const state: State = {
  pages: {}, tmdb: {}, seen: { films: {}, screenings: {} }, seeded: [], status: {}, outbox: [], waiting: {},
  ...load<State>('state.json'),
};
const now = nyNow();
const alerts: Alert[] = [];

function report(id: string, name: string, error: string | null, ok: boolean) {
  const s = (state.status[id] ??= { checkedAt: null, error: null, failingSince: null, warned: false });
  s.error = error;
  if (ok) { s.checkedAt = new Date().toISOString(); s.failingSince = null; s.warned = false; return; }
  console.warn(`${name}: ${error}`);
  s.failingSince ??= new Date().toISOString();
  if (!s.warned && hoursSince(s.failingSince) >= 24) {
    s.warned = true;
    alerts.push({ title: `${name} has not updated for a day`, message: error ?? '', click: APP_URL });
  }
}

// 1. Theaters. A few minutes of slack, because GitHub's timer drifts.
const active = theaters.filter((t) => config.theaters[t.id]?.enabled);
for (const t of active) {
  if (hoursSince(state.status[t.id]?.checkedAt) * 60 < config.theaters[t.id]!.everyMinutes - 5) continue;
  try {
    state.pages[t.id] = await t.fetch(state.pages[t.id] ?? {}, now);
    report(t.id, t.name, null, true);
  } catch (e) {
    report(t.id, t.name, (e as Error).message, false);
  }
}
const sources = active.flatMap((t) => Object.values(state.pages[t.id] ?? {}).map((p) => p.film));

// 2. TMDB matches: weekly when matched, daily when not, at once when you correct one.
if (!hasTmdb) console.warn('TMDB_API_KEY is not set: no posters or list matching');
else for (const f of sources) {
  const id = sourceId(f), old = state.tmdb[id], override = config.matches[id];
  if (old && old.override === override && (!old.id || old.rating !== undefined) && hoursSince(old.checkedAt) < (old.id ? 168 : 24)) continue;
  try {
    state.tmdb[id] = { ...await match(f, override), override };
  } catch (e) { console.warn(`tmdb ${id}: ${(e as Error).message}`); }
}

// 3. Lists from MDBList, daily. My Letterboxd export is uploaded from the app, so it is only read here.
const lists = await updateLists(config.lists, load<ListsFile>('lists.json') ?? {});
save('lists.json', lists);
const lb = load<LetterboxdFile>('letterboxd.json');

// 4. Merge. Films present on a theater's first run count as new from their opening date, not from today.
const films = merge(sources, state.tmdb, (id, f) => {
  const seen = state.seen.films[id];
  if (seen) return seen;
  return !state.seeded.includes(f.theater) && f.opens && f.opens < now.slice(0, 10) ? `${f.opens}T00:00` : now;
});
const ctx = { config, me: personal(lb, lists, config), now };

// 5. Alerts. Hold a new film back (up to 6 hours) while TMDB is failing, so that
// "on my watchlist" is judged on real data instead of being missed for good.
const ready = (id: string) => {
  if (!hasTmdb || state.seen.films[id] || state.tmdb[id]) { delete state.waiting[id]; return true; }
  return hoursSince(state.waiting[id] ??= new Date().toISOString()) > 6;
};
for (const t of active) {
  const mine = films.filter((f) => f.sources.some((s) => s.theater === t.id));
  const first = !state.seeded.includes(t.id);
  if (first) for (const f of mine) for (const s of f.sources) state.seen.films[s.id] ??= f.firstSeen;
  alerts.push(...detect(first ? mine : mine.filter((f) => f.sources.every((s) => ready(s.id))), state.seen, ctx, first));
  if (first && mine.length) state.seeded.push(t.id);
}
const topic = process.env.NTFY_TOPIC?.trim();
if (process.env.TEST_ALERT === 'true') alerts.unshift({ title: 'Movie app test', message: 'Alerts are working.', click: APP_URL });
if (topic) state.outbox = await send([...state.outbox, ...summarize(alerts, APP_URL)], topic);
else if (alerts.length) console.warn(`NTFY_TOPIC is not set: dropped ${alerts.length} alert(s)`);

// 6. Forget what is long over, then save.
const live = new Set(sources.map(sourceId));
const yesterday = addDays(now, -1);
for (const id of Object.keys(state.tmdb)) if (!live.has(id)) delete state.tmdb[id];
for (const id of Object.keys(state.waiting)) if (!live.has(id)) delete state.waiting[id];
const current = new Set(films.flatMap((f) => f.screenings.map((s) => s.id)));
for (const id of Object.keys(state.seen.screenings)) if (!current.has(id)) delete state.seen.screenings[id];
// A film gone for 120 days counts as new if it comes back.
for (const [id, at] of Object.entries(state.seen.films)) if (!live.has(id) && at.slice(0, 10) < addDays(now, -120)) delete state.seen.films[id];

const file: FilmsFile = {
  updatedAt: new Date().toISOString(),
  theaters: active.map((t) => ({ id: t.id, name: t.name, checkedAt: state.status[t.id]?.checkedAt ?? null, error: state.status[t.id]?.error ?? null })),
  films: films.map((f) => ({ ...f, screenings: f.screenings.filter((s) => s.start >= yesterday) })),
};
save('films.json', file);
save('state.json', state);
console.log(`${films.length} films, ${current.size} screenings, ${alerts.length} alert(s), ${state.outbox.length} unsent`);

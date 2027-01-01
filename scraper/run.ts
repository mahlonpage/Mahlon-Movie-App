import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Averages, Config, DiaryFile, FilmsFile, LetterboxdFile, ListsFile } from '../shared/types.ts';
import { allLists, withDefaults } from '../shared/config.ts';
import { personal } from '../shared/rules.ts';
import { addDays, isOpen, nyNow } from '../shared/time.ts';
import { updateLists } from './mdblist.ts';
import type { Sealed } from '../shared/seal.ts';
import { updateAverages } from './averages.ts';
import { updateDiary } from './feed.ts';
import { report, type Status } from './health.ts';
import { merge, sourceId } from './merge.ts';
import { trackRuns, type Runs } from './runs.ts';
import { appUrl, detect, seed, send, summarize, type Alert, type Seen } from './notify.ts';
import { theaters, type PageCache } from './theaters/index.ts';
import { checkTmdb, hasTmdb, match, MATCHER, type TmdbMatch } from './tmdb.ts';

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
  runs?: Runs;
}

// The timer is in UTC and can run late, so it covers a little more than the day. Runs started by hand always go ahead.
if (process.env.GITHUB_EVENT_NAME === 'schedule' && !isOpen(new Date())) {
  console.log('Outside 8am to 8pm in New York; nothing to do.');
  process.exit(0);
}

const DIR = process.env.DATA_DIR ?? '.data';
const APP_URL = appUrl(process.env.GITHUB_REPOSITORY);
const RUNS_URL = process.env.RUNS_URL;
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

const check = (id: string, name: string, error: string | null, graceHours: number, okAt?: string) =>
  alerts.push(...report(state.status, id, name, error, { graceHours, okAt, click: RUNS_URL ?? APP_URL }));

// 1. Theaters. A few minutes of slack, because GitHub's timer drifts.
const active = theaters.filter((t) => config.theaters[t.id]?.enabled);
// They are separate sites, so read them side by side.
await Promise.all(active.map(async (t) => {
  if (hoursSince(state.status[t.id]?.checkedAt) * 60 < config.theaters[t.id]!.everyMinutes - 5) return;
  try {
    state.pages[t.id] = await t.fetch(state.pages[t.id] ?? {}, now);
    check(t.id, t.name, null, 3);
  } catch (e) {
    check(t.id, t.name, (e as Error).message, 3);
  }
}));
const sources = active.flatMap((t) => Object.values(state.pages[t.id] ?? {}).map((p) => p.film));

// 2. TMDB matches: weekly when matched, daily when not, at once when you correct one.
if (hasTmdb) for (const f of sources) {
  const id = sourceId(f), old = state.tmdb[id], override = config.matches[id];
  const doubtful = old && !override && (!old.id || old.uncertain) && old.matcher !== MATCHER;
  if (old && !doubtful && old.override === override && (!old.id || old.rating !== undefined) && hoursSince(old.checkedAt) < (old.id ? 168 : 24)) continue;
  try {
    state.tmdb[id] = { ...await match(f, override), override };
  } catch (e) { console.warn(`tmdb ${id}: ${(e as Error).message}`); }
}

check('tmdb', 'TMDB', await checkTmdb(), 3);

// 3. Lists from MDBList, daily. My Letterboxd export is uploaded from the app, so it is only read here.
const lists = await updateLists(allLists(config), load<ListsFile>('lists.json') ?? {});
save('lists.json', lists);
for (const l of allLists(config)) check(`list:${l.url}`, `${l.label} list`, lists[l.url]!.error, 24, lists[l.url]!.checkedAt);
for (const id of Object.keys(state.status)) if (id.startsWith('list:') && !(id.slice(5) in lists)) delete state.status[id];
const lb = load<LetterboxdFile>('letterboxd.json');
let diary: DiaryFile | null = null;
if (/^\w+$/.test(config.letterboxdUser)) {
  diary = await updateDiary(config.letterboxdUser, load<DiaryFile>('diary.json'));
  save('diary.json', diary);
  check('feed', 'Letterboxd feed', diary.error, 24, diary.checkedAt);
}

// Letterboxd averages, saved encrypted. Optional: without the secret the app shows TMDB's. The file is still made,
// empty, because its key is also how a new device comes to read the tickets.
const mdbKey = process.env.MDBLIST_API_KEY?.trim();
let averages: Averages | null = null;
const secret = mdbKey || process.env.TMDB_API_KEY?.trim();
if (secret) {
  const wanted = new Map((mdbKey ? sources : []).map((f) => state.tmdb[sourceId(f)]).filter((m) => m?.id).map((m) => [m!.id!, { id: m!.id!, year: m!.year ?? null }]));
  const r = await updateAverages([...wanted.values()], secret, config.devices, load<Sealed>('ratings.json'));
  averages = r.averages;
  if (r.file) save('ratings.json', r.file);
  if (r.asked) check('averages', 'Letterboxd averages', r.error, 60);
  console.log(`Letterboxd averages: ${Object.values(r.averages).filter((a) => a.rating !== null).length} of ${wanted.size} films, ${r.asked} looked up, ${config.devices.length} device(s)`);
}

// 4. Merge. Films present on a theater's first run count as new from their opening date, not from today.
const films = merge(sources, state.tmdb, (id, f) => {
  const seen = state.seen.films[id];
  if (seen) return seen;
  return !state.seeded.includes(f.theater) && f.opens && f.opens < now.slice(0, 10) ? `${f.opens}T00:00` : now;
});
state.runs = trackRuns(films, state.runs, now);
const ctx = { config, me: personal(lb, lists, config, diary, averages), now };

// 5. Alerts. Hold a new film back (up to 6 hours) while TMDB is failing, so that
// "on my watchlist" is judged on real data instead of being missed for good.
const ready = (id: string) => {
  if (!hasTmdb || state.seen.films[id] || state.tmdb[id]) { delete state.waiting[id]; return true; }
  return hoursSince(state.waiting[id] ??= new Date().toISOString()) > 6;
};
// A theater's first run is taken in silently, so adding one doesn't announce its whole calendar.
for (const t of active) {
  if (state.seeded.includes(t.id) || !sources.some((f) => f.theater === t.id)) continue;
  seed(films, t.id, state.seen, now);
  state.seeded.push(t.id);
}
alerts.push(...detect(films.filter((f) => f.sources.every((s) => ready(s.id))), state.seen, ctx));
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
for (const seen of [state.seen.films, state.seen.onSale ?? {}])
  for (const [id, at] of Object.entries(seen)) if (!live.has(id) && at.slice(0, 10) < addDays(now, -120)) delete seen[id];

const file: FilmsFile = {
  updatedAt: new Date().toISOString(),
  theaters: active.map((t) => ({ id: t.id, name: t.name, checkedAt: state.status[t.id]?.checkedAt ?? null, error: state.status[t.id]?.error ?? null })),
  films: films.map((f) => ({ ...f, screenings: f.screenings.filter((s) => s.start >= yesterday) })),
};
save('films.json', file);
save('state.json', state);
console.log(`${films.length} films, ${current.size} screenings, ${alerts.length} alert(s), ${state.outbox.length} unsent`);

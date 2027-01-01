import type { Averages } from '../shared/types.ts';
import { dataKey, open, seal, type Device, type Sealed } from '../shared/seal.ts';
import { sleep } from './http.ts';

/** Harakiri, among Letterboxd's highest rated. Sent with every batch to tell which scale the answers use. */
export const REFERENCE = 14537;
const BATCH = 9; // plus the reference: free keys may ask for 10 at a time

/** Ratings out of 5 by TMDB id, from one MDBList answer. */
export function parseAverages(json: any): Record<string, number> {
  const raw: Record<string, number> = {};
  for (const r of json?.ratings ?? []) {
    const id = r?.id ?? r?.tmdbid ?? r?.tmdb_id, v = Number(r?.rating ?? r?.value ?? r?.score);
    if (id != null && v > 0) raw[id] = v;
  }
  const ref = raw[REFERENCE];
  if (!ref) throw new Error('MDBList sent ratings in a form the app does not understand.');
  const scale = ref > 10 ? 20 : ref > 5 ? 2 : 1;
  return Object.fromEntries(Object.entries(raw).map(([id, v]) => [id, Math.round((v / scale) * 100) / 100]));
}

async function ask(ids: number[], key: string): Promise<Record<string, number>> {
  for (let attempt = 0; ; attempt++) {
    // Errors name only the status: the address contains the key.
    const r = await fetch(`https://api.mdblist.com/rating/movie/letterboxd?apikey=${encodeURIComponent(key)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'tmdb', ids: [REFERENCE, ...ids] }), signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    if (r?.ok) return parseAverages(await r.json());
    if (r?.status === 401 || r?.status === 403) throw new Error('MDBList refused the MDBLIST_API_KEY secret.');
    if (attempt >= 2) throw new Error(r ? `MDBList answered with an error (${r.status}).` : 'MDBList could not be reached.');
    await sleep(2000 * (attempt + 1));
  }
}

/** New films' averages still move; old ones hardly do. */
export function isDue(entry: Averages[string] | undefined, year: number | null, now: number): boolean {
  if (!entry) return true;
  const recent = !year || year >= new Date(now).getUTCFullYear() - 1;
  return now - Date.parse(entry.at) > (recent || entry.rating === null ? 2 : 6) * 86_400_000 - 3_600_000;
}

export async function updateAverages(films: { id: number; year: number | null }[], secret: string, devices: Device[], old: Sealed | null):
  Promise<{ averages: Averages; file: Sealed | null; error: string | null; asked: number }> {
  const key = await dataKey(secret);
  // A replaced secret cannot open the old file; start again.
  const had: Averages = old ? await open<Averages>(old, key).catch(() => ({})) : {};
  const averages: Averages = Object.fromEntries(films.filter((f) => had[f.id]).map((f) => [f.id, had[f.id]!]));
  const due = films.filter((f) => isDue(had[f.id], f.year, Date.now()));
  let error: string | null = null;
  for (let i = 0; i < due.length && !error; i += BATCH) {
    const ids = due.slice(i, i + BATCH).map((f) => f.id);
    try {
      const got = await ask(ids, secret);
      const at = new Date().toISOString();
      for (const id of ids) averages[id] = { rating: got[id] ?? null, at };
    } catch (e) { error = (e as Error).message; }
  }
  const same = old && JSON.stringify(had) === JSON.stringify(averages)
    && Object.keys(old.keys).sort().join() === devices.map((d) => d.id).sort().join();
  return { averages, error, asked: due.length, file: same ? null : await seal(averages, key, devices) };
}

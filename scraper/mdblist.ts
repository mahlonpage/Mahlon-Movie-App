import type { Config, ListsFile } from '../shared/types.ts';
import { listUrl } from '../shared/config.ts';
import { get } from './http.ts';

/** TMDB ids of the movies in a public MDBList list. */
export function parseList(json: unknown): number[] {
  if (!Array.isArray(json)) throw new Error('This list could not be read. Is it public?');
  return json.filter((x) => x?.mediatype === 'movie' && Number.isInteger(x.id)).map((x) => x.id as number);
}

/** Refreshes each list once a day, or hourly while it fails. A list that fails keeps its last good copy. */
export async function updateLists(lists: Config['lists'], old: ListsFile): Promise<ListsFile> {
  const out: ListsFile = {};
  for (const { url, label } of lists) {
    const had = old[url];
    const age = had ? Date.now() - Date.parse(had.checkedAt) : Infinity;
    if (had && age < (had.error ? 0.8 : 23.8) * 3_600_000) { out[url] = had; continue; }
    const checkedAt = new Date().toISOString();
    try {
      const clean = listUrl(url);
      if (!clean) throw new Error('This is not an MDBList list link.');
      const ids = parseList(await (await get(`${clean}/json`)).json());
      if (!ids.length) throw new Error('This list has no movies, or is private.');
      out[url] = { ids, checkedAt, error: null };
    } catch (e) {
      console.warn(`list ${label}: ${(e as Error).message}`);
      out[url] = { ids: had?.ids ?? [], checkedAt, error: (e as Error).message };
    }
  }
  return out;
}

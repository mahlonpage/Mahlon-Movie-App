import type { SourceFilm } from '../shared/types.ts';
import { dayNumber } from '../shared/time.ts';
import { fold } from '../shared/letterboxd.ts';
import { get, HttpError } from './http.ts';

export interface TmdbMatch {
  id: number | null;
  uncertain: boolean;
  checkedAt: string;
  /** Which version of the matching made this, so better matching gets another go at the doubtful ones. */
  matcher?: number;
  title?: string;
  director?: string | null;
  year?: number | null;
  runtime?: number | null;
  poster?: string | null;
  overview?: string;
  wide?: boolean;
  rating?: number | null;
}

const KEY = process.env.TMDB_API_KEY?.trim() ?? '';
export const hasTmdb = KEY !== '';

async function api(path: string, params: Record<string, string> = {}): Promise<any> {
  // Accepts either kind of TMDB credential: the short v3 key or the long v4 token.
  const bearer = KEY.length > 40;
  const q = new URLSearchParams(bearer ? params : { ...params, api_key: KEY });
  const r = await get(`https://api.themoviedb.org/3${path}?${q}`, bearer ? { authorization: `Bearer ${KEY}` } : {});
  return r.json();
}

export function cleanTitle(t: string): string {
  return t
    .replace(/\s*[([][^)\]]*(caption|restoration|35\s?mm|70\s?mm|16\s?mm|4k|dubbed|subtitled|anniversary|director.s cut|q\s?&\s?a)[^)\]]*[)\]]/gi, '')
    .replace(/\s+(in|on)\s+(35|70|16)\s?mm\b.*$/i, '')
    .replace(/\s*[-–—:]\s*(new\s+)?(4k|2k)\b.*$/i, '')
    .trim() || t;
}

/** Shorter forms to try when a title finds nothing: theaters add presenters, series, editions and second titles. */
export function simplerTitles(title: string): string[] {
  const t = cleanTitle(title);
  const bare = t.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[:,]?\s+((the|director.s)\s+)?(final|extended|theatrical|redux)(\s+(cut|version))?$/i, '').trim();
  const shown = bare.replace(/^.+?\s(presents|selects)\b:?\s+/i, '');
  const [before, after] = shown.includes(': ') ? [shown.slice(0, shown.indexOf(': ')), shown.slice(shown.indexOf(': ') + 2)] : [];
  return [...new Set([bare, shown, after, before])].filter((x): x is string => !!x && x !== t);
}

/** Raise this when matching improves. */
export const MATCHER = 3;

/** One letter added, missing or changed. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}

/** Shares a director, allowing for "Hong Sangsoo" and "Hong Sang-soo", names in either order, and small typos. */
function sameDirector(text: string, theirs: string[]): boolean {
  const names = text.split(/,|&|\/|\band\b/i).map(fold).filter(Boolean), others = theirs.map(fold);
  const words = others.join(' ').split(' '), joined = others.map((n) => n.replaceAll(' ', ''));
  return names.some((n) => {
    const last = n.split(' ').at(-1)!;
    return words.includes(last) || joined.includes(n.replaceAll(' ', '')) || (last.length > 5 && words.some((w) => nearly(w, last)));
  });
}

/** Higher is surer; 4 is accepted, 6 is trusted without a flag. */
export function scoreMatch(f: Pick<SourceFilm, 'title' | 'director' | 'year' | 'runtime'>, c: {
  titles: string[]; year: number | null; runtime: number | null; directors: string[];
  /** The best known film TMDB finds for this title and year, rated by many people. */
  obvious?: boolean;
}): number {
  const want = fold(cleanTitle(f.title));
  const titles = c.titles.map(fold);
  let n = titles.includes(want) ? 3 : titles.some((t) => t && (t.startsWith(want + ' ') || want.startsWith(t + ' ') || want.endsWith(' ' + t))) ? 1 : 0;
  // TMDB's search knows other spellings, such as "Seven" for "Se7en".
  if (!n && c.obvious) n = 2;
  // One character apart in the same year, such as "Se7en" itself.
  if (n < 2 && want.length >= 5 && f.year && f.year === c.year && titles.some((t) => nearly(t, want))) n = 2;
  const director = f.director && c.directors.length ? sameDirector(f.director, c.directors) : null;
  if (director !== null) n += director ? 3 : -2;
  // Same title and director: a later year is a re-release, and a longer running time another cut.
  const sure = director === true && titles.includes(want);
  if (f.year && c.year) {
    const d = Math.abs(f.year - c.year);
    n += d === 0 ? 2 : d === 1 ? 1 : sure && f.year > c.year ? 0 : -2;
  }
  if (f.runtime && c.runtime) {
    const d = Math.abs(f.runtime - c.runtime);
    n += d <= 5 ? 1 : d > 20 && !(sure && f.runtime > c.runtime) ? -1 : 0;
  }
  return n;
}

/** TMDB has no "wide" flag. Estimate: a recent full US theatrical release that is big or popular. */
function isWide(d: any): boolean {
  const us = d.release_dates?.results?.find((r: any) => r.iso_3166_1 === 'US')?.release_dates ?? [];
  const today = Date.now() / 86_400_000;
  const recent = us.some((r: any) => r.type === 3 && Math.abs(today - dayNumber(r.release_date)) < 150);
  return recent && (d.budget >= 15_000_000 || d.popularity >= 15);
}

/** Returns what is wrong with TMDB, or null. */
export async function checkTmdb(): Promise<string | null> {
  if (!hasTmdb) return 'The TMDB_API_KEY secret is not set.';
  try { await api('/configuration'); return null; } catch (e) {
    return e instanceof HttpError && e.status === 401 ? 'TMDB refused the TMDB_API_KEY secret.' : (e as Error).message;
  }
}

const details = (id: number) => api(`/movie/${id}`, { append_to_response: 'credits,release_dates,alternative_titles' });
const directorsOf = (d: any): string[] =>
  (d.credits?.crew ?? []).filter((c: any) => c.job === 'Director').map((c: any) => c.name);
const yearOf = (d: any) => (d.release_date ? +d.release_date.slice(0, 4) : null);

const toMatch = (d: any, uncertain: boolean): TmdbMatch => ({
  id: d.id, uncertain, checkedAt: new Date().toISOString(), matcher: MATCHER,
  title: d.title, director: directorsOf(d).join(', ') || null, year: yearOf(d), runtime: d.runtime || null,
  poster: d.poster_path ? `https://image.tmdb.org/t/p/w500${d.poster_path}` : null,
  overview: d.overview || '', wide: isWide(d),
  // A handful of votes says little, so wait for a few.
  rating: d.vote_count >= 10 ? Math.round(d.vote_average * 10) / 10 : null,
});

export async function match(f: SourceFilm, override?: number): Promise<TmdbMatch> {
  const none: TmdbMatch = { id: null, uncertain: false, checkedAt: new Date().toISOString(), matcher: MATCHER };
  if (override === 0) return none;
  if (override) return toMatch(await details(override), false);
  for (const title of [f.title, ...simplerTitles(f.title)]) {
    const found = await search({ ...f, title });
    if (found) return found;
  }
  return await wellKnown(f) ?? none;
}

/** When searching by title fails: that year's most rated films of about this length, if one has nearly this title. */
async function wellKnown(f: SourceFilm): Promise<TmdbMatch | null> {
  if (!f.year || !f.runtime) return null;
  const r = await api('/discover/movie', {
    primary_release_year: String(f.year), sort_by: 'vote_count.desc',
    'with_runtime.gte': String(f.runtime - 5), 'with_runtime.lte': String(f.runtime + 5),
  });
  const want = fold(cleanTitle(f.title));
  for (const c of r.results.filter((x: any) => [x.title, x.original_title].some((t) => fold(t) === want || (want.length >= 5 && nearly(fold(t), want))))) {
    const d = await details(c.id);
    const n = scoreMatch(f, { titles: [d.title, d.original_title], year: yearOf(d), runtime: d.runtime || null, directors: directorsOf(d) });
    if (n >= 4) return toMatch(d, n < 6);
  }
  return null;
}

async function search(f: SourceFilm): Promise<TmdbMatch | null> {
  const query = cleanTitle(f.title);
  const searches = [api('/search/movie', { query })];
  if (f.year) searches.push(api('/search/movie', { query, primary_release_year: String(f.year) }));
  const found = new Map<number, any>();
  const results = await Promise.all(searches);
  const known = f.year ? [...results[1].results].sort((a: any, b: any) => b.vote_count - a.vote_count)[0] : null;
  const obvious = known?.vote_count >= 500 ? known.id : null;
  for (const r of results) for (const c of r.results.slice(0, 8)) found.set(c.id, c);

  // Rank on the cheap fields, then read full credits for the front-runners only.
  const rough = (c: any) => scoreMatch({ ...f, director: null, runtime: null },
    { titles: [c.title, c.original_title], year: yearOf(c), runtime: null, directors: [] });
  const top = [...found.values()].sort((a, b) => Number(b.id === obvious) - Number(a.id === obvious) || rough(b) - rough(a)).slice(0, 6);
  let best: { d: any; n: number } | null = null;
  for (const c of top) {
    const d = await details(c.id);
    const n = scoreMatch(f, {
      titles: [d.title, d.original_title, ...(d.alternative_titles?.titles ?? []).map((t: any) => t.title)],
      year: yearOf(d), runtime: d.runtime || null, directors: directorsOf(d), obvious: d.id === obvious,
    });
    if (!best || n > best.n) best = { d, n };
  }
  return best && best.n >= 4 ? toMatch(best.d, best.n < 6) : null;
}

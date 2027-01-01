import * as cheerio from 'cheerio';
import type { Config, LetterboxdFile } from '../shared/types.ts';
import { get, getText, HttpError, sleep } from './http.ts';

const BASE = 'https://letterboxd.com';
const PAUSE = 1200;

export interface Item { slug: string; rating: number | null }

/** Film posters on a watched, watchlist or list page. Ratings appear as class "rated-7" = 3.5 stars. */
export function parseItems(html: string): { items: Item[]; next: boolean } {
  const $ = cheerio.load(html);
  const items: Item[] = [];
  $('[data-item-slug], [data-film-slug]').each((_, el) => {
    const slug = $(el).attr('data-item-slug') ?? $(el).attr('data-film-slug');
    if (!slug) return;
    const cell = $(el).closest('li');
    const r = (cell.length ? $.html(cell) : '').match(/\brated-(\d{1,2})\b/);
    items.push({ slug, rating: r ? +r[1]! / 2 : null });
  });
  return { items, next: $('a.next').length > 0 };
}

async function all(path: string): Promise<Item[]> {
  const out = new Map<string, Item>();
  for (let page = 1; page <= 200; page++) {
    const { items, next } = parseItems(await getText(`${BASE}${path}${page > 1 ? `page/${page}/` : ''}`));
    for (const i of items) out.set(i.slug, i);
    if (!next || !items.length) break;
    await sleep(PAUSE);
  }
  return [...out.values()];
}

/** Accepts a pasted list link and returns its plain path, or null if it isn't a Letterboxd list. */
export function listPath(url: string): string | null {
  const m = url.trim().match(/^(?:https?:\/\/)?(?:www\.)?letterboxd\.com\/([\w-]+)\/list\/([\w-]+)/i);
  return m ? `/${m[1]}/list/${m[2]}/` : null;
}

export async function fetchLetterboxd(c: Config['letterboxd'], old: LetterboxdFile | null):
  Promise<{ file: LetterboxdFile; error: string | null }> {
  const user = c.username.trim().replace(/^@/, '').toLowerCase();
  if (!/^\w+$/.test(user)) throw new Error('That Letterboxd username is not valid');
  const films = await all(`/${user}/films/`);
  await sleep(PAUSE);
  const watchlist = await all(`/${user}/watchlist/`);
  if (!films.length && !watchlist.length) throw new Error('Letterboxd returned no films; check the username');

  const lists: Record<string, string[]> = {};
  const bad: string[] = [];
  for (const l of c.lists) {
    await sleep(PAUSE);
    try {
      const path = listPath(l.url);
      const items = path ? await all(path) : [];
      if (!items.length) throw new Error('empty');
      lists[l.label] = items.map((i) => i.slug);
    } catch {
      bad.push(l.label);
      if (old?.lists[l.label]) lists[l.label] = old.lists[l.label]!;
    }
  }
  return {
    file: { username: user, seen: Object.fromEntries(films.map((i) => [i.slug, i.rating])), watchlist: watchlist.map((i) => i.slug), lists },
    error: bad.length ? `Could not read: ${bad.join(', ')}` : null,
  };
}

export function parseRating(html: string): number | null {
  const m = html.match(/"aggregateRating":\{[^}]*?"ratingValue":([\d.]+)/);
  return m ? +m[1]! : null;
}

/** letterboxd.com/tmdb/<id> redirects to the film's page, which gives both its slug and average rating. */
export async function lookup(tmdbId: number): Promise<{ slug: string | null; rating: number | null }> {
  await sleep(PAUSE);
  try {
    const r = await get(`${BASE}/tmdb/${tmdbId}/`);
    return { slug: r.url.match(/\/film\/([^/]+)/)?.[1] ?? null, rating: parseRating(await r.text()) };
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return { slug: null, rating: null };
    throw e;
  }
}

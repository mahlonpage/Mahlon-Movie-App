import * as cheerio from 'cheerio';
import type { DiaryFile } from '../shared/types.ts';
import { getText } from './http.ts';

/** Films in a Letterboxd RSS feed. Entries without a film, such as lists and TV, are skipped. */
export function parseFeed(xml: string): DiaryFile['films'] {
  const $ = cheerio.load(xml, { xml: true });
  if (!$('channel').length) throw new Error('Letterboxd did not return a feed.');
  const films: DiaryFile['films'] = {};
  $('item').each((_, item) => {
    const text = (tag: string) => $(item).children(tag).first().text().trim();
    const id = text('tmdb\\:movieId'), at = Date.parse(text('pubDate'));
    // Newest first, so the first entry for a film is the current one.
    if (!/^\d+$/.test(id) || Number.isNaN(at) || films[id]) return;
    films[id] = { rating: Number(text('letterboxd\\:memberRating')) || null, at: new Date(at).toISOString() };
  });
  return films;
}

/** Reads the feed once a day. It only holds recent entries, so they are added to what we already have. */
export async function updateDiary(user: string, old: DiaryFile | null): Promise<DiaryFile> {
  const had = old?.user === user ? old : null;
  const age = had ? Date.now() - Date.parse(had.checkedAt) : Infinity;
  if (had && age < (had.error ? 6 : 23.8) * 3_600_000) return had;
  const checkedAt = new Date().toISOString();
  try {
    const fresh = parseFeed(await getText(`https://letterboxd.com/${user}/rss/`));
    return { user, checkedAt, error: null, films: { ...had?.films, ...fresh } };
  } catch (e) {
    return { user, checkedAt, error: (e as Error).message, films: had?.films ?? {} };
  }
}

import { expect, it } from 'vitest';
import { parseFeed } from '../scraper/feed.ts';
import { defaultConfig } from '../shared/config.ts';
import { isSeen, myRating, personal } from '../shared/rules.ts';
import type { Film } from '../shared/types.ts';

const item = (id: string, rating: string, date: string) => `<item><title>x</title><pubDate>${date}</pubDate>
  ${rating && `<letterboxd:memberRating>${rating}</letterboxd:memberRating>`}${id && `<tmdb:movieId>${id}</tmdb:movieId>`}</item>`;
const feed = (...i: string[]) => `<?xml version="1.0"?><rss xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org"><channel>${i.join('')}</channel></rss>`;

it('reads films, keeps the newest entry and skips lists', () => {
  const r = parseFeed(feed(item('5', '3.5', 'Wed, 30 Dec 2026 10:00:00 +1300'), item('5', '1.0', 'Tue, 1 Dec 2026 10:00:00 +1300'), item('6', '', 'Tue, 1 Dec 2026 10:00:00 +1300'), item('', '', 'Tue, 1 Dec 2026 10:00:00 +1300')));
  expect(r).toEqual({ 5: { rating: 3.5, at: '2026-12-29T21:00:00.000Z' }, 6: { rating: null, at: '2026-11-30T21:00:00.000Z' } });
  expect(() => parseFeed('<html>Blocked</html>')).toThrow();
});

it('combines the feed with the export, newest first', () => {
  const film = { title: 'Film', year: 1970, tmdbId: 5 } as Film;
  const me = (rating: number | null, at: string, seen: Record<string, number | null>) => personal({ importedAt: '2027-01-01', seen, watchlist: [] }, null, defaultConfig,
    { user: 'x', checkedAt: '', error: null, films: { 5: { rating, at } } });
  const old = { 'film|1970': 2 };
  expect([me(4, '2027-02-01', old), me(4, '2026-01-01', old), me(null, '2027-02-01', old), me(4, '2026-01-01', {})].map((m) => myRating(film, m))).toEqual([4, 2, 2, 4]);
  expect(isSeen(film, me(null, '2027-02-01', {}))).toBe(true);
});

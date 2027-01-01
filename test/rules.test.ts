import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../shared/config.ts';
import { evaluate, personal, type Ctx } from '../shared/rules.ts';
import type { Condition, Config, Film, Rule, Screening } from '../shared/types.ts';
import { inWorkHours, marketHolidays } from '../shared/workhours.ts';
import { detect, summarize, type Seen } from '../scraper/notify.ts';
import { merge } from '../scraper/merge.ts';
import { cleanTitle, scoreMatch } from '../scraper/tmdb.ts';
import { listPath, parseItems, parseRating } from '../scraper/letterboxd.ts';
import { parseFilm } from '../scraper/theaters/ifc.ts';
import { readFileSync } from 'node:fs';

const show = (id: string, start: string, attrs: string[] = []): Screening =>
  ({ id, theater: 'ifc', start, url: 'https://x.test', availability: 'available', format: null, attrs, note: null });
const film = (x: Partial<Film> = {}): Film => ({
  key: 'tmdb:1', tmdbId: 1, uncertain: false, title: 'Film', director: 'A. Director', year: 1970, runtime: 100, country: null, cast: null,
  description: '', poster: null, still: false, lbSlug: 'film', lbRating: 4, wide: false, attrs: [], opens: null, firstSeen: '2027-01-01T00:00',
  sources: [{ id: 'ifc/film', theater: 'ifc', url: 'u', title: 'Film' }], screenings: [show('a', '2027-01-05T14:00'), show('b', '2027-01-05T20:00', ['70mm'])], ...x,
});
const rule = (action: Rule['action'], ...conditions: Condition[]): Rule => ({ id: 'r', name: 'r', enabled: true, match: 'all', conditions, action });
const ctx = (c: Partial<Config> = {}, seen: Record<string, number | null> = {}): Ctx => ({
  config: { ...defaultConfig, ...c }, now: '2027-01-02T12:00',
  me: personal({ username: 'x', seen, watchlist: ['film'], lists: { Top: ['film'] } }),
});

describe('rules', () => {
  it('adds scores and uses the best screening', () => {
    const e = evaluate(film(), ctx());
    expect(e.score).toBe(2);
    expect(e.screenings.map((s) => s.score)).toEqual([1, 2]);
  });
  it('hides low-rated films, but not unrated ones', () => {
    expect(evaluate(film(), ctx({}, { film: 2 })).hiddenBy).toBe('Seen and rated low');
    expect(evaluate(film(), ctx({}, { film: null })).hiddenBy).toBeNull();
  });
  it('hides only work-hour showtimes, and the film when nothing is left', () => {
    const c = ctx({ workHours: 'hide' });
    expect(evaluate(film(), c)).toMatchObject({ hiddenBy: null, screenings: [{ hiddenBy: 'Work hours' }, { hiddenBy: null }] });
    expect(evaluate(film({ screenings: [show('a', '2027-01-05T14:00')] }), c).hiddenBy).toBe('Work hours');
  });
  it('matches lists, and never matches an empty rule', () => {
    expect(evaluate(film(), ctx({ rules: [rule({ type: 'score', points: 3 }, { field: 'list', op: 'is', value: 'Top' })] })).score).toBe(3);
    expect(evaluate(film(), ctx({ rules: [rule({ type: 'hide' })] })).hiddenBy).toBeNull();
  });
});

describe('work hours', () => {
  it('has exact edges and skips weekends and holidays', () => {
    expect(['2027-01-05T08:59', '2027-01-05T09:00', '2027-01-05T16:59', '2027-01-05T17:00', '2027-01-03T12:00', '2027-01-18T12:00'].map(inWorkHours))
      .toEqual([false, true, true, false, false, false]);
  });
  it('matches the NYSE calendar', () => {
    expect([...marketHolidays(2026)]).toEqual(['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25']);
    expect([...marketHolidays(2027)]).toEqual(['2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
    expect(marketHolidays(2028).has('2027-12-31')).toBe(false);
  });
});

describe('alerts', () => {
  const empty = (): Seen => ({ films: {}, screenings: {} });
  it('is silent at first, then never repeats', () => {
    const seen = empty();
    expect(detect([film()], seen, ctx(), true)).toEqual([]);
    expect(detect([film()], seen, ctx(), false)).toEqual([]);
    const plusQa = film({ screenings: [...film().screenings, show('c', '2027-01-06T19:00', ['Q&A'])] });
    expect(detect([plusQa], seen, ctx(), false)).toMatchObject([{ title: 'Special screening: Film' }]);
    expect(detect([plusQa], seen, ctx(), false)).toEqual([]);
  });
  it('announces a new watchlist film once, and ignores others', () => {
    const seen = empty();
    expect(detect([film(), film({ key: 'x', lbSlug: 'other', sources: [{ id: 'ifc/o', theater: 'ifc', url: 'u', title: 'O' }] })], seen, ctx(), false)).toMatchObject([{ title: 'New: Film' }]);
  });
  it('notices a Q&A added to an existing showtime', () => {
    const seen = empty();
    detect([film()], seen, ctx(), true);
    expect(detect([film({ screenings: [show('a', '2027-01-05T14:00', ['Q&A'])] })], seen, ctx(), false)).toHaveLength(1);
  });
  it('combines more than five', () => {
    expect(summarize(Array(6).fill({ title: 't', message: '' }))).toHaveLength(1);
  });
});

describe('matching', () => {
  const c = (title: string, year: number, directors: string[], runtime = 100) => ({ titles: [title], year, runtime, directors });
  it('tells same-named films apart by director', () => {
    const f = { title: 'Look Back', director: 'Hirokazu Kore-eda', year: null, runtime: 100 };
    expect(scoreMatch(f, c('Look Back', 2026, ['Hirokazu Kore-eda']))).toBeGreaterThanOrEqual(6);
    expect(scoreMatch(f, c('Look Back', 2024, ['Kiyotaka Oshiyama'], 58))).toBeLessThan(4);
  });
  it('cleans titles without harming real ones', () => {
    expect(cleanTitle('La Bola Negra (Open Captioning)')).toBe('La Bola Negra');
    expect(cleanTitle('Seven Samurai in 35mm')).toBe('Seven Samurai');
    expect(cleanTitle('National Theatre Live: Hay Fever')).toBe('National Theatre Live: Hay Fever');
  });
  it('merges versions and keeps captions on their own showtimes', () => {
    const load = (n: string) => parseFilm(readFileSync(new URL(`./fixtures/${n}.html`, import.meta.url), 'utf8'), n, '2027-01-01T12:00')!;
    const [f, ...rest] = merge([load('la-bola-negra-oc'), load('la-bola-negra')], {}, {}, () => '2027-01-01T00:00');
    expect(rest).toEqual([]);
    expect(f!.title).toBe('La Bola Negra');
    expect(f!.attrs).not.toContain('Open captions');
    expect(f!.screenings.filter((s) => s.attrs.includes('Open captions'))).toHaveLength(3);
  });
});

describe('Letterboxd', () => {
  it('reads posters, ratings and paging', () => {
    const html = '<ul><li><div data-item-slug="a"></div><span class="rating rated-7"></span></li><li><div data-item-slug="b"></div></li></ul><a class="next" href="#">Older</a>';
    expect(parseItems(html)).toEqual({ items: [{ slug: 'a', rating: 3.5 }, { slug: 'b', rating: null }], next: true });
  });
  it('accepts only list links', () => {
    expect(listPath('https://letterboxd.com/some_one/list/top-500/detail/')).toBe('/some_one/list/top-500/');
    expect(listPath('https://evil.test/a/list/b')).toBeNull();
  });
  it('reads the average', () => expect(parseRating('"aggregateRating":{"bestRating":5,"ratingValue":4.51,"x":1}')).toBe(4.51));
});

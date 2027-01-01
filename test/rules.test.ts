import { describe, expect, it } from 'vitest';
import { defaultConfig, listUrl, withDefaults } from '../shared/config.ts';
import { evaluate, onWatchlist, personal, type Ctx } from '../shared/rules.ts';
import type { Condition, Config, Film, Rule, Screening } from '../shared/types.ts';
import { inWorkHours, marketHolidays } from '../shared/workhours.ts';
import { detect, seed, summarize, type Seen } from '../scraper/notify.ts';
import { merge } from '../scraper/merge.ts';
import { cleanTitle, scoreMatch } from '../scraper/tmdb.ts';
import { parseList } from '../scraper/mdblist.ts';
import { parseExport } from '../shared/letterboxd.ts';
import { unzipCsv } from '../app/unzip.ts';
import { parseFilm } from '../scraper/theaters/ifc.ts';
import { readFileSync } from 'node:fs';

const show = (id: string, start: string, attrs: string[] = []): Screening =>
  ({ id, theater: 'ifc', start, url: 'https://x.test', availability: 'available', format: null, attrs, note: null });
const film = (x: Partial<Film> = {}): Film => ({
  key: 'tmdb:1', tmdbId: 1, uncertain: false, title: 'Film', director: 'A. Director', year: 1970, runtime: 100, country: null, cast: null,
  description: '', poster: null, still: false, rating: 7.5, wide: false, attrs: [], opens: null, firstSeen: '2027-01-01T00:00',
  sources: [{ id: 'ifc/film', theater: 'ifc', url: 'u', title: 'Film' }], screenings: [show('a', '2027-01-05T14:00'), show('b', '2027-01-05T20:00', ['70mm'])], ...x,
});
const rule = (action: Rule['action'], ...conditions: Condition[]): Rule => ({ id: 'r', name: 'r', enabled: true, match: 'all', conditions, action });
const ctx = (c: Partial<Config> = {}, seen: Record<string, number | null> = {}): Ctx => {
  const config = { ...defaultConfig, lists: [{ label: 'Top', url: 'u' }], ...c };
  return { config, now: '2027-01-02T12:00', me: personal({ importedAt: '', seen, watchlist: ['film|1970'] }, { u: { ids: [1], checkedAt: '', error: null } }, config) };
};

describe('rules', () => {
  it('adds scores and uses the best screening', () => {
    const e = evaluate(film(), ctx());
    expect(e.score).toBe(2);
    expect(e.screenings.map((s) => s.score)).toEqual([1, 2]);
  });
  it('hides low-rated films, but not unrated ones', () => {
    expect(evaluate(film(), ctx({}, { 'film|1971': 2 })).hiddenBy).toBe('Seen and rated low');
    expect(evaluate(film(), ctx({}, { 'film|1970': null })).hiddenBy).toBeNull();
  });
  it('keeps a film hidden by hand, even after TMDB identifies it', () => {
    const c = ctx({ hidden: { 'title:seven': { title: 'Seven', at: '2027-01-01T10:00' } } });
    expect(evaluate(film({ key: 'tmdb:807', title: 'Se7en', sources: [{ id: 'paris/x', theater: 'paris', url: 'u', title: 'Seven' }] }), c).hiddenBy).toBe('Hidden by you');
    expect(evaluate(film(), c).hiddenBy).toBeNull();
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
    expect(['2027-01-05T08:59', '2027-01-05T09:00', '2027-01-05T16:59', '2027-01-05T17:00', '2027-01-03T12:00', '2027-01-18T12:00'].map((t) => inWorkHours(t, null, defaultConfig.schedule)))
      .toEqual([false, true, true, false, false, false]);
  });
  it('follows my own week', () => {
    const none = Array(7).fill(null), on = (x: object) => ({ ...defaultConfig.schedule, ...x });
    const tuesday = on({ days: none.map((_, i) => (i === 2 ? { from: '18:00', to: '23:00' } : null)) });
    // A film that runs into work counts; one that is over by then does not.
    expect([['2027-01-05T17:00', 90], ['2027-01-05T16:30', 90], ['2027-01-06T19:00', 90]].map(([t, r]) => inWorkHours(t as string, r as number, tuesday))).toEqual([true, false, false]);
    const nights = on({ days: none.map((_, i) => (i === 2 ? { from: '22:00', to: '06:00' } : null)) });
    expect(['2027-01-05T23:59', '2027-01-06T05:00', '2027-01-06T06:00', '2027-01-05T05:00'].map((t) => inWorkHours(t, null, nights))).toEqual([true, true, false, false]);
    expect(inWorkHours('2027-01-18T12:00', 90, on({ holidays: false }))).toBe(true);
    expect(inWorkHours('2027-01-05T12:00', 90, on({ on: false }))).toBe(false);
    expect(evaluate(film(), ctx({ workHours: 'hide', schedule: on({ on: false }) })).screenings.map((x) => x.hiddenBy)).toEqual([null, null]);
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
    seed([film()], 'ifc', seen, ctx().now);
    expect(detect([film()], seen, ctx())).toEqual([]);
    const plusQa = film({ screenings: [...film().screenings, show('c', '2027-01-06T19:00', ['Q&A'])] });
    expect(detect([plusQa], seen, ctx())).toMatchObject([{ title: 'Special screening: Film' }]);
    expect(detect([plusQa], seen, ctx())).toEqual([]);
  });
  it('announces a new watchlist film once, and ignores others', () => {
    const seen = empty();
    expect(detect([film(), film({ key: 'x', title: 'Other', sources: [{ id: 'ifc/o', theater: 'ifc', url: 'u', title: 'O' }] })], seen, ctx())).toMatchObject([{ title: 'Tickets available: Film' }]);
  });
  it('notices a Q&A added to an existing showtime', () => {
    const seen = empty();
    seed([film()], 'ifc', seen, ctx().now);
    expect(detect([film({ screenings: [show('a', '2027-01-05T14:00', ['Q&A'])] })], seen, ctx())).toHaveLength(1);
  });
  it('waits for tickets, then alerts once', () => {
    const seen = empty(), none = { ...show('a', '2027-01-05T20:00'), url: null, availability: 'none' as const };
    const check = (screenings: Screening[]) => detect([film({ screenings })], seen, ctx()).map((a) => a.title);
    expect(check([])).toEqual([]);
    expect(check([none])).toEqual([]);
    expect(check([{ ...show('q', '2027-01-06T19:00', ['Q&A']), availability: 'soldout' }])).toEqual([]);
    expect(check([show('a', '2027-01-05T20:00')])).toEqual(['Tickets available: Film']);
    expect(check([show('a', '2027-01-05T20:00')])).toEqual([]);
  });
  it('does not re-announce films known before this change, but still catches later sales', () => {
    const seen: Seen = { films: { 'ifc/film': 'x', 'ifc/b': 'x' }, screenings: { a: [], b: ['70mm'] } };
    const later = film({ key: 'b', sources: [{ id: 'ifc/b', theater: 'ifc', url: 'u', title: 'B' }], screenings: [] });
    expect(detect([film(), later], seen, ctx())).toEqual([]);
    expect(detect([{ ...later, screenings: [show('z', '2027-01-09T20:00')] }], seen, ctx())).toHaveLength(1);
  });
  it('takes a new theater in silently, then alerts when a film reaches a second theater', () => {
    const seen = empty(), at = (theater: string, id: string): Screening => ({ ...show(id, '2027-01-08T20:00', ['35mm']), theater });
    const src = (t: string) => ({ id: `${t}/film`, theater: t, url: t, title: 'Film' });
    seed([film()], 'ifc', seen, ctx().now);
    const two = film({ sources: [...film().sources, src('metrograph')], screenings: [...film().screenings, at('metrograph', 'm')] });
    const silent = structuredClone(seen);
    seed([two], 'metrograph', silent, ctx().now);
    expect(detect([two], silent, ctx())).toEqual([]);
    const loud = detect([two], seen, ctx());
    expect(loud).toMatchObject([{ title: 'Tickets available: Film' }]);
    expect(loud[0]!.message).toContain('Metrograph · Fri, Jan 8');
    expect(detect([two], seen, ctx())).toEqual([]);
  });
  it('can go by total score, and never mentions hidden films', () => {
    const points = rule({ type: 'score', points: 2 }, { field: 'attr', op: 'is', value: '70mm' });
    const loud = rule({ type: 'alert', on: ['film'] }, { field: 'score', op: 'gte', value: 2 });
    const titles = (rules: Rule[], f = film()) => detect([f], empty(), ctx({ rules })).map((a) => a.message);
    expect(titles([points, loud])).toHaveLength(1);
    expect(titles([points, loud])[0]).toContain('8:00 PM');
    expect(titles([{ ...points, action: { type: 'score', points: 1 } }, loud])).toEqual([]);
    expect(titles([points, loud, rule({ type: 'hide' }, { field: 'watchlist', op: 'is', value: null })])).toEqual([]);
  });
  it('can announce every new film, once each', () => {
    const seen = empty(), c = ctx({ rules: [rule({ type: 'alert', on: ['film'] }, { field: 'any', op: 'is', value: null })] });
    const other = film({ key: 'x', title: 'Other', sources: [{ id: 'ifc/o', theater: 'ifc', url: 'u', title: 'O' }], screenings: [show('o', '2027-01-06T20:00')] });
    seed([film()], 'ifc', seen, c.now);
    expect(detect([film(), other], seen, c)).toMatchObject([{ title: 'Tickets available: Other' }]);
    expect(detect([film(), other], seen, c)).toEqual([]);
  });
  it('ignores a scoring rule that depends on the score', () => {
    expect(evaluate(film(), ctx({ rules: [rule({ type: 'score', points: 5 }, { field: 'score', op: 'gte', value: 0 })] })).score).toBe(0);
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
    const [f, ...rest] = merge([load('la-bola-negra-oc'), load('la-bola-negra')], {}, () => '2027-01-01T00:00');
    expect(rest).toEqual([]);
    expect(f!.title).toBe('La Bola Negra');
    expect(f!.attrs).not.toContain('Open captions');
    expect(f!.screenings.filter((s) => s.attrs.includes('Open captions'))).toHaveLength(3);
  });
});

describe('Letterboxd export', () => {
  it('reads seen films, ratings and watchlist, with quoted titles', () => {
    const r = parseExport({
      'watched.csv': 'Date,Name,Year,Letterboxd URI\r\n2024-01-01,"Good, the Bad & the ""Ugly""",1966,u\r\n2024-01-01,Amélie,2001,u\r\n',
      'ratings.csv': 'Date,Name,Year,Letterboxd URI,Rating\n2024-01-01,Amélie,2001,u,4.5\n',
      'watchlist.csv': 'Date,Name,Year,Letterboxd URI\n2024-01-01,Film,1970,u',
    });
    expect(r).toMatchObject({ seen: { 'good the bad and the ugly|1966': null, 'amelie|2001': 4.5 }, watchlist: ['film|1970'] });
    expect(() => parseExport({ 'other.csv': '' })).toThrow('not a Letterboxd export');
  });
  it('unzips the real thing and skips deleted entries', async () => {
    const zip = readFileSync(new URL('./fixtures/export.zip', import.meta.url));
    const files = await unzipCsv(new Blob([zip]));
    expect(Object.keys(files).sort()).toEqual(['ratings.csv', 'watched.csv', 'watchlist.csv']);
    expect(files['watched.csv']).toContain('Daisies');
    await expect(unzipCsv(new Blob(['not a zip, just some text here']))).rejects.toThrow('not a .zip');
  });
});

describe('lists', () => {
  it('keeps movies only and refuses other answers', () => {
    expect(parseList([{ id: 5, mediatype: 'movie' }, { id: 6, mediatype: 'show' }])).toEqual([5]);
    expect(() => parseList({ error: 'x' })).toThrow();
  });
  it('accepts only MDBList links', () => {
    expect(listUrl('mdblist.com/lists/a/b-c?x=1')).toBe('https://mdblist.com/lists/a/b-c');
    expect(listUrl('https://mdblist.com/lists/me/external/123?x')).toBe('https://mdblist.com/lists/me/external/123');
    expect(listUrl('https://evil.test/mdblist.com/lists/a/b')).toBeNull();
  });
  it('uses only the linked watchlist once it has films, and the upload until then', () => {
    const config = { ...defaultConfig, watchlistUrl: 'w' };
    const on = (ids: number[], uploaded: string[]) =>
      onWatchlist(film(), personal({ importedAt: new Date().toISOString(), seen: {}, watchlist: uploaded }, { w: { ids, checkedAt: '', error: null } }, config));
    expect(on([1], [])).toBe(true);
    expect(on([2], ['film|1970'])).toBe(false);
    expect(on([], ['film|1970'])).toBe(true);
  });
  it('adds the starting lists to settings saved by the first version', () => {
    expect(withDefaults({ rules: [], letterboxd: { lists: [] } } as never).lists).toHaveLength(3);
    expect(withDefaults({ lists: [] }).lists).toEqual([]);
  });
});

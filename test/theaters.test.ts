import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { SourceFilm } from '../shared/types.ts';
import { merge, versionOf } from '../scraper/merge.ts';
import { match, scoreMatch, simplerTitles } from '../scraper/tmdb.ts';
import { calm, datedTimes, parseFilm, parseWeek } from '../scraper/theaters/filmforum.ts';
import { noteFor, parseCalendar } from '../scraper/theaters/metrograph.ts';
import { addDay, missingDates } from '../scraper/theaters/paris.ts';

const NOW = '2027-01-01T12:00';
const file = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

describe('Metrograph', () => {
  const films = parseCalendar(file('metrograph.html'), NOW);
  const get = (t: string) => films.filter((f) => f.title === t);
  it('reads films, formats and ticket links', () => {
    const f = get('Boogie Nights')[0]!;
    expect(f).toMatchObject({ director: 'Paul Thomas Anderson', year: 1997, runtime: 155, format: '35mm', attrs: ['35mm'] });
    expect(f.screenings[0]).toMatchObject({ start: '2027-01-02T14:50', availability: 'available', url: 'https://t.metrograph.com/Ticketing/visSelectTickets.aspx?cinemacode=9999&txtSessionId=31742' });
  });
  it('marks sold-out showings', () => {
    expect(get('Stalker')[0]!.screenings[0]).toMatchObject({ start: '2027-01-02T15:00', availability: 'soldout' });
  });
  it('tags parts, but not repeated formats', () => {
    expect(get('1900').map((f) => f.attrs).sort()).toEqual([['4K', 'Part 1'], ['4K', 'Part 2']]);
    expect(get('Downtown 81')[0]!.attrs).toEqual(['35mm']);
  });
  it('puts each event on its own day', () => {
    const [qa, dance] = get('Masayume')[0]!.screenings;
    expect(qa).toMatchObject({ start: '2027-01-22T18:00', attrs: ['Q&A'] });
    expect(dance).toMatchObject({ start: '2027-01-23T18:00', attrs: ['Special event'] });
    expect(noteFor('Q&A with X on Friday, January 8th', '2027-01-09', NOW)).toBeNull();
    expect(noteFor('Q&A with X on Tuesday, Januarty 5th', '2027-01-05', NOW)).toContain('Q&A');
  });
  it('treats a plain blurb as the description, not an event', () => {
    const f = get('Class Relations')[0]!;
    expect(f.description).toMatch(/Kafka/);
    expect(f.screenings[0]!.attrs).toEqual([]);
  });
});

describe('Film Forum', () => {
  const week = parseWeek(file('ff-home.html'), NOW);
  const film = (slug: string, id = slug) => parseFilm(file(`ff-${slug}.html`), id, week.get(id) ?? [], NOW)!;
  it('gives the weekday grid real dates', () => {
    expect(week.get('un-flic')!.slice(0, 2).map((x) => x.start)).toEqual(['2027-01-01T12:20', '2027-01-01T14:30']);
    expect(week.get('un-flic')!.at(-1)!.start).toBe('2027-01-07T21:00');
    expect(week.get('the-general-ffjr-2027')).toEqual([{ start: '2027-01-03T11:00', captions: false }]);
  });
  it('survives the grid turning over around midnight, and refuses one it cannot date', () => {
    expect(parseWeek(file('ff-home.html'), '2027-01-02T00:10').get('un-flic')![0]!.start).toBe('2027-01-01T12:20');
    expect(parseWeek(file('ff-home.html'), '2027-01-05T12:00').size).toBe(0);
  });
  it('reads both styles of credits', () => {
    expect(film('un-flic')).toMatchObject({ title: 'Un Flic', director: 'Jean-Pierre Melville', year: 1972, runtime: 100, country: 'France/Italy', attrs: ['4K'], opens: '2027-01-01' });
    expect(film('all-of-a-sudden')).toMatchObject({ title: 'All of a Sudden', director: 'Ryûsuke Hamaguchi', year: 2026, runtime: 196 });
    expect(film('the-general', 'the-general-ffjr-2027')).toMatchObject({ title: 'The General', year: 1926, attrs: ['Live music'] });
  });
  it('adds captions, and Q&As with their own ticket link', () => {
    const s = film('all-of-a-sudden').screenings;
    expect(s.find((x) => x.start === '2027-01-02T12:15')!.attrs).toEqual(['Open captions']);
    expect(s.find((x) => x.start === '2027-01-06T18:00')).toMatchObject({ attrs: ['Q&A'], url: 'https://my.filmforum.org/all-of-a-sudden/54979', note: 'Q&A with Stars Virginie Efira & Tao Okamoto' });
  });
  it('reads dated times but not ranges, and calms titles', () => {
    expect(datedTimes(['Sunday, January 10', '11:00', 'Monday, January 11 at 6:00 & 8:10'], NOW)).toEqual(['2027-01-10T11:00', '2027-01-11T18:00', '2027-01-11T20:10']);
    expect(datedTimes(['Friday, January 1 – Thursday, January 7', '6:00'], NOW)).toEqual([]);
    expect(calm('HOMEWARD BOUND: THE INCREDIBLE JOURNEY')).toBe('Homeward Bound: The Incredible Journey');
  });
});

describe('Paris Theater', () => {
  it('notices a film date that is on the calendar but was not read', () => {
    const films = new Map<string, SourceFilm>();
    addDay(JSON.parse(file('paris.json')), films);
    const [id, f] = [...films].find(([, x]) => x.screenings.length)!, day = f.screenings[0]!.start.slice(0, 10);
    expect(missingDates({ [id]: [day, '2099-01-01', '2000-01-01'], gone: ['2099-01-02'] }, films, '2026-01-01')).toEqual(['2099-01-01', '2099-01-02']);
    expect(missingDates({ [id]: [day] }, films, day)).toEqual([]);
  });
  it('reads a day, its formats and its ticket links', () => {
    const films = new Map<string, SourceFilm>(), day = JSON.parse(file('paris.json'));
    addDay(day, films);
    addDay(day, films);
    const f = [...films.values()].find((x) => x.title === 'Possible Love')!;
    expect(f).toMatchObject({ director: 'Lee Chang-dong', year: 2026, runtime: 164 });
    expect(f.screenings).toHaveLength(1);
    expect(f.screenings[0]).toMatchObject({ start: '2027-01-04T18:30', attrs: ['35mm', 'Q&A'], availability: 'available' });
    expect(f.screenings[0]!.url).toMatch(/^https:\/\/tickets\.paristheaternyc\.com\/order\/showtimes\/2001-\d+\/seats$/);
  });
});

describe('matching harder titles', () => {
  const listed = (title: string, director: string | null, year: number, runtime: number) => ({ title, director, year, runtime });
  const tmdb = (titles: string[], director: string, year: number, runtime: number, obvious = false) => ({ titles, directors: [director], year, runtime, obvious });
  it('accepts a re-release and a longer cut by the same director', () => {
    expect(scoreMatch(listed('Apocalypse Now', 'Francis Ford Coppola', 2019, 183), tmdb(['Apocalypse Now'], 'Francis Ford Coppola', 1979, 147))).toBeGreaterThanOrEqual(6);
  });
  it('still prefers the right one when a director remade their own film', () => {
    const f = listed('Funny Games', 'Michael Haneke', 2007, 111);
    expect(scoreMatch(f, tmdb(['Funny Games'], 'Michael Haneke', 2007, 111))).toBeGreaterThan(scoreMatch(f, tmdb(['Funny Games'], 'Michael Haneke', 1997, 109)));
  });
  it('finds Se7en even when search does not, and is not fooled by a sequel', async () => {
    const se7en = { id: 807, title: 'Se7en', original_title: 'Se7en', release_date: '1995-09-22', runtime: 127, vote_count: 20000, vote_average: 8.4, credits: { crew: [{ job: 'Director', name: 'David Fincher' }] } };
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string | URL) => {
      const path = new URL(String(u)).pathname; asked.push(path);
      return Response.json(path.endsWith('/discover/movie') ? { results: [{ ...se7en, id: 1, title: 'Casino', original_title: 'Casino' }, se7en] } : path.endsWith('/movie/807') ? se7en : { results: [] });
    });
    const film = { ...parseCalendar(file('metrograph.html'), NOW)[0]!, title: 'Seven', director: null, year: 1995, runtime: 130 };
    expect(await match(film)).toMatchObject({ id: 807, title: 'Se7en' });
    expect(asked.some((p) => p.endsWith('/movie/1'))).toBe(false);
    vi.unstubAllGlobals();
    expect(scoreMatch(listed('Alien', null, 1979, 117), tmdb(['Aliens'], 'James Cameron', 1986, 137))).toBeLessThan(4);
  });
  it('accepts another spelling when TMDB itself is sure, but not for a different director or length', () => {
    expect(scoreMatch(listed('Seven', null, 1995, 130), tmdb(['Se7en'], 'David Fincher', 1995, 127, true))).toBeGreaterThanOrEqual(4);
    expect(scoreMatch(listed('The Nun', null, 1966, 140), tmdb(['La Religieuse'], 'Jacques Rivette', 1966, 140, true))).toBeGreaterThanOrEqual(4);
    expect(scoreMatch(listed('The Nun', null, 1966, 140), tmdb(['La Religieuse'], 'Jacques Rivette', 1966, 140))).toBeLessThan(4);
    expect(scoreMatch(listed('Seven', 'Someone Else', 1995, 130), tmdb(['Se7en'], 'David Fincher', 1995, 127, true))).toBeLessThan(4);
    expect(scoreMatch(listed('Seven', null, 1995, 75), tmdb(['Se7en'], 'David Fincher', 1995, 127, true))).toBeLessThan(4);
  });
  it('knows a director despite spelling, and rejects a remake by someone else', () => {
    expect(scoreMatch(listed('The Day He Arrives', 'Hong Sangsoo', 2012, 90), tmdb(['The Day He Arrives'], 'Hong Sang-soo', 2011, 79))).toBeGreaterThanOrEqual(6);
    expect(scoreMatch(listed('The Wizard of Oz', 'Victor Flemming', 1939, 102), tmdb(['The Wizard of Oz'], 'Victor Fleming', 1939, 102))).toBe(9);
    expect(scoreMatch(listed('Solaris', 'Andrei Tarkovsky', 1976, 167), tmdb(['Solaris'], 'Steven Soderbergh', 2002, 99))).toBeLessThan(4);
  });
});

describe('across theaters', () => {
  it('finds plainer titles to look up', () => {
    expect(simplerTitles('Halle Lindholm selects You, the Living')).toContain('You, the Living');
    expect(simplerTitles('Paul Grimstad Presents Pink Floyd: The Wall')).toContain('Pink Floyd: The Wall');
    expect(simplerTitles("Miami Vice: Director's Final Cut")).toEqual(['Miami Vice']);
    expect(simplerTitles('La Religieuse (The Nun)')).toEqual(['La Religieuse']);
    expect(simplerTitles('Stalker')).toEqual([]);
  });
  it('joins one film from two theaters, and keeps the cut as a tag', () => {
    const base = parseCalendar(file('metrograph.html'), NOW).find((f) => f.title === 'Apocalypse Now: Redux')!;
    const other: SourceFilm = { ...base, theater: 'paris', slug: 'x', title: 'Apocalypse Now Final Cut', attrs: [], screenings: [{ ...base.screenings[0]!, id: 'p', theater: 'paris' }] };
    const m = { id: 28, uncertain: false, checkedAt: '', title: 'Apocalypse Now' };
    const [film, ...rest] = merge([base, other], { [`metrograph/${base.slug}`]: m, 'paris/x': m }, () => NOW);
    expect(rest).toEqual([]);
    expect(film!.sources.map((s) => s.theater).sort()).toEqual(['metrograph', 'paris']);
    expect(film!.screenings.map((s) => [s.theater, s.attrs.at(-1)]).sort()).toEqual([['metrograph', 'Redux'], ['paris', 'Final Cut']]);
    expect(versionOf('The Final Cut of Something')).toBeNull();
  });
});

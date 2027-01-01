import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseComingSoon, parseDays, parseFilm, parseHome } from '../scraper/theaters/ifc.ts';
import { attrsFrom, checkGaps, openingDate, parseDate, parseTime } from '../scraper/theaters/text.ts';

const NOW = '2027-01-01T12:00';
const page = (n: string) => readFileSync(new URL(`./fixtures/${n}.html`, import.meta.url), 'utf8');
const film = (n: string) => parseFilm(page(n), n, NOW)!;

describe('IFC pages', () => {
  it('lists films from the homepage and coming soon', () => {
    const home = parseHome(page('home'));
    expect(home.size).toBe(28);
    expect(home.has('look-back')).toBe(true);
    expect(parseComingSoon(page('coming-soon'))).toHaveLength(17);
  });
  it('can check film pages against the homepage days', () => {
    const days = parseDays(page('home'), NOW), starts = film('look-back').screenings.map((s) => s.start.slice(0, 10));
    expect(days.get('look-back')!.length).toBeGreaterThan(3);
    expect(days.get('look-back')!.filter((d) => d > '2027-01-01' && !starts.includes(d))).toEqual([]);
  });
  it('accepts a small gap but not a broken page', () => {
    expect(() => checkGaps('X', ['a'], 50)).not.toThrow();
    expect(() => checkGaps('X', ['a', 'b'], 10)).toThrow('2 of 10');
    expect(() => checkGaps('X', [], 0)).not.toThrow();
  });
  it('reads showtimes, sold-out Q&As and a missing year', () => {
    const f = film('look-back');
    expect(f).toMatchObject({ title: 'Look Back', director: 'Hirokazu Kore-eda', year: null, runtime: 100, opens: '2026-12-30' });
    expect(f.screenings.length).toBeGreaterThan(30);
    const qa = f.screenings.filter((s) => s.attrs.includes('Q&A'));
    expect(qa).toHaveLength(5);
    expect(qa[0]).toMatchObject({ start: '2027-01-08T19:00', availability: 'soldout', note: 'Q&A with Hirokazu Kore-eda at 7:00!' });
    expect(new Set(f.screenings.map((s) => s.id)).size).toBe(f.screenings.length);
  });
  it('joins an event to its existing showtime', () => {
    const f = film('the-devils');
    expect(f.attrs).toEqual(['4K']);
    expect(f.screenings.filter((s) => s.start === '2027-01-04T15:45')).toMatchObject([{ attrs: ['Free'], availability: 'boxoffice' }]);
  });
  it('tags open captions, and handles no showtimes yet', () => {
    expect(film('la-bola-negra-oc').attrs).toContain('Open captions');
    expect(film('daisies')).toMatchObject({ year: 1966, opens: '2027-01-08', screenings: [] });
  });
});

describe('dates and times', () => {
  it('works out the year across New Year', () => {
    expect(parseDate('Fri Jan 1', '2026-12-28T10:00')).toBe('2027-01-01');
    expect(parseDate('Wed Dec 30', NOW)).toBe('2026-12-30');
    expect(openingDate('Thursday, December 31 - Saturday, January 2, 2027', NOW)).toBe('2026-12-31');
  });
  it('guesses am or pm only when missing', () => {
    expect(['7:00', '11:15', '12:05 am', '12:30', '11:25 am'].map(parseTime)).toEqual(['19:00', '11:15', '00:05', '12:30', '11:25']);
  });
  it('finds attributes', () => {
    expect(attrsFrom('New 35mm print! Q&A w/ dir. in person')).toEqual(['35mm', 'Q&A', 'Guest']);
  });
});

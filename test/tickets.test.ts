import { describe, expect, it } from 'vitest';
import { defaultConfig, withDefaults } from '../shared/config.ts';
import { evaluate, personal, type Ctx } from '../shared/rules.ts';
import { dataKey, newDevice, openEither, seal } from '../shared/seal.ts';
import { addTickets, giveTicket, makeTicket, openOf } from '../shared/tickets.ts';
import type { Config, Film, Screening } from '../shared/types.ts';
import { trackRuns, type Runs } from '../scraper/runs.ts';

const show = (id: string, start: string): Screening => ({ id, theater: 'ifc', start, url: 'u', availability: 'available', format: null, attrs: [], note: null });
const film = (key: string, runtime: number | null, ...starts: string[]): Film => ({
  key, tmdbId: null, uncertain: false, title: key, director: null, year: 1970, runtime, country: null, cast: null, description: '', poster: null, still: false,
  rating: null, wide: false, attrs: [], opens: null, firstSeen: '2027-01-01T09:00', sources: [{ id: `ifc/${key}`, theater: 'ifc', url: 'u', title: key }],
  screenings: starts.map((s) => show(`${key}:${s}`, s)),
});
const ctx = (c: Partial<Config>, now: string, tickets: Ctx['tickets'] = []): Ctx => {
  const config = { ...defaultConfig, rules: [], ...c };
  return { config, now, tickets, me: personal(null, null, config) };
};

describe('moved to hidden', () => {
  const hidden = { booth: { title: 'booth', at: '2027-01-02T12:00' } };
  const at = (runs: Runs | undefined, now: string, ...starts: string[]) => {
    const f = film('booth', 120, ...starts);
    const next = trackRuns([f], runs, now);
    return { runs: next, hiddenBy: evaluate(f, ctx({ hidden }, now)).hiddenBy };
  };
  it('lasts through the run, added times and short gaps, but not into a later run', () => {
    const one = at(undefined, '2027-01-02T13:00', '2027-01-05T20:00');
    expect(one.hiddenBy).toBe('Hidden by you');
    const more = at(one.runs, '2027-01-05T09:00', '2027-01-05T20:00', '2027-01-20T20:00');
    expect(more.hiddenBy).toBe('Hidden by you');
    const gap = at(more.runs, '2027-01-25T09:00', '2027-02-01T20:00');
    expect(gap.hiddenBy).toBe('Hidden by you');
    const empty = trackRuns([], gap.runs, '2029-01-01T09:00');
    expect(empty).toEqual({});
    expect(at(empty, '2029-01-02T09:00', '2029-01-05T20:00').hiddenBy).toBeNull();
  });
  it('carries on when TMDB changes the film key', () => {
    const runs = trackRuns([film('title:x', 90, '2027-01-05T20:00')], {}, '2027-01-02T09:00');
    const f = { ...film('tmdb:9', 90, '2027-01-06T20:00'), sources: film('title:x', 90).sources };
    trackRuns([f], runs, '2027-01-03T09:00');
    expect(f.runSince).toBe('2027-01-02T09:00');
  });
  it('keeps what was hidden in older settings', () => {
    const c = withDefaults({ hiddenFilms: ['a'], hiddenTitles: { a: 'A' } });
    expect(c.hidden.a!.title).toBe('A');
    expect(c).not.toHaveProperty('hiddenFilms');
  });
});

describe('tickets', () => {
  const mine = film('mine', 100, '2027-01-09T19:00'), ticket = makeTicket(mine, mine.screenings[0]!);
  const clash = (runtime: number | null, start: string) =>
    evaluate(film('other', runtime, start), ctx({}, '2027-01-09T10:00', [ticket])).screenings[0]!.faint;
  it('dims what overlaps, with 15 minutes to spare for a double feature', () => {
    // Mine runs 7:00 to 8:40.
    expect(['19:00', '20:24', '20:25', '20:40'].map((t) => clash(90, `2027-01-09T${t}`))).toEqual([true, true, false, false]);
    // These start first: 90 minutes from 5:45 ends at 7:15.
    expect(['17:46', '17:45', '17:00'].map((t) => clash(90, `2027-01-09T${t}`))).toEqual([true, false, false]);
    expect([clash(null, '2027-01-09T17:30'), clash(90, '2027-01-10T19:00')]).toEqual([true, false]);
  });
  it('never dims the showing I am going to, even if the theater renumbers it', () => {
    const work = film('work', 100, '2027-01-05T14:00'), t = { ...makeTicket(work, work.screenings[0]!), id: 'old' };
    expect(evaluate(work, ctx({}, '2027-01-05T09:00')).screenings[0]!.faint).toBe(true);
    expect(evaluate(work, ctx({}, '2027-01-05T09:00', [t])).screenings[0]).toMatchObject({ faint: false, clash: null, ticket: { id: 'old' } });
  });
  it('keep one for me, and never drop or double-book a promised one', () => {
    const three = addTickets(addTickets(ticket, 1), 1);
    const sam = giveTicket(three, null, 'Sam'), both = giveTicket(sam, null, 'Ana');
    expect([openOf(ticket), openOf(three), openOf(sam), openOf(both)]).toEqual([0, 2, 1, 0]);
    expect(giveTicket(both, null, 'Extra').people).toEqual(['Sam', 'Ana']);
    expect(addTickets(both, -1).count).toBe(3);
    expect(giveTicket(both, 'Sam', 'Lee').people).toEqual(['Lee', 'Ana']);
    expect(openOf(giveTicket(both, 'Sam', null))).toBe(1);
    expect(addTickets(ticket, -1).count).toBe(1);
  });
  it('are encrypted, and a newer device can read them once it has the averages key', async () => {
    const key = await dataKey('secret'), phone = await newDevice(), laptop = await newDevice();
    const file = await seal([ticket], key, [phone.device]);
    expect(JSON.stringify(file)).not.toContain('mine');
    expect(await openEither(file, null, phone)).toEqual([ticket]);
    expect(await openEither(file, null, laptop)).toBeNull();
    expect(await openEither(file, await seal({}, key, [laptop.device]), laptop)).toEqual([ticket]);
  });
});

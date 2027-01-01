import type { Screening, SourceFilm } from '../../shared/types.ts';
import { getText, sleep } from '../http.ts';
import type { PageCache, Theater } from './index.ts';
import { attrsFrom, fingerprint, squash } from './text.ts';

const BASE = 'https://www.paristheaternyc.com';

const tag = (name: string): string[] => {
  const known = attrsFrom(name);
  return known.length ? known : /short film/i.test(name) ? ['Plus a short'] : [name];
};

/** Adds one day's answer from the schedule the theater's own site reads. */
export function addDay(json: any, films: Map<string, SourceFilm>): void {
  const r = json.relatedData;
  const people = new Map<string, string>(r.castAndCrew.map((p: any) =>
    [p.id, squash([p.name.givenName, p.name.middleName, p.name.familyName].filter(Boolean).join(' '))]));
  const attrs = new Map<string, string>(r.attributes.map((a: any) => [a.id, a.name.text]));
  for (const f of r.films) {
    if (films.has(f.id)) continue;
    const who = (role: string) => f.castAndCrew.filter((c: any) => c.roles.includes(role))
      .map((c: any) => people.get(c.castAndCrewMemberId)).filter(Boolean).join(', ') || null;
    films.set(f.id, {
      theater: 'paris', slug: f.id, url: `${BASE}/`, title: squash(f.title.text),
      director: who('Director'), year: f.releaseDate ? +f.releaseDate.slice(0, 4) : null, runtime: f.runtimeInMinutes || null,
      country: null, cast: who('Actor'), format: null, attrs: attrsFrom(f.title.text),
      description: f.synopsis?.text?.trim() ?? '', image: null, opens: null, screenings: [],
    });
  }
  for (const s of json.showtimes) {
    const film = films.get(s.filmId), start = s.schedule?.startsAt?.slice(0, 16);
    if (!film || !start || film.screenings.some((x) => x.id === `paris:${s.id}`)) continue;
    const found = [...new Set<string>(s.attributeIds.flatMap((id: string) => (attrs.has(id) ? tag(attrs.get(id)!) : [])))];
    const show: Screening = {
      id: `paris:${s.id}`, theater: 'paris', start, url: `https://tickets.paristheaternyc.com/order/showtimes/${s.id}/seats`,
      availability: s.isSoldOut ? 'soldout' : 'available', format: found.find((a) => /^\d+mm$/.test(a)) ?? null, attrs: found, note: null,
    };
    film.screenings.push(show);
    film.screenings.sort((a, b) => a.start.localeCompare(b.start));
    film.opens = film.screenings[0]!.start.slice(0, 10);
  }
}

export const paris: Theater = {
  id: 'paris',
  name: 'Paris Theater',
  async fetch(cache, now) {
    const today = now.slice(0, 10);
    const { datesByFilm } = JSON.parse(await getText(`${BASE}/api/showtime-dates`)) as { datesByFilm: Record<string, string[]> };
    const dates = [...new Set(Object.values(datesByFilm).flat())].filter((d) => d >= today).sort();
    if (!dates.length) throw new Error('Paris Theater listed no dates; its schedule may have changed');
    // One request per date, so only when the calendar changes, or hourly to notice sell-outs.
    const sign = fingerprint(JSON.stringify(Object.entries(datesByFilm).sort()) + today);
    const old = Object.values(cache);
    if (old.length && old.every((c) => c.sign === sign && Date.now() - Date.parse(c.fetchedAt) < 3_300_000)) return cache;
    const films = new Map<string, SourceFilm>();
    for (const d of dates) {
      addDay(JSON.parse(await getText(`${BASE}/api/showtimes/by-date?date=${d}`)), films);
      await sleep(250);
    }
    if (![...films.values()].some((f) => f.screenings.some((s) => s.start >= today)))
      throw new Error('Paris Theater listed no showtimes; its schedule may have changed');
    const fetchedAt = new Date().toISOString();
    return Object.fromEntries([...films].map(([id, film]) => [id, { sign, fetchedAt, film }])) as PageCache;
  },
};

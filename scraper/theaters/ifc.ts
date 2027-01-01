import * as cheerio from 'cheerio';
import type { Availability, LocalTime, Screening, SourceFilm } from '../../shared/types.ts';
import { addDays } from '../../shared/time.ts';
import { getText, sleep } from '../http.ts';
import type { Theater } from './index.ts';
import { attrsFrom, checkGaps, fingerprint, openingDate, parseDate, parseTime, squash } from './text.ts';

const BASE = 'https://www.ifccenter.com';
const slugOf = (href = '') => href.match(/\/films\/([^/?#]+)/)?.[1] ?? null;
const eventId = (href = '') => href.match(/evtinfo=(\d+)/)?.[1] ?? null;

const availability = (label: string, url: string | null): Availability =>
  /sold\s*out/i.test(label) ? 'soldout' : /box office/i.test(label) ? 'boxoffice' : url ? 'available' : 'none';

/** Films linked from the homepage schedule, each with a fingerprint that changes when its listing does. */
export function parseHome(html: string): Map<string, string> {
  const $ = cheerio.load(html);
  const parts = new Map<string, string[]>();
  const add = (slug: string | null, text: string) => {
    if (slug) parts.set(slug, [...(parts.get(slug) ?? []), text]);
  };
  $('.daily-schedule').each((_, day) => {
    const date = squash($(day).children('h3').text());
    $(day).children('ul').children('li').each((_, li) => {
      const a = $(li).find('a[href*="/films/"]').first();
      add(slugOf(a.attr('href')), date + squash($(li).find('.details').text()));
    });
  });
  $('.ipe-single-container').each((_, li) =>
    add(slugOf($(li).find('.ipe-title a').attr('href')), squash($(li).children('p').text())));
  return new Map([...parts].map(([k, v]) =>
    [k, fingerprint([...new Set(v)].sort().join('|'))]));
}

/** The days each film plays, from the homepage, to check its own page against. */
export function parseDays(html: string, now: LocalTime): Map<string, string[]> {
  const $ = cheerio.load(html), days = new Map<string, string[]>();
  $('.daily-schedule').each((_, day) => {
    const date = parseDate($(day).children('h3').text(), now);
    $(day).children('ul').children('li').each((_, li) => {
      const slug = slugOf($(li).find('a[href*="/films/"]').first().attr('href'));
      if (slug && date && $(li).find('ul.times li').length) days.set(slug, [...(days.get(slug) ?? []), date]);
    });
  });
  return days;
}

export function parseComingSoon(html: string): string[] {
  const $ = cheerio.load(html);
  return [...new Set($('.ifc-grid-item a[href*="/films/"]').toArray()
    .map((a) => slugOf($(a).attr('href'))).filter((s): s is string => !!s))];
}

export function parseFilm(html: string, slug: string, now: LocalTime): SourceFilm | null {
  const $ = cheerio.load(html);
  $('br').replaceWith(' ');
  const h1 = $('h1.title').first();
  const title = squash(h1.text());
  if (!title) return null;

  const info: Record<string, string> = {};
  $('ul.film-details').first().children('li').each((_, li) => {
    const k = squash($(li).children('strong').first().text());
    info[k.toLowerCase()] = squash($(li).text()).slice(k.length).trim();
  });

  // The film's own prose: paragraphs beside the schedule, not the site-wide sidebar.
  const paragraphs = $('ul.film-details').first().prevAll('p').not('.date-time').toArray().reverse()
    .map((p) => squash($(p).text())).filter(Boolean);
  const description = paragraphs.join('\n\n');

  const format = info.format || null;
  // Prose can mention a Q&A for one date, so only print and restoration facts apply to every screening.
  const filmAttrs = [...new Set([
    ...attrsFrom(`${title} ${format ?? ''}`),
    ...attrsFrom(description).filter((a) => ['4K', '35mm', '70mm', '16mm'].includes(a)
      && new RegExp(`(new|in|on|from a)\\s+(a\\s+)?(new\\s+)?${a}|${a}\\s+(restoration|print|dcp)`, 'i').test(description)),
  ])];

  const byId = new Map<string, Screening>();
  const events: { id: string | null; date: string | null; text: string; url: string | null; label: string }[] = [];
  $('ul.schedule-list > li').each((_, li) => {
    const times = $(li).find('ul.times');
    if (!times.length) {
      const a = $(li).find('a.ifc-button');
      events.push({
        id: eventId(a.attr('href')), date: parseDate($(li).find('span strong').first().text(), now),
        text: squash($(li).find('.details p').text()), url: a.attr('href') ?? null, label: squash(a.text()),
      });
      return;
    }
    const date = parseDate($(li).find('.details > p').first().text(), now);
    times.children('li').each((_, t) => {
      const time = parseTime($(t).find('span').first().text());
      if (!date || !time) return;
      const a = $(t).find('a').first();
      const url = a.attr('href')?.trim() ?? null;
      const label = squash(a.text() || $(t).text());
      const id = `ifc:${eventId(url ?? '') ?? `${slug}:${date}T${time}`}`;
      byId.set(id, { id, theater: 'ifc', start: `${date}T${time}`, url, availability: availability(label, url), format, attrs: [], note: null });
    });
  });

  for (const e of events) {
    const time = parseTime(e.text);
    let s = (e.id && byId.get(`ifc:${e.id}`))
      || [...byId.values()].find((x) => e.date && time && x.start === `${e.date}T${time}`);
    if (!s && e.date && time) {
      const id = `ifc:${e.id ?? `${slug}:${e.date}T${time}`}`;
      s = { id, theater: 'ifc', start: `${e.date}T${time}`, url: e.url, availability: availability(e.label, e.url), format, attrs: [], note: null };
      byId.set(id, s);
    }
    if (!s) continue;
    const found = attrsFrom(e.text);
    s.attrs = [...new Set([...s.attrs, ...(found.length ? found : ['Special event'])])];
    s.note = s.note && s.note !== e.text ? `${s.note} ${e.text}` : e.text;
    if (/sold\s*out/i.test(e.label)) s.availability = 'soldout';
    if (/box office/i.test(e.label)) s.availability = 'boxoffice';
  }

  const num = (s?: string) => (s?.match(/\d+/) ? +s.match(/\d+/)![0] : null);
  const screenings = [...byId.values()].sort((a, b) => a.start.localeCompare(b.start));
  return {
    theater: 'ifc', slug, url: `${BASE}/films/${slug}/`, title,
    director: info.director || info.directors || null, year: num(info.year), runtime: num(info['running time']),
    country: info.country || null, cast: info.cast || null, format, attrs: filmAttrs, description,
    image: $('meta[property="og:image"]').attr('content') ?? null,
    opens: openingDate(squash($('p.date-time').first().text()), now) ?? screenings[0]?.start.slice(0, 10) ?? null,
    screenings,
  };
}

export const ifc: Theater = {
  id: 'ifc',
  name: 'IFC Center',
  async fetch(cache, now) {
    const front = await getText(BASE + '/');
    const home = parseHome(front), days = parseDays(front, now);
    const soon = parseComingSoon(await getText(BASE + '/coming-soon/'));
    if (!home.size) throw new Error('IFC homepage listed no films; its layout may have changed');

    const today = now.slice(0, 10);
    const slugs = new Set([...home.keys(), ...soon,
      // A film between runs can drop off both pages while still having tickets on sale.
      ...Object.entries(cache).filter(([, c]) => c.film?.screenings.some((s) => s.start >= now)).map(([k]) => k)]);
    // Today is left out, since past showings drop off.
    const lacks = (slug: string, film?: SourceFilm) =>
      (days.get(slug) ?? []).filter((d) => d > today && !film?.screenings.some((s) => s.start.startsWith(d)));
    const next: typeof cache = {};
    let failures = 0;
    for (const slug of slugs) {
      const old = cache[slug];
      const sign = home.get(slug) ?? 'soon';
      const age = old ? Date.now() - Date.parse(old.fetchedAt) : Infinity;
      const hasEvent = old?.film?.screenings.some((s) => s.note && s.start >= now);
      if (old && old.sign === sign && age < (hasEvent || lacks(slug, old.film).length ? 1 : 6) * 3_600_000) { next[slug] = old; continue; }
      try {
        await sleep(400);
        const film = parseFilm(await getText(`${BASE}/films/${slug}/`), slug, now);
        if (!film) throw new Error(`no title on ${slug}`);
        next[slug] = { sign, fetchedAt: new Date().toISOString(), film };
      } catch (e) {
        failures++;
        console.warn(`ifc/${slug}: ${(e as Error).message}`);
        if (old) next[slug] = old;
      }
    }
    if (failures > slugs.size / 2) throw new Error(`${failures} of ${slugs.size} IFC film pages failed`);
    if (!Object.values(next).some((c) => c.film.screenings.some((s) => s.start >= now)))
      throw new Error('IFC film pages listed no showtimes; their layout may have changed');
    checkGaps('IFC Center', [...days.keys()].flatMap((slug) => lacks(slug, next[slug]?.film).map((d) => `${slug} ${d}`)),
      [...days.values()].flat().filter((d) => d > today).length);
    for (const [k, c] of Object.entries(next)) {
      const last = c.film.screenings.at(-1)?.start.slice(0, 10) ?? c.film.opens;
      if (last && last < addDays(today, -1) && !home.has(k) && !soon.includes(k)) delete next[k];
    }
    return next;
  },
};

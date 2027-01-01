import * as cheerio from 'cheerio';
import type { LocalTime, Screening, SourceFilm } from '../../shared/types.ts';
import { addDays, weekday } from '../../shared/time.ts';
import { getText, sleep } from '../http.ts';
import type { Theater } from './index.ts';
import { attrsFrom, checkGaps, fingerprint, openingDate, parseDate, parseTime, squash } from './text.ts';

const BASE = 'https://filmforum.org';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const slugOf = (href = '') => href.match(/\/film\/([^/?#]+)/)?.[1] ?? null;
const SMALL = new Set(['a', 'an', 'and', 'at', 'by', 'de', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

/** Film Forum shouts its titles. Used as shown when TMDB has no match. */
export const calm = (s: string) => (/[a-z]{2}/.test(s) ? s
  : s.toLowerCase().replace(/[\p{L}\p{N}’']+/gu, (w, i, all: string) =>
    (/^(usa|uk)$/.test(w) ? w.toUpperCase() : i && SMALL.has(w) && !/:\s$/.test(all.slice(0, i)) ? w : w[0]!.toUpperCase() + w.slice(1))));

/** Like the page's text, but keeps line breaks, which separate a date from its times. */
const lines = ($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>): string[] => {
  const c = el.clone();
  c.find('br').replaceWith('\n');
  c.find('p').append('\n');
  // Runs of hard spaces stand in for columns.
  return c.text().replace(/[ \u00a0]*\u00a0[ \u00a0]{2,}/g, ' | ').split('\n').map(squash).filter(Boolean);
};

export interface Listed { start: LocalTime; captions: boolean }

/** The homepage grid: today and the next six days, labelled only by weekday. Showings it cannot read go in `unread`. */
export function parseWeek(html: string, now: LocalTime, unread: string[] = []): Map<string, Listed[]> {
  const $ = cheerio.load(html);
  const films = new Map<string, Listed[]>();
  const labels = $('.showtimes-table #tabs > ul li').toArray().map((li) => DAYS.indexOf(squash($(li).text()).slice(0, 3).toLowerCase()));
  // The grid may turn over a little before or after midnight.
  const first = [0, -1, 1].map((n) => addDays(now, n)).find((d) => weekday(d) === labels[0]);
  if (!first) return films;
  labels.forEach((day, i) => {
    const date = addDays(first, i);
    $(`.showtimes-table #tabs-${i} p`).each((_, p) => {
      const slug = slugOf($(p).find('a[href*="/film/"]').first().attr('href'));
      if (!slug) return;
      $(p).children('span').not('.alert').each((_, t) => {
        const time = weekday(date) === day && parseTime($(t).text());
        if (!time) { if (squash($(t).text())) unread.push(`${slug} ${squash($(t).text())}`); }
        else films.set(slug, [...(films.get(slug) ?? []), { start: `${date}T${time}`, captions: /\(OC\)/i.test($(t).text()) }]);
      });
    });
  });
  return films;
}

export const filmLinks = (html: string): string[] => {
  const $ = cheerio.load(html);
  return [...new Set($('a[href*="/film/"]').toArray().map((a) => slugOf($(a).attr('href'))).filter((s): s is string => !!s))];
};

/** Times written under a date: "Sunday, January 3 / 11:00" or "Monday, January 4 at 6:00 & 8:10". */
export function datedTimes(text: string[], now: LocalTime): LocalTime[] {
  const out: LocalTime[] = [];
  let date: string | null = null;
  for (const line of text) {
    const d = parseDate(line, now);
    // A range of days does not say which times belong to which day.
    if (d) date = /\s[-–—]\s|\bthrough\b/.test(line) ? null : d;
    if (date) for (const t of line.matchAll(/\b\d{1,2}:\d{2}\s*(?:am|pm)?/gi)) out.push(`${date}T${parseTime(t[0])}`);
  }
  return [...new Set(out)];
}

export function parseFilm(html: string, slug: string, week: Listed[], now: LocalTime): SourceFilm | null {
  const $ = cheerio.load(html);
  const heading = lines($, $('h2.main-title').first());
  if (!heading.length) return null;
  // "Jean-Pierre Melville’s / UN FLIC": a possessive line above the title is a credit.
  const name = (heading.length > 1 && /[’']s?$/i.test(heading[0]!) ? heading.slice(1) : heading).join(' ')
    // "Harold Lloyd in GIRL SHY"
    .replace(/^.*[a-z]{2}.*? in (?=[^a-z]{4,}$)/, '');
  const page = $('h2.main-title').first().parent();
  const tickets = page.find('.connect a[href*="my.filmforum.org"]').attr('href') ?? null;
  const banner = lines($, page.find('.urgent')), urgent = banner.join(' ');
  const copy = page.find('.copy').first();
  copy.find('h3').first().nextAll().addBack().remove();
  const paragraphs = copy.children('p').toArray().map((p) => lines($, $(p)));
  const all = paragraphs.flat(), text = all.join('\n');
  const grab = (re: RegExp) => squash(text.match(re)?.[1] ?? '') || null;
  const credit = text.match(/^(.{2,80}?),?\s+((?:18|19|20)\d{2})$/m), newer = text.match(/^((?:19|20)\d{2})[\s|]+(\d+)\s*min\.?[\s|]*([^|\n]*?)(?:\s+in\s[^|\n]*)?(?:\|.*)?$/im);
  const runtime = text.match(/(\d{2,3})\s*min\b/i)?.[1];
  const titleYear = name.match(/\(((?:18|19|20)\d{2})\)$/)?.[1];
  const director = grab(/^Directed (?:and \w+ )?by (.+)$/im) ?? (banner.map((l) => l.match(/^(?:Written (?:and|&) )?Directed by (.+?)(?=\s+(?:starring|with|executive|co-directed)\b|[•|]|$)/i)?.[1]).find(Boolean) ?? null);
  const attrs = [...new Set([...attrsFrom(`${name} ${urgent}`).filter((a) => a !== 'Q&A' && a !== 'Intro' && a !== 'Guest'),
    ...attrsFrom(text).filter((a) => /^\d+mm$/.test(a) && new RegExp(`\\b(in|on|new)\\s+(a\\s+)?(new\\s+)?${a}|${a}\\s+print`, 'i').test(text))])];
  const format = attrs.find((a) => /^\d+mm$/.test(a)) ?? null;

  const shows = new Map<string, Screening>();
  const add = (start: LocalTime, extra: Partial<Screening> = {}) => {
    const old = shows.get(start);
    shows.set(start, {
      id: `filmforum:${slug}:${start}`, theater: 'filmforum', start, url: tickets, format, availability: 'none', attrs: [], note: null, ...old, ...extra,
    });
  };
  for (const w of week) add(w.start, { attrs: w.captions ? ['Open captions'] : [] });
  const when = lines($, page.find('.details').first());
  // The grid is right about this week; the page's own dates reach further ahead.
  const known = week.length ? week.at(-1)!.start : '';
  for (const start of datedTimes(when, now)) if (start > known) add(start);
  $('#film-related-events').nextAll().find('.film-details').each((_, e) => {
    const [, ...rest] = lines($, $(e).find('.title').first());
    const starts = datedTimes(lines($, $(e).find('.details').first()), now);
    const note = rest.join(' ') || squash($(e).find('.title').first().text());
    const url = $(e).find('a[href*="my.filmforum.org"]').attr('href') ?? tickets;
    const found = attrsFrom(note);
    for (const start of starts) add(start, {
      url, note, attrs: [...new Set([...(shows.get(start)?.attrs ?? []), ...(found.length ? found : ['Special event'])])],
    });
  });
  const screenings = [...shows.values()].sort((a, b) => a.start.localeCompare(b.start))
    .map((s) => ({ ...s, availability: s.url ? 'available' as const : 'boxoffice' as const }));

  return {
    theater: 'filmforum', slug, url: `${BASE}/film/${slug}`, title: calm(squash(name.replace(/\s*\(\d{4}\)$/, ''))),
    director: director && calm(director), year: +(titleYear ?? credit?.[2] ?? newer?.[1] ?? 0) || null, runtime: runtime ? +runtime : null,
    country: credit ? credit[1]! : newer?.[3] ? calm(squash(newer[3])) : null, cast: grab(/^(?:Starring|With) (.+)$/im), format, attrs,
    description: paragraphs.map((p) => p.filter((l) => l.length > 120).join('\n')).filter(Boolean).join('\n\n'),
    image: $('meta[property="og:image"]').attr('content') ?? null,
    opens: [openingDate(when[0] ?? '', now), screenings[0]?.start.slice(0, 10)].filter((d): d is string => !!d).sort()[0] ?? null, screenings,
  };
}

export const filmforum: Theater = {
  id: 'filmforum',
  name: 'Film Forum',
  async fetch(cache, now) {
    const home = await getText(`${BASE}/`);
    const unread: string[] = [], week = parseWeek(home, now, unread);
    if (!week.size) throw new Error('Film Forum listed no showtimes; its homepage may have changed');
    checkGaps('Film Forum', unread, unread.length + [...week.values()].flat().length);
    const slugs = new Set([...week.keys(), ...filmLinks(await getText(`${BASE}/now_playing`)), ...filmLinks(await getText(`${BASE}/coming_soon`))]);
    const next: typeof cache = {};
    let failures = 0;
    for (const slug of slugs) {
      const old = cache[slug], listed = week.get(slug) ?? [], sign = fingerprint(JSON.stringify(listed));
      if (old && old.sign === sign && Date.now() - Date.parse(old.fetchedAt) < 6 * 3_600_000) { next[slug] = old; continue; }
      try {
        await sleep(400);
        const film = parseFilm(await getText(`${BASE}/film/${slug}`), slug, listed, now);
        if (!film) throw new Error(`no title on ${slug}`);
        next[slug] = { sign, fetchedAt: new Date().toISOString(), film };
      } catch (e) {
        failures++;
        console.warn(`filmforum/${slug}: ${(e as Error).message}`);
        if (old) next[slug] = old;
      }
    }
    if (failures > slugs.size / 2) throw new Error(`${failures} of ${slugs.size} Film Forum pages failed`);
    return next;
  },
};

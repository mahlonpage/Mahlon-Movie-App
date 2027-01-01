import * as cheerio from 'cheerio';
import type { LocalTime, Screening, SourceFilm } from '../../shared/types.ts';
import { getText } from '../http.ts';
import type { Theater } from './index.ts';
import { attrsFrom, checkGaps, fingerprint, parseDate, parseTime, squash } from './text.ts';

const CALENDAR = 'https://metrograph.com/nyc/';
const DATE = /\b(?:(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?,?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?\b/gi;

/**
 * "Q&A with X on Friday, January 8th" is repeated under every date the film plays.
 * Returns the part about `date`, or all of it when no dates are named.
 */
export function noteFor(text: string, date: string, now: LocalTime): string | null {
  const found = [...text.matchAll(DATE)];
  if (!found.length) return text || null;
  let from = 0;
  const mine: string[] = [];
  for (const m of found) {
    const end = m.index + m[0].length;
    if (parseDate(m[0], now) === date) mine.push(text.slice(from, end).replace(/^[\s,;.]*(and\s+)?/i, ''));
    from = end;
  }
  return mine.join('; ') || null;
}

/** The whole season is one page: a block per day, a card per film, a link per showing. Links it cannot read go in `unread`. */
export function parseCalendar(html: string, now: LocalTime, unread: string[] = []): SourceFilm[] {
  const $ = cheerio.load(html);
  const films = new Map<string, SourceFilm>();
  $('[id^="calendar-list-day-"]').each((_, day) => {
    const date = $(day).attr('id')!.slice(-10);
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) return;
    $(day).children('.item').each((_, item) => {
      const a = $(item).find('a.title').first();
      const url = a.attr('href') ?? '', slug = url.match(/\/film\/([^/?#]+)/)?.[1];
      if (!slug) return;
      const full = squash(a.text());
      // "[35mm]" repeats the format; "[Part 2]" and "[Extended Hong Kong Cut]" are worth a tag.
      const version = full.match(/\s*\[([^\]]+)\]$/)?.[1] ?? null;
      const facts = squash($(item).find('.film-metadata').text()).split(' / ');
      const year = facts.find((x) => /^\d{4}$/.test(x)), runtime = facts.find((x) => /^\d+\s?min$/.test(x));
      const format = facts.slice(1).find((x) => x !== year && x !== runtime) ?? null;
      const text = squash($(item).find('.film-description').text());
      // Text with no date and no event in it describes the film; anything else is about a showing.
      const about = !text.match(DATE) && !attrsFrom(text).length;
      let f = films.get(slug);
      if (!f) {
        const attrs = attrsFrom(`${format ?? ''} ${full}`);
        if (version && !attrsFrom(version).length && !/^dcp$/i.test(version)) attrs.push(version);
        films.set(slug, f = {
          theater: 'metrograph', slug, url, title: full.replace(/\s*\[[^\]]+\]$/, ''),
          director: /^\d/.test(facts[0] ?? '') ? null : facts[0] || null, year: year ? +year : null, runtime: runtime ? parseInt(runtime) : null,
          country: null, cast: null, format, attrs, description: about ? text : '',
          image: $(item).find('a.image img').attr('src') ?? null, opens: date, screenings: [],
        });
      }
      const note = about ? null : noteFor(text, date, now);
      const extra = note ? attrsFrom(note) : [];
      const times = $(item).find('.showtimes a').toArray();
      for (const t of times) {
        const time = parseTime($(t).text());
        if (!time) { unread.push(`${slug} ${date} ${squash($(t).text())}`); continue; }
        const link = $(t).attr('href')?.trim() || null, start = `${date}T${time}`;
        const sold = $(t).hasClass('sold_out') || /sold\s*out/i.test($(t).attr('title') ?? '');
        const s: Screening = {
          id: `metrograph:${slug}:${start}`, theater: 'metrograph', start, url: link ?? url, format,
          availability: sold ? 'soldout' : link ? 'available' : 'none',
          attrs: note ? (extra.length ? extra : ['Special event']) : [],
          note: note && times.length > 1 ? `${note}. The theater does not say which of the day's showings this is for.` : note,
        };
        if (!f.screenings.some((x) => x.id === s.id)) f.screenings.push(s);
      }
    });
  });
  return [...films.values()];
}

export const metrograph: Theater = {
  id: 'metrograph',
  name: 'Metrograph',
  async fetch(_, now) {
    const unread: string[] = [], films = parseCalendar(await getText(CALENDAR), now, unread);
    checkGaps('Metrograph', unread, unread.length + films.flatMap((f) => f.screenings).length);
    if (!films.some((f) => f.screenings.some((s) => s.start >= now)))
      throw new Error('Metrograph listed no showtimes; its calendar may have changed');
    const fetchedAt = new Date().toISOString();
    return Object.fromEntries(films.map((film) => [film.slug, { sign: fingerprint(JSON.stringify(film.screenings)), fetchedAt, film }]));
  },
};

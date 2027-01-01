import { filmKey, fold as foldTitle } from './letterboxd.ts';
import type { Averages, Condition, Config, DiaryFile, Film, LetterboxdFile, ListsFile, LocalTime, Rule, Screening, Ticket } from './types.ts';
import { clashOf, ticketFor } from './tickets.ts';
import { dayNumber } from './time.ts';
import { inWorkHours } from './workhours.ts';

export interface Personal {
  seen: Record<string, number | null>;
  /** TMDB id -> films from the feed */
  diary: DiaryFile['films'];
  importedAt: string;
  averages: Averages;
  watchlist: Set<string>;
  /** TMDB ids from the linked watchlist */
  watchlistIds: Set<number>;
  lists: Record<string, Set<number>>;
}
export function personal(lb: LetterboxdFile | null, lists: ListsFile | null, config: Config, diary: DiaryFile | null = null, averages: Averages | null = null): Personal {
  const linked = lists?.[config.watchlistUrl]?.ids ?? [];
  // The website's copy is the watchlist. The upload only stands in until that has loaded once.
  return {
    seen: lb?.seen ?? {},
    diary: diary?.films ?? {},
    importedAt: lb?.importedAt ?? '',
    averages: averages ?? {},
    watchlist: new Set(linked.length ? [] : lb?.watchlist),
    watchlistIds: new Set(linked),
    lists: Object.fromEntries(config.lists.map((l) => [l.label, new Set(lists?.[l.url]?.ids)])),
  };
}

export interface Ctx { config: Config; me: Personal; now: LocalTime; tickets?: Ticket[] }

const fold = (s: unknown) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** The export has no ids, so match on title and year, allowing a year either way for festival dates. */
function find(f: Film, has: (key: string) => boolean): string | null {
  if (!f.year) return null;
  return [0, 1, -1].map((d) => filmKey(f.title, f.year! + d)).find(has) ?? null;
}
const seenKey = (f: Film, me: Personal) => find(f, (k) => Object.hasOwn(me.seen, k));
export const onWatchlist = (f: Film, me: Personal) =>
  (f.tmdbId !== null && me.watchlistIds.has(f.tmdbId)) || find(f, (k) => me.watchlist.has(k)) !== null;
export const isSeen = (f: Film, me: Personal) => !!me.diary[f.tmdbId ?? ''] || seenKey(f, me) !== null;
export const myRating = (f: Film, me: Personal) => {
  const k = seenKey(f, me), exported = k ? me.seen[k]! : null, logged = me.diary[f.tmdbId ?? ''];
  // Whichever is newer wins, but an unrated rewatch does not erase a rating.
  return logged && logged.at > me.importedAt ? logged.rating ?? exported : exported ?? logged?.rating ?? null;
};
export const lbAverage = (f: Pick<Film, 'tmdbId'>, me: Personal) => me.averages[f.tmdbId ?? '']?.rating ?? null;
export const listsOf = (f: Pick<Film, 'tmdbId'>, me: Personal) =>
  Object.keys(me.lists).filter((l) => f.tmdbId !== null && me.lists[l]!.has(f.tmdbId));
export const isNew = (f: Film, c: Ctx) => dayNumber(c.now) - dayNumber(f.firstSeen) < c.config.newDays;
export const attrsOf = (f: Film, s: Screening | null) =>
  s ? [...new Set([...f.attrs, ...s.attrs])] : [...new Set([...f.attrs, ...f.screenings.flatMap((x) => x.attrs)])];

function test(c: Condition, f: Film, s: Screening | null, ctx: Ctx): boolean {
  const yes = (v: boolean) => (c.op === 'not' ? !v : v);
  // A missing number never matches, so an unrated film is not "rated 2 or lower".
  const num = (v: number | null) => {
    if (v === null || c.value === null || c.value === '') return false;
    const t = Number(c.value);
    return c.op === 'gte' ? v >= t : c.op === 'lte' ? v <= t : yes(v === t);
  };
  const text = (v: string | null) => fold(c.value) !== '' && yes(fold(v).includes(fold(c.value)));
  switch (c.field) {
    case 'watchlist': return yes(onWatchlist(f, ctx.me));
    case 'seen': return yes(isSeen(f, ctx.me));
    case 'wide': return yes(f.wide);
    case 'new': return yes(isNew(f, ctx));
    case 'workHours': return s !== null && yes(inWorkHours(s.start, f.runtime, ctx.config.schedule));
    case 'list': return !!c.value && yes(listsOf(f, ctx.me).includes(String(c.value)));
    case 'attr': return !!c.value && yes(attrsOf(f, s).some((a) => fold(a) === fold(c.value)));
    case 'theater': return !!c.value && yes(s ? s.theater === c.value : f.sources.some((x) => x.theater === c.value));
    case 'title': return text(f.title);
    case 'director': return text(f.director);
    case 'myRating': return num(myRating(f, ctx.me));
    case 'lbRating': return num(lbAverage(f, ctx.me));
    case 'rating': return num(f.rating ?? null);
    case 'year': return num(f.year);
    case 'runtime': return num(f.runtime);
    case 'score': return num(scoreOf(f, s, ctx));
    case 'any': return yes(true);
  }
}

/** A rule with no conditions never matches: a half-written rule must not hide everything. */
export function matches(r: Rule, f: Film, s: Screening | null, ctx: Ctx): boolean {
  if (!r.conditions.length) return false;
  const t = (c: Condition) => test(c, f, s, ctx);
  return r.match === 'any' ? r.conditions.some(t) : r.conditions.every(t);
}

/** Entries in `hidden` for this film. Checks titles too, since a film's key changes once TMDB knows it. */
export const hiddenKeys = (f: Film, c: Config) =>
  [...new Set([f.key, ...[f.title, ...f.sources.map((s) => s.title)].map((t) => `title:${foldTitle(t)}`)])].filter((k) => Object.hasOwn(c.hidden, k));
/** Moved to hidden during this run. Showtimes added to the run stay hidden; a later run does not. */
export const isHiddenByHand = (f: Film, c: Config) => hiddenKeys(f, c).some((k) => c.hidden[k]!.at >= (f.runSince ?? ''));

const scoring = (ctx: Ctx) => ctx.config.rules.filter((r) => r.enabled && r.action.type === 'score' && !r.conditions.some((c) => c.field === 'score'));
const scoreOf = (f: Film, s: Screening | null, ctx: Ctx) =>
  scoring(ctx).reduce((n, r) => n + (r.action.type === 'score' && matches(r, f, s, ctx) ? r.action.points : 0), 0);

export interface ScoredScreening {
  s: Screening; score: number; work: boolean; hiddenBy: string | null;
  /** My ticket for it, or else the ticketed film it overlaps */
  ticket: Ticket | null; clash: Ticket | null;
  /** Shown dimmed: during work hours, or during something I have tickets for */
  faint: boolean;
}
export interface Evaluated {
  film: Film;
  score: number;
  reasons: { name: string; points: number }[];
  hiddenBy: string | null;
  screenings: ScoredScreening[];
}

/** Scores every upcoming screening; the film takes the score of its best visible one. */
export function evaluate(f: Film, ctx: Ctx): Evaluated {
  const rules = ctx.config.rules.filter((r) => r.enabled);
  const reasonsFor = (s: Screening | null) => scoring(ctx).flatMap((r) =>
    r.action.type === 'score' && matches(r, f, s, ctx) ? [{ name: r.name, points: r.action.points }] : []);
  const total = (rs: { points: number }[]) => rs.reduce((n, r) => n + r.points, 0);
  const hider = (s: Screening | null) => rules.find((r) => r.action.type === 'hide' && matches(r, f, s, ctx))?.name ?? null;

  const upcoming = f.screenings.filter((s) => s.start >= ctx.now);
  const scored = upcoming.map((s) => {
    const work = inWorkHours(s.start, f.runtime, ctx.config.schedule), tickets = ctx.tickets ?? [];
    const ticket = ticketFor(f, s, tickets), clash = ticket ? null : clashOf(f, s, tickets);
    return {
      s, work, ticket, clash, faint: !ticket && (!!clash || (work && ctx.config.workHours !== 'show')), score: total(reasonsFor(s)),
      hiddenBy: hider(s) ?? (work && ctx.config.workHours === 'hide' ? 'Work hours' : null),
    };
  });
  const visible = scored.filter((x) => !x.hiddenBy);
  const best = visible.reduce<ScoredScreening | null>((b, x) => (!b || x.score > b.score ? x : b), null);
  const reasons = reasonsFor(best?.s ?? scored[0]?.s ?? null);
  const manual = isHiddenByHand(f, ctx.config) ? 'Hidden by you' : null;
  return {
    film: f, reasons, score: total(reasons), screenings: scored,
    hiddenBy: manual ?? (scored.length ? (best ? null : scored[0]!.hiddenBy) : hider(null)),
  };
}

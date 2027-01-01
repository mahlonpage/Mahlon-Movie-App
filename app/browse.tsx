import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Film, FilmsFile, Screening, Ticket } from '../shared/types.ts';
import { attrsOf, isHiddenByHand, isSeen, lbAverage, listsOf, myRating, onWatchlist, type Ctx, type Evaluated, type Personal, type ScoredScreening } from '../shared/rules.ts';
import { THEATERS } from '../shared/config.ts';
import { addDays, openHours } from '../shared/time.ts';
import { canGo, inWhen, type When } from '../shared/when.ts';
import { makeTicket } from '../shared/tickets.ts';
import type { ChangeTickets, Update } from './main.tsx';
import { FilmPoints, hideFilm, noImage, points, unhideFilm } from './rules.tsx';

const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o });
const dayFmt = f({ weekday: 'short', month: 'short', day: 'numeric' });
export const longDay = f({ weekday: 'long', month: 'long', day: 'numeric' });
const timeFmt = f({ hour: 'numeric', minute: '2-digit' });
const asDate = (s: string) => new Date(s.length > 10 ? s + 'Z' : s + 'T00:00Z');
export const time = (s: string) => timeFmt.format(asDate(s));
/** "12:20, 2:30, 4:40 PM": am or pm only where it changes. */
const timeList = (starts: string[]) => starts.map((s, i) => {
  const next = starts[i + 1];
  return next && (s.slice(11) < '12') === (next.slice(11) < '12') ? time(s).replace(/\s[AP]M/, '') : time(s);
}).join(', ');
export const dayName = (d: string, now: string, fmt = dayFmt) =>
  d === now.slice(0, 10) ? 'Today' : d === addDays(now, 1) ? 'Tomorrow' : fmt.format(asDate(d));
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const stars = (n: number) => '★'.repeat(Math.floor(n)) + (n % 1 ? '½' : '');

const SORTS = { score: 'My score', date: 'Soonest', rating: 'Rating', title: 'Title', theater: 'By theater' };
type Sort = keyof typeof SORTS;
const ORDERS = { time: 'By time', theater: 'By theater' };
type Order = keyof typeof ORDERS;
const remembered = <T extends string>(key: string, options: Record<T, string>, otherwise: T): T => {
  const v = localStorage.getItem(key);
  return v && v in options ? v as T : otherwise;
};

const shortName = (id: string) => THEATERS.find((t) => t.id === id)?.short ?? id;
/** A card's frame takes its theater's color; at several theaters, it is split evenly between them. */
const frame = (ids: string[]) => {
  const part = 100 / ids.length;
  return ids.length ? {
    '--frame': `linear-gradient(90deg, ${ids.map((id, i) => `var(--${id}) ${i * part}% ${(i + 1) * part}%`).join(', ')})`,
  } : undefined;
};
export const Place = ({ id }: { id: string }) => <span class={`place t-${id}`}>{shortName(id)}</span>;
/** Splits showtimes by theater, in the order the theaters first appear. */
const byTheater = <T,>(list: T[], of: (x: T) => Screening): [string, T[]][] => {
  const m = new Map<string, T[]>();
  for (const x of list) m.set(of(x).theater, [...(m.get(of(x).theater) ?? []), x]);
  return [...m];
};

/** Out of 5: Letterboxd's average, or TMDB's when it has none. */
const stars5 = (film: Film, me: Personal) => lbAverage(film, me) ?? (film.rating == null ? null : film.rating / 2);
export function Average({ film, me }: { film: Pick<Film, 'tmdbId' | 'rating'>; me: Personal }) {
  const lb = lbAverage(film, me);
  return lb !== null ? <span class="lb" aria-label={`Letterboxd average ${lb.toFixed(1)}`}>★ {lb.toFixed(1)}</span>
    : film.rating != null ? <span class="tmdb">TMDB {film.rating.toFixed(1)}</span> : null;
}
type Quick = 'watchlist' | 'unseen' | 'events' | 'film' | 'free' | 'noticket';
/** First in the row, before the theaters. */
const MINE: [Quick, string][] = [['free', "I'm free"], ['noticket', 'No ticket yet']];
const QUICK: [Quick, string][] = [['watchlist', 'Watchlist'], ['unseen', 'Not seen'], ['events', 'Q&As and events'], ['film', 'On film']];
const EVENTS = ['Q&A', 'Intro', 'Guest', 'Live music', 'Special event'];
const PRINTS = ['35mm', '70mm', '16mm'];

export type View = 'films' | 'times';
interface Props { view: View; films: Evaluated[]; ctx: Ctx; update: Update; change: ChangeTickets; file: FilmsFile }

export function Browse({ view, films, ctx, update, change, file }: Props) {
  const { now, me } = ctx, today = now.slice(0, 10);
  const [when, setWhen] = useState<When>('');
  const [places, setPlaces] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [quick, setQuick] = useState<Quick[]>([]);
  const [sort, setSort] = useState<Sort>(() => remembered('sort', SORTS, 'score'));
  const [order, setOrder] = useState<Order>(() => remembered('order', ORDERS, 'time'));
  const [showHidden, setShowHidden] = useState(false);
  const [justHid, setJustHid] = useState<Film | null>(null);
  useEffect(() => {
    if (!justHid) return;
    const t = setTimeout(() => setJustHid(null), 7000);
    return () => clearTimeout(t);
  }, [justHid]);
  const [open, setOpen] = useState<{ key: string; screening?: string } | null>(null);

  const days = useMemo(() => [...new Set([today, ...films.flatMap((e) =>
    e.screenings.filter((x) => canGo(x.s)).map((x) => x.s.start.slice(0, 10)))])].sort(), [films, today]);

  const fits = (e: Evaluated, x: ScoredScreening) =>
    canGo(x.s) && inWhen(x.s.start, when, now) && (!places.length || places.includes(x.s.theater))
    && (!quick.includes('free') || !!x.ticket || !(x.work || x.clash))
    && (!quick.includes('events') || x.s.attrs.some((a) => EVENTS.includes(a)))
    && (!quick.includes('film') || attrsOf(e.film, x.s).some((a) => PRINTS.includes(a)));

  const q = fold(query.trim());
  const found = films.flatMap((e) => {
    const { film } = e;
    if (q && !fold(`${film.title} ${film.director} ${film.cast} ${film.sources.map((s) => s.title).join(' ')}`).includes(q)) return [];
    if (quick.includes('watchlist') && !onWatchlist(film, me)) return [];
    if (quick.includes('noticket') && e.screenings.some((x) => x.ticket)) return [];
    if (quick.includes('unseen') && isSeen(film, me)) return [];
    const shows = e.screenings.filter((x) => fits(e, x));
    if (!shows.length) return [];
    const visible = e.hiddenBy ? [] : shows.filter((x) => !x.hiddenBy);
    const use = visible.length ? visible : shows;
    return [{ e, hidden: !visible.length, shows: use, all: shows, next: use[0]!.s.start, score: Math.max(...use.map((x) => x.score)) }];
  });
  const sorted = [...found].sort((a, b) =>
    (sort === 'score' ? b.score - a.score : sort === 'rating' ? (stars5(b.e.film, me) ?? -1) - (stars5(a.e.film, me) ?? -1)
      : sort === 'theater' ? b.score - a.score : sort === 'title' ? a.e.film.title.localeCompare(b.e.film.title) : 0)
    || a.next.localeCompare(b.next) || a.e.film.title.localeCompare(b.e.film.title));
  const posters = sorted.filter((x) => !x.hidden), tucked = sorted.filter((x) => x.hidden);
  const times = found.flatMap(({ e, all }) => all.map((x) => ({ e, x, hidden: !!(e.hiddenBy || x.hiddenBy) })));
  const rows = times.filter((r) => showHidden || !r.hidden)
    .sort((a, b) => a.x.s.start.localeCompare(b.x.s.start) || b.x.score - a.x.score);
  const hiddenCount = view === 'films' ? found.filter((x) => x.hidden).length : times.filter((r) => r.hidden).length;
  const filtered = !!(q || when || quick.length || places.length);
  const clear = () => { setQuery(''); setWhen(''); setQuick([]); setPlaces([]); };
  const empty = view === 'films' ? !posters.length : !rows.length;

  const many = file.theaters.length > 1;
  const stale = file.theaters.filter((t) => t.error || !t.checkedAt || openHours(Date.parse(t.checkedAt), Date.now()) > 3);
  const since = (t: (typeof stale)[number]) => (t.checkedAt ? new Date(t.checkedAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  const oldest = stale.filter((t) => t.checkedAt).sort((a, b) => a.checkedAt!.localeCompare(b.checkedAt!))[0];
  const staleText = oldest && `${stale.length === file.theaters.length && stale.length > 1 ? 'Showtimes were' : `${stale.filter((t) => t.checkedAt).map((t) => shortName(t.id)).join(', ')} showtimes were`} last checked ${since(oldest)} and may be out of date.`;
  const never = stale.filter((t) => !t.checkedAt).map((t) => t.name);

  // Sorted by theater, a film at two theaters appears under both, with that theater's times.
  const groups: [string, typeof posters][] = sort !== 'theater' ? [['', posters]]
    : file.theaters.map((t): [string, typeof posters] => [t.id, posters.flatMap((p) => {
      const shows = p.shows.filter((x) => x.s.theater === t.id);
      return shows.length ? [{ ...p, shows, next: shows[0]!.s.start }] : [];
    })]).filter(([, list]) => list.length) as [string, typeof posters][];
  const pick = ([k, label]: [Quick, string]) => <button key={k} aria-pressed={quick.includes(k)}
    onClick={() => setQuick(quick.includes(k) ? quick.filter((x) => x !== k) : [...quick, k])}>{label}</button>;
  const card = ({ e, shows, next, score }: (typeof posters)[number]) => {
    const { film } = e, mine = myRating(film, me);
    const tags = [...new Set(shows.flatMap((x) => attrsOf(film, x.s)))];
    const dim = shows.every((x) => x.faint);
    const oneDay = when !== '' && when !== 'weekend';
    const only = e.screenings.filter((x) => canGo(x.s)).length === 1;
    const at = byTheater(shows, (x) => x.s);
    return <li key={film.key}><button class={`film ${dim ? 'dim' : ''}`} style={frame(many ? at.map(([t]) => t) : [])} onClick={() => setOpen({ key: film.key })}>
      <span class={`poster ${film.still ? 'still' : ''}`}>
        {film.poster ? <img src={film.poster} alt="" loading="lazy" onError={noImage} /> : null}
        {isSeen(film, me) && <span class="pill mine">{mine ? `You ${stars(mine)}` : 'Seen'}</span>}
        {score !== 0 && <b class="score" aria-label={`Score ${points(score)}`}>{points(score)}</b>}
        {e.screenings.some((x) => x.ticket) ? <span class="flag have">Tickets</span> : onWatchlist(film, me) && <span class="flag">Watchlist</span>}
        {stars5(film, me) !== null && <span class="pill avg"><Average film={film} me={me} /></span>}
      </span>
      {many && <span class="sr">{at.map(([t]) => shortName(t)).join(' and ')}</span>}
      <span class="text">
        <strong>{film.title}</strong>
        <span class="by"><span>{film.director ?? film.year}</span>{film.runtime && <span>{film.runtime} min</span>}</span>
        {oneDay ? at.map(([t, xs]) =>
          <span key={t} class="when">{at.length > 1 && <><Place id={t} />{' '}</>}{timeList(xs.map((x) => x.s.start))}</span>)
          : <span class="when">{dayName(next.slice(0, 10), now).replace(',', '')}, {time(next).replace(':00', '')}{shows.length > 1 ? ` +${shows.length - 1}` : only ? ' only' : ''}</span>}
        <Tags tags={[...tags, ...listsOf(film, me)]} />
      </span>
    </button></li>;
  };
  const current = films.find((e) => e.film.key === open?.key);
  return (
    <main class="browse">
      <header>
        <div class="row">
          <input type="search" placeholder="Search" aria-label="Search title, director or cast" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
          {view === 'films' && <select aria-label="Sort by" value={sort} onChange={(e) => { setSort(e.currentTarget.value as Sort); localStorage.setItem('sort', e.currentTarget.value); }}>
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>}
          {view === 'times' && <select aria-label="Arrange by" value={order} onChange={(e) => { setOrder(e.currentTarget.value as Order); localStorage.setItem('order', e.currentTarget.value); }}>
            {Object.entries(ORDERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>}
        </div>
        <div class="strip" aria-label="Day">
          {[['', 'Any day'], [today, 'Today'], ['weekend', 'This weekend'], ...days.filter((d) => d !== today).map((d) => [d, dayName(d, now)])].map(([d, label]) =>
            <button key={d} aria-pressed={when === d} onClick={() => { setWhen(d!); scrollTo(0, 0); }}>{label}</button>)}
        </div>
        <div class="strip" aria-label="Filters">
          {MINE.map(pick)}
          <span class="rule" />
          {file.theaters.length > 1 && file.theaters.map((t) =>
            <button key={t.id} class={`t-${t.id}`} aria-pressed={places.includes(t.id)}
              onClick={() => setPlaces(places.includes(t.id) ? places.filter((x) => x !== t.id) : [...places, t.id])}>{shortName(t.id)}</button>)}
          {file.theaters.length > 1 && <span class="rule" />}
          {QUICK.map(pick)}
        </div>
      </header>
      {staleText && <p class="notice">{staleText}</p>}
      {never.length > 0 && <p class="notice">{never.join(', ')} {never.length > 1 ? 'have' : 'has'} not been read yet.</p>}
      {empty && <div class="empty"><p>{q || quick.length || places.length ? 'Nothing matches.' : when === today ? 'No more showtimes today.' : 'No showtimes here.'}</p>
        {q && (when || quick.length > 0 || places.length > 0) ? <button class="link" onClick={() => { const had = query; clear(); setQuery(had); }}>Search every day and theater</button>
          : filtered && <button class="link" onClick={clear}>Clear filters</button>}</div>}

      {view === 'films' && groups.map(([id, list]) => <section key={id} class={id ? 'group' : ''}>
        {id && <h2 class={`t-${id}`}>{file.theaters.find((t) => t.id === id)?.name} <small>{list.length}</small></h2>}
        <ul class="grid">{list.map(card)}</ul>
      </section>)}

      {view === 'times' && [...new Set(rows.map((r) => r.x.s.start.slice(0, 10)))].map((d) => {
        const mine = rows.filter((r) => r.x.s.start.startsWith(d));
        return <section key={d} class="agenda">
          <h2>{dayName(d, now, longDay)}</h2>
          {order === 'time' ? <ul>{mine.map((r) => { const { e: { film }, x } = r; return (
            <li key={x.s.id}><button class={`slot ${x.ticket ? 'going' : x.faint ? 'dim' : ''}`} onClick={() => setOpen({ key: film.key, screening: x.s.id })}>
              <b>{time(x.s.start)}{x.ticket && <small>✓ Tickets</small>}</b>
              <Thumb film={film} />
              <span class="what">
                <strong>{film.title}</strong>
                <span class="sub">{many && <Place id={x.s.theater} />}<span>{facts(film)}</span></span>
                <Tags tags={[...(r.hidden ? ['Hidden'] : []), ...(onWatchlist(film, me) ? ['Watchlist'] : []), ...attrsOf(film, x.s), ...listsOf(film, me)]} />
              </span>
              {x.score !== 0 && <b class="pts" aria-label={`Score ${points(x.score)}`}>{points(x.score)}</b>}
            </button></li>); })}</ul>
          : file.theaters.filter((t) => mine.some((r) => r.x.s.theater === t.id)).map((t) => {
            const here = mine.filter((r) => r.x.s.theater === t.id);
            return <section key={t.id}>
              <h3 class={`t-${t.id}`}>{t.name}</h3>
              <ul>{[...new Set(here.map((r) => r.e.film))].map((film) => {
                const shows = here.filter((r) => r.e.film === film), best = Math.max(...shows.map((r) => r.x.score));
                // Tags every showing shares sit under the title; the rest go on their own time.
                const tags = shows.map((r) => attrsOf(film, r.x.s)), shared = tags[0]!.filter((a) => tags.every((l) => l.includes(a)));
                return <li key={film.key} class="run">
                  <button class={shows.every((r) => r.x.faint) ? 'dim' : ''} onClick={() => setOpen({ key: film.key })}>
                    <Thumb film={film} />
                    <span class="what">
                      <strong>{film.title}</strong>
                      <span class="sub">{facts(film)}</span>
                      <Tags tags={[...(shows.every((r) => r.hidden) ? ['Hidden'] : []), ...(onWatchlist(film, me) ? ['Watchlist'] : []), ...shared, ...listsOf(film, me)]} />
                    </span>
                    {best !== 0 && <b class="pts" aria-label={`Score ${points(best)}`}>{points(best)}</b>}
                  </button>
                  <div class="times">{shows.map((r, i) =>
                    <button key={r.x.s.id} class={r.x.ticket ? 'have' : r.x.faint ? 'dim' : ''} onClick={() => setOpen({ key: film.key, screening: r.x.s.id })}>
                      {r.x.ticket && '✓ '}{time(r.x.s.start)}{tags[i]!.filter((a) => !shared.includes(a)).map((a) => <i key={a}>{a}</i>)}
                    </button>)}</div>
                </li>;
              })}</ul>
            </section>;
          })}
        </section>;
      })}

      {(hiddenCount > 0) && <button class="link center" onClick={() => setShowHidden(!showHidden)}>{showHidden ? 'Hide' : 'Show'} {hiddenCount} hidden</button>}
      {view === 'films' && showHidden && <ul class="grid" aria-label="Hidden films">{tucked.map(card)}</ul>}
      {current && <FilmSheet key={open!.key} e={current} ctx={ctx} update={update} change={change} file={file} when={when} screening={open!.screening} onClose={() => setOpen(null)}
        onHide={(film) => { update((c) => hideFilm(c, film, now)); setOpen(null); setJustHid(film); }} />}
      {justHid && <div class="toast undo" role="status"><span>Moved {justHid.title} to hidden</span> <button class="link" onClick={() => { update((c) => unhideFilm(c, justHid)); setJustHid(null); }}>Undo</button></div>}
    </main>
  );
}

const facts = (film: Film) => [film.director, film.runtime && `${film.runtime} min`].filter(Boolean).join(' · ');
export const Thumb = ({ film }: { film: { poster: string | null } }) => <span class="thumb">{film.poster && <img src={film.poster.replace('/w500/', '/w154/')} alt="" loading="lazy" onError={noImage} />}</span>;

export const Tags = ({ tags }: { tags: string[] }) => tags.length ? <span class="tags">{tags.map((t) => <i key={t}>{t}</i>)}</span> : null;

export function FilmSheet({ e, ctx, update, change, file, when, screening, onClose, onHide }: { e: Evaluated; ctx: Ctx; update: Update; change: ChangeTickets; file: FilmsFile; when: When; screening?: string; onClose: () => void; onHide: (f: Film) => void }) {
  const { film } = e, { now, me, config } = ctx, mine = myRating(film, me);
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<string | null>(screening ?? null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    if (screening) dialog.current?.querySelector('.detail')?.scrollIntoView({ block: 'center' });
  }, []);
  const shown = e.screenings.filter((x) => all || x.s.id === screening || (!x.hiddenBy && inWhen(x.s.start, when, now)));
  const days = [...new Set(shown.map((x) => x.s.start.slice(0, 10)))];
  return (
    <dialog ref={dialog} class="sheet" onClose={onClose} onClick={(ev) => { if (ev.target === dialog.current) dialog.current?.close(); }}>
      <div class="body">
        <button class="close" aria-label="Close" onClick={() => dialog.current?.close()}>✕</button>
        <div class="head">
          {film.poster && <img class={film.still ? 'still' : ''} src={film.poster} alt="" onError={noImage} />}
          <div>
            <h2>{film.title}</h2>
            <p class="muted">{[film.director, film.year, film.runtime && `${film.runtime} min`, film.country].filter(Boolean).join(' · ')}</p>
            <p class="sub"><Average film={film} me={me} />{' '}
              {isSeen(film, me) ? `Seen${mine ? `, you gave it ${stars(mine)}` : ''}` : onWatchlist(film, me) ? 'On your watchlist' : ''}</p>
            <Tags tags={[...attrsOf(film, null), ...listsOf(film, me)]} />
            {isHiddenByHand(film, config)
              ? <button class="hide" onClick={() => update((c) => unhideFilm(c, film))}>Bring back</button>
              : <button class="hide" onClick={() => onHide(film)}>Move to hidden</button>}
          </div>
        </div>
        <details class="why"><summary><span><b>Score {points(e.score)}</b> {e.reasons.filter((r) => r.points).map((r) => `${r.name} ${points(r.points)}`).join(', ')}</span> <span class="link">Change</span></summary>
          <FilmPoints film={film} ctx={ctx} update={update} /></details>
        {e.hiddenBy && <p class="notice">Hidden: {e.hiddenBy}</p>}

        {days.map((d) => { const onDay = shown.filter((x) => x.s.start.startsWith(d)); return <section key={d} class="day"><h3>{dayName(d, now, longDay)}</h3>
          {byTheater(onDay, (x) => x.s).map(([t, xs]) => <div key={t} class="at">
            {file.theaters.length > 1 && <Place id={t} />}
            <div class="times">{xs.map(({ s, ticket, faint }) =>
              <button key={s.id} aria-pressed={picked === s.id} class={`${s.availability === 'soldout' ? 'sold' : ''} ${ticket ? 'have' : faint ? 'dim' : ''}`}
                onClick={() => setPicked(picked === s.id ? null : s.id)}>
                {ticket && '✓ '}{time(s.start)}{s.attrs.filter((a) => !film.attrs.includes(a)).map((a) => <i key={a}>{a}</i>)}
              </button>)}</div>
            {xs.filter((x) => x.s.id === picked).map((x) =>
              <Detail key={x.s.id} x={x} film={film} change={change} place={file.theaters.find((p) => p.id === t)?.name ?? ''}
                shared={e.screenings.some((o) => o.s.id !== x.s.id && o.s.url === x.s.url)} />)}
          </div>)}
        </section>; })}
        {!e.screenings.length && <p class="muted">{film.opens && film.opens > now ? `Opens ${longDay.format(asDate(film.opens))}. ` : ''}No showtimes are listed yet.</p>}
        {shown.length < e.screenings.length && <button class="link" onClick={() => setAll(true)}>Show all {e.screenings.length} showtimes</button>}

        {film.description && <p class="desc">{film.description}</p>}
        {film.cast && <p class="muted">With {film.cast}</p>}
        <p class="links">
          {film.sources.map((s) => <a key={s.id} href={s.url} target="_blank" rel="noopener">{film.sources.filter((o) => o.theater === s.theater).length > 1 ? `${shortName(s.theater)}: ${s.title}` : file.theaters.find((t) => t.id === s.theater)?.name ?? 'Theater page'}</a>)}
          {film.tmdbId && <a href={`https://letterboxd.com/tmdb/${film.tmdbId}/`} target="_blank" rel="noopener">Letterboxd</a>}
        </p>
        <p class="links">
          <button onClick={() => {
            const v = prompt(`Matched to TMDB ${film.tmdbId ?? '(nothing)'}${film.uncertain ? ', but not surely' : ''}.\nPaste the right themoviedb.org link or number, or 0 for no match.`);
            if (v === null) return;
            const id = v.trim().match(/(?:movie\/)?(\d+)/)?.[1];
            if (!id) return alert('That does not contain a TMDB number.');
            update((c) => ({ ...c, matches: { ...c.matches, ...Object.fromEntries(film.sources.map((s) => [s.id, +id])) } }));
            alert('Saved. It will be corrected at the next check.');
          }}>{film.uncertain ? 'Check this match' : 'Wrong film?'}</button>
        </p>
      </div>
    </dialog>
  );
}

/** `shared`: the ticket link covers several showings, so the time must be picked again there. */
function Detail({ x: { s, score, work, faint, hiddenBy, ticket, clash }, film, change, place, shared }: { x: ScoredScreening; film: Film; change: ChangeTickets; place: string; shared: boolean }) {
  const [asked, setAsked] = useState(false);
  const got = () => { setAsked(false); change((all) => [...all.filter((t: Ticket) => t.id !== s.id), makeTicket(film, s)]); };
  const label: Record<Screening['availability'], string> = { available: 'Buy tickets', soldout: 'Sold out', boxoffice: 'Box office only', none: 'No tickets online' };
  return <div class="detail">
    <p><b>{longDay.format(asDate(s.start))}, {time(s.start)}</b><br />{place}{s.format ? ` · ${s.format}` : ''}{score ? ` · Score ${points(score)}` : ''}</p>
    <Tags tags={s.attrs} />
    {s.note && <p>{s.note}</p>}
    {hiddenBy && <p class="muted">Hidden by: {hiddenBy}</p>}
    {faint && work && <p class="muted">This is during work hours.</p>}
    {clash && <p class="muted">Overlaps {clash.title} at {time(clash.start)}, which you have tickets for.</p>}
    {ticket ? <div class="got"><b>✓ You have tickets</b><button class="link" onClick={() => change((all) => all.filter((t) => t.id !== ticket.id))}>Remove</button></div> : <>
      {s.availability === 'available' && s.url && shared && <p class="muted">This link is for every showing, so pick {time(s.start)} again on the next page.</p>}
      {s.availability === 'available' && s.url
        ? <a class={asked ? 'second' : 'primary'} href={s.url} target="_blank" rel="noopener" onClick={() => setAsked(true)}>{label.available}</a>
        : <p class="muted">{label[s.availability]}{s.availability === 'soldout' && s.url && <> · <a href={s.url} target="_blank" rel="noopener">check anyway</a></>}</p>}
      {asked && <p>Did you get them?</p>}
      <button class={asked ? 'primary' : 'second'} onClick={got}>I have tickets</button>
    </>}
  </div>;
}

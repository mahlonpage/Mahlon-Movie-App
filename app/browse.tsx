import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Film, FilmsFile, Screening } from '../shared/types.ts';
import { attrsOf, isSeen, lbAverage, listsOf, myRating, onWatchlist, type Ctx, type Evaluated, type Personal, type ScoredScreening } from '../shared/rules.ts';
import { addDays } from '../shared/time.ts';
import { canGo, inWhen, type When } from '../shared/when.ts';
import type { Update } from './main.tsx';

const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o });
const dayFmt = f({ weekday: 'short', month: 'short', day: 'numeric' });
const longDay = f({ weekday: 'long', month: 'long', day: 'numeric' });
const timeFmt = f({ hour: 'numeric', minute: '2-digit' });
const asDate = (s: string) => new Date(s.length > 10 ? s + 'Z' : s + 'T00:00Z');
const time = (s: string) => timeFmt.format(asDate(s));
const dayName = (d: string, now: string, fmt = dayFmt) =>
  d === now.slice(0, 10) ? 'Today' : d === addDays(now, 1) ? 'Tomorrow' : fmt.format(asDate(d));
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const stars = (n: number) => '★'.repeat(Math.floor(n)) + (n % 1 ? '½' : '');
const points = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

const SORTS = { score: 'My score', date: 'Soonest', rating: 'Rating', title: 'Title' };
type Sort = keyof typeof SORTS;

/** Out of 5: Letterboxd's average, or TMDB's when it has none. */
const stars5 = (film: Film, me: Personal) => lbAverage(film, me) ?? (film.rating == null ? null : film.rating / 2);
function Average({ film, me }: { film: Film; me: Personal }) {
  const lb = lbAverage(film, me);
  return lb !== null ? <span class="lb" aria-label={`Letterboxd average ${lb.toFixed(1)}`}>★ {lb.toFixed(1)}</span>
    : film.rating != null ? <span class="tmdb">TMDB {film.rating.toFixed(1)}</span> : null;
}
type Quick = 'watchlist' | 'unseen' | 'events' | 'film' | 'offwork';
const QUICK: [Quick, string][] = [['watchlist', 'Watchlist'], ['unseen', 'Not seen'], ['events', 'Q&As and events'], ['film', 'On film'], ['offwork', 'Outside work']];
const EVENTS = ['Q&A', 'Intro', 'Guest', 'Special event'];
const PRINTS = ['35mm', '70mm', '16mm'];

export type View = 'films' | 'times';
interface Props { view: View; films: Evaluated[]; ctx: Ctx; update: Update; file: FilmsFile }

export function Browse({ view, films, ctx, update, file }: Props) {
  const { now, me } = ctx, today = now.slice(0, 10);
  const [when, setWhen] = useState<When>('');
  const [theater, setTheater] = useState('');
  const [query, setQuery] = useState('');
  const [quick, setQuick] = useState<Quick[]>([]);
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem('sort') as Sort) ?? 'score');
  const [showHidden, setShowHidden] = useState(false);
  const [open, setOpen] = useState<{ key: string; screening?: string } | null>(null);

  const days = useMemo(() => [...new Set([today, ...films.flatMap((e) =>
    e.screenings.filter((x) => canGo(x.s)).map((x) => x.s.start.slice(0, 10)))])].sort(), [films, today]);

  const fits = (e: Evaluated, x: ScoredScreening) =>
    canGo(x.s) && inWhen(x.s.start, when, now) && (!theater || x.s.theater === theater)
    && (!quick.includes('offwork') || !x.work)
    && (!quick.includes('events') || x.s.attrs.some((a) => EVENTS.includes(a)))
    && (!quick.includes('film') || attrsOf(e.film, x.s).some((a) => PRINTS.includes(a)));

  const q = fold(query.trim());
  const found = films.flatMap((e) => {
    const { film } = e;
    if (q && !fold(`${film.title} ${film.director} ${film.cast} ${film.sources.map((s) => s.title).join(' ')}`).includes(q)) return [];
    if (quick.includes('watchlist') && !onWatchlist(film, me)) return [];
    if (quick.includes('unseen') && isSeen(film, me)) return [];
    const shows = e.screenings.filter((x) => fits(e, x));
    if (!shows.length) return [];
    const visible = e.hiddenBy ? [] : shows.filter((x) => !x.hiddenBy);
    const use = visible.length ? visible : shows;
    return [{ e, hidden: !visible.length, shows: use, all: shows, next: use[0]!.s.start, score: Math.max(...use.map((x) => x.score)) }];
  });
  const posters = found.filter((x) => showHidden || !x.hidden).sort((a, b) =>
    (sort === 'score' ? b.score - a.score : sort === 'rating' ? (stars5(b.e.film, me) ?? -1) - (stars5(a.e.film, me) ?? -1)
      : sort === 'title' ? a.e.film.title.localeCompare(b.e.film.title) : 0)
    || a.next.localeCompare(b.next) || a.e.film.title.localeCompare(b.e.film.title));
  const times = found.flatMap(({ e, all }) => all.map((x) => ({ e, x, hidden: !!(e.hiddenBy || x.hiddenBy) })));
  const rows = times.filter((r) => showHidden || !r.hidden)
    .sort((a, b) => a.x.s.start.localeCompare(b.x.s.start) || b.x.score - a.x.score);
  const hiddenCount = view === 'films' ? found.filter((x) => x.hidden).length : times.filter((r) => r.hidden).length;
  const empty = view === 'films' ? !posters.length : !rows.length;

  const stale = file.theaters.filter((t) => t.error || !t.checkedAt || Date.now() - Date.parse(t.checkedAt) > 6 * 3_600_000);
  const current = films.find((e) => e.film.key === open?.key);
  return (
    <main class="browse">
      <header>
        <div class="row">
          <input type="search" placeholder="Search" aria-label="Search title, director or cast" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
          {view === 'films' && <select aria-label="Sort by" value={sort} onChange={(e) => { setSort(e.currentTarget.value as Sort); localStorage.setItem('sort', e.currentTarget.value); }}>
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>}
        </div>
        <div class="strip" aria-label="Day">
          {[['', 'Any day'], [today, 'Today'], ['weekend', 'This weekend'], ...days.filter((d) => d !== today).map((d) => [d, dayName(d, now)])].map(([d, label]) =>
            <button key={d} aria-pressed={when === d} onClick={() => { setWhen(d!); scrollTo(0, 0); }}>{label}</button>)}
        </div>
        <div class="strip" aria-label="Filters">
          {file.theaters.length > 1 && file.theaters.map((t) =>
            <button key={t.id} aria-pressed={theater === t.id} onClick={() => setTheater(theater === t.id ? '' : t.id)}>{t.name}</button>)}
          {QUICK.map(([k, label]) => <button key={k} aria-pressed={quick.includes(k)}
            onClick={() => setQuick(quick.includes(k) ? quick.filter((x) => x !== k) : [...quick, k])}>{label}</button>)}
        </div>
      </header>
      {stale.map((t) => <p key={t.id} class="notice">{t.name} {t.checkedAt ? `was last checked ${new Date(t.checkedAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : 'has not been checked yet'}. Showtimes may be out of date.</p>)}
      {empty && <p class="empty">{q || quick.length || theater ? 'Nothing matches. Try clearing a filter.' : when === today ? 'No more showtimes today.' : 'No showtimes here.'}</p>}

      {view === 'films' && <ul class="grid">{posters.map(({ e, hidden, shows, next, score }) => {
        const { film } = e, mine = myRating(film, me);
        const tags = [...new Set(shows.flatMap((x) => attrsOf(film, x.s)))];
        const dim = ctx.config.workHours === 'dim' && shows.every((x) => x.work);
        const oneDay = when !== '' && when !== 'weekend';
        return <li key={film.key}><button class={`film ${hidden || dim ? 'dim' : ''}`} onClick={() => setOpen({ key: film.key })}>
          <span class={`poster ${film.still ? 'still' : ''}`}>
            {film.poster ? <img src={film.poster} alt="" loading="lazy" /> : null}
            {score !== 0 && <b class="score" aria-label={`Score ${points(score)}`}>{points(score)}</b>}
            {onWatchlist(film, me) && <span class="flag">Watchlist</span>}
          </span>
          <strong>{film.title}</strong>
          <span class="sub">{film.director ?? film.year}</span>
          <span class="sub">
            <Average film={film} me={me} />
            {isSeen(film, me) && <span>{mine ? `You ${stars(mine)}` : 'Seen'}</span>}
          </span>
          <span class="sub when">{oneDay ? shows.map((x) => time(x.s.start)).join(', ') : `${dayName(next.slice(0, 10), now)} ${time(next)}${shows.length > 1 ? ` + ${shows.length - 1} more` : ''}`}</span>
          <Tags tags={[...tags, ...listsOf(film, me)]} />
        </button></li>;
      })}</ul>}

      {view === 'times' && [...new Set(rows.map((r) => r.x.s.start.slice(0, 10)))].map((d) => <section key={d} class="agenda">
        <h2>{dayName(d, now, longDay)}</h2>
        <ul>{rows.filter((r) => r.x.s.start.startsWith(d)).map(({ e: { film }, x, hidden }) =>
          <li key={x.s.id}><button class={`slot ${hidden || (x.work && ctx.config.workHours === 'dim') ? 'dim' : ''}`} onClick={() => setOpen({ key: film.key, screening: x.s.id })}>
            <b>{time(x.s.start)}</b>
            <span class="thumb">{film.poster && <img src={film.poster.replace('/w500/', '/w154/')} alt="" loading="lazy" />}</span>
            <span class="what">
              <strong>{film.title}</strong>
              <span class="sub">{[film.director, film.runtime && `${film.runtime} min`, file.theaters.length > 1 && file.theaters.find((t) => t.id === x.s.theater)?.name].filter(Boolean).join(' · ')}</span>
              <Tags tags={[...(onWatchlist(film, me) ? ['Watchlist'] : []), ...attrsOf(film, x.s), ...listsOf(film, me)]} />
            </span>
            {x.score !== 0 && <b class="pts" aria-label={`Score ${points(x.score)}`}>{points(x.score)}</b>}
          </button></li>)}</ul>
      </section>)}

      {(hiddenCount > 0) && <button class="link center" onClick={() => setShowHidden(!showHidden)}>{showHidden ? 'Hide' : 'Show'} {hiddenCount} hidden</button>}
      {current && <FilmSheet key={open!.key} e={current} ctx={ctx} update={update} file={file} when={when} screening={open!.screening} onClose={() => setOpen(null)} />}
    </main>
  );
}

const Tags = ({ tags }: { tags: string[] }) => tags.length ? <span class="tags">{tags.map((t) => <i key={t}>{t}</i>)}</span> : null;

function FilmSheet({ e, ctx, update, file, when, screening, onClose }: { e: Evaluated; ctx: Ctx; update: Update; file: FilmsFile; when: When; screening?: string; onClose: () => void }) {
  const { film } = e, { now, me, config } = ctx, mine = myRating(film, me);
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<string | null>(screening ?? null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    if (screening) dialog.current?.querySelector('.detail')?.scrollIntoView({ block: 'center' });
  }, []);
  const byHand = config.hiddenFilms.includes(film.key);
  const shown = e.screenings.filter((x) => all || x.s.id === screening || (!x.hiddenBy && inWhen(x.s.start, when, now)));
  const days = [...new Set(shown.map((x) => x.s.start.slice(0, 10)))];
  return (
    <dialog ref={dialog} class="sheet" onClose={onClose} onClick={(ev) => { if (ev.target === dialog.current) dialog.current?.close(); }}>
      <div class="body">
        <button class="close" aria-label="Close" onClick={() => dialog.current?.close()}>✕</button>
        <div class="head">
          {film.poster && <img class={film.still ? 'still' : ''} src={film.poster} alt="" />}
          <div>
            <h2>{film.title}</h2>
            <p class="muted">{[film.director, film.year, film.runtime && `${film.runtime} min`, film.country].filter(Boolean).join(' · ')}</p>
            <p><Average film={film} me={me} />{' '}
              {isSeen(film, me) ? `Seen${mine ? `, you gave it ${stars(mine)}` : ''}` : onWatchlist(film, me) ? 'On your watchlist' : ''}</p>
            <Tags tags={[...attrsOf(film, null), ...listsOf(film, me)]} />
          </div>
        </div>
        {e.reasons.length > 0 && <p class="why"><b>Score {points(e.score)}</b> {e.reasons.map((r) => `${r.name} ${points(r.points)}`).join(', ')}</p>}
        {e.hiddenBy && <p class="notice">Hidden: {e.hiddenBy}</p>}

        {days.map((d) => <section key={d} class="day"><h3>{dayName(d, now, longDay)}</h3><div class="times">
          {shown.filter((x) => x.s.start.startsWith(d)).map(({ s, work }) =>
            <button key={s.id} aria-pressed={picked === s.id} class={`${s.availability === 'soldout' ? 'sold' : ''} ${work && config.workHours !== 'show' ? 'dim' : ''}`}
              onClick={() => setPicked(picked === s.id ? null : s.id)}>
              {time(s.start)}{s.attrs.filter((a) => !film.attrs.includes(a)).map((a) => <i key={a}>{a}</i>)}
            </button>)}
        </div>
        {shown.filter((x) => x.s.id === picked && x.s.start.startsWith(d)).map((x) =>
          <Detail key={x.s.id} x={x} place={file.theaters.find((t) => t.id === x.s.theater)?.name ?? ''} />)}
        </section>)}
        {!e.screenings.length && <p class="muted">{film.opens && film.opens > now ? `Opens ${longDay.format(asDate(film.opens))}. ` : ''}No showtimes are listed yet.</p>}
        {shown.length < e.screenings.length && <button class="link" onClick={() => setAll(true)}>Show all {e.screenings.length} showtimes</button>}

        {film.description && <p class="desc">{film.description}</p>}
        {film.cast && <p class="muted">With {film.cast}</p>}
        <p class="links">
          {film.sources.map((s) => <a key={s.id} href={s.url} target="_blank" rel="noopener">{film.sources.length > 1 ? s.title : 'Theater page'}</a>)}
          {film.tmdbId && <a href={`https://letterboxd.com/tmdb/${film.tmdbId}/`} target="_blank" rel="noopener">Letterboxd</a>}
        </p>
        <p class="links">
          <button onClick={() => update((c) => ({ ...c, hiddenFilms: byHand ? c.hiddenFilms.filter((k) => k !== film.key) : [...c.hiddenFilms, film.key] }))}>{byHand ? 'Unhide this film' : 'Hide this film'}</button>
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

function Detail({ x: { s, score, hiddenBy }, place }: { x: ScoredScreening; place: string }) {
  const label: Record<Screening['availability'], string> = { available: 'Buy tickets', soldout: 'Sold out', boxoffice: 'Box office only', none: 'No tickets online' };
  return <div class="detail">
    <p><b>{longDay.format(asDate(s.start))}, {time(s.start)}</b><br />{place}{s.format ? ` · ${s.format}` : ''}{score ? ` · Score ${points(score)}` : ''}</p>
    <Tags tags={s.attrs} />
    {s.note && <p>{s.note}</p>}
    {hiddenBy && <p class="muted">Hidden by: {hiddenBy}</p>}
    {s.availability === 'available' && s.url
      ? <a class="primary" href={s.url} target="_blank" rel="noopener">{label.available}</a>
      : <p class="muted">{label[s.availability]}{s.availability === 'soldout' && s.url && <> · <a href={s.url} target="_blank" rel="noopener">check anyway</a></>}</p>}
  </div>;
}

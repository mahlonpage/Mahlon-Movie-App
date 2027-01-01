import { useState } from 'preact/hooks';
import type { FilmsFile, Ticket } from '../shared/types.ts';
import type { Ctx, Evaluated } from '../shared/rules.ts';
import { attrsOf, listsOf } from '../shared/rules.ts';
import { endOf, ticketFor } from '../shared/tickets.ts';
import { Average, dayName, FilmSheet, longDay, Place, Tags, Thumb, time } from './browse.tsx';
import { hideFilm } from './rules.tsx';
import type { ChangeTickets, Update } from './main.tsx';

interface Props { tickets: Ticket[] | null; films: Evaluated[]; ctx: Ctx; update: Update; change: ChangeTickets; file: FilmsFile }

export function Tickets({ tickets, films, ctx, update, change, file }: Props) {
  const { now } = ctx;
  const [open, setOpen] = useState<Ticket | null>(null);
  const sorted = [...(tickets ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const next = sorted.filter((t) => endOf(t) >= now), past = sorted.filter((t) => endOf(t) < now).reverse();
  const filmOf = (t: Ticket) => films.find((e) => e.film.key === t.film) ?? films.find((e) => e.screenings.some((x) => x.s.id === t.id));
  const current = open && filmOf(open);

  const adjust = (t: Ticket, by: number) =>
    change((all) => all.map((x) => (x.id === t.id ? { ...x, count: Math.max(1, (x.count ?? 1) + by) } : x)));

  const row = (t: Ticket, day = false) => {
    const n = t.count ?? 1;
    const live = filmOf(t), showing = live?.screenings.find((x) => ticketFor(live.film, x.s, [t]))?.s;
    // Once the theater takes a film down, its id still finds the average and lists.
    const film = live?.film ?? { tmdbId: +(t.film.match(/^tmdb:(\d+)$/)?.[1] ?? 0) || null, rating: null };
    const attrs = live && showing ? attrsOf(live.film, showing) : t.attrs ?? [];
    return <li key={t.id} class="ticket">
    <button class="slot" disabled={!live} onClick={() => setOpen(t)}>
      <b>{time(t.start)}</b>
      <Thumb film={t} />
      <span class="what"><strong>{t.title}</strong>
        <span class="sub"><Place id={t.theater} />{day && <span>{dayName(t.start.slice(0, 10), now)}</span>}{t.runtime && <span>{t.runtime} min</span>}<Average film={film} me={ctx.me} /></span>
        <Tags tags={[...attrs, ...listsOf(film, ctx.me)]} /></span>
    </button>
    <div class="count">
      {day ? <span class="muted">{n} ticket{n > 1 ? 's' : ''}</span> : <div class="stepper" role="group" aria-label={`Tickets for ${t.title}`}>
        <button aria-label="One fewer" disabled={n <= 1} onClick={() => adjust(t, -1)}>−</button><b aria-live="polite">{n}</b>
        <button aria-label="One more" onClick={() => adjust(t, 1)}>+</button></div>}
      <button class="link" aria-label={`Remove ${t.title}`} onClick={() => {
        if (confirm(`Remove your ticket${n > 1 ? 's' : ''} for ${t.title}?`)) change((all) => all.filter((x) => x.id !== t.id));
      }}>Remove</button>
    </div>
  </li>;
  };

  return (
    <main class="browse">
      <h1 class="title">Tickets</h1>
      {!tickets && <p class="notice">Your tickets are encrypted, and this device cannot read them yet. Open the app on a device that already shows them, then come back here. The next update also does it.</p>}
      {tickets && !next.length && <p class="empty">No upcoming tickets. Open a film, pick a time, and tap “I have tickets”.</p>}
      {[...new Set(next.map((t) => t.start.slice(0, 10)))].map((d) => <section key={d} class="agenda">
        <h2>{dayName(d, now, longDay)}</h2>
        <ul>{next.filter((t) => t.start.startsWith(d)).map((t) => row(t))}</ul>
      </section>)}
      {past.length > 0 && <details class="agenda"><summary>{past.length} past</summary><ul>{past.map((t) => row(t, true))}</ul></details>}
      {current && <FilmSheet key={open.id} e={current} ctx={ctx} update={update} change={change} file={file} when=""
        screening={current.screenings.find((x) => x.ticket?.id === open.id)?.s.id} onClose={() => setOpen(null)}
        onHide={(film) => { update((c) => hideFilm(c, film, now)); setOpen(null); }} />}
    </main>
  );
}

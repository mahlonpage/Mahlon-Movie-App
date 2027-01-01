import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import type { FilmsFile, Ticket } from '../shared/types.ts';
import type { Ctx, Evaluated } from '../shared/rules.ts';
import { attrsOf, listsOf } from '../shared/rules.ts';
import { addTicket, dropTicket, endOf, giveTicket, openOf, ordersOf, seatsOf, ticketFor, toggleSplit, whoHas } from '../shared/tickets.ts';
import { Average, dayName, FilmSheet, longDay, Place, Tags, Thumb, time } from './browse.tsx';
import { hideFilm } from './rules.tsx';
import type { ChangeTickets, Update } from './main.tsx';

interface Props { tickets: Ticket[] | null; films: Evaluated[]; ctx: Ctx; update: Update; change: ChangeTickets; file: FilmsFile }

const focus = (i: HTMLInputElement | null) => { if (i && document.activeElement !== i) i.focus(); };

export function Tickets({ tickets, films, ctx, update, change, file }: Props) {
  const { now } = ctx;
  const [open, setOpen] = useState<Ticket | null>(null);
  /** The one whose controls are showing */
  const [editing, setEditing] = useState<string | null>(null);
  /** The ticket being given out */
  const [giving, setGiving] = useState<{ id: string; seat: number } | null>(null);
  const sorted = [...(tickets ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const next = sorted.filter((t) => endOf(t) >= now), past = sorted.filter((t) => endOf(t) < now).reverse();
  const filmOf = (t: Ticket) => films.find((e) => e.film.key === t.film) ?? films.find((e) => e.screenings.some((x) => x.s.id === t.id));
  const current = open && filmOf(open);

  const edit = (t: Ticket, how: (x: Ticket) => Ticket) => change((all) => all.map((x) => (x.id === t.id ? how(x) : x)));
  const give = (t: Ticket, to: string) => { const { seat } = giving!; edit(t, (x) => giveTicket(x, seat, to)); setGiving(null); };
  const known = [...new Set([...sorted].reverse().flatMap((t) => t.people ?? []))].filter(Boolean);

  const row = (t: Ticket, day = false) => {
    const n = t.count ?? 1, seats = seatsOf(t), orders = ordersOf(t), holder = giving?.id === t.id ? seats[giving.seat] : undefined;
    const live = filmOf(t), showing = live?.screenings.find((x) => ticketFor(live.film, x.s, [t]))?.s;
    // Once the theater takes a film down, its id still finds the average and lists.
    const film = live?.film ?? { tmdbId: +(t.film.match(/^tmdb:(\d+)$/)?.[1] ?? 0) || null, rating: null };
    const attrs = live && showing ? attrsOf(live.film, showing) : t.attrs ?? [];
    const on = editing === t.id, split = orders.length > 1;
    const spot = (seat: number) => {
      const name = seats[seat];
      return seat < 0 ? <span>You</span>
        : <button class={name ? '' : 'free'} aria-label={name ? `${name}'s ticket` : 'Open ticket'} aria-pressed={giving?.id === t.id && giving.seat === seat} onClick={() => setGiving({ id: t.id, seat })}>{name || 'Open'}</button>;
    };
    let from = 0;
    return <li key={t.id} class="ticket">
    <div class="line">
      <button class="film-row" disabled={!live} onClick={() => setOpen(t)}>
        <b class="at-time">{time(t.start).slice(0, -3)}<small> {time(t.start).slice(-2)}</small></b>
        <Thumb film={t} />
        <span class="what"><strong>{t.title}</strong>
          <span class="sub">{day && <span>{dayName(t.start.slice(0, 10), now)}</span>}<Place id={t.theater} />{t.runtime && <span>{t.runtime} min</span>}<Average film={film} me={ctx.me} /></span>
          <Tags tags={[...attrs, ...listsOf(film, ctx.me)]} />
          {n > 1 && <span class="who">{whoHas(t)}</span>}</span>
      </button>
      <button class="qty" aria-expanded={on} aria-label={`${n} ticket${n > 1 ? 's' : ''} for ${t.title}, change`} onClick={() => { setGiving(null); setEditing(on ? null : t.id); }}>×{n}</button>
    </div>
    {on && <div class="count">
      {!day && <div class="stepper" role="group" aria-label={`Tickets for ${t.title}`}>
        <button aria-label="One fewer" disabled={n <= 1 || !openOf(t)} onClick={() => { setGiving(null); edit(t, dropTicket); }}>−</button><b aria-live="polite">{n}</b>
        <button aria-label="One more" onClick={() => edit(t, addTicket)}>+</button></div>}
      <button class="link" aria-label={`Remove ${t.title}`} onClick={() => {
        if (confirm(`Remove your ticket${n > 1 ? 's' : ''} for ${t.title}?`)) change((all) => all.filter((x) => x.id !== t.id));
      }}>Remove</button>
    </div>}
    {on && !day && n > 1 && <div class={`seats ${split ? 'split' : ''}`}>{orders.map((size, i) => {
      const first = from; from += size;
      const gap = (at: number, joined: boolean) => <button class={`gap ${joined ? '' : 'cut'}`} aria-label={joined ? `Split bookings after ticket ${at}` : `Join bookings after ticket ${at}`} onClick={() => { setGiving(null); edit(t, (x) => toggleSplit(x, at)); }}>{joined ? '' : '+'}</button>;
      return <Fragment key={first}>{i > 0 && gap(first, false)}
        <div class="order">{Array.from({ length: size }, (_, k) => <Fragment key={k}>{k > 0 && gap(first + k, true)}{spot(first + k - 1)}</Fragment>)}</div></Fragment>;
    })}</div>}
    {on && !day && n > 1 && !sorted.some((x) => ordersOf(x).length > 1) && <p class="muted small">Booked separately? Tap the line between two tickets to split them.</p>}
    {on && !day && giving && holder !== undefined && <form key={giving.seat} class="give" onSubmit={(e) => {
      e.preventDefault();
      const name = String(new FormData(e.currentTarget).get('name')).trim();
      if (name) give(t, name);
    }}>
      <div class="row"><input name="name" aria-label="Who is it for?" placeholder="Who is it for?" autocomplete="off" autocapitalize="words" maxLength={40} defaultValue={holder} ref={focus} /><button class="add">Save</button></div>
      <div class="chips">{known.filter((k) => !seats.includes(k)).slice(0, 6).map((k) => <button key={k} type="button" onClick={() => give(t, k)}>{k}</button>)}
        {holder && <button type="button" onClick={() => give(t, '')}>Make it open</button>}
        <button type="button" class="link" onClick={() => setGiving(null)}>Cancel</button></div>
    </form>}
  </li>;
  };

  return (
    <main class="browse tickets">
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

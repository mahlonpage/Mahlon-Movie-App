import type { Film, LocalTime, Screening, Ticket } from './types.ts';

/** A showing may start this many minutes before another ends and still work as a double feature. */
export const LEEWAY = 15;
const USUAL = 120;

const minutes = (t: LocalTime) => Date.parse(`${t}Z`) / 60_000;
export const endOf = (t: { start: LocalTime; runtime: number | null }): LocalTime =>
  new Date((minutes(t.start) + (t.runtime ?? USUAL)) * 60_000).toISOString().slice(0, 16);

/** My ticket for this showing. Theaters sometimes renumber a showing, so the same film, place and time will do. */
export const ticketFor = (f: Film, s: Screening, tickets: Ticket[]): Ticket | null =>
  tickets.find((t) => t.id === s.id) ?? tickets.find((t) => t.theater === s.theater && t.start === s.start && (t.film === f.key || t.title === f.title)) ?? null;

/** The ticketed film this showing would overlap, whichever of the two starts first. */
export function clashOf(f: Film, s: Screening, tickets: Ticket[]): Ticket | null {
  const inside = (start: LocalTime, other: { start: LocalTime; runtime: number | null }) =>
    start >= other.start && minutes(start) < minutes(endOf(other)) - LEEWAY;
  return tickets.find((t) => inside(s.start, t) || inside(t.start, { start: s.start, runtime: f.runtime })) ?? null;
}

export const makeTicket = (f: Film, s: Screening): Ticket =>
  ({ id: s.id, film: f.key, title: f.title, theater: s.theater, start: s.start, runtime: f.runtime, poster: f.poster, attrs: [...new Set([...f.attrs, ...s.attrs])] });

/** Tickets with nobody's name on them yet, after mine. */
export const openOf = (t: Ticket) => Math.max(0, (t.count ?? 1) - 1 - (t.people?.length ?? 0));
/** Adds or takes away tickets, but never mine or one promised to somebody. */
export const addTickets = (t: Ticket, by: number): Ticket =>
  ({ ...t, count: Math.max(1 + (t.people?.length ?? 0), (t.count ?? 1) + by) });
/** Gives an open ticket to `to`, hands `from`'s to `to`, or with no `to` makes `from`'s open again. */
export function giveTicket(t: Ticket, from: string | null, to: string | null): Ticket {
  const people = [...(t.people ?? [])], i = from === null ? -1 : people.indexOf(from);
  if (from !== null && i < 0) return t;
  if (from === null) { if (to && openOf(t)) people.push(to); } else people.splice(i, 1, ...(to ? [to] : []));
  return { ...t, people };
}

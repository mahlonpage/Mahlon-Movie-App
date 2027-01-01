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

/** Who each ticket after mine is for; '' is open. */
export const seatsOf = (t: Ticket): string[] => Array.from({ length: (t.count ?? 1) - 1 }, (_, i) => t.people?.[i] ?? '');
export const openOf = (t: Ticket) => seatsOf(t).filter((s) => !s).length;
export const ordersOf = (t: Ticket): number[] => {
  const n = t.count ?? 1;
  return t.orders?.length && t.orders.reduce((a, b) => a + b, 0) === n ? t.orders : [n];
};

/** One more ticket, as its own booking if they are already split up. */
export function addTicket(t: Ticket): Ticket {
  const orders = ordersOf(t), count = (t.count ?? 1) + 1;
  return { ...t, count, people: [...seatsOf(t), ''], orders: orders.length > 1 ? [...orders, 1] : [count] };
}
/** One fewer: the last open one goes, never mine or one promised to somebody. */
export function dropTicket(t: Ticket): Ticket {
  const people = seatsOf(t), seat = people.lastIndexOf('');
  if (seat < 0) return t;
  let end = 0;
  const orders = ordersOf(t), at = orders.findIndex((n) => (end += n) > seat + 1);
  return { ...t, count: people.length, people: people.filter((_, i) => i !== seat), orders: orders.map((n, i) => (i === at ? n - 1 : n)).filter(Boolean) };
}
/** Puts a name on a ticket, or '' to make it open. */
export const giveTicket = (t: Ticket, seat: number, to: string): Ticket => ({ ...t, people: seatsOf(t).map((s, i) => (i === seat ? to : s)) });

/** Ways to have booked n tickets: up to three bookings, either way round, or each on its own. */
export function splits(n: number): number[][] {
  const all: number[][] = [[n]];
  for (let a = n - 1; a > 0; a--) all.push([a, n - a]);
  for (let a = n - 2; a > 0; a--) for (let b = Math.min(a, n - a - 1); b > 0; b--) if (n - a - b <= b) all.push([a, b, n - a - b]);
  if (n > 3) all.push(Array<number>(n).fill(1));
  return all;
}

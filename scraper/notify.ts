import type { Film, Trigger } from '../shared/types.ts';
import { attrsOf, evaluate, isHiddenByHand, matches, type Ctx } from '../shared/rules.ts';
import { THEATERS } from '../shared/config.ts';

/** What has already been noticed, so each thing is announced at most once. */
export interface Seen {
  /** source id -> first seen (New York time) */
  films: Record<string, string>;
  /** source id -> when its first tickets were noticed on sale */
  onSale?: Record<string, string>;
  /** screening id -> its attributes, for screenings that have been on sale */
  screenings: Record<string, string[]>;
}
export interface Alert { title: string; message: string; click?: string; attach?: string }

const SPECIAL = ['Q&A', 'Intro', 'Guest', 'Special event', '35mm', '70mm', '16mm', 'IMAX', '3D', 'Live music'];

const when = (start: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
}).format(new Date(start + 'Z'));

/** State saved before onSale existed: films with a known screening already had tickets. */
const onSaleOf = (films: Film[], seen: Seen, now: string) => (seen.onSale ??= Object.fromEntries(films
  .flatMap((f) => f.sources.filter((s) => f.screenings.some((x) => x.theater === s.theater && x.id in seen.screenings))
    .map((s) => [s.id, now]))));

const onSaleNow = (f: Film, now: string) => f.screenings.filter((s) => s.start >= now && s.availability === 'available');

/** Notes everything a newly added theater already has, without announcing it. */
export function seed(films: Film[], theater: string, seen: Seen, now: string): void {
  const onSale = onSaleOf(films, seen, now);
  for (const f of films) {
    const shows = onSaleNow(f, now).filter((s) => s.theater === theater);
    for (const s of f.sources.filter((x) => x.theater === theater)) {
      seen.films[s.id] ??= f.firstSeen;
      if (shows.length) onSale[s.id] ??= now;
    }
    for (const s of shows) seen.screenings[s.id] = s.attrs;
  }
}

/**
 * Compares films with `seen`, updates it, and returns alerts for changes that match an alert rule.
 * Only screenings with tickets on sale online count; anything else waits until it can be bought.
 */
export function detect(films: Film[], seen: Seen, ctx: Ctx): Alert[] {
  const alerts: Alert[] = [];
  const onSale = onSaleOf(films, seen, ctx.now);
  const rules = ctx.config.rules.filter((r) => r.enabled && r.action.type === 'alert');
  for (const f of films) {
    const upcoming = onSaleNow(f, ctx.now);
    // Each theater's run counts: a film back at a second theater is another chance to go.
    const known = new Set(f.sources.filter((s) => s.id in onSale).map((s) => s.theater));
    const firstTickets = upcoming.filter((s) => !known.has(s.theater));
    const added = upcoming.filter((s) => !(s.id in seen.screenings));
    const special = upcoming.filter((s) =>
      s.attrs.some((a) => SPECIAL.includes(a) && !seen.screenings[s.id]?.includes(a)));

    for (const s of f.sources) seen.films[s.id] ??= ctx.now;
    for (const s of f.sources) if (upcoming.some((x) => x.theater === s.theater)) onSale[s.id] ??= ctx.now;
    for (const s of upcoming) seen.screenings[s.id] = s.attrs;
    if (isHiddenByHand(f, ctx.config)) continue;

    // What is hidden in the app should not buzz the phone either.
    const hidden = new Set(evaluate(f, ctx).screenings.filter((x) => x.hiddenBy).map((x) => x.s.id));
    const hits = rules.flatMap((r) => {
      const on: Trigger[] = r.action.type === 'alert' ? r.action.on : [];
      const pick = (list: typeof upcoming) => list.filter((s) => !hidden.has(s.id) && matches(r, f, s, ctx));
      if (on.includes('film') && pick(firstTickets).length) return [{ r, kind: 'Tickets available', shows: pick(firstTickets) }];
      if (on.includes('special') && pick(special).length) return [{ r, kind: 'Special screening', shows: pick(special) }];
      if (on.includes('screening') && pick(added).length) return [{ r, kind: 'New showtimes', shows: pick(added) }];
      return [];
    });
    if (!hits.length) continue;
    const { kind, shows } = hits[0]!;
    const first = shows[0]!;
    const place = [...new Set(shows.map((s) => s.theater))].map((id) => THEATERS.find((t) => t.id === id)?.name ?? id).join(' and ');
    const tags = attrsOf(f, first);
    alerts.push({
      title: `${kind}: ${f.title}`,
      message: [
        [f.director, f.year].filter(Boolean).join(', '),
        `${place} · ${when(first.start)}${shows.length > 1 ? ` + ${shows.length - 1} more` : ''}`,
        first.note ?? tags.join(' · '),
        `Matched: ${hits.map((h) => h.r.name).join(', ')}`,
      ].filter(Boolean).join('\n'),
      click: shows.length === 1 && first.url ? first.url : f.sources.find((s) => s.theater === first.theater)?.url,
      attach: f.poster ?? undefined,
    });
  }
  return alerts;
}

/** Where GitHub Pages puts the app for "owner/name". */
export function appUrl(repo: string | undefined): string | undefined {
  const [owner, name] = repo?.split('/') ?? [];
  if (!owner || !name) return undefined;
  const host = `${owner.toLowerCase()}.github.io`;
  return name.toLowerCase() === host ? `https://${host}/` : `https://${host}/${name}/`;
}

export function summarize(alerts: Alert[], appUrl?: string): Alert[] {
  if (alerts.length <= 5) return alerts;
  return [{
    title: `${alerts.length} movie updates`, click: appUrl,
    message: alerts.slice(0, 20).map((a) => a.title).join('\n') + (alerts.length > 20 ? `\n+ ${alerts.length - 20} more` : ''),
  }];
}

/** Sends in order and returns whatever could not be sent, to retry on the next run. */
export async function send(alerts: Alert[], topic: string): Promise<Alert[]> {
  for (let i = 0; i < alerts.length; i++) {
    try {
      const r = await fetch('https://ntfy.sh/', {
        method: 'POST', body: JSON.stringify({ topic, ...alerts[i] }), signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      console.warn(`ntfy: ${(e as Error).message}; will retry next run`);
      return alerts.slice(i);
    }
  }
  return [];
}

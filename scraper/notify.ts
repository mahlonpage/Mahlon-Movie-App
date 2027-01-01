import type { Film, Trigger } from '../shared/types.ts';
import { attrsOf, matches, type Ctx } from '../shared/rules.ts';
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

const SPECIAL = ['Q&A', 'Intro', 'Guest', 'Special event', '35mm', '70mm', '16mm', 'IMAX', '3D'];

const when = (start: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
}).format(new Date(start + 'Z'));

/**
 * Compares films with `seen`, updates it, and returns alerts for changes that match an alert rule.
 * Only screenings with tickets on sale online count; anything else waits until it can be bought.
 */
export function detect(films: Film[], seen: Seen, ctx: Ctx, silent: boolean): Alert[] {
  const alerts: Alert[] = [];
  // State saved before onSale existed: films with a known screening already had tickets.
  const onSale = (seen.onSale ??= Object.fromEntries(films
    .filter((f) => f.screenings.some((s) => s.id in seen.screenings))
    .flatMap((f) => f.sources.map((s) => [s.id, ctx.now]))));
  const rules = ctx.config.rules.filter((r) => r.enabled && r.action.type === 'alert');
  for (const f of films) {
    const upcoming = f.screenings.filter((s) => s.start >= ctx.now && s.availability === 'available');
    const firstTickets = upcoming.length > 0 && f.sources.every((s) => !(s.id in onSale));
    const added = upcoming.filter((s) => !(s.id in seen.screenings));
    const special = upcoming.filter((s) =>
      s.attrs.some((a) => SPECIAL.includes(a) && !seen.screenings[s.id]?.includes(a)));

    for (const s of f.sources) seen.films[s.id] ??= ctx.now;
    if (upcoming.length) for (const s of f.sources) onSale[s.id] ??= ctx.now;
    for (const s of upcoming) seen.screenings[s.id] = s.attrs;
    if (silent || ctx.config.hiddenFilms.includes(f.key)) continue;

    const hits = rules.flatMap((r) => {
      const on: Trigger[] = r.action.type === 'alert' ? r.action.on : [];
      const pick = (list: typeof upcoming) => list.filter((s) => matches(r, f, s, ctx));
      if (on.includes('film') && firstTickets && pick(upcoming).length) return [{ r, kind: 'On sale', shows: pick(upcoming) }];
      if (on.includes('special') && pick(special).length) return [{ r, kind: 'Special screening', shows: pick(special) }];
      if (on.includes('screening') && pick(added).length) return [{ r, kind: 'New showtimes', shows: pick(added) }];
      return [];
    });
    if (!hits.length) continue;
    const { kind, shows } = hits[0]!;
    const first = shows[0]!;
    const place = THEATERS.find((t) => t.id === first.theater)?.name ?? '';
    const tags = attrsOf(f, first);
    alerts.push({
      title: `${kind}: ${f.title}`,
      message: [
        [f.director, f.year].filter(Boolean).join(', '),
        `${place} · ${when(first.start)}${shows.length > 1 ? ` + ${shows.length - 1} more` : ''}`,
        first.note ?? tags.join(' · '),
        `Matched: ${hits.map((h) => h.r.name).join(', ')}`,
      ].filter(Boolean).join('\n'),
      click: shows.length === 1 && first.url ? first.url : f.sources[0]?.url,
      attach: f.poster ?? undefined,
    });
  }
  return alerts;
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

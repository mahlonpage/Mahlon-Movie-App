import type { Film, Trigger } from '../shared/types.ts';
import { attrsOf, matches, type Ctx } from '../shared/rules.ts';
import { THEATERS } from '../shared/config.ts';

/** What has already been noticed, so each thing is announced at most once. */
export interface Seen {
  /** source id -> first seen (New York time) */
  films: Record<string, string>;
  /** screening id -> its attributes when last checked */
  screenings: Record<string, string[]>;
}
export interface Alert { title: string; message: string; click?: string; attach?: string }

const SPECIAL = ['Q&A', 'Intro', 'Guest', 'Special event', '35mm', '70mm', '16mm', 'IMAX', '3D'];

const when = (start: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
}).format(new Date(start + 'Z'));

/** Compares films with `seen`, updates it, and returns alerts for changes that match an alert rule. */
export function detect(films: Film[], seen: Seen, ctx: Ctx, silent: boolean): Alert[] {
  const alerts: Alert[] = [];
  const rules = ctx.config.rules.filter((r) => r.enabled && r.action.type === 'alert');
  for (const f of films) {
    const isNewFilm = f.sources.every((s) => !(s.id in seen.films));
    const upcoming = f.screenings.filter((s) => s.start >= ctx.now);
    const added = upcoming.filter((s) => !(s.id in seen.screenings));
    const special = upcoming.filter((s) =>
      s.attrs.some((a) => SPECIAL.includes(a) && !seen.screenings[s.id]?.includes(a)));

    for (const s of f.sources) seen.films[s.id] ??= ctx.now;
    for (const s of f.screenings) seen.screenings[s.id] = s.attrs;
    if (silent || ctx.config.hiddenFilms.includes(f.key)) continue;

    const hits = rules.flatMap((r) => {
      const on: Trigger[] = r.action.type === 'alert' ? r.action.on : [];
      const pick = (list: typeof upcoming) => list.filter((s) => matches(r, f, s, ctx));
      // For a new film, test its screenings too, so a rule like "70mm" or "not work hours" can match.
      if (on.includes('film') && isNewFilm && (upcoming.length ? pick(upcoming).length : matches(r, f, null, ctx)))
        return [{ r, kind: 'New', shows: pick(upcoming) }];
      if (on.includes('special') && pick(special).length) return [{ r, kind: 'Special screening', shows: pick(special) }];
      if (on.includes('screening') && pick(added).length) return [{ r, kind: 'New showtimes', shows: pick(added) }];
      return [];
    });
    if (!hits.length) continue;
    const { kind, shows } = hits[0]!;
    const first = shows[0];
    const place = THEATERS.find((t) => t.id === (first?.theater ?? f.sources[0]?.theater))?.name ?? '';
    const tags = attrsOf(f, first ?? null);
    alerts.push({
      title: `${kind}: ${f.title}`,
      message: [
        [f.director, f.year].filter(Boolean).join(', '),
        `${place}${first ? ` · ${when(first.start)}${shows.length > 1 ? ` + ${shows.length - 1} more` : ''}` : f.opens ? ` · opens ${f.opens}` : ''}`,
        first?.note ?? tags.join(' · '),
        `Matched: ${hits.map((h) => h.r.name).join(', ')}`,
      ].filter(Boolean).join('\n'),
      click: shows.length === 1 && first?.url && first.availability === 'available' ? first.url : f.sources[0]?.url,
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

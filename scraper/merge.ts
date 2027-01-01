import type { Film, LocalTime, SourceFilm } from '../shared/types.ts';
import { fold } from '../shared/letterboxd.ts';
import { cleanTitle, type TmdbMatch } from './tmdb.ts';

export const sourceId = (f: SourceFilm) => `${f.theater}/${f.slug}`;

/** "Redux" or "Director's Final Cut": TMDB files every cut under one film, so the cut becomes a tag. */
export const versionOf = (title: string): string | null =>
  title.match(/\b(redux|(?:the\s+)?(?:director.s\s+)?(?:final|extended|theatrical)\s+(?:cut|version))\)?$/i)?.[1]!
    ?.replace(/^the\s+/i, '').replace(/^./, (c) => c.toUpperCase()) ?? null;

/** Turns theater pages into films, joining pages that are the same movie. */
export function merge(
  sources: SourceFilm[],
  tmdb: Record<string, TmdbMatch>,
  firstSeen: (id: string, f: SourceFilm) => LocalTime,
): Film[] {
  const groups = new Map<string, SourceFilm[]>();
  for (const source of sources) {
    const version = versionOf(source.title);
    const f = version && !source.attrs.includes(version) ? { ...source, attrs: [...source.attrs, version] } : source;
    const m = tmdb[sourceId(f)];
    const key = m?.id ? `tmdb:${m.id}` : `title:${fold(cleanTitle(f.title))}`;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  return [...groups].map(([key, group]) => {
    // Prefer the plain page over variants like "(Open Captioning)" for the shared details.
    group.sort((a, b) => a.title.length - b.title.length);
    const f = group[0]!;
    const m = tmdb[sourceId(f)];
    // Theaters differ in what they say about a film; take the first that says it.
    const any = <K extends keyof SourceFilm>(k: K) => group.find((g) => g[k])?.[k] ?? null;
    return {
      key, tmdbId: m?.id ?? null, uncertain: group.some((g) => tmdb[sourceId(g)]?.uncertain),
      // Some TMDB titles are typed in capitals.
      title: m?.title && (m.title !== m.title.toUpperCase() || fold(m.title) !== fold(cleanTitle(f.title))) ? m.title : cleanTitle(f.title),
      director: m?.director ?? any('director'),
      year: m?.year ?? any('year'), runtime: any('runtime') ?? m?.runtime ?? null,
      country: any('country'), cast: any('cast'), description: any('description') || m?.overview || '',
      poster: m?.poster ?? any('image'), still: !m?.poster,
      rating: m?.rating ?? null, wide: m?.wide ?? false,
      // A tag belongs to the film only if every version has it; otherwise it stays on its own screenings.
      attrs: f.attrs.filter((a) => group.every((g) => g.attrs.includes(a))),
      opens: group.map((g) => g.opens).filter((x): x is string => !!x).sort()[0] ?? null,
      firstSeen: group.map((g) => firstSeen(sourceId(g), g)).sort()[0]!,
      sources: group.map((g) => ({ id: sourceId(g), theater: g.theater, url: g.url, title: g.title })),
      screenings: group.flatMap((g) => g.screenings.map((s) => ({ ...s, attrs: [...new Set([...g.attrs, ...s.attrs])] })))
        .sort((a, b) => a.start.localeCompare(b.start)),
    };
  }).sort((a, b) => a.title.localeCompare(b.title));
}

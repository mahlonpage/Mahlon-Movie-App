import type { Film, LocalTime, SourceFilm } from '../shared/types.ts';
import { cleanTitle, fold, type TmdbMatch } from './tmdb.ts';

export const sourceId = (f: SourceFilm) => `${f.theater}/${f.slug}`;

/** Turns theater pages into films, joining pages that are the same movie. */
export function merge(
  sources: SourceFilm[],
  tmdb: Record<string, TmdbMatch>,
  lb: Record<string, { slug: string | null; rating: number | null }>,
  firstSeen: (id: string, f: SourceFilm) => LocalTime,
): Film[] {
  const groups = new Map<string, SourceFilm[]>();
  for (const f of sources) {
    const m = tmdb[sourceId(f)];
    const key = m?.id ? `tmdb:${m.id}` : `title:${fold(cleanTitle(f.title))}`;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  return [...groups].map(([key, group]) => {
    // Prefer the plain page over variants like "(Open Captioning)" for the shared details.
    group.sort((a, b) => a.title.length - b.title.length);
    const f = group[0]!;
    const m = tmdb[sourceId(f)];
    const box = m?.id ? lb[m.id] : undefined;
    return {
      key, tmdbId: m?.id ?? null, uncertain: group.some((g) => tmdb[sourceId(g)]?.uncertain),
      title: m?.title ?? cleanTitle(f.title),
      director: f.director ?? m?.director ?? null,
      year: m?.year ?? f.year, runtime: f.runtime ?? m?.runtime ?? null,
      country: f.country, cast: f.cast, description: f.description || m?.overview || '',
      poster: m?.poster ?? f.image, still: !m?.poster,
      lbSlug: box?.slug ?? null, lbRating: box?.rating ?? null, wide: m?.wide ?? false,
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

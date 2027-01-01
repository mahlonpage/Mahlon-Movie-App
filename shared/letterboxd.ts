import type { LetterboxdFile } from './types.ts';

export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/['’‘]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const filmKey = (title: string, year: number | null) => `${fold(title)}|${year ?? ''}`;

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1)!.push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1)!.push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  if (cell || rows.at(-1)!.length) rows.at(-1)!.push(cell);
  const [head = [], ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

/** Reads the files of a Letterboxd export (watched.csv, ratings.csv, watchlist.csv), keyed by file name. */
export function parseExport(files: Record<string, string>): LetterboxdFile {
  const rows = (name: string) => (files[name] ? parseCsv(files[name]).filter((r) => r.Name) : []);
  const key = (r: Record<string, string>) => filmKey(r.Name!, +r.Year! || null);
  if (!('watched.csv' in files || 'ratings.csv' in files || 'watchlist.csv' in files))
    throw new Error('That is not a Letterboxd export. Choose the .zip that Letterboxd gave you.');
  const seen: LetterboxdFile['seen'] = {};
  for (const r of rows('watched.csv')) seen[key(r)] = null;
  for (const r of rows('ratings.csv')) seen[key(r)] = Number(r.Rating) || null;
  return { importedAt: new Date().toISOString(), seen, watchlist: [...new Set(rows('watchlist.csv').map(key))] };
}

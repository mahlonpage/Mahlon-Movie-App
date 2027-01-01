import type { Config } from './types.ts';
import { nyNow } from './time.ts';

/** `short` is for tight spaces, where each theater also has its own color (`.t-<id>` in style.css). */
export const THEATERS = [
  { id: 'ifc', name: 'IFC Center', short: 'IFC' },
  { id: 'filmforum', name: 'Film Forum', short: 'Film Forum' },
  { id: 'metrograph', name: 'Metrograph', short: 'Metrograph' },
  { id: 'paris', name: 'Paris Theater', short: 'Paris' },
];

export const ATTRS = ['35mm', '70mm', '16mm', '4K', 'IMAX', '3D', 'Q&A', 'Intro', 'Guest', 'Live music', 'Atmos', 'Open captions', 'Free', 'Special event'];

export const defaultConfig: Config = {
  rules: [
    { id: 'watchlist', name: 'On my watchlist', enabled: true, match: 'all', conditions: [{ field: 'watchlist', op: 'is', value: null }], action: { type: 'score', points: 1 } },
    { id: '70mm', name: '70mm', enabled: true, match: 'all', conditions: [{ field: 'attr', op: 'is', value: '70mm' }], action: { type: 'score', points: 1 } },
    { id: 'disliked', name: 'Seen and rated low', enabled: true, match: 'all', conditions: [{ field: 'myRating', op: 'lte', value: 2.5 }], action: { type: 'hide' } },
    { id: 'wide', name: 'Wide releases', enabled: false, match: 'all', conditions: [{ field: 'wide', op: 'is', value: null }], action: { type: 'hide' } },
    { id: 'alert-watchlist', name: 'Watchlist film', enabled: true, match: 'all', conditions: [{ field: 'watchlist', op: 'is', value: null }], action: { type: 'alert', on: ['film', 'special'] } },
  ],
  workHours: 'dim',
  schedule: { on: true, holidays: true, days: [0, 1, 2, 3, 4, 5, 6].map((d) => (d % 6 ? { from: '09:00', to: '17:00' } : null)) },
  newDays: 14,
  lists: [
    { label: 'Top 500', url: 'https://mdblist.com/lists/spon23/letterboxd-top-500-films' },
    { label: 'Best Picture', url: 'https://mdblist.com/lists/sheeper/oscar-best-picture-winners' },
    { label: "Palme d'Or", url: 'https://mdblist.com/lists/kackebob/cannes-film-festival-palme-dor' },
  ],
  watchlistUrl: '',
  letterboxdUser: '',
  devices: [],
  theaters: Object.fromEntries(THEATERS.map((t) => [t.id, { enabled: true, everyMinutes: 15 }])),
  hidden: {},
  matches: {},
};

/** The plain address of an MDBList list from any link to it, or null. */
export function listUrl(text: string): string | null {
  const m = text.trim().match(/^(?:https?:\/\/)?(?:www\.)?mdblist\.com\/lists\/([\w.-]+)\/(external\/\d+|[\w-]+)/i);
  return m ? `https://mdblist.com/lists/${m[1]}/${m[2]}` : null;
}

/** Every MDBList list the app needs, including the linked watchlist. */
export const allLists = (c: Config) =>
  [...c.lists, ...(c.watchlistUrl ? [{ label: 'Watchlist', url: c.watchlistUrl }] : [])];

/** Fills in anything missing, so older saved settings keep working. */
export function withDefaults(saved: (Partial<Config> & { hiddenFilms?: string[]; hiddenTitles?: Record<string, string> }) | null | undefined): Config {
  const d = defaultConfig, { hiddenFilms = [], hiddenTitles = {}, ...c } = saved ?? {};
  return {
    ...d, ...c,
    // Films hidden before hiding went by run.
    hidden: { ...Object.fromEntries(hiddenFilms.map((k) => [k, { title: hiddenTitles[k] ?? k, at: nyNow() }])), ...c.hidden },
    theaters: { ...d.theaters, ...c.theaters },
  };
}

import type { Config } from './types.ts';

export const THEATERS = [{ id: 'ifc', name: 'IFC Center' }];

export const ATTRS = ['35mm', '70mm', '16mm', '4K', 'IMAX', '3D', 'Q&A', 'Intro', 'Guest', 'Open captions', 'Free', 'Special event'];

export const defaultConfig: Config = {
  rules: [
    { id: 'watchlist', name: 'On my watchlist', enabled: true, match: 'all', conditions: [{ field: 'watchlist', op: 'is', value: null }], action: { type: 'score', points: 1 } },
    { id: '70mm', name: '70mm', enabled: true, match: 'all', conditions: [{ field: 'attr', op: 'is', value: '70mm' }], action: { type: 'score', points: 1 } },
    { id: 'disliked', name: 'Seen and rated low', enabled: true, match: 'all', conditions: [{ field: 'myRating', op: 'lte', value: 2.5 }], action: { type: 'hide' } },
    { id: 'wide', name: 'Wide releases', enabled: false, match: 'all', conditions: [{ field: 'wide', op: 'is', value: null }], action: { type: 'hide' } },
    { id: 'alert-watchlist', name: 'Watchlist film', enabled: true, match: 'all', conditions: [{ field: 'watchlist', op: 'is', value: null }], action: { type: 'alert', on: ['film', 'special'] } },
  ],
  workHours: 'dim',
  newDays: 14,
  letterboxd: { username: '', everyHours: 24, lists: [] },
  theaters: { ifc: { enabled: true, everyMinutes: 15 } },
  hiddenFilms: [],
  matches: {},
};

/** Fills in anything missing, so older saved settings keep working. */
export function withDefaults(c: Partial<Config> | null | undefined): Config {
  const d = defaultConfig;
  return {
    ...d, ...c,
    letterboxd: { ...d.letterboxd, ...c?.letterboxd },
    theaters: { ...d.theaters, ...c?.theaters },
  };
}

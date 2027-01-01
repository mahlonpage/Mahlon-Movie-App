import type { LocalTime, SourceFilm } from '../../shared/types.ts';
import { filmforum } from './filmforum.ts';
import { ifc } from './ifc.ts';
import { metrograph } from './metrograph.ts';
import { paris } from './paris.ts';

export type PageCache = Record<string, { sign: string; fetchedAt: string; film: SourceFilm }>;

/** To add a theater: implement this in a new file, list it below and in shared/config.ts. */
export interface Theater {
  id: string;
  name: string;
  /** Returns every current film. Throws when the site can't be read, so old data is kept. */
  fetch(cache: PageCache, now: LocalTime): Promise<PageCache>;
}

export const theaters: Theater[] = [ifc, filmforum, metrograph, paris];

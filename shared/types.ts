/** All times are New York wall-clock strings, "YYYY-MM-DDTHH:mm", so they sort and compare as text. */
export type LocalTime = string;

export type Availability = 'available' | 'soldout' | 'boxoffice' | 'none';

export interface Screening {
  id: string;
  theater: string;
  start: LocalTime;
  url: string | null;
  availability: Availability;
  format: string | null;
  attrs: string[];
  note: string | null;
}

/** One film page on one theater's site, before matching or merging. */
export interface SourceFilm {
  theater: string;
  slug: string;
  url: string;
  title: string;
  director: string | null;
  year: number | null;
  runtime: number | null;
  country: string | null;
  cast: string | null;
  format: string | null;
  attrs: string[];
  description: string;
  image: string | null;
  /** Opening date, YYYY-MM-DD, when the site gives one. */
  opens: string | null;
  screenings: Screening[];
}

export interface Film {
  key: string;
  tmdbId: number | null;
  uncertain: boolean;
  title: string;
  director: string | null;
  year: number | null;
  runtime: number | null;
  country: string | null;
  cast: string | null;
  description: string;
  poster: string | null;
  /** True when `poster` is a landscape still from the theater, not a real poster. */
  still: boolean;
  /** TMDB average, out of 10 */
  rating: number | null;
  wide: boolean;
  attrs: string[];
  opens: string | null;
  firstSeen: LocalTime;
  /** When its current run was first listed. A film that returns after a month away starts a new run. */
  runSince?: LocalTime;
  sources: { id: string; theater: string; url: string; title: string }[];
  screenings: Screening[];
}

/** A showing I have tickets for, with enough saved to list it after the theater takes it down. */
export interface Ticket {
  /** The screening's id */
  id: string;
  /** The film's key */
  film: string;
  title: string;
  theater: string;
  start: LocalTime;
  runtime: number | null;
  poster: string | null;
  attrs?: string[];
  /** How many I have; one when not set */
  count?: number;
  /** Who each ticket after mine is for, in order; '' or missing means open. */
  people?: string[];
  /** Sizes of separate bookings, such as 2 and 1, when I did not buy them all at once. Mine is in the first. */
  orders?: number[];
}

export interface FilmsFile {
  updatedAt: string;
  theaters: { id: string; name: string; checkedAt: string | null; error: string | null }[];
  films: Film[];
}

export interface LetterboxdFile {
  importedAt: string;
  /** film key ("title|year") -> my rating, or null when seen but unrated */
  seen: Record<string, number | null>;
  watchlist: string[];
}

/** Recent films from my Letterboxd feed, by TMDB id. */
export interface DiaryFile {
  user: string;
  checkedAt: string;
  error: string | null;
  films: Record<string, { rating: number | null; at: string }>;
}

/** Letterboxd averages out of 5, by TMDB id; null when it has none. */
export type Averages = Record<string, { rating: number | null; at: string }>;

/** list link -> its films, as TMDB ids */
export type ListsFile = Record<string, { ids: number[]; checkedAt: string; error: string | null }>;

export type Field =
  | 'watchlist' | 'seen' | 'wide' | 'new' | 'workHours'
  | 'list' | 'attr' | 'theater'
  | 'title' | 'director'
  | 'myRating' | 'lbRating' | 'rating' | 'year' | 'runtime'
  /** The total from scoring rules. Scoring rules themselves cannot use it. */
  | 'score'
  /** True of every film. */
  | 'any';
export type Op = 'is' | 'not' | 'gte' | 'lte';
export interface Condition { field: Field; op: Op; value: string | number | null }

export type Trigger = 'film' | 'screening' | 'special';
export type Action =
  | { type: 'score'; points: number }
  | { type: 'hide' }
  | { type: 'alert'; on: Trigger[] };

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  match: 'all' | 'any';
  conditions: Condition[];
  action: Action;
}

/** When I work in a normal week. */
export interface Schedule {
  on: boolean;
  /** Free on days the stock market is closed */
  holidays: boolean;
  /** Sunday first; null is a day off. An end at or before the start is the next morning. */
  days: ({ from: string; to: string } | null)[];
}

export interface Config {
  rules: Rule[];
  /** What to do with showtimes during `schedule` */
  workHours: 'show' | 'dim' | 'hide';
  schedule: Schedule;
  newDays: number;
  lists: { label: string; url: string }[];
  /** MDBList link that mirrors my Letterboxd watchlist, or '' to use the upload */
  watchlistUrl: string;
  /** Letterboxd username whose feed is read, or '' for none */
  letterboxdUser: string;
  /** Devices allowed to read the encrypted Letterboxd averages */
  devices: { id: string; key: string }[];
  theaters: Record<string, { enabled: boolean; everyMinutes: number }>;
  /** film key -> when I moved it to hidden. It counts only for the run that was on then. */
  hidden: Record<string, { title: string; at: LocalTime }>;
  /** source id ("ifc/look-back") -> TMDB id, or 0 for "no match" */
  matches: Record<string, number>;
}

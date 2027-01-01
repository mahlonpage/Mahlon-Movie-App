import type { Averages, Config, DiaryFile, FilmsFile, LetterboxdFile, ListsFile, Ticket } from '../shared/types.ts';
import { keyOnDevice, newKey, openEither, seal, type Device, type Sealed } from '../shared/seal.ts';
import { myDevice } from './auth.ts';
import { withDefaults } from '../shared/config.ts';

declare const __REPO__: string;
export const [OWNER, REPO] = __REPO__.split('/') as [string, string];
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/data`;

const headers = (token: string) => ({
  authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
});

/** GitHub no longer accepts this device's token: it ran out or was deleted. */
export class TokenError extends Error {
  constructor() { super('Your GitHub token has expired or was deleted.'); }
}

/** Explains what is wrong with a token, or returns null when it belongs to the repo's owner. */
export async function checkToken(token: string): Promise<string | null> {
  const r = await fetch('https://api.github.com/user', { headers: headers(token) });
  if (r.status === 401) return 'GitHub did not accept that token. Check that you copied all of it.';
  if (!r.ok) return `GitHub returned an error (${r.status}). Try again in a minute.`;
  return (await r.json()).login?.toLowerCase() === OWNER.toLowerCase() ? null : `That token does not belong to ${OWNER}.`;
}

/** With a token this asks GitHub directly, since the public copy can be minutes old. */
async function raw<T>(name: string, token?: string): Promise<T | null> {
  if (token) {
    const r = await fetch(`${contents(name)}?ref=data`, { headers: { ...headers(token), accept: 'application/vnd.github.raw+json' }, cache: 'no-store' }).catch(() => null);
    if (r?.ok) return r.json();
  }
  const r = await fetch(`${RAW}/${name}?t=${Math.floor(Date.now() / 60_000)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`);
  return r.json();
}
export const loadFilms = (token?: string) => raw<FilmsFile>('films.json', token);
export const loadLists = (token?: string) => raw<ListsFile>('lists.json', token);
export const loadDiary = (token?: string) => raw<DiaryFile>('diary.json', token);
export const loadLetterboxd = () => raw<LetterboxdFile>('letterboxd.json');

const decode = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const encode = (s: string) => {
  let out = '';
  for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b);
  return btoa(out);
};

const contents = (name: string) => `${API}/contents/${name}`;

async function readFile(token: string, name: string): Promise<{ text: string | null; sha?: string }> {
  const r = await fetch(`${contents(name)}?ref=data`, { headers: headers(token), cache: 'no-store' });
  if (r.status === 404) return { text: null };
  if (r.status === 401) throw new TokenError();
  if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`);
  const j = await r.json();
  return { text: decode(j.content ?? ''), sha: j.sha };
}

/** `make` gets what is saved now, and is asked again if something else was saved meanwhile. */
async function writeFile(token: string, name: string, make: (text: string | null) => unknown, message: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { text, sha } = await readFile(token, name);
    const value = await make(text);
    const r = await fetch(contents(name), {
      method: 'PUT', headers: headers(token),
      body: JSON.stringify({ message, branch: 'data', sha, content: encode(JSON.stringify(value, null, 1) + '\n') }),
    });
    if (r.ok) return;
    if (r.status === 401) throw new TokenError();
    if (r.status === 403) throw new Error('Your token cannot write. It needs Contents: Read and write on this repo.');
    if (r.status === 404) throw new Error(`There is no movie data yet, or your token does not cover ${OWNER}/${REPO}. Get movies on the Films tab first.`);
    // 409 means the scraper committed at the same moment; read again and retry.
    if (r.status !== 409) throw new Error(`GitHub did not save it (${r.status})`);
  }
  throw new Error('GitHub was busy. Try again.');
}

/** Starts the "Update movies" action, for when GitHub's timer is late or something was just changed. */
export async function requestUpdate(token: string): Promise<void> {
  const r = await fetch(`${API}/dispatches`, { method: 'POST', headers: headers(token), body: JSON.stringify({ event_type: 'update' }) });
  if (r.ok) return;
  if (r.status === 401) throw new TokenError();
  throw new Error(r.status === 403 || r.status === 404 ? `Your token cannot start updates. It needs Contents: Read and write on ${OWNER}/${REPO}.` : `GitHub did not start the update (${r.status}).`);
}

/** `fresh` is false when offline, where this is only the last copy and must not be saved back. */
export async function loadConfig(token: string): Promise<{ config: Config; fresh: boolean; expired?: boolean }> {
  try {
    const { text } = await readFile(token, 'config.json');
    const config = withDefaults(text ? JSON.parse(text) : null);
    localStorage.setItem('config', JSON.stringify(config));
    return { config, fresh: true };
  } catch (e) {
    const saved = localStorage.getItem('config');
    if (saved) return { config: withDefaults(JSON.parse(saved)), fresh: false, expired: e instanceof TokenError };
    throw e;
  }
}

export async function saveConfig(token: string, config: Config): Promise<void> {
  await writeFile(token, 'config.json', () => config, 'Update settings from the app');
  localStorage.setItem('config', JSON.stringify(config));
}

export const saveLetterboxd = (token: string, file: LetterboxdFile) =>
  writeFile(token, 'letterboxd.json', () => file, 'Import Letterboxd export from the app');

/** Read straight from GitHub, since the public copy lags by minutes and would keep a new device waiting. */
const loadAverages = (token: string): Promise<Sealed | null> =>
  readFile(token, 'ratings.json').then((f) => (f.text ? JSON.parse(f.text) : null)).catch(() => raw<Sealed>('ratings.json'));

// Tickets say where I will be and when, and this repo is public, so they are saved encrypted for my devices.
const keep = (t: Ticket[]) => { localStorage.setItem('tickets', JSON.stringify(t)); return t; };
/** The last copy on this device, for when there is no signal. */
export const keptTickets = (): Ticket[] => JSON.parse(localStorage.getItem('tickets') ?? '[]');
const unlockTickets = async (token: string, text: string | null) =>
  text ? openEither<Ticket[]>(JSON.parse(text), await loadAverages(token).catch(() => null), await myDevice()) : [];

/**
 * My tickets and the averages. Tickets are null when this device cannot read them yet, and undefined when GitHub
 * could not be reached. `readers` are the devices that hold a key to the tickets.
 */
export async function loadSealed(token: string): Promise<{ tickets: Ticket[] | null | undefined; averages: Averages | null; readers: string[] | null }> {
  const [file, rated, mine] = await Promise.all([
    readFile(token, 'tickets.json').then((f) => (f.text ? JSON.parse(f.text) as Sealed : null)).catch(() => undefined),
    loadAverages(token).catch(() => null), myDevice()]);
  const tickets = file ? await openEither<Ticket[]>(file, rated, mine) : file === null ? [] : undefined;
  return { tickets: tickets && keep(tickets), averages: rated && await openEither<Averages>(rated, file ?? null, mine), readers: file ? Object.keys(file.keys) : null };
}

export async function saveTickets(token: string, devices: Device[], change: (t: Ticket[]) => Ticket[]): Promise<Ticket[]> {
  const mine = await myDevice(), averages = await loadAverages(token).catch(() => null);
  const key = (averages && await keyOnDevice(averages, mine.device.id, mine.priv).catch(() => null)) ?? await newKey();
  let saved: Ticket[] = [];
  await writeFile(token, 'tickets.json', async (text) => {
    const had = await unlockTickets(token, text);
    if (!had) throw new Error('This device cannot read your tickets yet. Try again after the next update.');
    saved = change(had);
    return seal(saved, key, [...devices.filter((d) => d.id !== mine.device.id), mine.device]);
  }, 'Update tickets from the app');
  return keep(saved);
}

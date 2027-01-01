import type { Config, FilmsFile, LetterboxdFile } from '../shared/types.ts';
import { withDefaults } from '../shared/config.ts';

export const OWNER = 'mahlonpage';
export const REPO = 'Mahlon-Movie-App';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/data`;

const headers = (token: string) => ({
  authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
});

/** Explains what is wrong with a token, or returns null when it belongs to the repo's owner. */
export async function checkToken(token: string): Promise<string | null> {
  const r = await fetch('https://api.github.com/user', { headers: headers(token) });
  if (r.status === 401) return 'GitHub did not accept that token. Check that you copied all of it.';
  if (!r.ok) return `GitHub returned an error (${r.status}). Try again in a minute.`;
  return (await r.json()).login?.toLowerCase() === OWNER ? null : `That token does not belong to ${OWNER}.`;
}

async function raw<T>(name: string): Promise<T | null> {
  const r = await fetch(`${RAW}/${name}?t=${Math.floor(Date.now() / 60_000)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`);
  return r.json();
}
export const loadFilms = () => raw<FilmsFile>('films.json');
export const loadLetterboxd = () => raw<LetterboxdFile>('letterboxd.json');

const decode = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const encode = (s: string) => {
  let out = '';
  for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b);
  return btoa(out);
};

async function readConfig(token: string): Promise<{ config: Config; sha?: string }> {
  const r = await fetch(`${API}/contents/config.json?ref=data`, { headers: headers(token), cache: 'no-store' });
  if (r.status === 404) return { config: withDefaults(null) };
  if (!r.ok) throw new Error(`Could not load your settings (${r.status})`);
  const j = await r.json();
  return { config: withDefaults(JSON.parse(decode(j.content))), sha: j.sha };
}

export async function loadConfig(token: string): Promise<Config> {
  try {
    const { config } = await readConfig(token);
    localStorage.setItem('config', JSON.stringify(config));
    return config;
  } catch (e) {
    const saved = localStorage.getItem('config');
    if (saved) return withDefaults(JSON.parse(saved));
    throw e;
  }
}

export async function saveConfig(token: string, config: Config): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { sha } = await readConfig(token);
    const r = await fetch(`${API}/contents/config.json`, {
      method: 'PUT', headers: headers(token),
      body: JSON.stringify({ message: 'Update settings from the app', branch: 'data', sha, content: encode(JSON.stringify(config, null, 1) + '\n') }),
    });
    if (r.ok) { localStorage.setItem('config', JSON.stringify(config)); return; }
    // 409 means the scraper committed at the same moment; read again and retry.
    if (r.status === 403) throw new Error('Your token cannot write. It needs Contents: Read and write on this repo.');
    if (r.status === 404) throw new Error('GitHub could not find the data branch. Run the "Update movies" action once, and check your token covers this repo.');
    if (r.status !== 409) throw new Error(`GitHub did not save it (${r.status})`);
  }
  throw new Error('GitHub was busy. Try again.');
}

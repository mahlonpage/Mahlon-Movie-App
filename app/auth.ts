import { newDevice, openOnDevice, type Device, type Sealed } from '../shared/seal.ts';

// The GitHub token is encrypted with the password and kept only on this device.
// "Stay unlocked" stores the derived key as a non-extractable CryptoKey in IndexedDB.
const VAULT = 'vault';
interface Vault { salt: string; iv: string; data: string }

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function db<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => {
    const open = indexedDB.open('movies', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const r = run(open.result.transaction('keys', mode).objectStore('keys'));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    };
  });
}
const remember = (key: CryptoKey) => db('readwrite', (s) => s.put(key, 'key')).catch(() => {});

const vault = (): Vault | null => JSON.parse(localStorage.getItem(VAULT) ?? 'null');
export const isSetUp = () => vault() !== null;

async function open(key: CryptoKey, v: Vault): Promise<string> {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(v.iv) }, key, unb64(v.data)));
}

export async function setUp(password: string, token: string, stay: boolean): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(password, salt);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(token));
  localStorage.setItem(VAULT, JSON.stringify({ salt: b64(salt), iv: b64(iv), data: b64(data) }));
  if (stay) await remember(key);
}

/** Returns the token, or null when the password is wrong. */
export async function unlock(password: string, stay: boolean): Promise<string | null> {
  const v = vault();
  if (!v) return null;
  const key = await derive(password, unb64(v.salt));
  try {
    const token = await open(key, v);
    if (stay) await remember(key);
    return token;
  } catch { return null; }
}

export async function resume(): Promise<string | null> {
  const v = vault();
  if (!v) return null;
  try {
    const key = await db<CryptoKey | undefined>('readonly', (s) => s.get('key'));
    return key ? await open(key, v) : null;
  } catch { return null; }
}

export const lock = () => db('readwrite', (s) => s.delete('key')).catch(() => {});
export async function forget(): Promise<void> { await lock(); localStorage.removeItem(VAULT); }

interface Mine { device: Device; priv: CryptoKey }
/** This device's own key pair for reading Letterboxd averages, made on first use. */
export const myDevice = (): Promise<Mine> => mine ??= findDevice().catch((e) => { mine = undefined; throw e; });
// Asked for from several places at once, so they must share one answer or each would make its own.
let mine: Promise<Mine> | undefined;
async function findDevice(): Promise<Mine> {
  const had = await db<Mine | undefined>('readonly', (s) => s.get('device'));
  if (had) return had;
  const made = await newDevice();
  await db('readwrite', (s) => s.put(made, 'device'));
  return made;
}
export async function unseal<T>(file: Sealed): Promise<T | null> {
  const { device, priv } = await myDevice();
  return openOnDevice<T>(file, device.id, priv);
}

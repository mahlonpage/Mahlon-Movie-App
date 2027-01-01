// Keeps Letterboxd averages private while they pass through a public repo. The data is encrypted with one
// key; that key is then wrapped separately for each of my devices, whose private halves never leave them.
type Bytes = Uint8Array<ArrayBuffer>;
const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;

const b64 = (b: ArrayBuffer | Bytes) => {
  let s = '';
  for (const x of new Uint8Array(b as ArrayBuffer)) s += String.fromCharCode(x);
  return btoa(s);
};
const unb64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface Device { id: string; key: string }
export interface Sealed { iv: string; data: string; keys: Record<string, string> }

/** The data key, derived from one of the repo's secrets so each run can reopen the last one's file. */
export async function dataKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode('letterboxd averages') },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function seal(value: unknown, key: CryptoKey, devices: Device[]): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  const raw = await crypto.subtle.exportKey('raw', key);
  const keys: Sealed['keys'] = {};
  for (const d of devices) {
    try {
      const pub = await crypto.subtle.importKey('spki', unb64(d.key), RSA, false, ['encrypt']);
      keys[d.id] = b64(await crypto.subtle.encrypt(RSA, pub, raw));
    } catch { console.warn('Skipped a device with an unreadable key'); }
  }
  return { iv: b64(iv), data: b64(data), keys };
}

export async function open<T>(s: Sealed, key: CryptoKey): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) }, key, unb64(s.data))));
}

/** The file's data key, unwrapped on a device, or null when it was not sealed for this one yet. */
export async function keyOnDevice(s: Sealed, id: string, priv: CryptoKey): Promise<CryptoKey | null> {
  if (!s.keys[id]) return null;
  const raw = await crypto.subtle.decrypt(RSA, priv, unb64(s.keys[id]));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
}
export async function openOnDevice<T>(s: Sealed, id: string, priv: CryptoKey): Promise<T | null> {
  const key = await keyOnDevice(s, id, priv);
  return key && open<T>(s, key);
}

export const newKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

/**
 * Opens my tickets or the averages with this device's copy of the key from either file, since both use the same one.
 * A new device gets its copy in whichever comes first: an update, or another of my devices opening the app.
 */
export async function openEither<T>(s: Sealed, other: Sealed | null, { device, priv }: { device: Device; priv: CryptoKey }): Promise<T | null> {
  for (const from of [s, other]) {
    try {
      const key = from && await keyOnDevice(from, device.id, priv);
      if (key) return await open<T>(s, key);
    } catch { /* locked with another key */ }
  }
  return null;
}

export async function newDevice(): Promise<{ device: Device; priv: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, false, ['encrypt', 'decrypt']);
  return { device: { id: crypto.randomUUID(), key: b64(await crypto.subtle.exportKey('spki', pair.publicKey)) }, priv: pair.privateKey };
}

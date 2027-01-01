// Network first, falling back to the last copy when offline. GitHub's API and POSTs are never cached.
const CACHE = 'movies-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  const poster = u.hostname === 'image.tmdb.org';
  const ours = u.origin === location.origin || u.hostname === 'raw.githubusercontent.com';
  // The app's look for a new version ("?check") is not saved: offline, that page would want files not saved yet.
  if (e.request.method !== 'GET' || !(ours || poster) || u.search === '?check') return;
  const key = u.hostname === 'raw.githubusercontent.com' ? u.origin + u.pathname : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(key);
    if (poster && saved) return saved;
    try {
      // GitHub lets browsers reuse the page for 10 minutes, which would hide a new version, so always ask.
      const r = await (e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache' })
        // Asked for this way, a saved poster counts at its real size, not as several megabytes. A copy the browser
        // already had can be refused, so get a fresh one, and if that fails too, load it the ordinary way.
        : poster ? fetch(e.request.url, { mode: 'cors', credentials: 'omit', cache: 'reload' }).catch(() => fetch(e.request)) : fetch(e.request));
      if (r.ok) e.waitUntil(cache.put(key, r.clone()).catch(() => {}));
      return r;
    } catch (err) {
      if (saved) return saved;
      throw err;
    }
  })());
});

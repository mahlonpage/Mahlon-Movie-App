// Network first, falling back to the last copy when offline. GitHub's API and POSTs are never cached.
const CACHE = 'movies-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  const poster = u.hostname === 'image.tmdb.org';
  const ours = u.origin === location.origin || u.hostname === 'raw.githubusercontent.com';
  if (e.request.method !== 'GET' || !(ours || poster)) return;
  const key = u.hostname === 'raw.githubusercontent.com' ? u.origin + u.pathname : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(key);
    if (poster && saved) return saved;
    try {
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') cache.put(key, r.clone());
      return r;
    } catch (err) {
      if (saved) return saved;
      throw err;
    }
  })());
});

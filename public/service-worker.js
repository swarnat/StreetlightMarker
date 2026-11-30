/* StreetLight Mapper service worker.
 * - Precaches the app shell (list injected at build time by vite.config.js).
 * - Never caches map tiles or other cross-origin requests (provider terms, HTTP caching).
 * - Never touches LocalStorage → updates cannot delete inventory data.
 */
self.__PRECACHE_MANIFEST__ = { version: 'dev', files: [] };

const { version, files } = self.__PRECACHE_MANIFEST__;
const PREFIX = 'slm-shell-';
const CACHE = `${PREFIX}${version}`;
const scopeUrl = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (version === 'dev') return; // dev server: nothing to precache
      const cache = await caches.open(CACHE);
      await cache.addAll(files.map((f) => new Request(scopeUrl(f), { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function networkWithTimeout(request, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(request, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // tiles etc.: browser default

  if (req.mode === 'navigate') {
    // Network first (fresh index.html after deploys), cached shell when offline.
    event.respondWith(
      (async () => {
        try {
          const res = await networkWithTimeout(req, 4000);
          if (res.ok) return res;
          throw new Error(`HTTP ${res.status}`);
        } catch {
          const cache = await caches.open(CACHE);
          return (await cache.match(scopeUrl('./'))) || (await cache.match(scopeUrl('./index.html'))) || Response.error();
        }
      })(),
    );
    return;
  }

  // Static assets: cache first (hashed file names), fall back to network.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      return fetch(req);
    })(),
  );
});

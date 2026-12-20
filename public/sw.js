/* DAWAYA | دوايا — High-Performance Caching & Offline Service Worker (v59). */

const CACHE_PREFIX = 'dawaya-speed-cache-';
const STATIC_CACHE = CACHE_PREFIX + 'static-v59';
const SHELL_CACHE = CACHE_PREFIX + 'shell-v59';
const DATA_CACHE = CACHE_PREFIX + 'data-v59';
const MEDIA_FONT_CACHE = CACHE_PREFIX + 'media-fonts-v59';
const DRUG_IMG_CACHE = CACHE_PREFIX + 'drug-imgs-v59';
const ACTIVE_CACHES = [STATIC_CACHE, SHELL_CACHE, DATA_CACHE, MEDIA_FONT_CACHE, DRUG_IMG_CACHE];

const MAX_DRUG_IMGS = 350;
const DATA_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours before background refresh of large /data/*.json
const NAV_TIMEOUT_MS = 5000; // Fast fallback to cached shell on slow 3G/4G networks
const OFFLINE_URL = './offline.html';

const PRECACHE_SHELL_URLS = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './favicon.svg',
  './favicon-192.png',
  './favicon-48.png',
  './apple-touch-icon.png',
];

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxEntries) {
      const excess = keys.length - maxEntries;
      await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
    }
  } catch {
    /* ignore quota errors */
  }
}

/**
 * Refreshes the cached shell in the background after a slow navigation was served
 * from cache, so the next open is the current build instead of the same stale one.
 */
async function revalidateShell() {
  try {
    const res = await fetchWithTimeout(
      new Request('./index.html', { cache: 'no-store' }),
      NAV_TIMEOUT_MS
    );
    if (!res || res.status !== 200 || res.type !== 'basic') return;
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match('./index.html');
    const freshText = await res.clone().text();
    const cachedText = cached ? await cached.text() : '';
    if (freshText !== cachedText) {
      await cache.put('./index.html', res.clone());
      await cache.put('./', res.clone());
    }
  } catch {
    /* offline or blocked: keep the cached shell */
  }
}

async function fetchWithTimeout(request, timeoutMs, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(request, { ...(init || {}), signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_SHELL_URLS.map((u) => cache.add(new Request(u, { cache: 'reload' })))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith(CACHE_PREFIX) || k.startsWith('aa-speed-cache-') || k.startsWith('aa-static-')) &&
                !ACTIVE_CACHES.includes(k)
            )
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never cache dynamic API endpoints
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  // 1. Google Fonts: Cache-First with background refresh
  if (url.hostname === 'fonts.gstatic.com' || url.hostname === 'fonts.googleapis.com') {
    event.respondWith(
      caches.open(MEDIA_FONT_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const networkFetch = fetch(req)
            .then((res) => {
              if (res && res.status === 200) cache.put(req, res.clone());
              return res;
            })
            .catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
    return;
  }

  // 2. Medicine Box Images (dwaprices.com/upload/*): Cache-First + LRU cap (0ms repeat views, saves mobile data)
  if (url.hostname.endsWith('dwaprices.com') && url.pathname.includes('/upload/')) {
    event.respondWith(
      caches.open(DRUG_IMG_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req, { mode: 'no-cors' });
          if (res && (res.status === 200 || res.type === 'opaque')) {
            await cache.put(req, res.clone());
            void trimCache(DRUG_IMG_CACHE, MAX_DRUG_IMGS);
          }
          return res;
        } catch (err) {
          if (cached) return cached;
          throw err;
        }
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.endsWith('app-version.json') ||
    url.pathname.endsWith('precache-manifest.json') ||
    url.pathname.endsWith('/sw.js')
  ) {
    return;
  }

  // 3. Page Navigation: Network-First with fast 2.5s timeout -> instant cached shell on slow/offline networks
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const freshRes = await fetchWithTimeout(req, NAV_TIMEOUT_MS, { cache: 'no-cache' });
          if (freshRes && freshRes.status === 200 && freshRes.type === 'basic') {
            if (url.pathname === '/' || url.pathname === '/index.html') cache.put('./index.html', freshRes.clone());
            return freshRes;
          }
        } catch {
          /* Slow network or offline — serve cached shell immediately, then refresh it */
          void revalidateShell();
        }
        return (
          (await cache.match('./index.html')) ||
          (await cache.match('./')) ||
          (await caches.match('./index.html')) ||
          (await cache.match(OFFLINE_URL))
        );
      })
    );
    return;
  }

  // 3b. The shell itself: always revalidate, so a new build is picked up on the
  // next open even when the previous navigation timed out and served the cache.
  // Same timeout as navigation, so a hanging network cannot hang a subresource.
  if (url.pathname.endsWith('index.html') || url.pathname.endsWith('/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const fresh = await fetchWithTimeout(
            new Request(req, { cache: 'no-store' }),
            NAV_TIMEOUT_MS
          );
          if (fresh && fresh.status === 200 && fresh.type === 'basic') {
            await cache.put('./index.html', fresh.clone());
            return fresh;
          }
        } catch {
          /* timeout or offline: serve the cached shell, refresh it in the background */
          void revalidateShell();
        }
        return (
          (await cache.match('./index.html')) ||
          (await caches.match('./index.html')) ||
          (await caches.match(OFFLINE_URL))
        );
      })()
    );
    return;
  }

  // 4. Hashed JS/CSS Build Chunks (/assets/*): Strict Cache-First (immutable)
  if (url.pathname.includes('/assets/') || /\.(js|css)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit =
          (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }));
        if (hit) return hit;

        try {
          const res = await fetch(req);
          if (res && res.status === 200 && res.type === 'basic') {
            cache.put(req, res.clone());
          }
          return res;
        } catch (err) {
          const fallbackHit = await caches.match(req, { ignoreSearch: true });
          if (fallbackHit) return fallbackHit;
          throw err;
        }
      })
    );
    return;
  }

  // 5. Large Medicine Datasets (/data/*.json): Cache-First with 24h TTL (zero redundant MB re-downloads)
  if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) {
          const dateHeader = cached.headers.get('date');
          const ageMs = dateHeader ? Date.now() - new Date(dateHeader).getTime() : 0;
          if (ageMs > DATA_TTL_MS) {
            void fetch(req)
              .then((res) => {
                if (res && res.status === 200 && res.type === 'basic') {
                  cache.put(req, res.clone());
                }
              })
              .catch(() => {});
          }
          return cached;
        }
        const fresh = await fetch(req);
        if (fresh && fresh.status === 200 && fresh.type === 'basic') {
          cache.put(req, fresh.clone());
        }
        return fresh;
      })
    );
    return;
  }

  // 6. Local Images, Icons, Audio & Manifest: Stale-While-Revalidate
  if (/\.(png|svg|ico|jpg|jpeg|webp|wav|mp3|webmanifest|json)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(MEDIA_FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const fetchPromise = fetch(req)
          .then((res) => {
            if (res && res.status === 200 && res.type === 'basic') {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    );
  }
});

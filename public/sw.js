/* DAWAYA | دوايا — High-Performance Caching & Offline Service Worker (v72). */

const CACHE_PREFIX = 'dawaya-speed-cache-';
const STATIC_CACHE = CACHE_PREFIX + 'static-v72';
const SHELL_CACHE = CACHE_PREFIX + 'shell-v72';
const DATA_CACHE = CACHE_PREFIX + 'data-v71'; // name kept across shell bumps: holds the offline medicine DB
const MEDIA_FONT_CACHE = CACHE_PREFIX + 'media-fonts-v72';
const ACTIVE_CACHES = [STATIC_CACHE, SHELL_CACHE, DATA_CACHE, MEDIA_FONT_CACHE]; // medicine images + old offline cache are deleted on activate

const DATA_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours before background refresh of large /data/*.json
const NAV_TIMEOUT_MS = 2500; // Fast fallback to cached shell on slow 3G/4G networks
const OFFLINE_URL = './offline';

const PRECACHE_SHELL_URLS = [
  './',
  './offline',
  './manifest.webmanifest',
  './stale-asset-recovery.js',
  './favicon.svg',
  './favicon-192.png',
  './favicon-48.png',
  './apple-touch-icon.png',
  './fonts/ibm-plex-sans-arabic-400-arabic.woff2',
   './fonts/ibm-plex-sans-arabic-700-arabic.woff2',
];

// Private/account HTML is never stored by the SW (origin also sends
// private, no-store). Mirrors PRIVATE_PREFIXES in functions/_seo/routes.js
// plus partner profiles, which the Function serves as private too.
const PRIVATE_PATH_PREFIXES = [
  '/admin', '/patient-dashboard', '/dashboard', '/account',
  '/health-profile', '/orders', '/cart', '/tracker', '/pharmacy-portal',
  '/pharmacy-dashboard', '/warehouse-portal', '/courier', '/login',
  '/passport', '/smart-passport', '/partner',
];
function isPrivatePath(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PRIVATE_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
}
/**
 * A redirected response must never answer a navigation request (the browser
 * rejects it with ERR_FAILED and paints a blank page). Cloudflare 308s the
 * .html shell URLs to their extensionless forms, so any legacy cache entry
 * stored from those URLs is rebuilt as a plain 200 here.
 */
async function unredirect(res) {
  if (!res || !res.redirected) return res;
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(await res.clone().text(), { status: 200, headers });
}

function isCacheablePublicHtml(res) {
  if (!res || res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
  const cc = (res.headers.get('cache-control') || '').toLowerCase();
  return !cc.includes('no-store') && !cc.includes('private');
}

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
      new Request('./', { cache: 'no-store' }),
      NAV_TIMEOUT_MS
    );
    if (!isCacheablePublicHtml(res)) return;
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match('./');
    const freshText = await res.clone().text();
    const cachedText = cached ? await cached.text() : '';
    if (freshText !== cachedText) {
      await cache.put('./', res.clone());
    }
  } catch {
    /* offline or blocked: keep the cached shell */
  }
}

/**
 * A 404 for a hashed /assets/* chunk proves some cached HTML predates the
 * current deployment. Drop every cached HTML document (keeping the offline page)
 * so the next navigation must fetch the current shell instead of repeating
 * the dead reference. The 404 itself still reaches the page, where boot.js
 * performs the one-shot recovery reload.
 */
async function invalidateCachedHtml() {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const keys = await cache.keys();
    await Promise.all(keys
      .filter((k) => !k.url.endsWith('/offline') && !k.url.endsWith('precache-meta.json'))
      .map((k) => cache.delete(k)));
  } catch { /* best effort */ }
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

// ── Medicine dataset (/data/*.json) daily snapshot ─────────────────────────
// Each cached dataset carries the moment it was stored. A fresh entry
// (under DATA_TTL_MS) is served with no network at all; a stale entry is
// served immediately and refreshed once in the background, so the catalogue
// updates at most once a day per file per device instead of either never
// (the old first-request-only check) or on every visit. Concurrent requests
// for the same dataset — several tabs, or several components on one page —
// share the one in-flight fetch.
const DATA_CACHED_AT_HEADER = 'x-dawaya-cached-at';
const dataFetchInFlight = new Map();

function dataFetchKey(req, url) {
  // Cache matching below ignores the query string, so coalescing does too;
  // the request cache mode stays in the key so an explicit reload/no-store
  // never joins an ordinary load.
  return `${url.origin}${url.pathname}\n${req.cache || 'default'}`;
}

function fetchDataOnce(req, url) {
  const key = dataFetchKey(req, url);
  const existing = dataFetchInFlight.get(key);
  if (existing) return existing.then((res) => res.clone());
  const shared = (async () => fetch(req))();
  dataFetchInFlight.set(key, shared);
  const forget = () => {
    if (dataFetchInFlight.get(key) === shared) dataFetchInFlight.delete(key);
  };
  shared.then(forget, forget);
  return shared.then((res) => res.clone());
}

function stampedDataResponse(res) {
  const headers = new Headers(res.headers);
  headers.set(DATA_CACHED_AT_HEADER, String(Date.now()));
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(res.clone().body, { status: res.status, headers });
}

function dataEntrySavedAt(cached) {
  const stamped = Number(cached.headers.get(DATA_CACHED_AT_HEADER) || 0);
  if (stamped > 0) return stamped;
  // Entries stored before stamping existed: fall back to the origin Date
  // header when present; with neither, the entry counts as stale and the
  // background refresh below stamps it.
  const date = Date.parse(cached.headers.get('date') || '');
  return Number.isFinite(date) && date > 0 ? date : null;
}

function isFreshDataEntry(cached) {
  const savedAt = dataEntrySavedAt(cached);
  if (!savedAt) return false;
  const age = Date.now() - savedAt;
  return age >= 0 && age < DATA_TTL_MS;
}

async function refreshDataEntry(cache, req, url) {
  try {
    const res = await fetchDataOnce(req, url);
    if (res && res.status === 200 && res.type === 'basic') {
      await cache.put(req, stampedDataResponse(res));
    }
  } catch { /* offline: the stale snapshot keeps serving */ }
}

const PRECACHE_META_URL = './precache-meta.json';
const PRECACHE_CONCURRENCY = 4;

async function readPrecacheMeta() {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const hit = await cache.match(PRECACHE_META_URL);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function writePrecacheMeta(meta) {
  try {
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(
      PRECACHE_META_URL,
      new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } })
    );
  } catch { /* meta is an optimization, never a correctness requirement */ }
}

/** Bounded-concurrency runner: precaching must not saturate a slow link. */
async function runPool(items, worker, concurrency = PRECACHE_CONCURRENCY) {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      try { await worker(item); } catch { /* one asset must not block the rest */ }
    }
  });
  await Promise.all(runners);
}

/**
 * Precaches only the shell + core boot assets, gated by the manifest
 * version. Route/feature chunks are runtime-cached below on first request:
 * - same version already precached and every asset still
 *   in cache -> no downloads at all;
 * - hashed /assets/* files are immutable: a cache hit is never re-fetched
 *   (no cache:'reload'), a miss uses the HTTP cache (force-cache);
 * - downloads run through a small concurrency pool instead of hundreds of
 *   parallel requests competing with the page itself.
 */
async function precacheLatestShellAndAssets() {
  const shellCache = await caches.open(SHELL_CACHE);
  const staticCache = await caches.open(STATIC_CACHE);
  // Shell: '/' revalidates (it names the current build); the rest of
  // the shell is cache-hit only.
  await runPool(PRECACHE_SHELL_URLS, async (u) => {
    const isIndex = u === './';
    if (!isIndex && (await shellCache.match(u))) return;
    const shellRes = await fetch(new Request(u, { cache: isIndex ? 'reload' : 'force-cache' }));
    if (shellRes && shellRes.status === 200 && shellRes.type === 'basic' && !shellRes.redirected) {
      await shellCache.put(u, shellRes.clone());
    }
  });
  try {
    const res = await fetch(new Request('./precache-manifest.json', { cache: 'no-store' }));
    if (!res.ok) return;
    const manifest = await res.json();
    // Core shell only, even for the installed app. Deferred chunks are
    // runtime-cached on first use (cache-first below), so neither a first
    // visit nor an install downloads Firebase/QR/seed/route code upfront.
    const assets = [...(manifest.coreAssets || [])];
    const scope = 'core';
    const meta = await readPrecacheMeta();
    if (
      meta &&
      String(meta.version) === String(manifest.version) &&
      meta.scope === scope
    ) {
      // Version gate: verify presence (cache.match is local, no network)
      // and skip every download when the precache is already complete.
      const hits = await Promise.all(assets.map((u) => staticCache.match(u, { ignoreSearch: true })));
      if (hits.every(Boolean)) return;
    }
    await runPool(assets, async (u) => {
      if (await staticCache.match(u, { ignoreSearch: true })) return; // hashed: hit = done
      const isBoot = u.endsWith('boot.js');
      const assetRes = await fetch(new Request(u, { cache: isBoot ? 'no-cache' : 'force-cache' }));
      if (assetRes && assetRes.status === 200 && assetRes.type === 'basic') {
        await staticCache.put(u, assetRes.clone());
      }
    });
    await writePrecacheMeta({ version: manifest.version, scope, at: Date.now() });
  } catch { /* shell precache above is the minimum offline guarantee */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheLatestShellAndAssets().then(() => self.skipWaiting()));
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
                (k.startsWith(CACHE_PREFIX) || k.startsWith('aa-') || k.startsWith('dawaya-')) &&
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
  // Back-compat: older app shells may still ask for PRECACHE_ALL_ASSETS;
  // it now means the same shell/core precache, never every chunk.
  if (event.data && (event.data.type === 'PRECACHE_SHELL_ASSETS' || event.data.type === 'PRECACHE_ALL_ASSETS')) {
    event.waitUntil(precacheLatestShellAndAssets());
  }
  if (event.data && event.data.type === 'CACHE_RUNTIME_ASSETS' && Array.isArray(event.data.urls)) {
    // First-visit route chunks may have been fetched before this worker
    // controlled the page. Cache exactly those already-requested hashed
    // assets (from HTTP cache) so an opened page still works offline,
    // without precaching chunks for routes nobody opened.
    const urls = event.data.urls.filter((u) => {
      try {
        const url = new URL(u, self.location.origin);
        return url.origin === self.location.origin && url.pathname.includes('/assets/') && /\.(js|css)$/i.test(url.pathname);
      } catch { return false; }
    });
    event.waitUntil((async () => {
      const cache = await caches.open(STATIC_CACHE);
      await runPool(urls, async (u) => {
        if (await cache.match(u, { ignoreSearch: true })) return;
        const res = await fetch(new Request(u, { cache: 'force-cache' }));
        if (res && res.status === 200 && res.type === 'basic') await cache.put(u, res.clone());
      });
    })());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never cache dynamic API endpoints
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  // 1. Self-hosted fonts: cache-first (long HTTP cache too).
  if (url.origin === self.location.origin && url.pathname.startsWith('/fonts/')) {
    event.respondWith(
      caches.open(MEDIA_FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  // Medicine images are online-only: no persistent app cache on patient devices.
  if (/\.(png|jpe?g|webp|gif|avif)$/i.test(url.pathname) && !url.pathname.includes('/brand/') && !url.pathname.includes('favicon') && !url.pathname.includes('apple-touch')) return;

  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.endsWith('app-version.json') ||
    url.pathname.endsWith('precache-manifest.json') ||
    url.pathname.endsWith('/sw.js')
  ) {
    return;
  }

  // 3. Navigation: never cover an SSR page with the cached splash shell.
  // - Exact-URL cached public HTML (a previously fetched SSR page) may be
  //   served instantly and revalidated in the background.
  // - On a cache miss, try the network first (short timeout) so the SSR
  //   medicine/route page is what paints; cache successful public HTML by
  //   exact URL for the next visit. Private/no-store HTML is never stored.
  // - The cached shell is only the offline/slow fallback, and only the
  //   home route may paint straight from it.
  if (req.mode === 'navigate') {
    const isAppRoute = !/\.(html|xml|txt|json|webmanifest)$/i.test(url.pathname) ||
      url.pathname.endsWith('/index.html');
    const isHome = url.pathname === '/' || url.pathname.endsWith('/index.html');
    const privateRoute = isPrivatePath(url.pathname);
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cachedShell = await cache.match('./');
        const exactCached = !privateRoute && isAppRoute && !isHome
          ? await cache.match(req.url, { ignoreSearch: true })
          : null;
        if (exactCached || (isHome && cachedShell)) {
          event.waitUntil(
            (async () => {
              try {
                const fresh = await fetchWithTimeout(
                  new Request(req.url, { cache: 'no-store', credentials: 'same-origin' }),
                  NAV_TIMEOUT_MS
                );
                if (fresh && fresh.status === 404 && exactCached) {
                  // Route/medicine deleted since it was cached: evict the stale
                  // exact-URL entry so the next visit gets the real 404.
                  await cache.delete(req.url);
                } else if (isCacheablePublicHtml(fresh) && !privateRoute) {
                  if (isHome) {
                    const freshText = await fresh.clone().text();
                    const cachedText = cachedShell ? await cachedShell.clone().text() : '';
                    if (freshText !== cachedText) {
                      await cache.put('./', fresh.clone());
                      await precacheLatestShellAndAssets();
                    }
                  } else {
                    await cache.put(req.url, fresh.clone());
                    await trimCache(SHELL_CACHE, 60);
                  }
                }
              } catch { /* offline/slow: cached page already served */ }
            })()
          );
          return unredirect(exactCached || cachedShell);
        }
        try {
          const fresh = await fetchWithTimeout(
            new Request(req.url, { cache: 'no-store', credentials: 'same-origin' }),
            NAV_TIMEOUT_MS
          );
          if (fresh && fresh.status === 200 && fresh.type === 'basic') {
            if (isAppRoute && isHome && isCacheablePublicHtml(fresh)) {
              const cached = await cache.match('./');
              const changed = !cached || (await cached.text()) !== (await fresh.clone().text());
              await cache.put('./', fresh.clone());
              if (changed) event.waitUntil(precacheLatestShellAndAssets());
            } else if (isAppRoute && !privateRoute && isCacheablePublicHtml(fresh)) {
              // SSR deep link: store by exact URL (never as the shell) so a
              // repeat visit paints the real page, not the splash.
              await cache.put(req.url, fresh.clone());
              await trimCache(SHELL_CACHE, 60);
              event.waitUntil(precacheLatestShellAndAssets());
            }
            // A redirected response cannot be returned for a navigation request.
            return fresh.redirected ? new Response(await fresh.clone().text(), { status: 200, headers: fresh.headers }) : fresh;
          }
          if (fresh) return fresh;
        } catch { /* offline/slow: fall through to latest cached shell */ }
        return unredirect(exactCached || cachedShell || (await caches.match(OFFLINE_URL))) || Response.error();
      })()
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
          if (fresh && fresh.status === 200 && fresh.type === 'basic' && !fresh.redirected) {
            await cache.put('./', fresh.clone());
            return fresh;
          }
        } catch {
          /* timeout or offline: serve the cached shell, refresh it in the background */
          void revalidateShell();
        }
        return (
          (await cache.match('./')) ||
          (await caches.match(OFFLINE_URL)) ||
          Response.error()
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
          } else if (res && res.status === 404 && url.pathname.includes('/assets/')) {
            event.waitUntil(invalidateCachedHtml());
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

  // 5. Medicine datasets: cache-first daily snapshot. Offline DB is
  // compressed in IndexedDB; this cache is the online copy, refreshed in
  // the background at most once a day per dataset (see helpers above).
  if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        const cached = await cache.match(req, { ignoreSearch: true });
        if (cached) {
          if (!isFreshDataEntry(cached)) {
            event.waitUntil(refreshDataEntry(cache, req, url));
          }
          return cached;
        }
        try {
          const fresh = await fetchDataOnce(req, url);
          if (fresh && fresh.status === 200 && fresh.type === 'basic') {
            event.waitUntil(cache.put(req, stampedDataResponse(fresh)).catch(() => {}));
          }
          return fresh;
        } catch (err) {
          const offline = await caches.match(req, { ignoreSearch: true });
          if (offline) return offline;
          throw err;
        }
      })
    );
    return;
  }

  // 6. Local Images, Icons, Audio & Manifest: Stale-While-Revalidate
  if (/\.(png|svg|ico|jpg|jpeg|webp|wav|mp3|webmanifest|json)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(MEDIA_FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
        return res;
      })
    );
  }
});

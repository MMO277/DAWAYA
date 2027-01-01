/* DAWAYA | دوايا — High-Performance Caching & Offline Service Worker (v95). */

const CACHE_PREFIX = 'dawaya-speed-cache-';
const STATIC_CACHE = CACHE_PREFIX + 'static-v95';
const SHELL_CACHE = CACHE_PREFIX + 'shell-v95';
// No DATA_CACHE since v77 (kept in v95): /data/*.json was stored uncompressed here
// (~100MB) on top of the compressed IndexedDB offline copy and the HTTP
// cache, pushing the app past 200MB. The single medicine copy is the
// IndexedDB one; online data is fetched (coalesced, edge-cached) and
// never persisted by this worker. Activate deletes the old data cache.
const MEDIA_FONT_CACHE = CACHE_PREFIX + 'media-fonts-v72';
const ACTIVE_CACHES = [STATIC_CACHE, SHELL_CACHE, MEDIA_FONT_CACHE];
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

// Navigation/shell fetches carry an explicit no-cache request header: the
// fetch cache mode alone only bypasses the browser HTTP cache, while the
// header also makes the Cloudflare Function edge cache (and CDN) revalidate
// synchronously, so a just-deployed shell is never masked by an edge copy.
const FRESH_HTML_HEADERS = { 'cache-control': 'no-cache' };

function isCacheablePublicHtml(res) {
  if (!res || res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
  const cc = (res.headers.get('cache-control') || '').toLowerCase();
  return !cc.includes('no-store') && !cc.includes('private');
}

const PROTECTED_CACHE_URLS = ['/', '/offline', '/precache-meta.json', '/__dawaya-reloaded-for-v95'];
async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    const removable = keys.filter(
      (k) => !PROTECTED_CACHE_URLS.some((u) => k.url.endsWith(u))
    );
    if (keys.length > maxEntries) {
      const excess = Math.min(keys.length - maxEntries, removable.length);
      await Promise.all(removable.slice(0, excess).map((k) => cache.delete(k)));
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
      new Request('./', { cache: 'no-store', headers: FRESH_HTML_HEADERS }),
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
 * A 404 for a hashed /assets/* chunk proves some cached SSR HTML predates
 * the current deployment. Drop the exact-URL SSR entries only — never the
 * './' shell itself: deleting it left offline opens with nothing but the
 * offline wall. The shell revalidates on the next online navigation.
 */
async function invalidateCachedHtml() {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const keys = await cache.keys();
    await Promise.all(keys
      .filter((k) => !PROTECTED_CACHE_URLS.some((u) => k.url.endsWith(u)))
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

// ── Medicine dataset (/data/*.json): coalesced fetch, never persisted ────
// Concurrent requests for the same dataset — several tabs, or several
// components on one page — share the one in-flight fetch. Nothing is
// stored here: the compressed IndexedDB copy is the single offline
// medicine database (see offlineDatabase.ts), and online responses are
// edge-cached + revalidated instead of duplicated on the device.
const dataFetchInFlight = new Map();

function dataFetchKey(req, url) {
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
    const shellRes = await fetch(new Request(u, isIndex ? { cache: 'reload', headers: FRESH_HTML_HEADERS } : { cache: 'force-cache' }));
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

async function shellIsVerified() {
  try {
    const cache = await caches.open(SHELL_CACHE);
    return Boolean((await cache.match('./')) && (await cache.match(OFFLINE_URL)));
  } catch {
    return false;
  }
}


// ── Standard Web Push (iPhone/iPad home-screen app + browsers) ─────────
// The server encrypts a small JSON payload ({ title, body, path, tag });
// copy is generic by design — no chat content, no medicine names. This
// handler lives in the main worker because the push subscription belongs
// to this registration; the FCM-scoped worker stays for the web fallback.
function safeNotificationPath(path) {
  return typeof path === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(path) ? path : '/orders';
}

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'دوايا';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : '',
    tag: typeof payload.tag === 'string' && payload.tag ? payload.tag : 'dawaya-push',
    dir: 'rtl',
    lang: 'ar',
    icon: '/favicon-192.png',
    badge: '/favicon-48.png',
    data: { path: safeNotificationPath(payload.path) },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = safeNotificationPath(
    event.notification.data && event.notification.data.path,
  );
  const url = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) client.navigate(url).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});

// The push service rotated/expired the subscription: resubscribe with the
// same options and tell open pages to re-register it with the server
// (the worker itself holds no account token). Next sign-in also
// re-registers quietly, so a missed message here is not fatal.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const options = event.oldSubscription && event.oldSubscription.options;
      if (options && !event.newSubscription)
        await self.registration.pushManager.subscribe(options);
    } catch { /* permission revoked: the settings entry will offer re-enable */ }
    try {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      list.forEach((client) => client.postMessage({
        type: 'dawaya-web-push-subscription-changed',
      }));
    } catch { /* no open page: next sign-in re-registers */ }
  })());
});

self.addEventListener('install', (event) => {
  // Verify before taking over: if the new shell did not precache (closed
  // quickly, redirect, network drop), install fails and the previous
  // worker + its caches keep serving instead of being deleted on activate.
  event.waitUntil(
    precacheLatestShellAndAssets().then(async () => {
      if (!(await shellIsVerified())) throw new Error('shell precache incomplete');
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const verified = await shellIsVerified();
      const keys = await caches.keys();
      // Keep the newest previous static (hashed-chunk) cache for one
      // generation: a tab still running the old shell can lazy-load its
      // chunks from there after a deploy deleted them from the origin,
      // instead of dying on a chunk 404. It is dropped on the next bump.
      const previousStatic = keys
        .filter((k) => k.startsWith(CACHE_PREFIX + 'static-v') && k !== STATIC_CACHE)
        .sort((a, b) => Number(b.split('-v').pop()) - Number(a.split('-v').pop()))[0];
      await Promise.all(
        keys
          .filter((k) => {
            if (ACTIVE_CACHES.includes(k)) return false;
            if (verified && k === previousStatic) return false;
            // The ~100MB uncompressed data cache always goes (IndexedDB
            // holds the single compressed copy).
            if (k.includes('-data-')) return true;
            if (!verified) return false; // keep old shell/static as fallback
            return k.startsWith(CACHE_PREFIX) || k.startsWith('aa-') || k.startsWith('dawaya-');
          })
          .map((k) => caches.delete(k))
      );
      await trimCache(MEDIA_FONT_CACHE, 40);
      await self.clients.claim();
      // One guarded reload so an already-open app/page (resumed from
      // recents, never re-navigated) moves onto this build instead of
      // running the previous shell indefinitely. The guard lives in the
      // shell cache, so it fires once per worker version, never in a loop;
      // offline clients are left on their last-opened copy.
      try {
        const shellCache = await caches.open(SHELL_CACHE);
        const guardUrl = './__dawaya-reloaded-for-v95';
        if (verified && !(await shellCache.match(guardUrl))) {
          await shellCache.put(guardUrl, new Response('1'));
          const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          await Promise.all(clients.map((client) => {
            try {
              const clientUrl = new URL(client.url);
              if (clientUrl.origin !== self.location.origin) return null;
              if (clientUrl.pathname === '/offline') return null;
              return client.navigate(client.url).catch(() => null);
            } catch { return null; }
          }));
        }
      } catch { /* reload is best-effort; next navigation is network-first */ }
    })()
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
        if (res && res.status === 200 && res.type === 'basic') { await cache.put(req, res.clone()); await trimCache(MEDIA_FONT_CACHE, 40); }
        return res;
      })
    );
    return;
  }

  // Medicine images are online-only: fetched no-store so neither this
  // worker nor the HTTP cache persists them on patient devices.
  if (/\.(png|jpe?g|webp|gif|avif)$/i.test(url.pathname) && !url.pathname.includes('/brand/') && !url.pathname.includes('favicon') && !url.pathname.includes('apple-touch') && !url.pathname.includes('pwa-')) {
    event.respondWith(fetch(new Request(req, { cache: 'no-store' })));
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

  // Build-check probe from webBuildUpdater: network-only, never answered
  // from the cached shell (that made the updater think an old build was
  // current on slow networks). Failure is a 504, not the stale shell.
  if (url.searchParams.has('dawaya-build-check')) {
    event.respondWith(
      fetch(new Request(url.pathname, { cache: 'no-store', credentials: 'same-origin', headers: FRESH_HTML_HEADERS }))
        .catch(() => new Response('', { status: 504 }))
    );
    return;
  }

  // 3. Navigation: network-first while online, so a new deploy reaches the
  // user/app on the very next open instead of painting the previous shell
  // and only updating in the background (2026-12-27 stale-shell incident).
  // - The fetch bypasses browser + edge caches (no-store + no-cache header).
  // - Short timeout: on a slow network, or offline, or a 5xx, the last
  //   opened saved shell / exact-URL SSR page answers instead — offline
  //   behaviour is unchanged (last saved version, search from IndexedDB).
  // - Successful public HTML is stored (home as './', SSR by exact URL);
  //   private/no-store HTML is never stored.
  if (req.mode === 'navigate') {
    const isAppRoute = !/\.(html|xml|txt|json|webmanifest)$/i.test(url.pathname) ||
      url.pathname.endsWith('/index.html');
    const isHome = url.pathname === '/' || url.pathname.endsWith('/index.html');
    const privateRoute = isPrivatePath(url.pathname);
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        // Any cache, not just the current shell cache: after an update the
        // last-opened shell may still live in the previous version's cache.
        const cachedShell = (await cache.match('./')) || (await caches.match('./'));
        const exactCached = !privateRoute && isAppRoute && !isHome
          ? (await cache.match(req.url, { ignoreSearch: true })) ||
            (await caches.match(req.url, { ignoreSearch: true }))
          : null;
        const fallback = exactCached || cachedShell;
        try {
          const fresh = await fetchWithTimeout(
            new Request(req.url, { cache: 'no-store', credentials: 'same-origin', headers: FRESH_HTML_HEADERS }),
            NAV_TIMEOUT_MS
          );
          if (fresh && fresh.status === 200 && fresh.type === 'basic') {
            if (isAppRoute && isHome && isCacheablePublicHtml(fresh)) {
              const cached = await cache.match('./');
              const changed = !cached || (await cached.text()) !== (await fresh.clone().text());
              await cache.put('./', fresh.clone());
              if (changed) event.waitUntil(precacheLatestShellAndAssets());
            } else if (isAppRoute && !privateRoute && isCacheablePublicHtml(fresh)) {
              // SSR deep link: store by exact URL (never as the shell) so an
              // offline repeat visit paints the real page, not the splash.
              await cache.put(req.url, fresh.clone());
              await trimCache(SHELL_CACHE, 30);
              event.waitUntil(precacheLatestShellAndAssets());
            }
            // A redirected response cannot be returned for a navigation request.
            return fresh.redirected ? new Response(await fresh.clone().text(), { status: 200, headers: fresh.headers }) : fresh;
          }
          if (fresh && fresh.status === 404 && exactCached) {
            // Route/medicine deleted since it was cached: evict the stale
            // exact-URL entry and show the real 404, never the deleted page.
            await cache.delete(req.url);
            return fresh;
          }
          if (fresh && fresh.status < 500) return fresh;
          // 5xx: fall through to the last-opened saved copy if there is one.
          if (!fallback && fresh) return fresh;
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
            new Request(req.url, { cache: 'no-store', headers: FRESH_HTML_HEADERS }),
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
          (await caches.match('./')) ||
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
            await cache.put(req, res.clone());
            await trimCache(STATIC_CACHE, 120);
          } else if (res && res.status === 404 && url.pathname.includes('/assets/')) {
            // Chunk deleted by a newer deploy: an already-open old shell
            // may still have it in the previous static cache — serve that
            // copy so the open page keeps working; only when no copy exists
            // anywhere is the HTML that named it proven stale.
            const previousHit = await caches.match(req, { ignoreSearch: true });
            if (previousHit) return previousHit;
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

  // 5. Medicine datasets: coalesced network fetch, never persisted by
  // this worker (single compressed copy lives in IndexedDB; offline the
  // app reads it via matchOfflineDatabase). A legacy entry from the old
  // data cache may still answer offline until activate deletes that cache.
  if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) {
    event.respondWith(
      (async () => {
        try {
          return await fetchDataOnce(req, url);
        } catch (err) {
          const legacy = await caches.match(req, { ignoreSearch: true });
          if (legacy) return legacy;
          throw err;
        }
      })()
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
        if (res && res.status === 200 && res.type === 'basic') { await cache.put(req, res.clone()); await trimCache(MEDIA_FONT_CACHE, 40); }
        return res;
      })
    );
  }
});

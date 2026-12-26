/**
 * The app shell for client-side routes, with a real page inside it.
 *
 * This project has Pages Functions, and Cloudflare does not apply `_redirects`
 * rewrites to requests the Functions router serves. So the shell for deep links
 * (/medicine/eg-1, /medicines, ...) is served here instead: anything that is not
 * an existing static file and not an API call gets index.html with a 200.
 *
 * Static files keep being served straight from the asset server (Pages excludes
 * them from Functions automatically), so this only runs for routes the app owns.
 *
 * What the server writes into the HTML it returns, because a crawler only
 * honours what it can read in the response:
 *  - staff and account shells get noindex (a tag React adds later never counts)
 *  - a route with its own copy gets its own title, description, canonical,
 *    hreflang, Open Graph, Twitter card and JSON-LD, plus the content itself
 *  - /medicine/<id> gets the medicine's real page: price, active ingredient,
 *    alternatives and warnings, so 26,572 sitemap URLs stop being 26,572 copies
 *    of the home page
 *  - duplicate routes (/partners, /pharmacy-dashboard) 301 to the one
 *    canonical route instead of rendering a second copy
 *  - a path the app does not serve is a real 404 (status and page), not
 *    the home shell with a 200
 */
import {
  CANONICAL_OVERRIDES,
  NOINDEX_ROUTES,
  PRIVATE_PREFIXES,
  ROUTE_LABELS_AR,
  ROUTE_REDIRECTS,
  ROUTE_SEO,
  isKnownAppRoute,
} from './_seo/routes.js';
import { breadcrumb, escapeHtml, renderPage, siteGraph } from './_seo/shell.js';
import {
  findMedicine,
  isMedicineId,
  medicineArticle,
  medicineDescription,
  medicineGraph,
  medicineTitle,
} from './_seo/medicine.js';
import { routeArticle } from './_seo/routeArticle.js';
import { ARTICLE_IDS, ARTICLE_META } from './_seo/articleIds.js';
import {
  brandArticle,
  brandDescription,
  brandGraph,
  brandRedirectFor,
  brandTitle,
  TELFAST_CANONICAL_ID,
} from './_seo/brandPages/telfast.js';

const NOINDEX_META = '<meta name="robots" content="noindex, nofollow" />';
const BASE_ROBOTS_META = /<meta\s+name="robots"[^>]*>/i;
const BASE_CANONICAL = /<link\s+rel="canonical"[^>]*>/i;

/** Routes whose page is a normal web page rather than a medical one. */
const NON_MEDICAL = new Set([
  '/methodology',
  '/articles',
  '/shop',
  '/pharmacies',
  '/travel-kit',
  '/home-cabinet',
  '/safe-disposal',
]);

// HTML names hashed JS/CSS chunks, so a stale copy can point at deleted
// assets after a deploy. Browsers therefore keep max-age=0 + must-revalidate
// on every navigation; only the shared (edge) cache gets a freshness window.
// Home/generic public routes stay short (5m fresh, 1h stale-while-revalidate)
// so a deploy or copy fix reaches the edge quickly. Medicine and
// medicines-index pages are public, deterministic and identical for every
// visitor (no auth, no personalisation), but they use the same short fresh
// window: a 1h fresh + 1d stale window let some Cloudflare data centres keep
// serving the pre-deploy Drug JSON-LD after the MedicalEntity publish
// (2026-12-24), so Google's live test still saw #drug. Crawlers and repeat
// browsing are still absorbed by the edge, and the first stale hit
// revalidates in the background. stale-if-error is capped at 1d so a
// medicine correction is never masked for longer than that even if the
// origin is failing.
// Private routes, partner profiles, 404s and shard-unavailable fallbacks
// keep their explicit private/no-store overrides below and are never stored.
const PUBLIC_HTML_CACHE_CONTROL =
  'public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400';
const MEDICINE_HTML_CACHE_CONTROL =
  'public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400';

const HTML_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': PUBLIC_HTML_CACHE_CONTROL,
};

/**
 * Brand pages: one URL for a whole brand family instead of one thin page per
 * pack size. Prices and alternatives are read from the generated family file at
 * request time, so a price change reaches the page without a code change. If
 * either file cannot be read the route falls back to the ordinary medicine page
 * rather than failing.
 */
const BRAND_PAGES = {
  [TELFAST_CANONICAL_ID]: {
    editorial: '/data/brand-pages/telfast.json',
    family: '/data/ssr/family-fexofenadine.json',
  },
};

async function readJsonAsset(env, origin, assetPath) {
  try {
    const response = await env.ASSETS.fetch(new URL(assetPath, origin));
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function loadBrandPage(env, origin, id) {
  const config = BRAND_PAGES[id];
  if (!config) return null;
  const [editorial, family] = await Promise.all([
    readJsonAsset(env, origin, config.editorial),
    readJsonAsset(env, origin, config.family),
  ]);
  if (!editorial || !family || !family.own || !family.own.length) return null;
  return { editorial, family };
}

function cleanPath(pathname) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

function isPrivateRoute(pathname) {
  const path = cleanPath(pathname);
  return PRIVATE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * A URL that does not resolve: HTTP 404 with the app shell inside it, so a
 * crawler drops the URL instead of indexing a duplicate of the home page
 * and a visitor sees the app's own not-found page.
 */
async function notFoundPage(request, env, origin, path, heading, message, headers) {
  const canonical = `${origin}${path}`;
  const shell = await (await env.ASSETS.fetch(new URL('/index.html', origin))).text();
  const html = renderPage(shell, {
    title: `${heading} | دوايا`,
    description: message,
    canonical,
    origin,
    robots: 'noindex, follow',
    graph: siteGraph(origin),
    ssr: 'notfound',
    ssrPath: path,
    body: `<div class="dw-ssr" lang="ar" dir="rtl"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(
      message,
    )}</p><p><a href="/medicines">دليل الأدوية والأسعار</a> · <a href="/pharmacies">دليل الصيدليات</a> · <a href="/">الصفحة الرئيسية</a></p></div>`,
  });
  return new Response(request.method === 'HEAD' ? null : html, {
    status: 404,
    headers: { ...headers, 'cache-control': 'no-store' },
  });
}

function notFoundMedicine(request, env, origin, path, message, headers) {
  return notFoundPage(request, env, origin, path, 'لم نجد هذا الدواء', message, headers);
}

async function handleRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = cleanPath(url.pathname);
  const origin = url.origin;

  if (url.pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ ok: false, error: 'NOT_FOUND' }), {
      status: 404,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  // A path that looks like a file (.xml, .txt, .json, .png ...) is not an app
  // route: serve the asset, or a real 404 if it is missing. App routes must
  // NOT be answered from ASSETS first: with the SPA fallback in _redirects,
  // ASSETS answers every app route with the home shell and a 200, which would
  // shadow the SSR medicine/route pages below. The fallback exists so deep
  // links still load the app when Functions quota is exhausted (fail open).
  const lastSegment = path.slice(path.lastIndexOf('/') + 1);
  if (lastSegment.includes('.')) {
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return asset;
    return new Response('Not Found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  // Duplicate routes redirect to the canonical one, query string intact.
  const redirectTarget = ROUTE_REDIRECTS[path];
  if (redirectTarget) {
    return new Response(null, {
      status: 301,
      headers: {
        location: `${origin}${redirectTarget}${url.search}`,
        'cache-control': 'public, max-age=3600',
      },
    });
  }

  const privateRoute = isPrivateRoute(url.pathname);
  const canonicalOverride = CANONICAL_OVERRIDES[path];
  const headers = { ...HTML_HEADERS };
  if (privateRoute) {
    headers['x-robots-tag'] = 'noindex, nofollow';
    headers['cache-control'] = 'private, no-store';
  }
  const medicineHeaders = privateRoute
    ? headers
    : { ...headers, 'cache-control': MEDICINE_HTML_CACHE_CONTROL };
  const isHead = request.method === 'HEAD';

  const loadShell = () => env.ASSETS.fetch(new URL('/index.html', url.origin));

  // ---- /medicines-index: the static crawl path into 26,595 canonical medicine pages ----
  // These are real HTML files in public/, but Pages answers /medicines-index.html
  // with a 308 to the extensionless URL, and the extensionless URL is not an
  // asset, so without this block the request falls through to the app shell.
  const indexMatch = /^\/medicines-index(?:-(\d+))?$/.exec(path);
  if (indexMatch && !privateRoute) {
    const pageNumber = indexMatch[1];
    const inRange = !pageNumber || (Number(pageNumber) >= 1 && Number(pageNumber) <= 27);
    if (inRange) {
      const assetPath = pageNumber ? `/medicines-index-${Number(pageNumber)}.html` : '/medicines-index.html';
      const page = await env.ASSETS.fetch(new URL(assetPath, origin));
      const pageText = page.ok ? await page.text() : '';
      if (page.ok && pageText.includes('فهرس')) {
        return new Response(isHead ? null : pageText, { status: 200, headers: medicineHeaders });
      }
    }
  }

  // ---- /medicine/<id>: the page every medicine URL in the sitemap needs ----
  const medicineMatch = /^\/medicine\/([^/]+)$/.exec(path);
  if (medicineMatch && !privateRoute) {
    const id = decodeURIComponent(medicineMatch[1]);
    const canonical = `${origin}${path}`;
    if (!isMedicineId(id)) {
      return notFoundMedicine(
        request,
        env,
        origin,
        path,
        'هذا الرابط لا يطابق أي دواء في قاعدة بيانات دوايا.',
        headers,
      );
    }
    // A pack-size URL whose page was folded into the brand family answers 301,
    // so the two URLs consolidate into one instead of competing with each other.
    const redirectTarget = brandRedirectFor(id);
    if (redirectTarget) {
      return new Response(null, {
        status: 301,
        headers: {
          location: `${origin}/medicine/${encodeURIComponent(redirectTarget)}`,
          'cache-control': 'public, max-age=3600',
        },
      });
    }
    const record = await findMedicine(env, origin, id);
    if (record?.__shardUnavailable) {
      const shell = await (await loadShell()).text();
      return new Response(isHead ? null : shell, {
        status: 200,
        headers: { ...headers, 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' },
      });
    }
    if (!record) {
      return notFoundMedicine(
        request,
        env,
        origin,
        path,
        'لم نجد هذا الدواء في قاعدة بيانات دوايا. جرّب البحث بالاسم التجاري أو بالمادة الفعالة من دليل الأدوية.',
        headers,
      );
    }
    const brand = await loadBrandPage(env, origin, id);
    if (brand) {
      const shell = await (await loadShell()).text();
      const html = renderPage(shell, {
        title: brandTitle(brand.editorial),
        description: brandDescription(brand.editorial),
        canonical,
        origin,
        graph: [...siteGraph(origin), ...brandGraph(brand.editorial, brand.family, canonical)],
        ssr: 'brand',
        preloadFonts: ['/fonts/ibm-plex-sans-arabic-700-arabic.woff2'],
        asyncCss: true,
        ssrPath: path,
        body: isHead ? '' : brandArticle(brand.editorial, brand.family, id),
        inlineData: isHead ? null : record,
      });
      return new Response(isHead ? null : html, { status: 200, headers: medicineHeaders });
    }
    const shell = await (await loadShell()).text();
    const html = renderPage(shell, {
      title: medicineTitle(record),
      description: medicineDescription(record),
      canonical,
      origin,
      graph: [...siteGraph(origin), ...medicineGraph(record, canonical)],
      ssr: 'medicine',
      preloadFonts: ['/fonts/ibm-plex-sans-arabic-700-arabic.woff2'],
      asyncCss: true,
      ssrPath: path,
      body: isHead ? '' : medicineArticle(record, canonical),
      inlineData: isHead ? null : record,
    });
    return new Response(isHead ? null : html, { status: 200, headers: medicineHeaders });
  }


  // Dynamic public routes must prove the record exists; otherwise they are
  // real 404s, not generic 200 shells (soft-404).
  const articleMatch = /^\/articles\/([^/]+)$/.exec(path);
  if (articleMatch && !ARTICLE_IDS.has(decodeURIComponent(articleMatch[1]))) {
    return notFoundPage(request, env, origin, path, 'المقال غير موجود (404)', 'هذا المقال غير موجود على منصة دوايا. تصفح المقالات أو دليل الأدوية.', headers);
  }
  const partnerMatch = /^\/partner\/([^/]+)$/.exec(path);
  if (partnerMatch) {
    const partnerId = decodeURIComponent(partnerMatch[1]);
    let partnerExists = null;
    try {
      const res = await fetch(`https://firestore.googleapis.com/v1/projects/dawaya-343f8/databases/(default)/documents/partners/${encodeURIComponent(partnerId)}`, { headers: { accept: 'application/json' } });
      if (res.status === 404) partnerExists = false;
      else if (res.ok) partnerExists = true;
    } catch { partnerExists = null; }
    if (partnerExists === false) {
      return notFoundPage(request, env, origin, path, 'الشريك غير موجود (404)', 'صفحة الشريك هذه غير موجودة على منصة دوايا. تصفح دليل الصيدليات.', headers);
    }
    // Partner profiles are dynamic account data: serve the app, but never index.
    const shell = await loadShell();
    let html = await shell.text();
    html = html.replace(BASE_CANONICAL, '');
    html = BASE_ROBOTS_META.test(html) ? html.replace(BASE_ROBOTS_META, NOINDEX_META) : html.replace(/<head[^>]*>/i, (head) => `${head}\n    ${NOINDEX_META}`);
    return new Response(isHead ? null : html, { status: 200, headers: { ...headers, 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'private, no-store' } });
  }

  // ---- app routes with copy of their own (or a duplicate of one that has) ----
  const articleMeta = articleMatch ? ARTICLE_META[decodeURIComponent(articleMatch[1])] : null;
  const articleEntry = articleMeta ? { title: `${articleMeta.title} | دوايا`, description: articleMeta.summary, h1: articleMeta.title, lead: articleMeta.summary, bullets: [] } : null;
  const entry = ROUTE_SEO[path] || articleEntry || (canonicalOverride ? ROUTE_SEO[canonicalOverride] : null);
  if (entry && !privateRoute) {
    const canonicalPath = canonicalOverride || path;
    const canonical = `${origin}${canonicalPath}`;
    const webPageId = `${canonical}#webpage`;
    const webPage = {
      '@type': NON_MEDICAL.has(canonicalPath) ? 'WebPage' : 'MedicalWebPage',
      '@id': webPageId,
      url: canonical,
      name: entry.title,
      description: entry.description,
      inLanguage: 'ar-EG',
      isPartOf: { '@id': `${origin}/#website` },
      publisher: { '@id': `${origin}/#organization` },
      audience: {
        '@type': 'PeopleAudience',
        geographicArea: { '@type': 'Country', name: 'Egypt' },
      },
    };
    if (!NON_MEDICAL.has(canonicalPath)) webPage.specialty = 'PharmacySpecialty';

    const crumbs = breadcrumb([
      { name: 'الرئيسية', url: `${origin}/` },
      { name: entry.h1, url: canonical },
    ]);

    const shell = await (await loadShell()).text();
    const html = renderPage(shell, {
      title: entry.title,
      description: entry.description,
      canonical,
      origin,
      graph: [...siteGraph(origin), webPage, crumbs],
      ssr: 'route',
      ssrPath: path,
      body: isHead ? '' : routeArticle(path, entry),
    });
    return new Response(isHead ? null : html, { status: 200, headers });
  }

  // A path the app does not serve is a real 404, not the home shell.
  if (!isKnownAppRoute(path)) {
    return notFoundPage(
      request,
      env,
      origin,
      path,
      'الصفحة غير موجودة (404)',
      'هذه الصفحة غير موجودة على منصة دوايا. يمكن أن الرابط اتنقل أو اتكتب غلط — ابحث في دليل الأدوية أو ارجع للصفحة الرئيسية.',
      headers,
    );
  }

  const shell = await loadShell();
  const shellText = await shell.text();
  if (privateRoute) {
    let html = shellText.replace(BASE_CANONICAL, '');
    html = BASE_ROBOTS_META.test(html)
      ? html.replace(BASE_ROBOTS_META, NOINDEX_META)
      : html.replace(/<head[^>]*>/i, (head) => `${head}\n    ${NOINDEX_META}`);
    return new Response(isHead ? null : html, { status: 200, headers });
  }
  // Known app route without dedicated copy still gets its own canonical/title/H1,
  // never a duplicate of the home page. The remaining such routes are the
  // NOINDEX_ROUTES set (games/simulators, hidden survey/seasonal sections,
  // personal report builder): Arabic title from ROUTE_LABELS_AR instead of
  // the English slug, and noindex in both the meta and the header so a
  // crawler honours it from the first response.
  const noindexRoute = NOINDEX_ROUTES.includes(path);
  const label = ROUTE_LABELS_AR[path] || (path === '/' ? 'دوايا' : path.slice(1).replace(/[-/]/g, ' '));
  const html = renderPage(shellText, {
    title: `${label} | دوايا`,
    description: 'منصة دوايا لأسعار وبدائل الأدوية في مصر ومعلومات الاستخدام الآمن.',
    canonical: `${origin}${path}`,
    origin,
    ...(noindexRoute ? { robots: 'noindex, follow' } : {}),
    graph: siteGraph(origin),
    ssr: 'route',
    ssrPath: path,
    body: isHead ? '' : `<div class="dw-ssr" lang="ar" dir="rtl"><h1>${escapeHtml(label)}</h1><p>افتح هذه الصفحة داخل منصة دوايا. المعلومات للتوعية ولا تغني عن الطبيب أو الصيدلي.</p><p><a href="/medicines">دليل الأدوية</a> · <a href="/">الرئيسية</a></p></div>`,
  });
  return new Response(isHead ? null : html, {
    status: 200,
    headers: noindexRoute ? { ...headers, 'x-robots-tag': 'noindex, follow' } : headers,
  });
}

/**
 * Edge cache for the public browse pages only: home, the medicines list,
 * medicine pages and the medicines index.
 *
 * s-maxage alone does not make Cloudflare store a Pages Function response,
 * so the shared-cache window above is enforced here with the Cache API.
 * Safety bounds, all deliberate:
 *  - GET only. A cached HEAD (empty body) must never answer a GET.
 *  - No Authorization / Range / no-cache requests, no private or partner
 *    routes, and only 200 text/html responses whose own Cache-Control is
 *    public with an s-maxage and no Set-Cookie / noindex are ever stored.
 *    404s, private shells and shard-unavailable fallbacks are no-store in
 *    handleRequest, so they can never enter or be served from this cache.
 *  - Freshness is checked against an internal stored-at timestamp, not
 *    left to Cache API expiry semantics: fresh for s-maxage, then
 *    stale-while-revalidate (serve stale, refresh in the background), then
 *    a synchronous origin fetch with stale-if-error as the only fallback.
 *    A deploy or medicine correction therefore reaches the edge within
 *    s-maxage (5m), never a day later.
 *  - The cache key is versioned and carries the full URL minus tracking
 *    parameters, so preview and production hosts never share an entry, a
 *    query that could change the page still gets its own entry, and bumping
 *    EDGE_CACHE_VERSION orphans every pre-deploy Cache API entry in every
 *    data centre at once. The CDN copy in front of the Function is not
 *    keyed by this version, so a schema/copy deploy still needs a zone
 *    purge (by prefix/tag) or the short s-maxage above to expire.
 *  - Responses carry Cache-Tag so a future deploy can purge just the HTML
 *    (dawaya-html) or just medicine pages (dawaya-medicine) by tag.
 *  - Any Cache API failure fails open to the origin.
 * The x-dawaya-edge-cache / Age response headers make hit behaviour
 * measurable from outside (before/after capacity checks).
 */
const EDGE_CACHED_AT = 'x-dawaya-cached-at';
// Bump on any deploy that changes SSR HTML/schema for edge-cached routes:
// entries stored under the old version are never matched again.
const EDGE_CACHE_VERSION = '2026-12-24-medicalentity-v2';
const TRACKING_PARAMS = ['fbclid', 'gclid', 'msclkid'];

function isEdgeCacheablePath(path) {
  return (
    path === '/' ||
    path === '/medicines' ||
    /^\/medicine\/[^/]+$/.test(path) ||
    /^\/medicines-index(?:-\d+)?$/.test(path)
  );
}

function cacheDirectiveSeconds(cacheControl, name) {
  const match = new RegExp(`(?:^|,)\\s*${name}=(\\d+)`).exec(cacheControl || '');
  return match ? Number(match[1]) : 0;
}

function isStorableResponse(response) {
  if (response.status !== 200) return false;
  const cacheControl = response.headers.get('cache-control') || '';
  if (!/(?:^|,)\s*public(?:\s|,|$)/.test(cacheControl)) return false;
  if (/\b(?:private|no-store|no-cache)\b/.test(cacheControl)) return false;
  if (!cacheDirectiveSeconds(cacheControl, 's-maxage')) return false;
  if (response.headers.has('set-cookie')) return false;
  if ((response.headers.get('x-robots-tag') || '').includes('noindex')) return false;
  return (response.headers.get('content-type') || '').includes('text/html');
}

function canonicalFetchUrl(url) {
  const fetchUrl = new URL(url.href);
  fetchUrl.hash = '';
  for (const name of [...fetchUrl.searchParams.keys()]) {
    if (name.startsWith('utm_') || TRACKING_PARAMS.includes(name)) {
      fetchUrl.searchParams.delete(name);
    }
  }
  fetchUrl.searchParams.sort();
  return fetchUrl;
}

function edgeCacheKey(url) {
  const key = canonicalFetchUrl(url);
  key.pathname = `/__dawaya-edge-cache/${EDGE_CACHE_VERSION}${key.pathname}`;
  return key.href;
}

function withEdgeCacheHeader(response, value, ageSeconds, path) {
  const out = new Response(response.body, response);
  out.headers.delete(EDGE_CACHED_AT);
  out.headers.set('x-dawaya-edge-cache', value);
  const tags = ['dawaya-html'];
  if (/^\/medicine\/[^/]+$/.test(path || '') || /^\/medicines-index(?:-\d+)?$/.test(path || '')) {
    tags.push('dawaya-medicine');
  }
  out.headers.set('cache-tag', tags.join(','));
  if (ageSeconds != null) out.headers.set('age', String(Math.max(0, Math.floor(ageSeconds))));
  return out;
}

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const path = cleanPath(url.pathname);
  const requestCacheControl = request.headers.get('cache-control') || '';
  const bypass =
    request.method !== 'GET' ||
    request.headers.has('authorization') ||
    request.headers.has('range') ||
    /\b(?:no-cache|no-store)\b/.test(requestCacheControl) ||
    isPrivateRoute(url.pathname);

  if (!isEdgeCacheablePath(path) || typeof caches === 'undefined' || !caches.default) {
    return handleRequest(context);
  }
  if (bypass) {
    return withEdgeCacheHeader(await handleRequest(context), 'BYPASS', null, path);
  }

  const cache = caches.default;
  const key = edgeCacheKey(url);
  const waitUntil = (promise) => {
    const guarded = Promise.resolve(promise).catch(() => {});
    if (typeof context.waitUntil === 'function') context.waitUntil(guarded);
    return guarded;
  };
  const store = async (response) => {
    const stored = new Response(response.clone().body, response);
    stored.headers.delete('x-dawaya-edge-cache');
    stored.headers.delete('age');
    stored.headers.set(EDGE_CACHED_AT, String(Date.now()));
    await cache.put(key, stored);
  };
  const revalidate = async () => {
    const fresh = await handleRequest({ ...context, request: new Request(canonicalFetchUrl(url).href) });
    if (isStorableResponse(fresh)) await store(fresh);
    else await cache.delete(key);
  };

  let cached = null;
  try {
    cached = await cache.match(key);
  } catch {
    cached = null;
  }

  let cachedAgeSeconds = null;
  let staleIfErrorSeconds = 0;
  if (cached) {
    const storedAt = Number(cached.headers.get(EDGE_CACHED_AT));
    const cacheControl = cached.headers.get('cache-control') || '';
    const freshSeconds = cacheDirectiveSeconds(cacheControl, 's-maxage');
    const swrSeconds = cacheDirectiveSeconds(cacheControl, 'stale-while-revalidate');
    staleIfErrorSeconds = cacheDirectiveSeconds(cacheControl, 'stale-if-error');
    if (Number.isFinite(storedAt) && storedAt > 0 && freshSeconds > 0) {
      cachedAgeSeconds = (Date.now() - storedAt) / 1000;
      if (cachedAgeSeconds <= freshSeconds) {
        return withEdgeCacheHeader(cached, 'HIT', cachedAgeSeconds, path);
      }
      if (cachedAgeSeconds <= freshSeconds + swrSeconds) {
        waitUntil(revalidate());
        return withEdgeCacheHeader(cached, 'STALE', cachedAgeSeconds, path);
      }
    } else {
      // Unknown age or freshness: never serve it, replace it below.
      cached = null;
    }
  }

  let response;
  try {
    response = await handleRequest(context);
  } catch (error) {
    if (cached && cachedAgeSeconds <= staleIfErrorSeconds) {
      return withEdgeCacheHeader(cached, 'STALE-ERROR', cachedAgeSeconds, path);
    }
    throw error;
  }
  if (response.status >= 500 && cached && cachedAgeSeconds <= staleIfErrorSeconds) {
    return withEdgeCacheHeader(cached, 'STALE-ERROR', cachedAgeSeconds, path);
  }
  if (isStorableResponse(response)) {
    waitUntil(store(response));
  } else if (cached) {
    // The page stopped being a public 200 (deleted medicine, shard down):
    // drop the stored copy so it cannot be served stale later.
    waitUntil(cache.delete(key));
  }
  return withEdgeCacheHeader(response, 'MISS', null, path);
}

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
  PRIVATE_PREFIXES,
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

const HTML_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  // HTML names hashed JS/CSS chunks, so a stale copy can point at deleted
  // assets after a deploy. Browsers must revalidate every navigation; only
  // a 60s shared-cache window remains to soften crawler bursts.
  'cache-control': 'public, max-age=0, must-revalidate, s-maxage=60',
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

export async function onRequest(context) {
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
        return new Response(isHead ? null : pageText, { status: 200, headers });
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
      return new Response(isHead ? null : html, { status: 200, headers });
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
    return new Response(isHead ? null : html, { status: 200, headers });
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
  // never a duplicate of the home page.
  const label = path === '/' ? 'دوايا' : path.slice(1).replace(/[-/]/g, ' ');
  const html = renderPage(shellText, {
    title: `${label} | دوايا`,
    description: 'منصة دوايا لأسعار وبدائل الأدوية في مصر ومعلومات الاستخدام الآمن.',
    canonical: `${origin}${path}`,
    origin,
    graph: siteGraph(origin),
    ssr: 'route',
    ssrPath: path,
    body: isHead ? '' : `<div class="dw-ssr" lang="ar" dir="rtl"><h1>${escapeHtml(label)}</h1><p>افتح هذه الصفحة داخل منصة دوايا. المعلومات للتوعية ولا تغني عن الطبيب أو الصيدلي.</p><p><a href="/medicines">دليل الأدوية</a> · <a href="/">الرئيسية</a></p></div>`,
  });
  return new Response(isHead ? null : html, { status: 200, headers });
}

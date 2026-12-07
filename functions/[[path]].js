/**
 * SPA shell for client-side routes.
 *
 * This project has Pages Functions, and Cloudflare does not apply `_redirects`
 * rewrites to requests the Functions router serves. So the app shell for deep
 * links (/medicine/eg-1, /medicines, ...) is served here instead: anything that
 * is not an existing static file and not an API call gets index.html with a 200.
 *
 * Static files keep being served straight from the asset server (Pages excludes
 * them from Functions automatically), so this only runs for routes the app owns.
 *
 * Two things are written into the HTML the server returns, because Google only
 * honours what it can read in the response:
 *  - staff and account shells get noindex (a tag React adds later never counts)
 *  - duplicate routes get a canonical pointing at the page that should rank
 */

/** Authenticated app shells and staff workflows: never search results. */
const PRIVATE_PREFIXES = [
  '/admin',
  '/patient-dashboard',
  '/dashboard',
  '/account',
  '/health-profile',
  '/orders',
  '/cart',
  '/tracker',
  '/pharmacy-portal',
  '/pharmacy-dashboard',
  '/warehouse-portal',
  '/courier',
];

/** Duplicate routes -> the one URL that should collect the signals. */
const CANONICAL_OVERRIDES = {
  '/partners': '/pharmacies',
};

const NOINDEX_META = '<meta name="robots" content="noindex, nofollow" />';
const BASE_ROBOTS_META = /<meta\s+name="robots"[^>]*>/i;
const BASE_CANONICAL = /<link\s+rel="canonical"[^>]*>/i;

function cleanPath(pathname) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

function isPrivateRoute(pathname) {
  const path = cleanPath(pathname);
  return PRIVATE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = cleanPath(url.pathname);

  if (url.pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ ok: false, error: 'NOT_FOUND' }), {
      status: 404,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const asset = await env.ASSETS.fetch(request);
  if (asset.status !== 404) return asset;

  // A path that looks like a file (.xml, .txt, .json, .png ...) is not an app
  // route. Answering it with the shell and a 200 is how a sitemap that is
  // momentarily missing during a deploy gets read as HTML - Google then records
  // "sitemap could not be read" instead of retrying. Say 404 and let it retry.
  const lastSegment = path.slice(path.lastIndexOf('/') + 1);
  if (lastSegment.includes('.')) {
    return new Response('Not Found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  const shell = await env.ASSETS.fetch(new URL('/index.html', url.origin));
  const privateRoute = isPrivateRoute(url.pathname);
  const canonicalOverride = CANONICAL_OVERRIDES[path];

  const headers = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'public, max-age=0, must-revalidate',
  };
  if (privateRoute) headers['x-robots-tag'] = 'noindex, nofollow';

  if (!privateRoute && !canonicalOverride) {
    return new Response(request.method === 'HEAD' ? null : shell.body, { status: 200, headers });
  }
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });

  let html = await shell.text();

  if (privateRoute) {
    html = BASE_ROBOTS_META.test(html)
      ? html.replace(BASE_ROBOTS_META, NOINDEX_META)
      : html.replace(/<head[^>]*>/i, (head) => `${head}\n    ${NOINDEX_META}`);
  }

  if (canonicalOverride) {
    const href = `${url.origin}${canonicalOverride}`;
    html = BASE_CANONICAL.test(html)
      ? html.replace(BASE_CANONICAL, `<link rel="canonical" href="${href}" />`)
      : html.replace(/<\/head>/i, `    <link rel="canonical" href="${href}" />\n  </head>`);
  }

  return new Response(html, { status: 200, headers });
}

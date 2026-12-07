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
 * Staff and account routes get their noindex written here, into the HTML the
 * server returns, because Google only honours a robots meta tag it can read in
 * the response. A tag added later by React never counts.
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

const NOINDEX_META = '<meta name="robots" content="noindex, nofollow" />';
const BASE_ROBOTS_META = /<meta\s+name="robots"[^>]*>/i;

function isPrivateRoute(pathname) {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PRIVATE_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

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

  const shell = await env.ASSETS.fetch(new URL('/index.html', url.origin));
  const privateRoute = isPrivateRoute(url.pathname);
  const headers = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'public, max-age=0, must-revalidate',
  };

  if (!privateRoute) {
    return new Response(request.method === 'HEAD' ? null : shell.body, { status: 200, headers });
  }

  headers['x-robots-tag'] = 'noindex, nofollow';
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });

  let html = await shell.text();
  html = BASE_ROBOTS_META.test(html)
    ? html.replace(BASE_ROBOTS_META, NOINDEX_META)
    : html.replace(/<head[^>]*>/i, (head) => `${head}\n    ${NOINDEX_META}`);
  return new Response(html, { status: 200, headers });
}

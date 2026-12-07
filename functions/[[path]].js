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
 */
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
  return new Response(request.method === 'HEAD' ? null : shell.body, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
    },
  });
}

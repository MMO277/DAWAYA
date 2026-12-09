/**
 * 301 from the old Pages hostname to the new domain.
 *
 * dawaya.online is now the address of the site. Anything that still reaches
 * https://dawaya.pages.dev with a normal page request is sent to the same path
 * on the new domain, so links, bookmarks and search results that point at the
 * old hostname move over instead of competing with it.
 *
 * Deliberately not redirected:
 *  - non-GET/HEAD requests, and everything under /api/. The installed Android
 *    app and the site's own fetch calls use those; a 301 on a POST would drop
 *    the body and break the AI assistant, OTP login and order updates.
 *  - every other hostname, including preview deployments
 *    (<hash>.dawaya.pages.dev), so previews keep working.
 */
const OLD_HOST = 'dawaya.pages.dev';
const NEW_ORIGIN = 'https://dawaya.online';

export async function onRequest(context) {
  const { request, next } = context;
  const url = new URL(request.url);

  if (url.hostname !== OLD_HOST) return next();

  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return next();
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return next();

  return Response.redirect(`${NEW_ORIGIN}${url.pathname}${url.search}`, 301);
}

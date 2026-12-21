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

  if (url.hostname !== OLD_HOST) return withSecurityHeaders(await next());

  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return withSecurityHeaders(await next());
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return withSecurityHeaders(await next());

  return withSecurityHeaders(Response.redirect(`${NEW_ORIGIN}${url.pathname}${url.search}`, 301));
}


function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=(), midi=(), display-capture=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  headers.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  headers.set('Content-Security-Policy-Report-Only', "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' https://firestore.googleapis.com wss://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://apis.google.com https://oauth2.googleapis.com https://generativelanguage.googleapis.com https://api.groq.com https://translate.googleapis.com https://firebasestorage.googleapis.com https://storage.googleapis.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://api.qrserver.com https://unavatar.io https://api.open-meteo.com https://api.aladhan.com https://ipapi.co https://ipwho.is https://api.country.is https://open.er-api.com https://site.api.espn.com https://dwaprices.com https://dkud4u09qff41.cloudfront.net https://dawaya-pharmacy.pages.dev https://fonts.googleapis.com https://fonts.gstatic.com; worker-src 'self' blob: https://cdn.jsdelivr.net; frame-src 'self' https://dawaya-343f8.firebaseapp.com https://accounts.google.com https://www.youtube.com https://docs.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; report-uri /api/csp-report");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

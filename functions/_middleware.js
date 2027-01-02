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
 *
 * Every response served on a pages.dev hostname (the old host and any
 * preview deployment) also carries X-Robots-Tag: noindex, nofollow, so a
 * duplicate copy of the site can never compete with dawaya.online in
 * search results. dawaya.online itself is untouched.
 */
import { sharedBulkhead, sharedBreaker, sectionForPath, degradedJson, CircuitOpenError } from './_resilienceCore.js';
const OLD_HOST = 'dawaya.pages.dev';
const NEW_ORIGIN = 'https://dawaya.online';

export async function onRequest(context) {
  const { request, next } = context;
  const url = new URL(request.url);
  // Bulkhead + circuit breaker for API sections: a saturated/failing
  // non-critical section (AI, push, maintenance) degrades alone with a
  // clear Arabic 503 instead of consuming the whole site. Orders/auth/chat
  // get concurrency isolation only, never a breaker that blocks them.
  if (url.pathname.startsWith('/api/')) {
    const section = sectionForPath(url.pathname);
    const breakerGuarded = ['ai', 'push', 'maintenance'].includes(section);
    try {
      const response = await sharedBulkhead.run(section, async () => {
        if (!breakerGuarded) return next();
        return sharedBreaker.run(`section:${section}`, async () => {
          const r = await next();
          if (r.status >= 502) { const e = new Error(`SECTION_${r.status}`); e.response = r; throw e; }
          return r;
        }).catch((e) => { if (e && e.response) return e.response; throw e; });
      });
      return withSecurityHeaders(response, url);
    } catch (e) {
      if (e && (e.code === 'BULKHEAD_FULL' || e.code === 'CIRCUIT_OPEN')) {
        return withSecurityHeaders(degradedJson(section), url);
      }
      throw e;
    }
  }

  const method0 = request.method.toUpperCase();
  if ((method0 === 'GET' || method0 === 'HEAD')
      && url.pathname.length > 1
      && url.pathname.endsWith('/')
      && !url.pathname.startsWith('/seo/')
      && !url.pathname.startsWith('/api/')
      && !url.pathname.slice(0, -1).split('/').pop().includes('.')) {
    const target = url.hostname === OLD_HOST ? NEW_ORIGIN : url.origin;
    return withSecurityHeaders(Response.redirect(`${target}${url.pathname.slice(0, -1)}${url.search}`, 301), url);
  }

  if (url.hostname !== OLD_HOST) return withSecurityHeaders(await next(), url);

  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return withSecurityHeaders(await next(), url);
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return withSecurityHeaders(await next(), url);

  return withSecurityHeaders(Response.redirect(`${NEW_ORIGIN}${url.pathname}${url.search}`, 301), url);
}


function withSecurityHeaders(response, url) {
  const headers = new Headers(response.headers);
  if (url && (url.hostname === OLD_HOST || url.hostname.endsWith(`.${OLD_HOST}`))) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=(), midi=(), display-capture=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  headers.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; manifest-src 'self'; worker-src 'self' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com");
  headers.set('Content-Security-Policy-Report-Only', "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://apis.google.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' https://firestore.googleapis.com wss://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://apis.google.com https://oauth2.googleapis.com https://generativelanguage.googleapis.com https://api.groq.com https://translate.googleapis.com https://firebasestorage.googleapis.com https://storage.googleapis.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://dwaprices.com https://dkud4u09qff41.cloudfront.net https://dawaya-pharmacy.pages.dev; worker-src 'self' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; frame-src 'self' https://dawaya-343f8.firebaseapp.com https://accounts.google.com https://www.youtube.com https://docs.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; manifest-src 'self'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

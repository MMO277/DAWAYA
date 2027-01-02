// Serves the current Android build from our own domain.
//
// The build itself still comes from the GitHub release that CI replaces on every push, but this
// proxy is what the app and the download link use: the file leaves Cloudflare's edge, so a user in
// Egypt never waits on GitHub, and the link he shares stays on dawaya.online. Streaming it means
// the APK never has to fit inside the Pages asset limit, and there is nothing to copy or rotate.
import { resilientFetch } from './_resilienceCore.js';
const RELEASE_URL = 'https://github.com/MMO277/DAWAYA/releases/latest/download/DAWAYA.apk';

export async function onRequest(context) {
  const isHead = context.request.method === 'HEAD';
  let upstream;
  try {
    upstream = await resilientFetch(RELEASE_URL, {
      redirect: 'follow',
      cf: { cacheEverything: true, cacheTtl: 600 },
    });
  } catch {
    return new Response('البناء غير متاح حالياً.', { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    return new Response('البناء غير متاح حالياً.', { status: 502 });
  }
  const headers = new Headers({
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': 'attachment; filename="DAWAYA.apk"',
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  });
  const length = upstream.headers.get('content-length');
  if (length) headers.set('Content-Length', length);
  return new Response(isHead ? null : upstream.body, { status: 200, headers });
}

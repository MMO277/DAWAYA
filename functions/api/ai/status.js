/**
 * Cloudflare Pages Function (100% Free Tier)
 * Endpoint: GET /api/ai/status
 *
 * Tells the app whether the AI proxy has a usable key. It answers only a request
 * that comes from the app itself, and it never names the provider or the models,
 * so a stranger probing the site learns nothing about the server's configuration.
 */
const ALLOWED_APP_HOSTS = new Set(['dawaya.online', 'www.dawaya.online', 'dawaya.pages.dev', 'mmo277.github.io', 'localhost', '127.0.0.1']);

function hostAllowed(value) {
  try {
    const u = new URL(String(value));
    if (u.protocol === 'capacitor:' || u.protocol === 'ionic:') return true;
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return ALLOWED_APP_HOSTS.has(u.hostname) || u.hostname.endsWith('.dawaya.pages.dev');
  } catch {
    return false;
  }
}

function isAppRequest(request) {
  const origin = request.headers.get('Origin');
  if (origin && hostAllowed(origin)) return true;
  const referer = request.headers.get('Referer');
  if (referer && hostAllowed(referer)) return true;
  return false;
}

export async function onRequestGet(context) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (!isAppRequest(context.request)) {
    return new Response(JSON.stringify({ error: 'BROWSER_ONLY' }), { status: 403, headers });
  }
  const groqKey = (context.env?.GROQ_API_KEY ? String(context.env.GROQ_API_KEY) : '').trim();
  const geminiKey = (context.env?.GEMINI_API_KEY ? String(context.env.GEMINI_API_KEY) : '').trim();
  const openRouterKey = (context.env?.OPENROUTER_API_KEY ? String(context.env.OPENROUTER_API_KEY) : '').trim();
  const hasCfAi = Boolean(context.env?.AI);
  // Any one usable key is enough: the proxy chains the providers itself.
  const activeKey = groqKey || geminiKey || openRouterKey;
  return new Response(
    JSON.stringify({ configured: Boolean((activeKey && activeKey.length > 15) || hasCfAi) }),
    { status: 200, headers: { ...headers, 'Access-Control-Allow-Origin': '*' } }
  );
}

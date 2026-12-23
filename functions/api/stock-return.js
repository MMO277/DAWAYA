/**
 * RETIRED legacy endpoint: POST /api/stock-return -> 410 Gone.
 *
 * This endpoint used to restock from client-recorded returnedQty with
 * weaker checks than the trusted order-flow endpoints (admin/customer
 * callers allowed, no revocation/origin/env-allowlist checks, returned
 * quantities not clamped to what was deducted, alternative lines
 * restocked as the original medicine, app-managed stock model ignored).
 * Every legitimate movement now has a trusted replacement that records
 * and restocks atomically:
 *   - courier partial/full return: POST /api/orders/:id/courier-return
 *   - pharmacy return/not-received: POST /api/pharmacy/orders/:id/return
 *   - customer decline: POST /api/orders/:id/customer-decision
 *   - pharmacy cancel: POST /api/pharmacy/orders/:id/cancel
 * It deliberately performs no auth, no Firestore read and no stock
 * movement, so a stale client fails closed instead of double-restocking.
 */
const ALLOWED_ORIGINS = new Set([
  'https://dawaya.online', 'https://www.dawaya.online', 'https://dawaya.pages.dev',
  'https://dawaya-pharmacy.pages.dev', 'https://localhost', 'capacitor://localhost',
]);
function headers(request) {
  const origin = request?.headers?.get('Origin') || '';
  const out = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (ALLOWED_ORIGINS.has(origin)) out['Access-Control-Allow-Origin'] = origin;
  return out;
}
export async function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: headers(context.request) });
}
export async function onRequestPost(context) {
  return new Response(JSON.stringify({
    ok: false,
    error: 'STOCK_RETURN_RETIRED',
    message: 'خدمة إرجاع المخزون القديمة اتقفلت. المرتجع بيتسجل من خدمة الطلبات الموثوقة، ومفيش حاجة اتغيرت.',
  }), { status: 410, headers: headers(context.request) });
}
export async function onRequestGet(context) {
  return new Response(JSON.stringify({ ok: false, error: 'METHOD_NOT_ALLOWED' }),
    { status: 405, headers: { ...headers(context.request), Allow: 'POST, OPTIONS' } });
}

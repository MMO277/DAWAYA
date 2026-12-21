/**
 * POST /api/csp-report — Content-Security-Policy violation collector.
 *
 * The full CSP is still report-only (see public/_headers and
 * functions/_middleware.js, which must stay identical). This endpoint is
 * what makes that staging meaningful: browsers POST violations here, and
 * only a redacted one-line summary reaches the Function log — directive,
 * blocked origin, and document path. Query strings (which can carry
 * tokens), full URLs, cookies and bodies are never logged or stored, and
 * nothing is reflected back, so the endpoint is not an XSS/log-injection
 * surface. Oversized or unparseable reports are dropped silently.
 */
const MAX_BYTES = 16 * 1024;

function safeOriginAndPath(value) {
  const raw = String(value || '').slice(0, 512);
  if (!raw) return '';
  // CSP keywords arrive as-is: 'inline', 'eval', 'data', 'blob', ...
  if (/^[a-z-]+$/i.test(raw)) return raw.toLowerCase();
  try {
    const url = new URL(raw);
    return `${url.origin}${url.pathname}`.slice(0, 256);
  } catch {
    return '';
  }
}

function safeToken(value) {
  return String(value || '').replace(/[^a-z0-9-]/gi, '').slice(0, 64).toLowerCase();
}

export function summarizeCspReport(payload) {
  const reports = Array.isArray(payload) ? payload : [payload];
  const summaries = [];
  for (const entry of reports.slice(0, 5)) {
    const report = entry?.['csp-report'] || entry?.body || entry;
    if (!report || typeof report !== 'object') continue;
    const directive = safeToken(report['effective-directive'] || report.effectiveDirective || report['violated-directive'] || report.violatedDirective);
    if (!directive) continue;
    summaries.push({
      directive,
      blocked: safeOriginAndPath(report['blocked-uri'] || report.blockedURL),
      document: safeOriginAndPath(report['document-uri'] || report.documentURL),
      disposition: safeToken(report.disposition) || 'report',
    });
  }
  return summaries;
}

export async function onRequestPost(context) {
  const { request } = context;
  try {
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_BYTES) return new Response(null, { status: 204 });
    const text = (await request.text()).slice(0, MAX_BYTES);
    const summaries = summarizeCspReport(JSON.parse(text));
    for (const summary of summaries) {
      console.log(`csp-violation ${JSON.stringify(summary)}`);
    }
  } catch {
    /* malformed report: drop it, never error back at the browser */
  }
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

export async function onRequest(context) {
  if (context.request.method.toUpperCase() === 'POST') return onRequestPost(context);
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } });
}

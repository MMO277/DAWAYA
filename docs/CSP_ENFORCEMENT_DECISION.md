# CSP enforcement decision (2026-12-21)

## Evidence gathered
- Live `https://dawaya.online/` headers: enforced CSP was only
  `object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`;
  the full policy was `Content-Security-Policy-Report-Only` with
  `report-uri /api/csp-report`. HSTS, X-Frame-Options DENY, nosniff,
  Referrer-Policy, Permissions-Policy and COOP were present.
- `POST /api/csp-report` with a synthetic legacy report returned 204;
  `GET` returned 405. The collector (`functions/api/csp-report.js`) logs only a
  redacted one-line summary (directive, blocked origin+path, document
  origin+path, disposition), caps bodies at 16 KiB, and never reflects input.
- Violation log history was **not** accessible as an aggregated report through
  the connected Cloudflare API in this run (Pages Functions console logs are
  not a queryable report here), so there is no proven zero-violation window
  for script/style/connect/img/frame/worker across all routes (AI, OCR CDN
  workers, YouTube/Docs frames, price origins, medicine images on arbitrary
  https hosts). Enforcing those directives now would be guessing.
- Live homepage: manifest is same-origin (`/manifest.webmanifest`), scripts are
  same-origin (`/assets/*.js`, `/boot.js`) plus a JSON-LD block; external
  references are fonts/Firestore/identity preconnects only.

## Enforced now (proven safe)
- Added `manifest-src 'self'` to the enforced policy in both
  `public/_headers` and `functions/_middleware.js` (they must stay identical).
- Added `Reporting-Endpoints: csp-endpoint="/api/csp-report"` and
  `report-to csp-endpoint` alongside the legacy `report-uri`, so modern
  browsers send Reporting API reports to the same redacted collector.
- Pharmacy (`dawaya-pharmacy.pages.dev`) already enforces a full policy except
  `connect-src 'self' https: wss:`; its report-only connect list is tighter
  but unproven (e.g. no linking-worker origin), so it is **not** enforced in
  this change. Same evidence rule applies there.

## Not enforced, and what would prove it
`default-src`, `script-src`, `style-src`, `connect-src`, `img-src`,
`media-src`, `worker-src`, `frame-src`, `font-src` stay report-only until:
1. At least 14 days of collected `csp-violation` summaries are reviewed
   (Cloudflare dashboard → Workers & Pages → dawaya → Functions/logs, or a
   future aggregated store), grouped by directive+blocked origin.
2. Every recurring blocked origin is either added deliberately or the feature
   is fixed; browser-extension noise (`chrome-extension:` etc.) is ignored.
3. Enforcement is staged one directive group at a time on a preview
   deployment, checking sign-in popup, OCR/scan, AI assistant, chat/Rx,
   YouTube/Docs embeds and medicine images, then production.
Note: adding `default-src 'self'` alone to the enforced policy would silently
restrict every unspecified fetch directive to same-origin and break
Firebase/fonts/CDN — never do that as a shortcut.

## Update 2026-12-23
- SRI was already present on every external script loader (Tesseract.js x3,
  PDF.js x1); both hashes were re-verified against the live CDN files and
  match. A regression test now locks `integrity` + `crossOrigin` in place.
  The PDF.js *worker* script cannot carry SRI (workerSrc), which is one
  reason `worker-src` names its origin explicitly.
- `worker-src 'self' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com`
  moved to the enforced policy: the complete worker inventory in code is the
  service worker (self), Tesseract (blob/jsdelivr) and PDF.js (cdnjs, which
  the report-only policy was missing and now includes). Everything else
  stays report-only under the evidence rule above.

## Update 2026-12-26 — reporting directives removed (quota)

Meta crawlers exhausted the free 100k/day Pages Functions allowance on
2026-12-25: ~31k POSTs to `/api/csp-report` from meta-webindexer alone,
plus ~33k hits on per-medicine `/report-error?medicine=<id>` URLs.
`report-uri`, `report-to` and `Reporting-Endpoints` were therefore
removed from `public/_headers` and `functions/_middleware.js`; the
report-only policy itself stays (console visibility, no network).
The collector endpoint remains deployed but unadvertised. Re-enable
reporting only with a sampled/rate-limited collector or a paid plan.
robots.txt also disallows `/report-error?*` for every agent block and
report links carry `rel="nofollow"`. Guards:
`tests/crawlerQuota20261226.test.mjs`.

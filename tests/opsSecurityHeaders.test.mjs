import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
const middleware = readFileSync(new URL('../functions/_middleware.js', import.meta.url), 'utf8');

function cspValues(text) {
  // One policy per line in both files; take everything after the header name.
  return text.split('\n')
    .filter((l) => l.includes('Content-Security-Policy'))
    .map((l) => l.slice(l.indexOf('Content-Security-Policy')).trim());
}

test('enforced CSP keeps proven directives incl. manifest-src self', () => {
  for (const text of [headers, middleware]) {
    assert.ok(text.includes("object-src 'none'"));
    assert.ok(text.includes("frame-ancestors 'none'"));
    assert.ok(text.includes("manifest-src 'self'"));
    // Never enforce default-src alone: it would restrict unspecified
    // fetch directives to same-origin and break Firebase/fonts/CDN.
    const enforced = cspValues(text).filter((v) => !v.includes('report-uri'));
    for (const v of enforced) assert.ok(!v.includes('default-src'), v);
  }
});

test('report-only CSP reports to the redacted collector both ways', () => {
  for (const text of [headers, middleware]) {
    assert.ok(text.includes('report-uri /api/csp-report'));
    assert.ok(text.includes('report-to csp-endpoint'));
    assert.ok(text.includes('Reporting-Endpoints'));
    assert.ok(text.includes('csp-endpoint="/api/csp-report"') || text.includes('csp-endpoint=\\"/api/csp-report\\"'));
  }
});

test('_headers and middleware report-only policies are identical', () => {
  const a = cspValues(headers).find((v) => v.includes('report-uri'))
    .replace('Content-Security-Policy-Report-Only: ', '');
  const bLine = cspValues(middleware).find((v) => v.includes('report-uri'));
  const b = bLine.slice(bLine.indexOf('"') + 1, bLine.lastIndexOf('"'));
  assert.equal(a, b);
});

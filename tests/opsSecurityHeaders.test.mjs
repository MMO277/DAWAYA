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
    const enforced = cspValues(text).filter((v) => !v.includes('Report-Only'));
    for (const v of enforced) assert.ok(!v.includes('default-src'), v);
  }
});

test('report-only CSP sends no network reports (crawler quota, 2026-12-26)', () => {
  // meta-webindexer POSTed ~31k CSP reports in a day and exhausted the
  // free Pages Functions allowance. The report-only policy stays for
  // console visibility, but nothing may advertise a reporting endpoint.
  for (const text of [headers, middleware]) {
    assert.ok(text.includes('Content-Security-Policy-Report-Only'));
    assert.ok(!text.includes('report-uri'), 'report-uri must stay off');
    assert.ok(!text.includes('report-to'), 'report-to must stay off');
    assert.ok(!text.includes('Reporting-Endpoints'));
    assert.ok(!text.includes('/api/csp-report'));
  }
});

test('_headers and middleware report-only policies are identical', () => {
  const a = cspValues(headers).find((v) => v.includes('Report-Only'))
    .replace('Content-Security-Policy-Report-Only: ', '');
  const bLine = cspValues(middleware).find((v) => v.includes('Report-Only'));
  const b = bLine.slice(bLine.indexOf('"') + 1, bLine.lastIndexOf('"'));
  assert.equal(a, b);
});

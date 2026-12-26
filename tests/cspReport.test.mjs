import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarizeCspReport, onRequest } from '../functions/api/csp-report.js';

test('summarizes a legacy csp-report without query strings or tokens', () => {
  const [summary] = summarizeCspReport({
    'csp-report': {
      'effective-directive': 'connect-src',
      'blocked-uri': 'https://evil.example/path?token=secret-value',
      'document-uri': 'https://dawaya.online/medicine/eg-2?x=1',
      disposition: 'report',
    },
  });
  assert.deepEqual(summary, {
    directive: 'connect-src',
    blocked: 'https://evil.example/path',
    document: 'https://dawaya.online/medicine/eg-2',
    disposition: 'report',
  });
  assert.ok(!JSON.stringify(summary).includes('secret-value'));
});

test('summarizes Reporting API arrays and drops garbage', () => {
  const summaries = summarizeCspReport([
    { type: 'csp-violation', body: { effectiveDirective: 'script-src', blockedURL: 'inline', documentURL: 'https://dawaya.online/' } },
    { nope: true },
    'junk',
  ]);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].blocked, 'inline');
  assert.deepEqual(summarizeCspReport(null), []);
});

test('endpoint accepts POST reports with 204 and rejects other methods', async () => {
  const post = await onRequest({
    request: new Request('https://dawaya.online/api/csp-report', {
      method: 'POST',
      headers: { 'content-type': 'application/csp-report' },
      body: JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://x.example/a.png' } }),
    }),
  });
  assert.equal(post.status, 204);
  const get = await onRequest({ request: new Request('https://dawaya.online/api/csp-report') });
  assert.equal(get.status, 405);
});

test('report-only CSP copies stay identical, include Groq, and send no reports', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const middleware = readFileSync(new URL('../functions/_middleware.js', import.meta.url), 'utf8');
  const fromHeaders = headers.match(/Content-Security-Policy-Report-Only: (.+)/)[1].trim();
  const fromMiddleware = middleware.match(/Content-Security-Policy-Report-Only', "([^"]+)"/)[1];
  assert.equal(fromHeaders, fromMiddleware);
  // geminiApi.ts calls Groq directly from the browser; without this origin
  // enforcing the policy would silently break that path.
  assert.ok(fromHeaders.includes('https://api.groq.com'));
  // Reporting directives stay off: crawler CSP reports exhausted the
  // free Pages Functions quota on 2026-12-25 (see opsSecurityHeaders).
  assert.ok(!fromHeaders.includes('report-uri'));
  assert.ok(!fromHeaders.includes('report-to'));
});

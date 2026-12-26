import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

// 2026-12-25: Meta crawlers exhausted the free 100k/day Pages Functions
// allowance — ~31k POSTs to /api/csp-report (CSP reporting directives)
// and ~33k hits on /report-error?medicine=<id> (one unique URL per
// medicine, linked from every rendered medicine page). These guards
// keep both burn paths closed. The plain /report-error page itself
// stays crawlable and in the sitemap; only query variants are blocked.

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('no CSP reporting directives are advertised anywhere', () => {
  for (const file of ['public/_headers', 'functions/_middleware.js']) {
    const text = read(file);
    assert.ok(!text.includes('report-uri'), file);
    assert.ok(!text.includes('report-to'), file);
    assert.ok(!text.includes('Reporting-Endpoints'), file);
    assert.ok(!text.includes('/api/csp-report'), file);
    // The report-only policy itself remains for console visibility.
    assert.ok(text.includes('Content-Security-Policy-Report-Only'), file);
  }
});

test('robots blocks per-medicine report URLs for every agent block', () => {
  const robots = read('public/robots.txt');
  const blocks = robots.split(/\n(?=User-agent:)/).filter((b) => b.includes('User-agent:'));
  assert.ok(blocks.length >= 10);
  for (const block of blocks) {
    const agent = block.match(/User-agent: (.+)/)[1];
    assert.ok(block.includes('Disallow: /api/'), agent);
    assert.ok(block.includes('Disallow: /report-error?*'), agent);
    // The plain report page stays allowed (it is in the sitemap).
    assert.ok(!/^Disallow: \/report-error$/m.test(block), agent);
  }
  for (const agent of ['meta-webindexer', 'meta-externalagent', 'SERankingBacklinksBot']) {
    assert.ok(robots.includes(`User-agent: ${agent}`), agent);
  }
});

test('report-error links are nofollow so crawlers skip the variants', () => {
  assert.ok(read('MedicinePage.tsx').includes('<Link rel="nofollow" to={`/report-error?medicine='));
  assert.ok(read('Layout.tsx').includes('<Link rel="nofollow" to="/report-error"'));
  assert.ok(!read('LegalPages.tsx').includes('<Link to="/report-error"'));
  assert.ok(read('index.html').includes('<a href="/report-error" rel="nofollow">'));
});

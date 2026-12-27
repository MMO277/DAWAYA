// Regression lock: after the MedicalEntity publish (2026-12-24), some
// Cloudflare data centres kept serving the pre-deploy Drug JSON-LD (#drug)
// because medicine HTML had s-maxage=3600 + stale-while-revalidate=86400
// and the Cache API key carried no deploy version. Google's live test
// therefore still saw Drug in those regions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fn = readFileSync(new URL('../functions/[[path]].js', import.meta.url), 'utf8');

// Medicine HTML must not go back to any stale-serving window
// (2026-12-27: 60s fresh, no stale-while-revalidate, 5m stale-if-error).
assert.ok(!fn.includes('stale-while-revalidate='),
  'HTML must not use stale-while-revalidate again');
assert.ok(fn.includes(
  "const MEDICINE_HTML_CACHE_CONTROL =\n  'public, max-age=0, must-revalidate, s-maxage=60, stale-if-error=300';",
), 'medicine HTML keeps the 60s fresh, never-stale window');
assert.ok(fn.includes(
  "const PUBLIC_HTML_CACHE_CONTROL =\n  'public, max-age=0, must-revalidate, s-maxage=0';",
), 'home/generic HTML has no edge copy');

// Cache API entries are versioned so a bump orphans pre-deploy copies.
assert.ok(/const EDGE_CACHE_VERSION = '[^']+';/.test(fn), 'edge cache version constant exists');
assert.ok(fn.includes('/__dawaya-edge-cache/${EDGE_CACHE_VERSION}'),
  'edge cache key carries the version');
assert.ok(!fn.includes('new Request(key)'),
  'revalidation fetches the canonical URL, never the versioned cache key');
assert.ok(fn.includes('new Request(canonicalFetchUrl(url).href)'),
  'revalidation uses the canonical fetch URL');

// Selective purge hooks for future schema/copy deploys.
assert.ok(fn.includes("out.headers.set('cache-tag', tags.join(','))"), 'Cache-Tag is emitted');
assert.ok(fn.includes("'dawaya-html'") && fn.includes("'dawaya-medicine'"),
  'html and medicine cache tags exist');

console.log('edgeCacheVersion20261224 ok');

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planOrderCreate, createIpRateLimitFromEnv } from '../functions/_orderCreateCore.js';
import { findMedicine } from '../functions/_seo/medicine.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('SW v72: never precaches/fetches redirected .html shell URLs', () => {
  const sw = read('../public/sw.js');
  assert.ok(sw.includes('static-v72'));
  assert.ok(!sw.includes("'./index.html'"), 'redirected shell URL must not be cached');
  assert.ok(!sw.includes("'./offline.html'"), 'redirected offline URL must not be cached');
  assert.ok(sw.includes("const OFFLINE_URL = './offline';"));
  assert.ok(!sw.includes('cache.add('), 'cache.add stores redirected responses');
  assert.ok(sw.includes('unredirect('), 'navigation answers are un-redirected');
});

test('commerce gate fails closed when config is missing', () => {
  const base = {
    uid: 'u1', input: { pharmacyId: 'p1', items: [], paymentMethod: 'cash', promoCode: '' },
    commercePharmacy: null, partner: null, catalogue: {}, now: 1700000000000, orderId: 'o1',
  };
  for (const config of [undefined, null, {}, { salesSettings: {} }, { salesSettings: { acceptingOrders: false } }]) {
    assert.throws(
      () => planOrderCreate({ ...base, config }),
      (e) => e.code === 'ORDERS_CLOSED' || /متوقف/.test(e.message),
      `config ${JSON.stringify(config)} must close commerce`,
    );
  }
  // Explicitly open passes the gate (fails later on pharmacy approval).
  assert.throws(
    () => planOrderCreate({ ...base, config: { salesSettings: { acceptingOrders: true } } }),
    (e) => e.code !== 'ORDERS_CLOSED',
  );
  assert.ok(read('../dawayaCommerceStore.ts').includes('acceptingOrders: false, cashOnDeliveryEnabled'));
});

test('medicine soft-404: missing bucket with catalogue present is a real 404', async () => {
  const envWith = (present) => ({
    ASSETS: {
      fetch: async (url) => present.some((k) => String(url).endsWith(`/med-${k}.json`))
        ? new Response(JSON.stringify([{ i: 'eg-2', alt: [] }]), { status: 200 })
        : new Response('not found', { status: 404 }),
    },
  });
  // Partial deploy first (module shard cache is per-isolate): even bucket 0
  // missing -> shell fallback signal.
  const partial = await findMedicine(envWith([]), 'https://dawaya.online', 'eg-999999');
  assert.equal(partial?.__shardUnavailable, true);
  // eg-999999 -> bucket 3999 missing, bucket 0 present: genuine 404 (null).
  assert.equal(await findMedicine(envWith(['0']), 'https://dawaya.online', 'eg-999999'), null);
});

test('header fits small phones: sign-in label hidden <=480px', () => {
  const css = read('../styles.css');
  const block = css.slice(css.lastIndexOf('@media (max-width: 480px)'));
  assert.ok(block.includes('.capsule-signin-btn .signin-label'));
  assert.ok(block.includes('dawaya-en-word'));
});

test('retest fixes: stale sales cache, SW edges, staging-only rate override', () => {
  const store = read('../dawayaCommerceStore.ts');
  assert.ok(!store.includes('...(parsed.salesSettings || {})'), 'stale acceptingOrders must not resurrect');
  const sw = read('../public/sw.js');
  assert.ok(sw.includes("headers.delete('content-length')"));
  assert.ok(sw.includes('fresh.status === 404 && exactCached'), 'deleted route evicted from SW cache');
  assert.ok(sw.includes('if (!isCacheablePublicHtml(res)) return;'), 'revalidateShell rejects redirected');
  const css = read('../styles.css');
  assert.ok(css.slice(css.lastIndexOf('@media (max-width: 480px)')).includes('min-width: 40px'));
  // Production ignores the override; staging honours bounded values only.
  assert.equal(createIpRateLimitFromEnv({ CREATE_RATE_LIMIT_IP_PER_MIN: '2000' }, 'dawaya-343f8'), 300);
  assert.equal(createIpRateLimitFromEnv({ CREATE_RATE_LIMIT_IP_PER_MIN: '2000' }, 'dawaya-staging-962ea'), 2000);
  for (const bad of ['', '0', '-5', '1.5', 'abc']) {
    assert.equal(createIpRateLimitFromEnv({ CREATE_RATE_LIMIT_IP_PER_MIN: bad }, 'dawaya-staging-962ea'), 300);
  }
  assert.equal(createIpRateLimitFromEnv({ CREATE_RATE_LIMIT_IP_PER_MIN: '99999' }, 'dawaya-staging-962ea'), 10000);
});

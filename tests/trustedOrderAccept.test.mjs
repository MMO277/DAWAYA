import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTrustedAcceptance, validateAcceptBody, verifyIdToken, encodeFields, decodeFields, isAllowedOrigin, createRateLimiter, resolvePricingConfig, resetRateLimitsForTests, parseCatalogueIndex, loadCatalogue, catalogueShardBucket, applyPriceOverrides, resetCatalogueCacheForTests } from '../functions/api/pharmacy/orders/[orderId]/accept.js';

const now = 1700000000000;
const order = (items, extra = {}) => ({ id: 'o1', pharmacyId: 'ph1', status: 'pending', items, subtotal: 100, discount: 0, deliveryFee: 10, ...extra });
const priv = (inventories, extra = {}) => ({ inventories, stockLedger: [], ...extra });
const shelf = (tabs) => ({ shelfUnits: tabs, warehouseBoxes: 0, outOfStock: false });
const plan = (o, p, extra = {}) => planTrustedAcceptance({ order: o, privateData: p, publicPharmacy: extra.publicPharmacy ?? null, mode: extra.mode ?? 'full', decisions: extra.decisions, expectedItems: extra.expectedItems, now });

for (const n of [1, 2, 3, 5, 8, 20, 60]) {
  test(`valid ${n}-line acceptance deducts exactly`, () => {
    const items = Array.from({ length: n }, (_, i) => ({ medId: `m${i}`, medName: `M${i}`, qty: 1, unit: 'box', unitPrice: 50 }));
    const inv = Object.fromEntries(items.map((it) => [it.medId, shelf(100)]));
    const r = plan(order(items), priv(inv));
    assert.equal(r.remoteStatus, 'ready');
    assert.equal(Object.keys(r.inventoryEntries).length, n);
    assert.equal(r.inventoryEntries.m0.shelfUnits, 80); // 1 box = 2x10
    assert.equal(r.orderPatch.deducted, true);
    assert.equal(r.stockLedger.length, Math.min(n, 60));
  });
}
test('61 lines rejected', () => {
  const items = Array.from({ length: 61 }, (_, i) => ({ medId: `m${i}`, qty: 1, unit: 'box', unitPrice: 1 }));
  assert.throws(() => plan(order(items), priv({})), /60/);
});
test('duplicate medicine lines aggregate (box+strip+tablet)', () => {
  const items = [
    { medId: 'a', medName: 'A', qty: 1, unit: 'box', unitPrice: 50 },
    { medId: 'a', medName: 'A', qty: 1, unit: 'strip', unitPrice: 25 },
    { medId: 'a', medName: 'A', qty: 5, unit: 'tablet', unitPrice: 3 },
  ];
  const r = plan(order(items), priv({ a: shelf(100) }));
  assert.equal(r.inventoryEntries.a.shelfUnits, 100 - (20 + 10 + 5));
  assert.equal(r.stockLedger.length, 1);
});
test('custom unit conversion 3x7 and server repricing', () => {
  const pub = { unitRules: { a: { stripsPerBox: 3, tabsPerStrip: 7, boxPrice: 210, looseBoxBase: 210 } } };
  const r = plan(order([{ medId: 'a', medName: 'A', qty: 2, unit: 'strip', unitPrice: 1 }]),
    priv({ a: shelf(100) }), { publicPharmacy: pub });
  assert.equal(r.inventoryEntries.a.shelfUnits, 100 - 14);
  assert.equal(r.orderPatch.items[0].unitPrice, 70);
  assert.deepEqual(r.unitRulesMirror, { a: { stripsPerBox: 3, tabsPerStrip: 7 } });
});
test('insufficient stock qty99 vs 3 boxes denied, nothing planned', () => {
  assert.throws(() => plan(order([{ medId: 'a', medName: 'A', qty: 99, unit: 'box', unitPrice: 50 }]),
    priv({ a: shelf(60) })), (e) => e.code === 'INSUFFICIENT_STOCK');
});
test('missing medicine in managed inventory denied; wrong-med deduction impossible', () => {
  assert.throws(() => plan(order([{ medId: 'zzz', medName: 'Z', qty: 1, unit: 'box', unitPrice: 50 }]),
    priv({ a: shelf(100) })), (e) => e.code === 'INSUFFICIENT_STOCK');
});
test('app-managed boxes model deducts warehouseBoxes', () => {
  const entry = { medName: 'A', boxPrice: 50, warehouseBoxes: 5, shelfUnits: 5 };
  const r = plan(order([{ medId: 'a', medName: 'A', qty: 1, unit: 'strip', unitPrice: 25 }]), priv({ a: entry }));
  assert.equal(r.inventoryEntries.a.warehouseBoxes, 4.5);
  assert.equal(r.inventoryEntries.a.shelfUnits, 4.5);
});
test('duplicate acceptance is noop; already-deducted never re-deducts', () => {
  assert.equal(plan(order([{ medId: 'a', qty: 1, unit: 'box' }], { status: 'ready', deducted: true }), priv({ a: shelf(10) })).noop, true);
  const r = plan(order([{ medId: 'a', qty: 1, unit: 'box', unitPrice: 50 }], { deducted: true }), priv({ a: shelf(10) }));
  assert.deepEqual(r.inventoryEntries, {});
});
test('invalid/backward transitions denied', () => {
  for (const status of ['cancelled', 'rejected', 'customer_declined', 'deliveredx'])
    assert.throws(() => plan(order([{ medId: 'a', qty: 1, unit: 'box' }], { status }), priv({ a: shelf(10) })),
      (e) => e.code === 'INVALID_TRANSITION' || status === 'deliveredx');
});
test('partial/unavailable goes awaiting_customer, unavailable not deducted/charged', () => {
  const items = [
    { medId: 'a', medName: 'A', qty: 1, unit: 'box', unitPrice: 50 },
    { medId: 'b', medName: 'B', qty: 1, unit: 'box', unitPrice: 30 },
  ];
  const r = plan(order(items), priv({ a: shelf(100), b: shelf(100) }),
    { mode: 'partial', decisions: [{ availability: 'available' }, { availability: 'unavailable' }] });
  assert.equal(r.remoteStatus, 'awaiting_customer');
  assert.equal(r.orderPatch.customerApproval, 'pending');
  assert.equal(r.inventoryEntries.b, undefined);
  assert.equal(r.orderPatch.subtotal, 50);
});
test('all-unavailable partial never sets deducted', () => {
  const r = plan(order([{ medId: 'a', medName: 'A', qty: 1, unit: 'box', unitPrice: 50 }]),
    priv({ a: shelf(100) }), { mode: 'partial', decisions: [{ availability: 'unavailable' }] });
  assert.equal(r.orderPatch.deducted, false);
  assert.equal(r.orderPatch.stockDeductionSkipped, 'no-available-lines');
});
test('no-inventory pharmacy accepts without claiming deduction', () => {
  const r = plan(order([{ medId: 'a', qty: 1, unit: 'box', unitPrice: 50 }]), priv({}));
  assert.equal(r.remoteStatus, 'ready');
  assert.equal(r.orderPatch.deducted, false);
});
test('malformed lines denied', () => {
  for (const item of [{ medId: '', qty: 1, unit: 'box' }, { medId: 'a', qty: 0, unit: 'box' },
    { medId: 'a', qty: -3, unit: 'box' }, { medId: 'a', qty: 1, unit: 'crate' }, { medId: 'a', qty: 'x', unit: 'box' }])
    assert.throws(() => plan(order([item]), priv({ a: shelf(10) })), (e) => e.code === 'INVALID_LINE');
});
test('expectedItems mismatch (tampered qty) denied', () => {
  assert.throws(() => plan(order([{ medId: 'a', qty: 99, unit: 'box', unitPrice: 50 }]), priv({ a: shelf(9999) }),
    { expectedItems: [{ medId: 'a', unit: 'box', qty: 3 }] }), (e) => e.code === 'ORDER_CHANGED');
});
test('body validation rejects trusted-field smuggling', () => {
  for (const body of [{ qty: 3 }, { pharmacyId: 'x' }, { role: 'owner' }, { uid: 'u' },
    { decisions: [{ availability: 'available', qty: 1 }] }, { decisions: [{ availability: 'available', unitPrice: 1 }] },
    { mode: 'force' }])
    assert.throws(() => validateAcceptBody(body), (e) => e.code === 'INVALID_INPUT');
  assert.deepEqual(validateAcceptBody({ mode: 'partial', decisions: [{ medId: 'a', availability: 'alternative', alternativeMedId: 'b', alternativeName: 'B' }] }),
    { mode: 'partial', decisions: [{ medId: 'a', availability: 'alternative', alternativeMedId: 'b', alternativeName: 'B' }], expectedItems: undefined });
  // Free-text alternative alone is rejected; tampered price/qty too.
  assert.throws(() => validateAcceptBody({ mode: 'partial', decisions: [{ availability: 'alternative', alternativeName: 'B' }] }),
    (e) => e.code === 'ALTERNATIVE_MED_ID_REQUIRED');
  assert.throws(() => validateAcceptBody({ mode: 'partial', decisions: [{ availability: 'alternative', alternativeMedId: 'b', unitPrice: 1 }] }),
    (e) => e.code === 'INVALID_INPUT');
});
test('ledger id deterministic (retry cannot duplicate)', () => {
  const r1 = plan(order([{ medId: 'a', qty: 1, unit: 'box', unitPrice: 50 }]), priv({ a: shelf(100) }));
  assert.equal(r1.stockLedger[0].id, 'mv-srv-accept-o1-a');
});
test('firestore codec round-trip', () => {
  const obj = { s: 'x', i: 3, d: 1.5, b: true, n: null, arr: [{ medId: 'a', qty: 2 }], map: { k: 'v' } };
  assert.deepEqual(decodeFields(encodeFields(obj)), obj);
});

/* ID-token verification with a locally generated RSA key */
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
async function makeToken(payload, { kid = 'test-kid', alg = 'RS256' } = {}) {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg, kid, typ: 'JWT' })));
  const body = b64u(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  const fetchFn = async () => ({ ok: true, json: async () => ({ keys: [{ kid, kty: jwk.kty, n: jwk.n, e: jwk.e }] }) });
  return { token: `${head}.${body}.${b64u(new Uint8Array(sig))}`, fetchFn };
}
const nowSec = Math.floor(Date.now() / 1000);
const goodPayload = { sub: 'uid1', aud: 'dawaya-staging-962ea', iss: 'https://securetoken.google.com/dawaya-staging-962ea', iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10 };
test('valid staging ID token verifies', async () => {
  const { token, fetchFn } = await makeToken(goodPayload);
  assert.equal((await verifyIdToken(token, 'dawaya-staging-962ea', fetchFn)).uid, 'uid1');
});
test('expired / wrong-aud / wrong-iss / tampered tokens rejected', async () => {
  for (const p of [{ ...goodPayload, exp: nowSec - 1 }, { ...goodPayload, aud: 'dawaya-343f8' },
    { ...goodPayload, iss: 'https://evil.example' }, { ...goodPayload, sub: '' }]) {
    const { token, fetchFn } = await makeToken(p);
    assert.equal(await verifyIdToken(token, 'dawaya-staging-962ea', fetchFn), null);
  }
  const { token, fetchFn } = await makeToken(goodPayload);
  const tampered = token.slice(0, -4) + 'AAAA';
  assert.equal(await verifyIdToken(tampered, 'dawaya-staging-962ea', fetchFn), null);
  assert.equal(await verifyIdToken('not-a-jwt', 'dawaya-staging-962ea', fetchFn), null);
});

/* Handler integration with mocked Firestore REST (no network, no staging) */
import { handleAccept } from '../functions/api/pharmacy/orders/[orderId]/accept.js';
let setupSeq = 0;
async function handlerSetup({ role, commitStatuses = [200], orderStatus = 'pending', config, publicPharmacy, envExtra = {}, origin = 'https://dawaya.online', catalogue, priceOverrides }) {
  const kid = `k-${++setupSeq}`;
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid })));
  const body = b64u(new TextEncoder().encode(JSON.stringify(goodPayload)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  const idToken = `${head}.${body}.${b64u(new Uint8Array(sig))}`;
  const doc = (name, fields) => ({ name: `projects/dawaya-staging-962ea/databases/(default)/documents/${name}`, fields: encodeFields(fields), updateTime: '2026-12-17T00:00:00.000000Z' });
  const docs = {
    'commerceOrders/o1': doc('commerceOrders/o1', { pharmacyId: 'ph1', status: orderStatus, items: [{ medId: 'a', medName: 'A', qty: 1, unit: 'box', unitPrice: 50 }], subtotal: 50, discount: 0, deliveryFee: 10 }),
    'roles/uid1': doc('roles/uid1', role),
    'commercePharmacyPrivate/ph1': doc('commercePharmacyPrivate/ph1', { inventories: { a: shelf(100) }, stockLedger: [] }),
    'commercePharmacies/ph1': doc('commercePharmacies/ph1', publicPharmacy ?? { unitRules: {} }),
    ...(config !== undefined ? { 'commerceConfig/global': doc('commerceConfig/global', config) } : {}),
    ...(priceOverrides !== undefined ? { 'medicines/dawaya-live-price-overrides': doc('medicines/dawaya-live-price-overrides', { priceOverrides }) } : {}),
  };
  const calls = { commits: [] };
  let commitIdx = 0;
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('jwk/securetoken')) return { ok: true, status: 200, json: async () => ({ keys: [{ kid, kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (u.includes('oauth2.googleapis.com')) return { ok: true, status: 200, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (u.endsWith(':commit')) {
      calls.commits.push(JSON.parse(opts.body));
      const status = commitStatuses[Math.min(commitIdx++, commitStatuses.length - 1)];
      return { ok: status === 200, status, json: async () => ({}) };
    }
    if (u.endsWith(':batchGet')) {
      const documents = JSON.parse(opts.body).documents;
      return { ok: true, status: 200, json: async () => documents.map((name) => {
        const path = name.split('/documents/')[1];
        return docs[path] ? { found: docs[path] } : { missing: name };
      }) };
    }
    const path = decodeURIComponent(u.split('/documents/')[1] || '');
    if (docs[path]) return { ok: true, status: 200, json: async () => docs[path] };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const env = { ...envExtra, ...(catalogue !== undefined ? { ASSETS: { fetch: async () => ({ ok: true, status: 200, json: async () => catalogue }) } } : {}), FIREBASE_PROJECT_ID: 'dawaya-staging-962ea', FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'svc@dawaya-staging-962ea.iam.gserviceaccount.com', private_key: pem, project_id: 'dawaya-staging-962ea' }) };
  const request = new Request('https://dawaya.online/api/pharmacy/orders/o1/accept', {
    method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ mode: 'full' }),
  });
  return { context: { request, env, params: { orderId: 'o1' } }, fetchFn, calls };
}
test('handler: assigned pharmacist accepts, one atomic commit with preconditions', async () => {
  const { context, fetchFn, calls } = await handlerSetup({ role: { role: 'pharmacist', pharmacyId: 'ph1' } });
  const resp = await handleAccept(context, fetchFn);
  assert.equal(resp.status, 200);
  assert.equal(calls.commits.length, 1);
  // order + private inventory + permanent stock-movement entry
  assert.equal(calls.commits[0].writes.length, 3);
  assert.ok(calls.commits[0].writes.slice(0, 2).every((w) => w.currentDocument?.updateTime));
  assert.match(calls.commits[0].writes[2].update.name, /commerceStockMovements\/ph1\/entries\//);
  assert.deepEqual(calls.commits[0].writes[2].currentDocument, { exists: false });
  // Capacity: inventory write touches only the deducted entry via a
  // nested field path, never the whole inventories map.
  const invWrite = calls.commits[0].writes[1];
  assert.ok(invWrite.updateMask.fieldPaths.some((f) => f.startsWith('inventories.`')));
  assert.ok(!invWrite.updateMask.fieldPaths.includes('inventories'));
});
test('handler: cross-pharmacy and admin/owner-only callers denied, no commit', async () => {
  for (const role of [{ role: 'pharmacist', pharmacyId: 'other' }, { role: 'owner' }, { role: 'admin' }, { role: 'patient' }]) {
    const { context, fetchFn, calls } = await handlerSetup({ role });
    const resp = await handleAccept(context, fetchFn);
    assert.equal(resp.status, 403, JSON.stringify(role));
    assert.equal(calls.commits.length, 0);
  }
});
test('handler: commit conflict retries with fresh plan, then succeeds once', async () => {
  const { context, fetchFn, calls } = await handlerSetup({ role: { role: 'pharmacy_owner', pharmacyId: 'ph1' }, commitStatuses: [409, 200] });
  const resp = await handleAccept(context, fetchFn);
  assert.equal(resp.status, 200);
  assert.equal(calls.commits.length, 2);
});
test('handler: persistent conflict -> 409, no success claimed (atomic rollback)', async () => {
  const { context, fetchFn } = await handlerSetup({ role: { role: 'pharmacy_owner', pharmacyId: 'ph1' }, commitStatuses: [409, 409, 409, 409, 409, 409] });
  const resp = await handleAccept(context, fetchFn);
  assert.equal(resp.status, 409);
});
test('handler: fail-closed when project not allow-listed / SA mismatch', async () => {
  const { context, fetchFn } = await handlerSetup({ role: { role: 'pharmacist', pharmacyId: 'ph1' } });
  context.env.FIREBASE_PROJECT_ID = 'someone-elses-project';
  assert.equal((await handleAccept(context, fetchFn)).status, 503);
});

/* ---- Phase 3.6: CORS allow-list ---- */
test('CORS: main, pharmacy Pages and Capacitor origins allowed; previews/evil denied', () => {
  for (const o of ['https://dawaya.online', 'https://www.dawaya.online', 'https://dawaya.pages.dev',
    'https://dawaya-pharmacy.pages.dev', 'https://localhost', 'capacitor://localhost'])
    assert.equal(isAllowedOrigin(o, {}), true, o);
  for (const o of ['https://evil.example', 'https://abc123.dawaya-pharmacy.pages.dev',
    'https://abc123.dawaya.pages.dev', 'https://dawaya.online.evil.example', 'null', ''])
    assert.equal(isAllowedOrigin(o, {}), false, o);
});
test('CORS: localhost dev origins only on staging or explicit env flag', () => {
  assert.equal(isAllowedOrigin('http://localhost:5173', { FIREBASE_PROJECT_ID: 'dawaya-343f8' }), false);
  assert.equal(isAllowedOrigin('http://localhost', { FIREBASE_PROJECT_ID: 'dawaya-343f8' }), false);
  assert.equal(isAllowedOrigin('http://localhost:5173', { FIREBASE_PROJECT_ID: 'dawaya-staging-962ea' }), true);
  assert.equal(isAllowedOrigin('http://localhost:5173', { ACCEPT_ALLOW_LOCALHOST_ORIGINS: 'true' }), true);
});
test('handler: disallowed Origin gets no Access-Control-Allow-Origin; allowed is echoed', async () => {
  const bad = await handlerSetup({ role: { role: 'pharmacist', pharmacyId: 'ph1' }, origin: 'https://evil.example' });
  const badResp = await handleAccept(bad.context, bad.fetchFn);
  assert.equal(badResp.headers.get('Access-Control-Allow-Origin'), null);
  const good = await handlerSetup({ role: { role: 'pharmacist', pharmacyId: 'ph1' }, origin: 'https://dawaya-pharmacy.pages.dev' });
  const goodResp = await handleAccept(good.context, good.fetchFn);
  assert.equal(goodResp.headers.get('Access-Control-Allow-Origin'), 'https://dawaya-pharmacy.pages.dev');
});

/* ---- Phase 3.6: bounded rate limiting ---- */
test('rate limiter: limit, Retry-After, window reset, bounded buckets', () => {
  const rl = createRateLimiter({ windowMs: 60000, maxEntries: 3 });
  const t0 = 1000000;
  assert.equal(rl.check('uid:a', 2, t0).ok, true);
  assert.equal(rl.check('uid:a', 2, t0 + 1000).ok, true);
  const denied = rl.check('uid:a', 2, t0 + 2000);
  assert.equal(denied.ok, false);
  assert.ok(denied.retryAfterSec >= 57 && denied.retryAfterSec <= 58);
  assert.equal(rl.check('uid:a', 2, t0 + 60000).ok, true); // new window
  for (let i = 0; i < 50; i++) rl.check(`ip:10.0.0.${i}`, 5, t0);
  assert.ok(rl.size() <= 3); // bounded even under key spray
});
test('handler: per-uid limit returns 429 + Retry-After and commits nothing extra', async () => {
  resetRateLimitsForTests();
  try {
    const opts = { role: { role: 'pharmacist', pharmacyId: 'ph1' }, envExtra: { ACCEPT_RATE_LIMIT_UID_PER_MIN: '1' } };
    const first = await handlerSetup(opts);
    assert.equal((await handleAccept(first.context, first.fetchFn)).status, 200);
    const second = await handlerSetup(opts);
    const resp = await handleAccept(second.context, second.fetchFn);
    assert.equal(resp.status, 429);
    assert.ok(Number(resp.headers.get('Retry-After')) >= 1);
    assert.equal((await resp.json()).error, 'RATE_LIMITED');
    assert.equal(second.calls.commits.length, 0);
  } finally { resetRateLimitsForTests(); }
});

/* ---- Phase 3.6: pricing divergence ---- */
const pricing = (extra = {}) => ({ unified: false, retailMarkupEnabled: true, autoRoundCashEnabled: true, maxMarkupCapPct: 15, ...extra });
// plan() helper does not forward pricing; call the planner directly here.
const stripPrice = (pub, pricingCfg) => planTrustedAcceptance({
  order: order([{ medId: 'a', medName: 'A', qty: 1, unit: 'strip', unitPrice: 999 }]),
  privateData: priv({ a: shelf(100) }), publicPharmacy: pub, mode: 'full', now, pricing: pricingCfg,
}).orderPatch.items[0].unitPrice;
const markupPub = (allow) => ({ allowLooseMarkup: allow, unitRules: { a: { stripsPerBox: 2, tabsPerStrip: 10, boxPrice: 100, looseBoxBase: 200 } } });
test('pricing: loose markup capped at maxMarkupCapPct (client parity)', () => {
  // looseBoxBase 200 capped to round(100*1.15)=115; strip = ceil(115/2*2)/2 = 57.5
  assert.equal(stripPrice(markupPub(true), pricing()), 57.5);
});
test('pricing: markup off via flag or allowLooseMarkup=false -> plain box division', () => {
  assert.equal(stripPrice(markupPub(true), pricing({ retailMarkupEnabled: false })), 50);
  assert.equal(stripPrice(markupPub(false), pricing()), 50);
  assert.equal(stripPrice({ unitRules: markupPub(true).unitRules }, pricing()), 50); // absent = no markup
});
test('pricing: auto-round-cash ceil to 0.5 vs exact round2', () => {
  const pub = { allowLooseMarkup: false, unitRules: { a: { stripsPerBox: 3, tabsPerStrip: 10, boxPrice: 100, looseBoxBase: 100 } } };
  assert.equal(stripPrice(pub, pricing()), 33.5); // ceil(33.33*2)/2
  assert.equal(stripPrice(pub, pricing({ autoRoundCashEnabled: false })), 33.33);
});
test('pricing: unified without server catalogue fails closed (no silent divergence)', () => {
  assert.throws(() => stripPrice(markupPub(true), pricing({ unified: true })),
    (e) => e.code === 'PRICING_CATALOGUE_UNAVAILABLE' && e.status === 503);
});
test('pricing: unified uses catalogue price, markup ignored, quote tamper ignored', () => {
  // catalogue box 80, strips 2 -> strip 40 even though looseBoxBase 200/markup on
  // and stored quote was tampered to 999.
  assert.equal(stripPrice(markupPub(true), pricing({ unified: true, cataloguePrices: { a: 80 } })), 40);
  const box = planTrustedAcceptance({
    order: order([{ medId: 'a', medName: 'A', qty: 2, unit: 'box', unitPrice: 1 }]),
    privateData: priv({ a: shelf(100) }), publicPharmacy: markupPub(true), mode: 'full', now,
    pricing: pricing({ unified: true, cataloguePrices: { a: 80 } }),
  });
  assert.equal(box.orderPatch.items[0].unitPrice, 80);
  assert.equal(box.orderPatch.subtotal, 160);
  const tab = planTrustedAcceptance({
    order: order([{ medId: 'a', medName: 'A', qty: 1, unit: 'tablet', unitPrice: 999 }]),
    privateData: priv({ a: shelf(100) }), publicPharmacy: markupPub(true), mode: 'full', now,
    pricing: pricing({ unified: true, cataloguePrices: { a: 81 } }),
  });
  assert.equal(tab.orderPatch.items[0].unitPrice, 4.5); // ceil(81/20*2)/2
});
test('pricing: unified missing catalogue price -> 422 unless line unavailable', () => {
  assert.throws(() => stripPrice(markupPub(true), pricing({ unified: true, cataloguePrices: {} })),
    (e) => e.code === 'PRICE_UNAVAILABLE' && e.status === 422);
  const partial = planTrustedAcceptance({
    order: order([{ medId: 'a', medName: 'A', qty: 1, unit: 'box', unitPrice: 50 }]),
    privateData: priv({ a: shelf(100) }), publicPharmacy: markupPub(true), mode: 'partial',
    decisions: [{ availability: 'unavailable' }], now,
    pricing: pricing({ unified: true, cataloguePrices: {} }),
  });
  assert.equal(partial.remoteStatus, 'awaiting_customer');
  assert.equal(partial.orderPatch.deducted, false);
});
test('catalogue parse + live overrides overlay (invalid ignored)', () => {
  assert.deepEqual(parseCatalogueIndex([{ i: 'a', p: 80 }, { i: 'b', p: 0 }, { i: '', p: 5 }, null]), { a: 80 });
  assert.deepEqual(applyPriceOverrides({ a: 80 }, { a: { p: 90 }, c: { p: -1 } }), { a: 90 });
});
test('catalogue shards: only requested bucket loaded, overrides applied', async () => {
  resetCatalogueCacheForTests();
  assert.equal(catalogueShardBucket('eg-101'), '1');
  const seen = [];
  const context = { request: { url: 'https://dawaya-staging.pages.dev/api/orders' },
    env: { ASSETS: { fetch: async (url) => { seen.push(url); return { ok: true,
      json: async () => ({ 'eg-101': ['Med', 'ing', 80, 'tablet', 'oral', '10mg', 'cat'] }) }; } } } };
  const loaded = await loadCatalogue(context, fetch, async () => null, ['eg-101']);
  assert.equal(loaded.prices['eg-101'], 80);
  assert.equal(loaded.entries['eg-101'].ingredient, 'ing');
  assert.deepEqual(seen, ['https://dawaya-staging.pages.dev/data/server-catalogue/id-1.json']);
});
test('pricing config defaults match client code defaults; cap sanitized', () => {
  assert.deepEqual(resolvePricingConfig(null),
    { unified: false, retailMarkupEnabled: true, autoRoundCashEnabled: true, maxMarkupCapPct: 15 });
  assert.equal(resolvePricingConfig({ featureFlags: { unifiedPharmacyPrices: true }, maxMarkupCapPct: -5 }).unified, true);
  assert.equal(resolvePricingConfig({ maxMarkupCapPct: -5 }).maxMarkupCapPct, 15);
  assert.equal(resolvePricingConfig({ featureFlags: { retailMarkupEnabled: false } }).retailMarkupEnabled, false);
});
test('handler: unified flag without catalogue asset -> 503 fail-closed, no commit', async () => {
  resetCatalogueCacheForTests();
  const { context, fetchFn, calls } = await handlerSetup({
    role: { role: 'pharmacist', pharmacyId: 'ph1' },
    config: { featureFlags: { unifiedPharmacyPrices: true, retailMarkupEnabled: true, autoRoundCashEnabled: true }, maxMarkupCapPct: 15 },
  });
  const resp = await handleAccept(context, fetchFn);
  assert.equal(resp.status, 503);
  assert.equal((await resp.json()).error, 'PRICING_CATALOGUE_UNAVAILABLE');
  assert.equal(calls.commits.length, 0);
});
test('handler: unified flag prices from catalogue asset + live override, commits once', async () => {
  resetCatalogueCacheForTests();
  const { context, fetchFn, calls } = await handlerSetup({
    role: { role: 'pharmacist', pharmacyId: 'ph1' },
    config: { featureFlags: { unifiedPharmacyPrices: true, retailMarkupEnabled: true, autoRoundCashEnabled: true }, maxMarkupCapPct: 15 },
    catalogue: [{ i: 'a', p: 80 }],
    priceOverrides: { a: { p: 90 } },
  });
  const resp = await handleAccept(context, fetchFn);
  assert.equal(resp.status, 200);
  assert.equal(calls.commits.length, 1);
  const orderWrite = calls.commits[0].writes[0];
  const items = orderWrite.update.fields.items.arrayValue.values;
  assert.equal(items[0].mapValue.fields.unitPrice.integerValue, '90'); // override wins over asset 80 / quote 50
});
test('handler: employee (both spellings) is view/progress only, cannot accept (Batch D)', async () => {
  for (const role of ['employee', 'pharmacy_employee']) {
    const { context, fetchFn, calls } = await handlerSetup({ role: { role, pharmacyId: 'ph1' } });
    assert.equal((await handleAccept(context, fetchFn)).status, 403, role);
    assert.equal(calls.commits.length, 0, role);
  }
});
test('handler: deactivated pharmacist (active:false) revoked, cannot accept (Batch D)', async () => {
  const { context, fetchFn, calls } = await handlerSetup({
    role: { role: 'pharmacist', pharmacyId: 'ph1', active: false } });
  assert.equal((await handleAccept(context, fetchFn)).status, 403);
  assert.equal(calls.commits.length, 0);
});
test('handler: missing commerceConfig doc uses client defaults and accepts', async () => {
  const { context, fetchFn, calls } = await handlerSetup({ role: { role: 'pharmacist', pharmacyId: 'ph1' } });
  assert.equal((await handleAccept(context, fetchFn)).status, 200);
  assert.equal(calls.commits.length, 1);
});

// Cost-price separation + anonymous-write rate limiting (2026-12-26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync } from 'node:crypto';
import {
  canSeePharmacyCost, mergeCostsIntoInventories, sanitizeCosts,
  splitInventoriesCost, stripCostKeys,
} from '../pharmacyCostPrivate.ts';
import {
  ANON_LIMITS, anonWriteConfig, handleAnonWrite, validateAnonWrite,
} from '../functions/_anonWriteCore.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('split strips every cost key and extracts sane costs only', () => {
  const { inventories, costs, hadLegacyCost } = splitInventoriesCost({
    a: { shelfUnits: 10, costPrice: 42.5, cost: 40, netUnitCostEgp: 39 },
    b: { shelfUnits: 5, costPrice: 'junk' },
    c: { shelfUnits: 1 },
  });
  assert.equal(hadLegacyCost, true);
  assert.deepEqual(inventories.a, { shelfUnits: 10 });
  assert.deepEqual(inventories.b, { shelfUnits: 5 });
  assert.deepEqual(costs, { a: { costPrice: 42.5, cost: 40, netUnitCostEgp: 39 } });
  assert.deepEqual(stripCostKeys({ x: 1, cost: 2 }), { x: 1 });
});

test('merge back is owner/manager display only; cost doc wins over legacy', () => {
  const merged = mergeCostsIntoInventories(
    { a: { shelfUnits: 10, costPrice: 1 } },
    { a: { costPrice: 42 } },
  );
  assert.equal(merged.a.costPrice, 42);
  assert.deepEqual(sanitizeCosts({ a: { costPrice: -5 }, b: { cost: 3 } }), { b: { cost: 3 } });
  assert.equal(canSeePharmacyCost('pharmacy_owner'), true);
  assert.equal(canSeePharmacyCost('pharmacy_manager'), true);
  for (const role of ['pharmacist', 'employee', 'pharmacy_employee', 'courier', 'admin', 'owner', 'customer', ''])
    assert.equal(canSeePharmacyCost(role), false, role);
});

test('rules: cost doc manager/owner strict, anon direct writes denied, PR65 promos kept', () => {
  const rules = read('../firestore.rules');
  const costBlock = rules.slice(rules.indexOf('match /commercePharmacyCostPrivate'));
  assert.match(costBlock, /allow get: if isPharmacyManagerOrOwnerStrict\(pharmacyId\);/);
  assert.match(costBlock, /allow list: if false;/);
  assert.match(costBlock, /keys\(\)\.hasOnly\(\['pharmacyId', 'costs', 'updatedAt'\]\)/);
  for (const col of ['surveyResponses', 'assessmentPairs', 'learningAnalytics']) {
    const block = rules.slice(rules.indexOf(`match /${col}/`));
    assert.match(block.slice(0, 400), /allow create, update: if false;/, col);
    assert.match(block.slice(0, 400), /allow read, delete: if isAdmin\(\);/, col);
  }
  // Warehouse purchase orders carry net cost: manager/owner or warehouse.
  const wh = rules.slice(rules.indexOf('match /commerceWarehouseOrders'));
  assert.match(wh.slice(0, 900), /isPharmacyManagerOrOwnerStrict\(resource\.data\.pharmacyId\)/);
  assert.doesNotMatch(wh.slice(0, 900), /isPharmacyMember\(/);
  // PR #65 discount enumeration fix must not regress.
  assert.match(rules, /match \/commercePromos\/\{code\}/);
  assert.match(rules, /allow get: if isSignedIn\(\)/);
});

test('clients call the endpoint, never direct anonymous creates', () => {
  const assessment = read('../assessmentWorkflow.ts');
  const research = read('../Research.tsx');
  assert.doesNotMatch(assessment, /addDoc|updateDoc/);
  assert.match(assessment, /kind: 'assessment-start'/);
  assert.match(assessment, /kind: 'assessment-complete'/);
  assert.match(assessment, /kind: 'analytics'/);
  assert.doesNotMatch(research, /addDoc\(collection\(db, 'surveyResponses'\)/);
  assert.match(research, /kind: 'survey'/);
  assert.match(research, /resFail/); // existing retry wording on 429
  const store = read('../dawayaCommerceStore.ts');
  // Cost doc requested only after access resolution.
  const resolveAt = store.indexOf('resolvePharmacyCostAccess(pharmacyId)\n    .then');
  const costSnapAt = store.indexOf('onSnapshot(\n        doc(db, COL_PHARMACY_COST');
  assert.ok(resolveAt > 0 && costSnapAt > resolveAt);
  assert.match(store, /writeBatch\(db\)/);
});

test('anon schema validation mirrors the old rules bounds', () => {
  assert.equal(validateAnonWrite({ kind: 'survey', name: 'Test User', age: 30, phase: 'p1', answers: { 0: 1 }, lang: 'ar' }).collection, 'surveyResponses');
  assert.throws(() => validateAnonWrite({ kind: 'survey', name: 'X', age: 30, phase: '', answers: {}, lang: 'ar' }));
  assert.throws(() => validateAnonWrite({ kind: 'survey', name: 'Test', age: 30, phase: '', answers: {}, lang: 'ar', admin: true }));
  assert.throws(() => validateAnonWrite({ kind: 'analytics', eventType: 'hack', topicId: 't' }));
  assert.throws(() => validateAnonWrite({ kind: 'assessment-start', topicId: 't', preScore: 11, preTotal: 10, pairSecret: 'a'.repeat(48) }));
  assert.equal(ANON_LIMITS.survey.perIp.limit, 5);
  assert.equal(ANON_LIMITS.assessment.perIp.limit, 20);
  assert.equal(ANON_LIMITS.analytics.perIp.limit, 120);
  assert.equal(anonWriteConfig({}), null);
  assert.equal(anonWriteConfig({ FIREBASE_PROJECT_ID: 'evil', FIREBASE_SERVICE_ACCOUNT_JSON: '{}', OTP_DB: { prepare() {} } }), null);
});

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    run: async () => db.prepare(sql).run(...params),
    _exec: () => db.prepare(sql).run(...params),
  });
  return { prepare: (sql) => wrap(sql), batch: async (stmts) => stmts.map((s) => s._exec()), _db: db };
}

test('endpoint: per-IP limit 429, hashed keys, assessment secret, fail-closed config', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const d1 = fakeD1();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: 'dawaya-staging-962ea', client_email: 'sa@example.com', private_key: pem,
    }),
    OTP_DB: d1,
    OTP_SIGNING_SECRET: 'test-secret-that-is-at-least-32-chars-long!!',
  };
  const created = [];
  let pairDoc = null;
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (new URL(u).hostname === 'oauth2.googleapis.com')
      return Response.json({ access_token: 'tok', expires_in: 3600 });
    if (u.endsWith(':commit')) {
      const body = JSON.parse(opts.body);
      pairDoc.data.status = 'completed';
      return Response.json({ writeResults: [{}] });
    }
    if (opts.method === 'POST') {
      const body = JSON.parse(opts.body);
      created.push({ url: u, fields: body.fields });
      return Response.json({ name: `${u}/doc-${created.length}` });
    }
    // GET assessment pair
    return Response.json({
      name: 'projects/p/databases/(default)/documents/assessmentPairs/doc-1',
      updateTime: '2026-12-26T00:00:00Z',
      fields: {
        status: { stringValue: pairDoc.data.status },
        pairSecret: { stringValue: 'a'.repeat(48) },
        preScore: { integerValue: '2' },
      },
    });
  };
  const call = (body, ip = '203.0.113.7') => handleAnonWrite({
    request: new Request('https://dawaya.online/api/public-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://dawaya.online', 'cf-connecting-ip': ip },
      body: JSON.stringify(body),
    }),
    env,
  }, fetchFn);

  const survey = { kind: 'survey', name: 'Test User', age: 30, phase: 'p1', answers: { 0: 1 }, lang: 'ar' };
  for (let i = 0; i < 5; i++) assert.equal((await call(survey)).status, 200, `survey ${i}`);
  const sixth = await call(survey);
  assert.equal(sixth.status, 429);
  assert.ok(Number(sixth.headers.get('Retry-After')) > 0);
  assert.equal((await call(survey, '198.51.100.9')).status, 200); // other IP unaffected
  assert.equal(created.length, 6);
  assert.ok(created[0].fields.createdAt.timestampValue, 'server timestamp');

  // No raw IP anywhere in D1.
  const keys = d1._db.prepare('SELECT key FROM otp_counters').all().map((r) => r.key);
  assert.ok(keys.length > 0 && keys.every((k) => !k.includes('203.0.113.7')));

  // Assessment start + complete with wrong then right secret.
  const start = await call({ kind: 'assessment-start', topicId: 't1', preScore: 2, preTotal: 10, pairSecret: 'a'.repeat(48) });
  assert.equal(start.status, 200);
  pairDoc = { data: { status: 'started' } };
  const wrong = await call({ kind: 'assessment-complete', id: 'doc-1', pairSecret: 'b'.repeat(48), postScore: 9, postTotal: 10 });
  assert.equal(wrong.status, 403);
  const right = await call({ kind: 'assessment-complete', id: 'doc-1', pairSecret: 'a'.repeat(48), postScore: 9, postTotal: 10 });
  assert.equal(right.status, 200);

  // Invalid schema never writes; missing D1 fails closed 503.
  assert.equal((await call({ kind: 'analytics', eventType: 'hack', topicId: 't' })).status, 400);
  const noDb = await handleAnonWrite({
    request: new Request('https://dawaya.online/api/public-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://dawaya.online' },
      body: JSON.stringify({ kind: 'analytics', eventType: 'lesson_start', topicId: 't' }),
    }),
    env: { ...env, OTP_DB: undefined },
  }, fetchFn);
  assert.equal(noDb.status, 503);
});

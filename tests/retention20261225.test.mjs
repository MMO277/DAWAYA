// Retention/storage (2026-12-25): server-side 24h deletion of order
// chat + Rx content, Rx image stored once, truthful wording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import {
  RETENTION_MS, retentionExpiryFrom, planOrderChatPurge,
  planRxThreadPurge, planPaymentProofPurge, retentionSecretOk, dueQuery,
} from '../functions/_retentionCore.js';
import { planRxCreate, validateRxCreateBody } from '../functions/_orderCreateCore.js';
import { onRequestPost } from '../functions/api/maintenance/retention-cleanup.js';

const NOW = 1_800_000_000_000;
const H = 60 * 60 * 1000;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('expiry stamp is now + 24h', () => {
  assert.equal(retentionExpiryFrom(NOW), NOW + RETENTION_MS);
});

test('order chat: not due before expiry, whole chat purged after, stamp deleted', () => {
  const order = {
    chatExpiresAt: NOW + H,
    chat: [{ sender: 'patient', text: 'x', sentAt: NOW - H }],
  };
  assert.equal(planOrderChatPurge(order, NOW), null);
  const plan = planOrderChatPurge({ ...order, chatExpiresAt: NOW - 1, chat: [{ sender: 'patient', text: 'x', sentAt: NOW - 25 * H }] }, NOW);
  assert.equal(plan.purgedMessages, 1);
  assert.deepEqual(plan.patch.chat, []);
  assert.equal(plan.patch.chatContentPurgedAt, NOW);
  assert.deepEqual(plan.deleteFields, ['chatExpiresAt']);
});

test('order chat: fresh message with stale stamp re-stamps, purges nothing', () => {
  const plan = planOrderChatPurge({
    chatExpiresAt: NOW - H,
    chat: [{ sender: 'patient', text: 'new', sentAt: NOW - H }],
  }, NOW);
  assert.equal(plan.restamped, true);
  assert.equal(plan.purgedMessages, 0);
  assert.equal(plan.patch.chatExpiresAt, NOW - H + RETENTION_MS);
});

test('order chat legacy (no stamp): only messages older than 24h purged, then stamped', () => {
  const plan = planOrderChatPurge({
    chat: [
      { sender: 'patient', text: 'old', sentAt: NOW - 25 * H },
      { sender: 'pharmacist', text: 'new', sentAt: NOW - H },
      { sender: 'patient', text: 'no-stamp' },
    ],
  }, NOW);
  assert.equal(plan.purgedMessages, 1);
  assert.equal(plan.keptMessages, 2);
  assert.equal(plan.patch.chatExpiresAt, NOW - H + RETENTION_MS);
  assert.equal(planOrderChatPurge({ chat: [] }, NOW), null);
  assert.equal(planOrderChatPurge({}, NOW), null);
  assert.equal(planOrderChatPurge(null, NOW), null);
});

test('rx: image + messages purged 24h after last activity, metadata kept', () => {
  const plan = planRxThreadPurge({
    retentionExpiresAt: NOW - 1, updatedAt: NOW - 25 * H,
    prescriptionImageUrl: 'data:image/jpeg;base64,AAAA',
    status: 'quoted', quotedTotalEgp: 120, items: [{ medId: 'eg-1' }],
    messages: [{ sender: 'patient', text: 'x', sentAt: NOW - 25 * H }],
  }, NOW);
  assert.equal(plan.purgedImage, true);
  assert.deepEqual(plan.deleteFields, ['prescriptionImageUrl', 'retentionExpiresAt']);
  assert.deepEqual(plan.patch.messages, []);
  assert.equal('status' in plan.patch, false);
  assert.equal('items' in plan.patch, false);
});

test('rx: active thread with due stamp is re-stamped, never purged', () => {
  const plan = planRxThreadPurge({
    retentionExpiresAt: NOW - H, updatedAt: NOW - H,
    prescriptionImageUrl: 'data:image/jpeg;base64,AAAA',
    messages: [{ sender: 'pharmacist', text: 'reply', sentAt: NOW - H }],
  }, NOW);
  assert.equal(plan.restamped, true);
  assert.equal(plan.purgedMessages, 0);
  assert.equal(plan.patch.retentionExpiresAt, NOW - H + RETENTION_MS);
});

test('rx legacy (no stamp): due 24h after last activity; no timestamps = keep', () => {
  const fresh = {
    updatedAt: NOW - H, prescriptionImageUrl: 'data:image/jpeg;base64,AAAA',
    messages: [{ sender: 'patient', text: 'x', sentAt: NOW - H }],
  };
  assert.equal(planRxThreadPurge(fresh, NOW).restamped, true);
  assert.equal(planRxThreadPurge({ ...fresh, updatedAt: NOW - 25 * H, messages: [{ sender: 'patient', text: 'x', sentAt: NOW - 25 * H }] }, NOW).purgedImage, true);
  assert.equal(planRxThreadPurge({ messages: [{ sender: 'patient', text: 'x' }] }, NOW), null);
  assert.equal(planRxThreadPurge({ messages: [], contentPurgedAt: NOW }, NOW), null);
});

test('payment proof: image purged only after 24h post-settlement expiry; metadata kept', () => {
  const confirmed = {
    orderId: 'o1', pharmacyId: 'ph1', patientUid: 'pat1', method: 'instapay',
    amountDue: 135, imageDataUrl: 'data:image/jpeg;base64,AAAA', status: 'confirmed',
    submittedAt: NOW - 25 * H, confirmedAt: NOW - 24 * H, expiresAt: NOW, updatedAt: NOW - 24 * H,
  };
  const plan = planPaymentProofPurge(confirmed, NOW);
  assert.equal(plan.purgedImage, true);
  assert.deepEqual(plan.deleteFields, ['imageDataUrl', 'expiresAt']);
  assert.equal(plan.patch.imagePurgedAt, NOW);
  assert.equal('status' in plan.patch, false, 'metadata/status kept');
  assert.equal('amountDue' in plan.patch, false);
  // Not before expiry, never for submitted, rejected already has no image.
  assert.equal(planPaymentProofPurge({ ...confirmed, expiresAt: NOW + 1 }, NOW), null);
  assert.equal(planPaymentProofPurge({ ...confirmed, status: 'submitted', expiresAt: NOW - H }, NOW), null);
  assert.equal(planPaymentProofPurge({ ...confirmed, status: 'rejected', imageDataUrl: undefined, expiresAt: NOW - H }, NOW), null);
  assert.equal(planPaymentProofPurge({ ...confirmed, status: 'needs_clearer', expiresAt: NOW - H }, NOW), null);
  assert.equal(planPaymentProofPurge(null, NOW), null);
});

test('secret: fail closed when unset/short, exact match only', async () => {
  const secret = 'x'.repeat(40);
  assert.equal(await retentionSecretOk(secret, ''), false);
  assert.equal(await retentionSecretOk('short', 'short'), false);
  assert.equal(await retentionSecretOk(secret, secret), true);
  assert.equal(await retentionSecretOk('y'.repeat(40), secret), false);
  assert.equal(await retentionSecretOk('', secret), false);
});

test('due query targets the expiry field, bounded', () => {
  const q = dueQuery('commerceOrders', 'chatExpiresAt', NOW, 50);
  assert.equal(q.structuredQuery.from[0].collectionId, 'commerceOrders');
  assert.equal(q.structuredQuery.where.fieldFilter.op, 'LESS_THAN_OR_EQUAL');
  assert.equal(q.structuredQuery.limit, 50);
});

test('rx create: image stored once (not duplicated in messages), stamped, capped', () => {
  const img = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
  const { thread } = planRxCreate({
    uid: 'pat1', now: NOW, threadId: 'RX-1', partner: null,
    commercePharmacy: { verificationStatus: 'verified', partnershipStatus: 'active', name: 'صيدلية' },
    input: { pharmacyId: 'ph1', patientName: 'مريض', text: '', imageDataUrl: img },
  });
  assert.equal(thread.prescriptionImageUrl, img);
  assert.equal(thread.messages[0].imageDataUrl, undefined);
  assert.equal(thread.retentionExpiresAt, NOW + RETENTION_MS);
  assert.throws(() => validateRxCreateBody({
    pharmacyId: 'ph1', imageDataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(400001),
  }), (e) => e.code === 'INVALID_INPUT');
});

test('endpoint: fail-closed secret, purges due docs via one commit, counts only', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const secret = 's'.repeat(48);
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    RETENTION_CLEANUP_SECRET: secret,
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@dawaya-staging-962ea.iam.gserviceaccount.com',
      private_key: pem, project_id: 'dawaya-staging-962ea',
    }),
  };
  const realNow = Date.now();
  const enc = (v) => ({ integerValue: String(v) });
  const orderDoc = {
    name: 'projects/dawaya-staging-962ea/databases/(default)/documents/commerceOrders/o1',
    updateTime: '2026-12-25T00:00:00Z',
    fields: {
      patientUid: { stringValue: 'pat1' }, pharmacyId: { stringValue: 'ph1' },
      chatExpiresAt: enc(realNow - H), updatedAt: enc(realNow - 25 * H),
      chat: { arrayValue: { values: [{ mapValue: { fields: {
        sender: { stringValue: 'patient' }, text: { stringValue: 'secret-text' },
        sentAt: enc(realNow - 25 * H),
      } } }] } },
    },
  };
  const rxDoc = {
    name: 'projects/dawaya-staging-962ea/databases/(default)/documents/commerceRxThreads/rx1',
    updateTime: '2026-12-25T00:00:00Z',
    fields: {
      retentionExpiresAt: enc(realNow - H), updatedAt: enc(realNow - 25 * H),
      prescriptionImageUrl: { stringValue: 'data:image/jpeg;base64,AAAA' },
      status: { stringValue: 'quoted' },
      messages: { arrayValue: { values: [{ mapValue: { fields: {
        sender: { stringValue: 'patient' }, text: { stringValue: 'rx-text' },
        sentAt: enc(realNow - 25 * H),
      } } }] } },
    },
  };
  const proofDoc = {
    name: 'projects/dawaya-staging-962ea/databases/(default)/documents/commerceOrderPaymentProofs/o1',
    updateTime: '2026-12-25T00:00:00Z',
    fields: {
      orderId: { stringValue: 'o1' }, status: { stringValue: 'confirmed' },
      imageDataUrl: { stringValue: 'data:image/jpeg;base64,PROOFSECRET' },
      expiresAt: enc(realNow - H), confirmedAt: enc(realNow - 25 * H),
      amountDue: enc(135), updatedAt: enc(realNow - 25 * H),
    },
  };
  let commitBody = null;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('https://oauth2.googleapis.com/')) return Response.json({ access_token: 'tok', expires_in: 3600 });
    if (u.endsWith(':runQuery')) {
      const body = JSON.parse(opts.body);
      const col = body.structuredQuery.from[0].collectionId;
      const field = body.structuredQuery.where.fieldFilter.field.fieldPath;
      const doc = col === 'commerceOrders' && field === 'chatExpiresAt' ? orderDoc
        : col === 'commerceRxThreads' && field === 'retentionExpiresAt' ? rxDoc
        : col === 'commerceOrderPaymentProofs' && field === 'expiresAt' ? proofDoc : null;
      return Response.json(doc ? [{ document: doc }] : []);
    }
    if (u.includes('/documents/commerceOrderChats/')) return new Response('{}', { status: 404 });
    if (u.endsWith(':commit')) { commitBody = JSON.parse(opts.body); return Response.json({}); }
    throw new Error(`unexpected fetch ${u}`);
  };
  try {
    const req = (headers) => new Request('https://dawaya-staging.pages.dev/api/maintenance/retention-cleanup', { method: 'POST', headers });
    assert.equal((await onRequestPost({ request: req({}), env })).status, 401);
    assert.equal((await onRequestPost({ request: req({ 'x-retention-secret': secret }), env: { ...env, RETENTION_CLEANUP_SECRET: '' } })).status, 401);
    const resp = await onRequestPost({ request: req({ 'x-retention-secret': secret }), env });
    assert.equal(resp.status, 200);
    const out = await resp.json();
    assert.deepEqual(
      { o: out.purgedOrderChats, r: out.purgedRxThreads, m: out.purgedMessages, i: out.purgedImages },
      { o: 0, r: 1, m: 2, i: 1 },
    );
    assert.equal(out.purgedPaymentProofImages, 1);
    assert.equal(out.migratedOrderChats, 1);
    assert.equal(JSON.stringify(out).includes('secret-text'), false);
    assert.equal(JSON.stringify(out).includes('PROOFSECRET'), false);
    assert.equal(commitBody.writes.length, 3);
    const masks = commitBody.writes.map((w) => w.updateMask.fieldPaths.join(','));
    assert.ok(masks.some((m) => m.includes('chat') && m.includes('chatExpiresAt')));
    assert.ok(masks.some((m) => m.includes('messages') && m.includes('prescriptionImageUrl')));
    assert.ok(masks.some((m) => m.includes('imageDataUrl') && m.includes('expiresAt') && m.includes('imagePurgedAt')));
    assert.ok(commitBody.writes.every((w) => w.currentDocument.updateTime));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('wording: no false encryption claim; deletion claim names server + last message', () => {
  for (const f of ['DawayaUnifiedCommerceHub.tsx', 'DawayaPharmacyOpsSuite.tsx']) {
    const src = read(f);
    assert.equal(src.includes('مشفّرة'), false, f);
    assert.match(src, /يُحذف محتواها من الخادم بعد 24 ساعة من آخر رسالة/);
  }
  const rules = read('firestore.rules');
  assert.match(rules, /retentionExpiryOk/);
  assert.match(rules, /m\.sentAt <= request\.time\.toMillis\(\) \+ 300000/);
  const wf = read('.github/workflows/retention-cleanup.yml');
  assert.match(wf, /RETENTION_CLEANUP_ENABLED/);
  assert.match(wf, /cron: "17 \* \* \* \*"/);
});

// Chat separation (2026-12-27): patient–pharmacy order messages live in
// commerceOrderChats/{orderId}, never inside the courier-readable order
// document. Covers the server create plan, the pure merge/append helpers,
// retention purge + legacy migration, push planning from the chat doc,
// and the rules/store wiring (static, same style as sibling suites).
// The adversarial role matrix itself lives in
// tests/firestore-rules-reconciled.test.mjs (emulator).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planOrderCreate } from '../functions/_orderCreateCore.js';
import {
  RETENTION_MS, planOrderChatPurge, planLegacyOrderChatMigration,
} from '../functions/_retentionCore.js';
import { planOrderChatSweep, planOrderSweep, chatDedupeKey } from '../functions/_pushCore.js';
import {
  ORDER_CHAT_COLLECTION, ORDER_CHAT_FIELDS,
  mergeOrderChatMessages, newOrderChatMessages,
} from '../orderChatDoc.ts';

const NOW = 1_800_000_000_000;
const H = 60 * 60 * 1000;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('server create: order document carries no chat; chat doc is bound + stamped', () => {
  const { order, chat } = planOrderCreate({
    uid: 'pat1', now: NOW, orderId: 'DW-TEST1',
    input: {
      pharmacyId: 'ph1', patientName: 'عميل', paymentMethod: 'cash',
      items: [{ medId: 'a', unit: 'box', qty: 1 }],
    },
    commercePharmacy: {
      verificationStatus: 'verified', partnershipStatus: 'active',
      name: 'صيدلية', deliveryFee: 20, unitRules: {},
      paymentMethods: { cash: true, vodafone_cash: false, instapay: false },
    },
    partner: null,
    config: { salesSettings: { acceptingOrders: true, cashOnDeliveryEnabled: true, minimumOrderEgp: 0, deliveryFeeOverrideEgp: null }, featureFlags: { promoCodesEnabled: true } },
    catalogue: { a: { name: 'باراسيتامول', ingredient: 'paracetamol', price: 50, form: 'tablet', route: 'oral', strength: '500mg', category: 'analgesics_antipyretics' } },
    promo: null, promoRedemptionCount: 0, paymentPrivate: null,
    prescriptionThread: null, assistantEnabled: false,
    contact: { phone: '01012345678', address: 'شارع' }, phoneVerified: false,
    trustGate: null, fingerprint: 'fp1',
  });
  assert.equal('chat' in order, false, 'courier-readable order doc has no chat');
  assert.equal('chatExpiresAt' in order, false);
  assert.equal(chat.orderId, 'DW-TEST1');
  assert.equal(chat.patientUid, 'pat1');
  assert.equal(chat.pharmacyId, 'ph1');
  assert.equal(chat.messages.length, 1);
  assert.equal(chat.messages[0].sender, 'patient');
  assert.equal(chat.chatExpiresAt, NOW + RETENTION_MS);
  // The handler commits both documents atomically.
  const core = read('functions/_orderCreateCore.js');
  assert.match(core, /commerceOrderChats\/\$\{orderId\}/);
  assert.match(core, /currentDocument: \{ exists: false \}/);
});

test('merge: chat doc wins, legacy + optimistic merge by identity, purge never resurrects', () => {
  const m1 = { id: 'm1', sender: 'patient', text: 'a', sentAt: NOW - 2 * H };
  const m2 = { id: 'm2', sender: 'pharmacist', text: 'b', sentAt: NOW - H };
  const m3 = { id: 'm3', sender: 'patient', text: 'c', sentAt: NOW };
  assert.deepEqual(
    mergeOrderChatMessages({ chatDoc: { messages: [m1, m2] }, legacy: [m1], local: [m1, m2, m3] })
      .map((m) => m.id),
    ['m1', 'm2', 'm3']);
  assert.deepEqual(
    mergeOrderChatMessages({ legacy: [m2, m1] }).map((m) => m.id), ['m1', 'm2'],
    'legacy-only fallback keeps history, sorted');
  assert.deepEqual(
    mergeOrderChatMessages({
      chatDoc: { messages: [], chatContentPurgedAt: NOW - H },
      legacy: [m1, m2], local: [m1, m2, m3],
    }).map((m) => m.id),
    ['m3'], 'purged content stays deleted on a stale device');
  assert.deepEqual(
    mergeOrderChatMessages({
      chatDoc: { messages: [m2], chatContentPurgedAt: NOW },
      legacy: [m1, m2], local: [m1, m2],
    }).map((m) => m.id),
    ['m2'], 'partial purge keeps the messages the server kept');
  assert.deepEqual(newOrderChatMessages([m1, m2], [m1, m2, m3]).map((m) => m.id), ['m3']);
  assert.deepEqual(newOrderChatMessages([m1], [m1]), []);
  assert.equal(ORDER_CHAT_COLLECTION, 'commerceOrderChats');
  assert.ok(ORDER_CHAT_FIELDS.includes('chat'));
});

test('retention: chat document purged 24h after last message, metadata kept', () => {
  const chatDoc = {
    orderId: 'o1', patientUid: 'pat1', pharmacyId: 'ph1',
    chatExpiresAt: NOW - 1,
    messages: [{ sender: 'patient', text: 'x', sentAt: NOW - 25 * H }],
  };
  const plan = planOrderChatPurge(chatDoc, NOW);
  assert.deepEqual(plan.patch.messages, []);
  assert.equal(plan.patch.chatContentPurgedAt, NOW);
  assert.deepEqual(plan.deleteFields, ['chatExpiresAt']);
  assert.equal('patientUid' in plan.patch, false);
  // Fresh message + stale stamp re-stamps instead of purging.
  const restamp = planOrderChatPurge(
    { ...chatDoc, messages: [{ sender: 'patient', text: 'x', sentAt: NOW - H }] }, NOW);
  assert.equal(restamp.restamped, true);
  assert.equal(restamp.patch.chatExpiresAt, NOW - H + RETENTION_MS);
});

test('retention: legacy order chat migrates fresh, deletes expired, strips order', () => {
  const order = {
    id: 'o1', patientUid: 'pat1', pharmacyId: 'ph1',
    chat: [
      { id: 'old', sender: 'patient', text: 'expired', sentAt: NOW - 25 * H },
      { id: 'new', sender: 'pharmacist', text: 'fresh', sentAt: NOW - H },
    ],
  };
  const plan = planLegacyOrderChatMigration(order, null, NOW);
  assert.deepEqual(plan.chatDoc.messages.map((m) => m.id), ['new']);
  assert.equal(plan.chatDoc.orderId, 'o1');
  assert.equal(plan.chatDoc.chatExpiresAt, NOW - H + RETENTION_MS);
  assert.equal(plan.migratedMessages, 1);
  assert.equal(plan.purgedMessages, 1);
  assert.deepEqual(plan.orderDeleteFields, ['chat', 'chatExpiresAt', 'chatClearedAt']);
  // Merge with an existing chat doc dedupes by message identity.
  const merged = planLegacyOrderChatMigration(order, {
    orderId: 'o1', patientUid: 'pat1', pharmacyId: 'ph1', createdAt: NOW - 2 * H,
    messages: [{ id: 'new', sender: 'pharmacist', text: 'fresh', sentAt: NOW - H }],
  }, NOW);
  assert.equal(merged.chatDoc.messages.length, 1);
  assert.equal(merged.migratedMessages, 0);
  assert.equal(merged.chatDocExists, true);
  // Nothing legacy / unbound order = no plan.
  assert.equal(planLegacyOrderChatMigration({ id: 'o1', chat: [] }, null, NOW), null);
  assert.equal(planLegacyOrderChatMigration({ chat: order.chat }, null, NOW), null);
  // Endpoint scans recent orders + chat docs, counts only.
  const endpoint = read('functions/api/maintenance/retention-cleanup.js');
  assert.match(endpoint, /dueQuery\('commerceOrderChats', 'chatExpiresAt', now\)/);
  assert.match(endpoint, /planLegacyOrderChatMigration/);
  assert.match(endpoint, /migratedOrderChats/);
});

test('push: chat planned from the chat doc, generic copy, stale order still notifies', () => {
  const chatDoc = {
    orderId: 'o1', patientUid: 'pat1', pharmacyId: 'ph1',
    messages: [{ id: 'm1', sender: 'pharmacist', text: 'secret', sentAt: NOW - 1000 }],
  };
  const planned = planOrderChatSweep(chatDoc, NOW);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].audience, 'patient');
  assert.equal(planned[0].dedupeKey, chatDedupeKey('o1', chatDoc.messages[0]));
  assert.ok(!JSON.stringify(planned).includes('secret'));
  // Chat sends no longer bump the order doc: a fresh message on an old
  // order still plans exactly the chat push, no status push.
  const order = {
    id: 'o1', status: 'ready', patientUid: 'pat1', pharmacyId: 'ph1',
    createdAt: NOW - 5 * H, updatedAt: NOW - 5 * H,
  };
  assert.deepEqual(
    planOrderSweep(order, NOW, undefined, chatDoc.messages).map((p) => p.kind), ['chat']);
  const core = read('functions/_pushCore.js');
  assert.match(core, /commerceOrderChats\/\$\{encodeURIComponent\(input\.orderId\)\}/);
  assert.match(core, /recentQuery\('commerceOrderChats'\)/);
});

test('rules: chat doc is patient + assigned pharmacy only; order doc rejects chat writes', () => {
  const rules = read('firestore.rules');
  const start = rules.indexOf('match /commerceOrderChats/{orderId}');
  assert.ok(start > 0, 'chat collection match exists');
  const block = rules.slice(start, rules.indexOf('match /commerceRxThreads', start));
  assert.match(block, /resource\.data\.patientUid == request\.auth\.uid/);
  assert.match(block, /canAccessPharmacyTenantStrict\(resource\.data\)/);
  assert.match(block, /isPharmacyDeciderStrict/);
  assert.match(block, /appendOnlyMessages\(resource\.data\.get\('messages', \[\]\)/);
  assert.match(block, /orderDocForContact\(orderId\)\.get\('patientUid', ''\)/);
  assert.match(block, /allow delete: if false/);
  assert.equal(/courier|isAdmin/.test(block.replace(/\/\/[^\n]*/g, '')), false,
    'no courier/admin branch in chat rules');
  // Neither patient nor pharmacy order update may touch chat fields.
  const patientUpdate = rules.slice(
    rules.indexOf('function patientOrderUpdate()'),
    rules.indexOf('function pharmacyOrderUpdate()'));
  assert.equal(patientUpdate.replace(/\/\/[^\n]*/g, '').includes("'chat'"), false);
  const pharmacyUpdate = rules.slice(
    rules.indexOf('function pharmacyOrderUpdate()'),
    rules.indexOf('function courierOrderUpdate()'));
  assert.equal(/'chat',/.test(pharmacyUpdate), false);
});

test('store: chat never written to commerceOrders; courier gets no chat listener', () => {
  const store = read('dawayaCommerceStore.ts');
  assert.match(store, /for \(const f of ORDER_CHAT_FIELDS\) delete payload\[f\]/);
  assert.match(store, /appendOrderChatMessages\(ord, authored, now\)/);
  assert.match(store, /collection\(db, COL_ORDER_CHATS\)/);
  assert.match(store, /chatScopes\.push\(\{ field: 'pharmacyId', value: pharmacyId \}\)/);
  assert.equal(/chatScopes\.push\(\{ field: 'courierUid'/.test(store), false);
  assert.match(store, /role === 'courier' && ord\.patientUid !== uid/);
  const acceptance = read('pharmacyOrderAcceptance.ts');
  assert.equal(/chat: \[/.test(acceptance), false, 'acceptance patch carries no chat array');
  assert.match(acceptance, /chatMessage/);
  const indexes = JSON.parse(read('firestore.indexes.json'));
  const chatIndexes = indexes.indexes.filter((i) => i.collectionGroup === 'commerceOrderChats');
  assert.deepEqual(
    chatIndexes.map((i) => i.fields[0].fieldPath).sort(), ['patientUid', 'pharmacyId']);
});

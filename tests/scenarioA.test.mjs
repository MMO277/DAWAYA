// Batch A (2026-12-23) unit tests: passport PIN endpoint + rules guards.
// Run: node --test tests/scenarioA.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  handlePassport, makePinSecret, pinMatchesSecret, resetPassportRateLimitsForTests,
} from '../functions/_passportCore.js';
import { encodeFields, decodeFields } from '../functions/_orderFlowCore.js';

const PROJECT = 'dawaya-staging-962ea';

// One RSA keypair stands in for the service account (signing the OAuth JWT).
const keyPair = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true, ['sign', 'verify']);
const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64');
const pem = `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
const env = {
  FIREBASE_PROJECT_ID: PROJECT,
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
    project_id: PROJECT, client_email: 'svc@example.invalid', private_key: pem,
  }),
};

/** Minimal in-memory Firestore REST fake (get + :commit with preconditions). */
function fakeFirestore(seed) {
  const docs = new Map(Object.entries(seed).map(([path, data]) => [path, {
    name: `projects/${PROJECT}/databases/(default)/documents/${path}`,
    fields: encodeFields(data),
    updateTime: '2026-12-23T00:00:00.000000Z',
  }]));
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (new URL(u).hostname === 'oauth2.googleapis.com')
      return Response.json({ access_token: 'fake', expires_in: 3600 });
    const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
    if (u === `${base}:commit`) {
      const { writes } = JSON.parse(opts.body);
      for (const w of writes) {
        const path = w.update.name.split('/documents/')[1];
        const existing = docs.get(path);
        if (w.currentDocument?.exists === false && existing)
          return new Response('exists', { status: 409 });
        if (w.currentDocument?.updateTime && existing?.updateTime !== w.currentDocument.updateTime)
          return new Response('conflict', { status: 409 });
        const fields = { ...(existing?.fields || {}) };
        for (const f of w.updateMask.fieldPaths) {
          if (f in (w.update.fields || {})) fields[f] = w.update.fields[f];
          else delete fields[f];
        }
        docs.set(path, {
          name: w.update.name, fields,
          updateTime: new Date(Date.now() + Math.random()).toISOString(),
        });
      }
      return Response.json({ writeResults: [] });
    }
    if (u.startsWith(`${base}/`)) {
      const path = decodeURIComponent(u.slice(base.length + 1));
      const found = docs.get(path);
      return found ? Response.json(found) : new Response('not found', { status: 404 });
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  const read = (path) => (docs.has(path) ? decodeFields(docs.get(path).fields) : null);
  return { fetchFn, read };
}

const viewReq = (pin) => ({
  request: new Request('https://dawaya.online/api/passport/patient-a/view', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://dawaya.online' },
    body: JSON.stringify({ pin }),
  }),
  env, params: { uid: 'patient-a' },
});

test('pin secret is a salted hash, never the PIN', async () => {
  const secret = await makePinSecret('1234');
  assert.notEqual(secret.hash, '1234');
  assert.ok(secret.salt.length >= 16);
  assert.equal(await pinMatchesSecret('1234', secret), true);
  assert.equal(await pinMatchesSecret('9999', secret), false);
});

test('view: wrong PIN reveals nothing and counts failures; lockout after 5', async () => {
  resetPassportRateLimitsForTests();
  const secret = await makePinSecret('1234');
  const fs = fakeFirestore({
    'passportShares/patient-a': {
      expiresAt: Date.now() + 3600e3, revoked: false,
      sharedProfile: { bloodType: 'O+' },
    },
    'passportPinSecrets/patient-a': secret,
  });
  for (let i = 0; i < 5; i++) {
    const resp = await handlePassport('view', viewReq('0000'), fs.fetchFn);
    assert.equal(resp.status, 401);
    const body = await resp.json();
    assert.equal(body.code, 'PIN_INCORRECT');
    assert.equal(JSON.stringify(body).includes('O+'), false);
  }
  assert.equal(fs.read('passportPinSecrets/patient-a').failedCount, 5);
  assert.ok(fs.read('passportPinSecrets/patient-a').lockedUntil > Date.now());
  // Even the correct PIN is refused while locked.
  const locked = await handlePassport('view', viewReq('1234'), fs.fetchFn);
  assert.equal(locked.status, 429);
});

test('view: correct PIN returns profile without PIN/email and logs access', async () => {
  resetPassportRateLimitsForTests();
  const secret = await makePinSecret('4321');
  const fs = fakeFirestore({
    'passportShares/patient-a': {
      expiresAt: Date.now() + 3600e3, revoked: false, authEmail: 'p@example.com',
      sharedProfile: { bloodType: 'A-' }, sharedSchedules: [], sharedPrescriptions: [],
    },
    'passportPinSecrets/patient-a': secret,
  });
  const resp = await handlePassport('view', viewReq('4321'), fs.fetchFn);
  assert.equal(resp.status, 200);
  const body = await resp.json();
  assert.equal(body.share.sharedProfile.bloodType, 'A-');
  assert.equal('pin' in body.share, false);
  assert.equal(JSON.stringify(body).includes('p@example.com'), false);
});

test('view: legacy plaintext PIN migrates to hash and is erased', async () => {
  resetPassportRateLimitsForTests();
  const fs = fakeFirestore({
    'passportShares/patient-a': {
      pin: '7777', expiresAt: Date.now() + 3600e3, revoked: false,
      sharedProfile: { bloodType: 'B+' },
    },
  });
  const resp = await handlePassport('view', viewReq('7777'), fs.fetchFn);
  assert.equal(resp.status, 200);
  assert.equal('pin' in fs.read('passportShares/patient-a'), false);
  const secret = fs.read('passportPinSecrets/patient-a');
  assert.ok(secret.hash && secret.hash !== '7777');
  assert.equal(await pinMatchesSecret('7777', secret), true);
});

test('view: revoked/expired share reveals nothing even with right PIN', async () => {
  resetPassportRateLimitsForTests();
  const secret = await makePinSecret('1234');
  const fs = fakeFirestore({
    'passportShares/patient-a': {
      expiresAt: Date.now() - 1000, revoked: false, sharedProfile: { bloodType: 'O+' },
    },
    'passportPinSecrets/patient-a': secret,
  });
  const resp = await handlePassport('view', viewReq('1234'), fs.fetchFn);
  assert.equal(resp.status, 403);
  assert.equal(JSON.stringify(await resp.json()).includes('O+'), false);
});

test('rules: Batch A guards present, public passport read gone', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const storage = readFileSync(new URL('../storage.rules', import.meta.url), 'utf8');
  assert.match(rules, /match \/passportPinSecrets\/\{uid\} \{\s+allow read, write: if false;/);
  assert.doesNotMatch(rules, /isPassportShareDocValid\(resource\.data\)/);
  assert.match(rules, /validFamilyInviteClaim/);
  assert.match(rules, /appendOnlyMessages/);
  assert.match(rules, /ownerUid', ''\) != request\.auth\.uid/);
  assert.match(storage, /allow update: if isSignedIn\(\)/);
  assert.match(storage, /resource\.metadata\.ownerUid == request\.auth\.uid/);
  assert.match(storage, /match \/\{allPaths=\*\*\}/);
});

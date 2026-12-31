import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  handlePasswordReset, lookupRegisteredEmail, passwordResetConfig, RESET_LIMITS,
} from '../functions/_passwordResetCore.js';

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    run: async () => db.prepare(sql).run(...params),
    _exec: () => db.prepare(sql).run(...params),
  });
  return {
    prepare: (sql) => wrap(sql),
    batch: async (stmts) => stmts.map((s) => s._exec()),
    _db: db,
  };
}

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });

function envWith(db) {
  return {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_WEB_API_KEY: 'test-web-key',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@example.com', private_key: pem,
      project_id: 'dawaya-staging-962ea',
    }),
    OTP_DB: db,
  };
}

function fakeFetch(usersByEmail, calls) {
  return async (url, opts = {}) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('oauth2.googleapis.com/token'))
      return Response.json({ access_token: 'tok', expires_in: 3600 });
    if (u.includes('accounts:lookup')) {
      const email = JSON.parse(opts.body).email[0];
      const user = usersByEmail[email];
      return Response.json(user ? { users: [user] } : {});
    }
    if (u.includes('accounts:sendOobCode'))
      return Response.json({ email: JSON.parse(opts.body).email });
    return new Response('{}', { status: 404 });
  };
}

const ctx = (env, email, ip = '203.0.113.9') => ({
  request: new Request('https://dawaya.online/api/auth/password-reset', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://dawaya.online',
      'cf-connecting-ip': ip,
    },
    body: JSON.stringify({ email }),
  }),
  env,
  waitUntil: () => {},
});

const passwordUser = { localId: 'u1', providerUserInfo: [{ providerId: 'password' }] };
const googleUser = { localId: 'u2', providerUserInfo: [{ providerId: 'google.com' }] };

test('config fails closed without project, service account, D1 or web key', () => {
  const db = fakeD1();
  assert.ok(passwordResetConfig(envWith(db), { requireWebKey: true }));
  for (const key of ['FIREBASE_PROJECT_ID', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'OTP_DB', 'FIREBASE_WEB_API_KEY']) {
    const env = envWith(db);
    delete env[key];
    assert.equal(passwordResetConfig(env, { requireWebKey: true }), null, key);
  }
  assert.equal(passwordResetConfig(
    { ...envWith(db), FIREBASE_PROJECT_ID: 'evil' }, { requireWebKey: true }), null);
});

test('unregistered email: 404 EMAIL_NOT_REGISTERED and no reset email sent', async () => {
  const calls = [];
  const resp = await handlePasswordReset(
    ctx(envWith(fakeD1()), 'nobody@example.com'),
    fakeFetch({}, calls));
  assert.equal(resp.status, 404);
  const data = await resp.json();
  assert.equal(data.error, 'EMAIL_NOT_REGISTERED');
  assert.match(data.message, /مش مسجل/);
  assert.ok(!calls.some((u) => u.includes('sendOobCode')), 'no reset email');
});

test('google-only email: 409 and no reset email sent', async () => {
  const calls = [];
  const resp = await handlePasswordReset(
    ctx(envWith(fakeD1()), 'g@example.com'),
    fakeFetch({ 'g@example.com': googleUser }, calls));
  assert.equal(resp.status, 409);
  assert.equal((await resp.json()).error, 'GOOGLE_ONLY_ACCOUNT');
  assert.ok(!calls.some((u) => u.includes('sendOobCode')));
});

test('registered password email: reset link sent server-side', async () => {
  const calls = [];
  const resp = await handlePasswordReset(
    ctx(envWith(fakeD1()), 'User@Example.com'),
    fakeFetch({ 'user@example.com': passwordUser }, calls));
  assert.equal(resp.status, 200);
  assert.equal((await resp.json()).ok, true);
  assert.ok(calls.some((u) => u.includes('accounts:sendOobCode')));
});

test('lookup failure fails closed: 503, nothing sent', async () => {
  const calls = [];
  const failing = async (url, opts) => {
    calls.push(String(url));
    if (String(url).includes('oauth2')) return Response.json({ access_token: 't', expires_in: 3600 });
    return new Response('{}', { status: 403 });
  };
  const resp = await handlePasswordReset(ctx(envWith(fakeD1()), 'user@example.com'), failing);
  assert.equal(resp.status, 503);
  assert.ok(!calls.some((u) => u.includes('sendOobCode')));
});

test('enumeration rate limit: per-IP cap returns 429', async () => {
  const env = envWith(fakeD1());
  const calls = [];
  let last;
  for (let i = 0; i <= RESET_LIMITS.ip.limit; i++) {
    last = await handlePasswordReset(
      ctx(env, `probe${i}@example.com`), fakeFetch({}, calls));
  }
  assert.equal(last.status, 429);
  assert.equal((await last.json()).error, 'TOO_MANY_REQUESTS');
});

test('invalid email and foreign origin rejected before lookup', async () => {
  const calls = [];
  const bad = await handlePasswordReset(ctx(envWith(fakeD1()), 'nope'), fakeFetch({}, calls));
  assert.equal(bad.status, 400);
  const foreign = ctx(envWith(fakeD1()), 'user@example.com');
  foreign.request = new Request('https://dawaya.online/api/auth/password-reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ email: 'user@example.com' }),
  });
  const resp = await handlePasswordReset(foreign, fakeFetch({}, calls));
  assert.equal(resp.status, 403);
  assert.equal(calls.length, 0);
});

test('client never sends reset email directly; OTP path is gated too', () => {
  const auth = readFileSync(new URL('../authContext.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(auth, /sendPasswordResetEmail\(client\.auth/);
  assert.match(auth, /\/api\/auth\/password-reset/);
  assert.match(auth, /EMAIL_NOT_REGISTERED/);
  const otp = readFileSync(new URL('../functions/api/auth/request-otp.js', import.meta.url), 'utf8');
  assert.match(otp, /lookupRegisteredEmail/);
  assert.match(otp, /notRegistered\(headers\)/);
});

test('lookupRegisteredEmail distinguishes password provider', async () => {
  const cfg = passwordResetConfig(envWith(fakeD1()), { requireWebKey: true });
  const calls = [];
  const found = await lookupRegisteredEmail(
    cfg, 'user@example.com', fakeFetch({ 'user@example.com': passwordUser }, calls));
  assert.deepEqual(found, { registered: true, hasPassword: true, disabled: false });
});

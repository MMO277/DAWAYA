import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  LIMITS, OTP_PURPOSE, bumpWindowCounter, claimCooldown, claimTokenAttempt,
  claimUsedToken, cleanupExpired, ensureSchema, hashedKey, hmacHex,
  newJti, otpConfig, signChallenge, verifyChallenge,
} from '../functions/_otpCore.js';

/** Minimal D1-shaped adapter over real SQLite, so SQL semantics are real. */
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

const SECRET = 'test-secret-that-is-at-least-32-chars-long!!';

test('otpConfig fails closed unless secret + D1 + provider + service account', async () => {
  const db = fakeD1();
  const full = {
    OTP_SIGNING_SECRET: SECRET,
    OTP_DB: db,
    BREVO_API_KEY: 'xkeysib-test',
    OTP_FROM_EMAIL: 'no-reply@example.com',
    FIREBASE_SERVICE_ACCOUNT_JSON: '{"project_id":"p"}',
  };
  assert.equal(otpConfig(full).provider.kind, 'brevo');
  for (const missing of Object.keys(full)) {
    const env = { ...full };
    delete env[missing];
    assert.equal(otpConfig(env), null, `missing ${missing} must fail closed`);
  }
  // Short secret, GAS without explicit secret: both fail closed (no fallbacks).
  assert.equal(otpConfig({ ...full, OTP_SIGNING_SECRET: 'short' }), null);
  const gasOnly = { ...full, BREVO_API_KEY: '', GAS_EMAIL_WEBHOOK_URL: 'https://example.com/hook' };
  assert.equal(otpConfig(gasOnly), null);
  assert.equal(otpConfig({ ...gasOnly, GAS_EMAIL_SECRET: 'explicit' }).provider.kind, 'gas');
  // Brevo is preferred over GAS even when both are configured.
  assert.equal(
    otpConfig({ ...full, GAS_EMAIL_WEBHOOK_URL: 'https://example.com/hook', GAS_EMAIL_SECRET: 's' }).provider.kind,
    'brevo',
  );
});

test('challenge token carries jti + purpose; tampered/legacy tokens rejected', async () => {
  const payload = {
    email: 'a@example.com',
    otpHash: await hmacHex(SECRET, 'a@example.com:123456'),
    exp: Date.now() + 600000,
    jti: newJti(),
    purpose: OTP_PURPOSE,
  };
  const token = await signChallenge(payload, SECRET);
  assert.deepEqual(await verifyChallenge(token, SECRET), payload);
  assert.equal(await verifyChallenge(token, 'another-secret-that-is-long-enough-1234'), null);
  const legacy = await signChallenge({ email: payload.email, otpHash: payload.otpHash, exp: payload.exp }, SECRET);
  assert.equal(await verifyChallenge(legacy, SECRET), null);
  assert.equal(await verifyChallenge('garbage.token', SECRET), null);
});

test('D1 window counter is atomic and enforces the limit', async () => {
  const db = fakeD1();
  await ensureSchema(db);
  const key = await hashedKey(SECRET, 'req-ip', '203.0.113.7');
  assert.ok(!key.includes('203.0.113.7'), 'raw IP must not be stored');
  const results = await Promise.all(
    Array.from({ length: 12 }, () => bumpWindowCounter(db, key, LIMITS.requestIp)),
  );
  assert.equal(results.filter((r) => r.ok).length, LIMITS.requestIp.limit);
  assert.equal(Math.max(...results.map((r) => r.count)), 12);
});

test('email cooldown claims once, then blocks with retry-after', async () => {
  const db = fakeD1();
  await ensureSchema(db);
  const key = await hashedKey(SECRET, 'req-cooldown', 'a@example.com');
  const now = Math.floor(Date.now() / 1000);
  assert.equal((await claimCooldown(db, key, 45, now)).ok, true);
  const second = await claimCooldown(db, key, 45, now + 5);
  assert.equal(second.ok, false);
  assert.ok(second.retryAfterSec >= 39 && second.retryAfterSec <= 40);
  assert.equal((await claimCooldown(db, key, 45, now + 46)).ok, true);
});

test('token attempts capped at 5 and used-token replay claimed once', async () => {
  const db = fakeD1();
  await ensureSchema(db);
  const jti = newJti();
  const exp = Math.floor(Date.now() / 1000) + 600;
  const attemptKey = await hashedKey(SECRET, 'token-attempts', jti);
  for (let i = 1; i <= 5; i++) assert.equal((await claimTokenAttempt(db, attemptKey, exp)).ok, true);
  assert.equal((await claimTokenAttempt(db, attemptKey, exp)).ok, false);

  const usedKey = await hashedKey(SECRET, 'used-token', jti);
  assert.equal(await claimUsedToken(db, usedKey, exp), true);
  assert.equal(await claimUsedToken(db, usedKey, exp), false);
});

test('cleanup removes expired counters and used tokens', async () => {
  const db = fakeD1();
  await ensureSchema(db);
  const past = Math.floor(Date.now() / 1000) - 10;
  await bumpWindowCounter(db, 'old', { limit: 1, windowSec: 60 }, past - 120);
  await claimUsedToken(db, 'used-old', past, past - 120);
  await cleanupExpired(db);
  const counters = db._db.prepare('SELECT COUNT(*) AS n FROM otp_counters').get();
  const used = db._db.prepare('SELECT COUNT(*) AS n FROM otp_used_tokens').get();
  assert.equal(Number(counters.n), 0);
  assert.equal(Number(used.n), 0);
});

test('both endpoints fail closed with 503 when unconfigured', async () => {
  const { onRequestPost: requestOtp } = await import('../functions/api/auth/request-otp.js');
  const { onRequestPost: verifyOtp } = await import('../functions/api/auth/verify-otp.js');
  const mk = (body) => ({
    request: new Request('https://dawaya.online/api/auth/x', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://dawaya.online' },
      body: JSON.stringify(body),
    }),
    env: {},
    waitUntil: () => {},
  });
  const r1 = await requestOtp(mk({ email: 'a@example.com' }));
  assert.equal(r1.status, 503);
  assert.equal((await r1.json()).error, 'OTP_UNAVAILABLE');
  const r2 = await verifyOtp(mk({ email: 'a@example.com', otp: '123456', newPassword: 'secret1', challengeToken: 'x.y' }));
  assert.equal(r2.status, 503);
  const r3 = await requestOtp(mk({ email: 'not-an-email' }));
  assert.equal(r3.status, 400);
});

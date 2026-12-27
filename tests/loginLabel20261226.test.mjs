import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

// Mostafa (2026-12-26): on his phone the header sign-in button was an
// unlabelled person icon and did not read as a sign-in button at all.
// Phones must show the short word «دخول» on the pill; never icon-only again.
test('phone header sign-in shows «دخول», never icon-only', () => {
  const layout = read('../Layout.tsx');
  assert.ok(layout.includes('signin-label-short'), 'short label span exists');
  assert.ok(layout.includes("'دخول'"), 'Arabic short label is «دخول»');
  // Full label + accessible name stay for larger screens / screen readers.
  assert.ok(layout.includes("'تسجيل الدخول'"), 'full label kept');

  const css = read('../styles.css');
  // Short label hidden by default (desktop shows the full label).
  assert.ok(
    css.includes('.capsule-signin-btn .signin-label-short { display: none !important; }'),
    'short label hidden outside phones',
  );
  const phone = css.slice(css.lastIndexOf('@media (max-width: 480px)'));
  assert.ok(phone.includes('.capsule-signin-btn .signin-label { display: none !important; }'));
  assert.ok(
    /\.capsule-signin-btn \.signin-label-short \{\s*display: inline !important;/.test(phone),
    'short «دخول» label visible on phones',
  );
  assert.ok(phone.includes('background: #A63D21'), 'solid brand terracotta pill on phones');
  // 320px fit: smaller logo + capsule icons so the menu stays on-screen.
  const small = css.slice(css.indexOf('@media (max-width: 360px)'));
  assert.ok(small.includes('.dawaya-v2-logo-circle { width: 32px'));
  assert.ok(small.includes('min-width: 36px'));
});

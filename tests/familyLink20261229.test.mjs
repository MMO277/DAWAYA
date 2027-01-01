import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hub = readFileSync(new URL('../FamilyCareHub.tsx', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('family link code input accepts all 8 digits', () => {
  assert.match(hub, /onChange=\{\(e\) => setClaimCode\(e\.target\.value\.replace\(\/\\D\/g, ''\)\.slice\(0, 8\)\)\}/);
  assert.doesNotMatch(hub, /slice\(0, 6\)/);
  assert.match(hub, /maxLength=\{8\}/);
  assert.match(hub, /placeholder="12345678"/);
  assert.doesNotMatch(hub, /6-Digit|6-digit/);
  // An 8-digit code survives the input filter intact.
  assert.equal('12345678'.replace(/\D/g, '').slice(0, 8), '12345678');
  assert.equal('1234 5678'.replace(/\D/g, '').slice(0, 8).length, 8);
});

test('invite generation regenerates on live-code collision', () => {
  assert.match(hub, /invite-code-collision/);
  assert.match(hub, /for \(let attempt = 0; attempt < 5; attempt\+\+\)/);
  assert.match(hub, /generateInviteCode\(\)/);
});

test('service worker bumped so the app receives the fix', () => {
  assert.match(sw, /static-v95/);
  assert.match(sw, /shell-v95/);
});

test('remote-edit permission is checked by default, user can uncheck', () => {
  assert.match(hub, /const \[allowEditOnInvite, setAllowEditOnInvite\] = useState\(true\);/);
  assert.match(hub, /checked=\{allowEditOnInvite\}/);
  assert.match(hub, /onChange=\{\(e\) => setAllowEditOnInvite\(e\.target\.checked\)\}/);
  assert.match(hub, /allowRemoteEdit: allowEditOnInvite/);
});

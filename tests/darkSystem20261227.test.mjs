import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const theme = readFileSync(new URL('../theme.ts', import.meta.url), 'utf8');
const account = readFileSync(new URL('../AccountPage.tsx', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
test('appearance offers light dark system in settings', () => {
  for (const label of ['فاتح','داكن','حسب الجهاز']) assert.ok(account.includes(label), label);
  assert.match(account, /aria-pressed=\{preference === option\.value\}/);
});
test('light is default for new users; system only when explicitly chosen', () => {
  assert.match(theme, /return 'light'/);
  assert.doesNotMatch(theme, /return 'system'/);
  assert.match(index, /: 'light';/);
  assert.match(theme, /prefers-color-scheme: dark/);
  assert.match(theme, /addEventListener\?\.\('change', onMedia\)/);
  assert.match(index, /dwPref === 'system'/);
});
test('saved explicit choice is preserved', () => {
  assert.match(theme, /theme_preference/);
  assert.match(theme, /theme_user_set/);
  assert.match(theme, /localStorage\.getItem\('theme'\) === 'dark' \? 'dark' : 'light'/);
});
test('service worker bumped so app receives update', () => {
  assert.match(sw, /static-v88/);
  assert.match(sw, /shell-v88/);
});

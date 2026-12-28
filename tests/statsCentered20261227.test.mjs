import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
test('stats strip centred medium width tablet/desktop, full width mobile', () => {
  assert.ok(css.includes('max-width: 760px'));
  assert.ok(css.includes('margin-inline: auto'));
  assert.ok(css.includes('justify-self: center'));
  assert.ok(css.includes('grid-template-columns: repeat(4, minmax(0, 1fr))'));
  assert.ok(css.includes('@media (min-width: 681px) and (max-width: 1024px)'));
  assert.ok(css.includes('max-width: 680px'));
  assert.ok(sw.includes('static-v86') && sw.includes('shell-v86'));
});

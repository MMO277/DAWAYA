// Page-opening speed (2026-12-25): no forced reload after updates,
// background work deferred past first navigation, SW checks throttled.
// No design/colour changes; commerce untouched.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('new service worker never force-reloads the open page', () => {
  const main = read('main.tsx');
  assert.ok(!main.includes("addEventListener('controllerchange'"), 'no controllerchange reload');
  assert.ok(main.includes('dw_sw_update_checked_at'), 'update check throttled');
  assert.ok(main.includes('5 * 60 * 1000'), '5-minute SW update check (2026-12-27)');
  assert.ok(main.includes("window.addEventListener('load', registerSw"), 'register after load');
});

test('build updater never reloads a just-opened or in-use page', () => {
  const up = read('webBuildUpdater.ts');
  assert.ok(up.includes('MIN_PAGE_AGE_MS = 60000'));
  assert.ok(up.includes('IDLE_BEFORE_RELOAD_MS = 20000'));
  assert.ok(up.includes('checkForNewBuild(true)'), 'manual trigger still forces');
});

test('background overlays wait for first navigation or 12s', () => {
  const layout = read('Layout.tsx');
  assert.ok(layout.includes('setIdleOverlaysReady(true), 12000'));
  assert.ok(!layout.includes('setIdleOverlaysReady(true), 3500'));
  assert.ok(layout.includes("const OfflineDatabaseControl = lazy"), 'offline sync out of boot chunk');
  assert.ok(read('OfflineDatabaseControl.tsx').includes('},20000);'), 'offline sync starts late');
});

test('splash cap shortened; prompts deferred', () => {
  const main = read('main.tsx');
  assert.ok(main.includes('setTimeout(releaseSplash, isCapacitorNative ? 12000 : 3000)'));
  assert.ok(main.includes('timeout: 15000'), 'install/update prompts idle-deferred');
});

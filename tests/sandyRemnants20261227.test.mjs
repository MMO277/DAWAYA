import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Game/map scene art keeps its scene colours (sky, grass, choropleth data);
// every UI surface must be sandy. Danger red / amber warning stay semantic.
const SCENE_ART = new Set([
  'OpenWorldGame.css', 'Cartoon3DGameShell.css', 'MedicalSimulator.css',
  'cartoon3DSceneBuilder.ts', 'medicalSimulatorScene.ts',
  'EgyptResistanceMap.tsx', 'BacteriaHunter.tsx', 'BacteriaLab.tsx',
]);
function oldHue(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return false;
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  const l = (mx + mn) / 2;
  const s = l === 0 || l === 1 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return h >= 150 && h <= 280 && s > 0.10;
}
function scan(dir, hits) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git', 'tests'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { scan(p, hits); continue; }
    if (SCENE_ART.has(e.name)) continue;
    if (!/\.(css|tsx|ts|html|js|mjs)$/.test(e.name)) continue;
    const t = fs.readFileSync(p, 'utf8');
    for (const m of t.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
      const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
      if (oldHue(r, g, b)) hits.push(`${path.relative(root, p)} #${m[1]}`);
    }
    for (const m of t.matchAll(/\brgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
      if (oldHue(m[1] / 255, m[2] / 255, m[3] / 255))
        hits.push(`${path.relative(root, p)} rgb(${m[1]},${m[2]},${m[3]})`);
    }
  }
}
test('no navy/teal/green/blue UI colours remain outside scene art', () => {
  const hits = [];
  scan(root, hits);
  assert.deepEqual(hits.slice(0, 20), []);
});
test('side menu drawer reads sandy tokens, both themes', () => {
  const ds = fs.readFileSync(path.join(root, 'design-system.css'), 'utf8');
  const drawer = ds.slice(ds.indexOf('26. Side menu'));
  for (const sel of ['.drawer-panel', '.drawer-header', '.drawer-lang-pill.active',
                     '.drawer-group', '.drawer-item.active', '.hamburger-btn'])
    assert.ok(drawer.includes(sel), sel);
  assert.ok(drawer.includes('var(--ds-canvas)') && drawer.includes('var(--ds-brand)'));
});
test('SW v79 so the colour fix reaches installed phones', () => {
  const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  assert.ok(sw.includes('static-v94') && sw.includes('shell-v94'));
});
test('commerce stays closed', () => {
  const store = fs.readFileSync(path.join(root, 'dawayaCommerceStore.ts'), 'utf8');
  assert.match(store, /acceptingOrders:\s*false/);
});

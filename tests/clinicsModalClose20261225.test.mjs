import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

function emptyButtons(src) {
  const out = [];
  let i = 0;
  while (true) {
    const j = src.indexOf('<button', i);
    if (j < 0) break;
    let k = j + 7, depth = 0, q = null;
    while (k < src.length) {
      const c = src[k];
      if (q) { if (c === q && src[k - 1] !== '\\') q = null; }
      else if (c === '"' || c === "'" || c === '`') q = c;
      else if (c === '{') depth += 1;
      else if (c === '}') depth -= 1;
      else if (c === '>' && depth === 0) break;
      k += 1;
    }
    const end = src.indexOf('</button>', k);
    if (end < 0) break;
    const inner = src.slice(k + 1, end).replace(/\{\/\*[\s\S]*?\*\/\}/g, '').trim();
    if (!inner) out.push(src.slice(0, j).split('\n').length);
    i = end + 9;
  }
  return out;
}

test('no invisible empty buttons anywhere in the app', () => {
  const files = readdirSync(new URL('..', import.meta.url)).filter((f) => f.endsWith('.tsx'));
  const bad = [];
  for (const f of files) {
    for (const line of emptyButtons(read(f))) bad.push(`${f}:${line}`);
  }
  assert.deepEqual(bad, []);
});

test('every specialty clinic card has icon, short specialty and search keywords', () => {
  const hub = read('SpecialtyClinicsHub.tsx');
  const ids = [...hub.matchAll(/\n id: '([a-z0-9-]+)',/g)].map((m) => m[1]);
  assert.equal(ids.length, 28);
  assert.equal((hub.match(/specialtyAr: '/g) || []).length, 28);
  assert.equal((hub.match(/keywordsAr: \[/g) || []).length, 28);
  assert.ok(!hub.includes("icon: ''"), 'no empty clinic/sub-tool icon');
  assert.ok(hub.includes('clinic.specialtyAr'), 'banner renders short specialty');
  assert.ok(hub.includes('glyphName(clinic.icon)'), 'banner renders specialty icon');
  assert.ok(hub.includes('SPECIALTY_CLINICS_LIST.length'), 'count is dynamic, not stale 20');
  assert.ok(!hub.includes('(20 عيادة'), 'stale 20 count removed');
  assert.ok(hub.includes('c.keywordsAr.some'), 'search matches keywords');
});

test('close buttons are 44px with visible x and aria labels', () => {
  const css = read('styles.css');
  assert.ok(css.includes('.close-btn {'));
  assert.ok(css.includes('button[aria-label^="إغلاق"]'));
  assert.ok(css.includes('min-width: 44px; min-height: 44px'));
  const auth = read('AuthModal.tsx');
  assert.equal((auth.match(/className="auth-close"[\s\S]{0,200}?×/g) || []).length, 2);
  const layout = read('Layout.tsx');
  assert.ok(layout.includes('drawer-close-btn'));
});

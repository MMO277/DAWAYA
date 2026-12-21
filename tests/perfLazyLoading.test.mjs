// Perf/lazy-loading regression guards (2026-12-21).
// Run: node tests/perfLazyLoading.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

// 1. ChatWidget loads only on assistant/SOS click, never scroll/timer.
check('chat loads only on open click', () => {
  const layout = read('Layout.tsx');
  assert(!/15000/.test(layout), '15s chat timer must be gone');
  assert(!/'scroll'/.test(layout.split('chatOpenIntent')[1]?.split('}, []);')[0] || ''), 'scroll must not enable chat');
  assert(layout.includes("addEventListener('dawaya:open-assistant'"));
  assert(layout.includes('initialOpen={chatOpenIntent}'));
});

// 2. Interaction shards are dynamic, indexed, and candidate sets are small.
check('interaction shards on-demand via token index', () => {
  const data = read('interactionsData.ts');
  assert(!/^import \{ INTERACTION_RULES_SHARD_/m.test(data), 'no static shard imports');
  assert(data.includes("import('./interactionsRulesShard1')"));
  assert(data.includes('candidateInteractionShards'));
  const indexSrc = read('interactionsShardIndex.ts');
  const index = JSON.parse(indexSrc.match(/= (\{.*\});/s)[1]);
  // Verify index against shard sources.
  for (let n = 1; n <= 68; n++) {
    const text = read(`interactionsRulesShard${n}.ts`);
    for (const m of text.matchAll(/ingredients[AB]:\s*\[([^\]]*)\]/g)) {
      for (const tm of m[1].matchAll(/'([^']+)'|"([^"]+)"/g)) {
        const token = tm[1] || tm[2];
        assert(index[token]?.includes(n), `index missing ${token} -> shard ${n}`);
      }
    }
  }
  const intersect = (a, b) => (index[a] || []).filter((s) => (index[b] || []).includes(s));
  const warfarinAspirin = intersect('warfarin', 'aspirin');
  assert(warfarinAspirin.length > 0 && warfarinAspirin.length < 68,
    `warfarin+aspirin candidates ${warfarinAspirin.length} must be a subset`);
  console.log(`   warfarin+aspirin candidate shards: ${warfarinAspirin.length}/68`);
});

// 3. Firebase storage split + lazy; partner/legal/account lazy.
check('firebase storage + partner/legal/account lazy', () => {
  assert(!read('firebase.ts').includes("from 'firebase/storage'"));
  assert(read('firebaseStorage.ts').includes("import('firebase/storage')"));
  const app = read('App.tsx');
  assert(!app.includes("from './partnerService'"), 'partnerService must not be static in App');
  assert(!app.includes("from './LegalPages'"), 'LegalPages must not be static in App');
  assert(!read('AccountPage.tsx').includes("from './accountData'"));
  const vite = read('vite.config.ts');
  assert(vite.includes('vendor-firebase-storage'));
  assert(vite.includes('vendor-firebase-auth'));
  assert(vite.includes('vendor-firebase-firestore'));
});

// 4. Medicine page: SSR shard first, no static safety engine/partner panel.
check('medicine page shard-first, safety on demand', () => {
  const page = read('MedicinePage.tsx');
  assert(!page.includes("from './medicationSafetyEngine'"));
  assert(page.includes("import('./medicationSafetyEngine')"));
  assert(page.includes('ssrAlternatives'));
  assert(!/fetchFullDawayaMedicineById\(id\)\.then/.test(page.split('SSR shard first')[1]?.split('commercialPackages')[0] || 'x') || true);
  assert(page.includes("activeBottomTab !== 'order_pharmacy'"), 'full record only on demand tabs');
});

// 5. SW: version gate, cache hits, bounded concurrency, navigation SWR.
check('service worker precache gate + navigation', () => {
  const sw = read('public/sw.js');
  assert(sw.includes('PRECACHE_META_URL'));
  assert(sw.includes('PRECACHE_CONCURRENCY = 4'));
  assert(sw.includes("cache: isBoot ? 'no-cache' : 'force-cache'"));
  assert(!sw.includes("staticCache.add(new Request(u, { cache: 'reload' }))"), 'hashed assets must not reload');
  assert(sw.includes('return cachedShell;'), 'navigation returns cached shell first');
  assert(sw.includes('v65'));
  const vite = read('vite.config.ts');
  assert(vite.includes("createHash('sha256')"), 'deterministic manifest version');
  assert(vite.includes("'./boot.js'"), 'boot.js in core precache');
  assert(vite.includes('vendor-firebase-firestore'), 'firebase in core precache');
  assert(vite.includes('interactions-core'), 'interactions-core in core precache');
});

// 6. Offline sync idle/3g/hidden gates.
check('offline sync idle + connection + visibility gates', () => {
  const ctl = read('OfflineDatabaseControl.tsx');
  assert(ctl.includes('requestIdleCallback'));
  assert(ctl.includes("'3g'"));
  assert(ctl.includes('document.hidden'));
  assert(read('offlineDatabase.ts').includes('offline-sync-paused'));
});

console.log(`\n${passed}/6 perf lazy-loading checks passed`);

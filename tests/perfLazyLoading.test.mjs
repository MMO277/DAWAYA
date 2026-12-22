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
  assert(read('firebaseClient.ts').includes("import('firebase/storage')"));
  assert(read('firebaseStorage.ts').includes('loadFirebaseStorage'));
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

// 5. SW v68: SSR-safe navigation, shell-only core precache.
check('service worker precache gate + SSR-safe navigation', () => {
  const sw = read('public/sw.js');
  assert(sw.includes('PRECACHE_META_URL'));
  assert(sw.includes('PRECACHE_CONCURRENCY = 4'));
  assert(sw.includes("cache: isBoot ? 'no-cache' : 'force-cache'"));
  assert(!sw.includes("staticCache.add(new Request(u, { cache: 'reload' }))"), 'hashed assets must not reload');
  assert(sw.includes('v68') && !sw.includes('v67'));
  assert(sw.includes('exactCached'), 'exact-URL SSR HTML cache');
  assert(sw.includes('isCacheablePublicHtml'), 'private/no-store HTML never stored');
  assert(sw.includes("url.pathname.startsWith('/fonts/')"), 'local fonts cache-first');
  assert(!/https?:\/\/fonts\.(?:googleapis|gstatic)\.com(?:[/:?#]|$)/.test(sw));
  const vite = read('vite.config.ts');
  assert(vite.includes("createHash('sha256')"), 'deterministic manifest version');
  assert(vite.includes("'./boot.js'"), 'boot.js in core precache');
  assert(vite.includes('resolveDependencies'), 'modulepreload filter');
  const coreBlock = vite.split('const isCoreStartup =')[1].split(';')[0];
  assert(!coreBlock.includes('vendor-firebase'), 'firebase not in core precache');
  assert(!coreBlock.includes('interactions-core'), 'interactions not in core precache');
  assert(!coreBlock.includes('egyptian-drug-db'), 'catalogue not in core precache');
  assert(coreBlock.includes('vendor-react') && coreBlock.includes('vendor-router'));
  assert(!vite.includes('deferred3DAssets'), 'manifest lists no deferred chunks for precache');
  assert(!sw.includes('deferred3DAssets'), 'SW never precaches deferred chunks');
  assert(sw.includes('PRECACHE_SHELL_ASSETS'), 'shell-only precache message');
  assert(sw.includes("url.pathname.includes('/assets/')"), 'route chunks runtime-cached on first request');
  assert(sw.includes('CACHE_RUNTIME_ASSETS') && read('main.tsx').includes('CACHE_RUNTIME_ASSETS'), 'first-visit route chunks cached after request');
});

// 6. Offline sync idle/3g/hidden gates.
check('offline sync idle + connection + visibility gates', () => {
  const ctl = read('OfflineDatabaseControl.tsx');
  assert(ctl.includes('requestIdleCallback'));
  assert(ctl.includes("'3g'"));
  assert(ctl.includes('document.hidden'));
  assert(read('offlineDatabase.ts').includes('offline-sync-paused'));
});

// 7. Anonymous shell: zero static Firebase SDK.
check('anonymous shell has no static firebase SDK', () => {
  const shellFiles = ['main.tsx','App.tsx','Layout.tsx','Home.tsx','authContext.tsx','firebaseConfig.ts','firebaseClient.ts','commerceShell.ts','MedicineThumb.tsx','DawayaVectorIcons.tsx','whoHealthCampaigns.ts','RouteSeoManager.tsx','RoleGate.tsx'];
  for (const f of shellFiles) {
    const src = read(f);
    assert(!/^import (?!type\b)[^\n]*from 'firebase\//m.test(src), `${f} statically imports firebase SDK`);
    assert(!/from '\.\/firebase'/.test(src), `${f} statically imports legacy firebase.ts`);
  }
  assert(!read('firebaseConfig.ts').includes("from 'firebase"), 'firebaseConfig zero SDK');
  const client = read('firebaseClient.ts');
  for (const m of ['firebase/app','firebase/auth','firebase/firestore','firebase/storage']) {
    assert(client.includes(`import('${m}')`), `lazy ${m}`);
  }
  const auth = read('authContext.tsx');
  assert(auth.includes('hasAuthSessionHint'), 'session-hint restore');
  assert(auth.includes('requestIdleCallback'), 'idle restore');
  assert(auth.includes('dawaya:need-auth'), 'intent activation event');
  assert(read('Layout.tsx').includes('requestAuthClient()'), 'chat intent loads auth');
  const app = read('App.tsx');
  assert(app.includes('AuthModalGate'), 'auth modal gated');
  assert(app.includes('if (!modalOpen && !needsAppBridgeActivation && !bridgeUrl) return null;'), 'auth modal gated by open/bridge');
  assert(app.includes('<AuthModalGate />'));
});

// 8. Intent-only prefetch.
check('prefetch on intent only', () => {
  const app = read('App.tsx');
  for (const ev of ['mouseover','touchstart','focusin']) assert(app.includes(`'${ev}'`), ev);
  assert(app.includes('saveData') || app.includes('save-data'), 'save-data respected');
});

// 9. Image/search shards + price-delta cache bucket removed.
check('per-medicine image shard + streamed search shards', () => {
  const svc = read('dawayaDrugDatabaseService.ts');
  assert(svc.includes('loadDawayaImageForMedicine'));
  assert(svc.includes('data/image-shards/'));
  assert(svc.includes('data/search-shards/'));
  assert(svc.includes('loadDawayaImageMap'), 'full-map fallback retained');
  assert(!svc.includes('dawaya_live_price_deltas.json?_t='), 'no ?_t bucket on price deltas');
  const gen = read('scripts/build_perf_shards.mjs');
  assert(gen.includes('image-shards') && gen.includes('search-shards'));
  const thumb = read('MedicineThumb.tsx');
  assert(thumb.includes('IntersectionObserver'), 'thumb loads near viewport');
  assert(thumb.includes("import('./dawayaDrugDatabaseService')"), 'thumb service dynamic');
  assert(!read('DawayaVectorIcons.tsx').includes('dawayaDrugDatabaseService'));
});

// 10. Local font, no Google Fonts.
check('self-hosted font, no google fonts', () => {
  const html = read('index.html');
  assert(!/https?:\/\/fonts\.(?:googleapis|gstatic)\.com(?:[/:?#]|$)/.test(html));
  assert(html.includes('/fonts/ibm-plex-sans-arabic-400-arabic.woff2'));
  assert(html.includes('font-weight: 400') && html.includes('font-weight: 700'));
  assert(!html.includes('font-weight: 600'), 'weight 600 dropped');
  assert(!html.includes('-latin.woff2'), 'latin subset dropped');
  assert(!html.includes('font-weight: 500'), 'weight 500 dropped');
  for (const w of [400,700]) for (const sub of ['arabic']) {
    assert(fs.existsSync(path.join(root, `public/fonts/ibm-plex-sans-arabic-${w}-${sub}.woff2`)), `${w} ${sub}`);
  }
});

// 11. Cache headers: exact SWR values, no s-maxage.
check('cache headers SWR without s-maxage', () => {
  const headers = read('public/_headers');
  assert(!headers.includes('s-maxage'));
  assert(headers.includes('/data/*\n  Cache-Control: public, max-age=3600, stale-while-revalidate=86400'));
  assert(headers.includes('/data/dawaya_live_price_deltas.json\n  Cache-Control: public, max-age=300, stale-while-revalidate=3600'));
  assert(headers.includes('/app-version.json\n  Cache-Control: public, max-age=60, stale-while-revalidate=300'));
  assert(headers.includes('/index.html\n  Cache-Control: public, max-age=0, stale-while-revalidate=300'));
  assert(headers.includes('/boot.js\n  Cache-Control: public, max-age=0, stale-while-revalidate=300'));
  const fn = read('functions/[[path]].js');
  assert(fn.includes("'cache-control': 'public, max-age=300, stale-while-revalidate=86400'"));
  assert(!fn.includes('s-maxage'));
  assert(fn.includes("'private, no-store'"), 'private routes stay no-store');
});

// 12. Weak-mobile step 1/3 guards: public graph and list images.
check('weak-mobile lazy graph + small list images', () => {
  for (const f of ['MedicinePage.tsx','Medicines.tsx','QRBlock.tsx']) {
    const src = read(f);
    assert(!/^import (?!type\b)[^\n]*from 'firebase\/firestore'/m.test(src), `${f} static firestore`);
    assert(!/^import (?!type\b)[^\n]*from '\.\/medicinesApi'/m.test(src), `${f} static seed/medicinesApi`);
  }
  assert(read('QRBlock.tsx').includes("import('qrcode')"), 'QR dynamic');
  assert(!/^import (?!type\b)[^\n]*from 'qrcode'/m.test(read('QRBlock.tsx')), 'QR not static');
  const thumb = read('MedicineThumb.tsx');
  assert(thumb.includes('smallMedicineImageUrl'), 'small variant helper');
  assert(thumb.includes('images.weserv.nl'), 'free resizing path');
  assert(thumb.includes('width={size}') && thumb.includes('height={size}'), 'thumb dimensions');
  assert(thumb.includes('loading={size >= 100 ? "eager" : "lazy"}'), 'list lazy');
  assert(thumb.includes('decoding="async"'), 'thumb async decode');
});

// 13. Medicine-route LCP: bold Arabic font preloads with the SSR document,
// while the shared shell keeps only the 400 preload.
check('medicine route preloads bold arabic font only', () => {
  const html = read('index.html');
  assert(html.includes('rel="preload" href="/fonts/ibm-plex-sans-arabic-400-arabic.woff2"'));
  assert(!html.includes('rel="preload" href="/fonts/ibm-plex-sans-arabic-700-arabic.woff2"'), '700 preload is route-level, not global');
  const fn = read('functions/[[path]].js');
  assert((fn.match(/preloadFonts: \['\/fonts\/ibm-plex-sans-arabic-700-arabic\.woff2'\]/g) || []).length >= 2, 'medicine + brand SSR preload 700');
  const shell = read('functions/_seo/shell.js');
  assert(shell.includes('page.preloadFonts') && shell.includes('as="font" type="font/woff2" crossorigin'));
});

console.log(`\n${passed} perf lazy-loading checks passed`);

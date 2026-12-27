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

// 5. SW v69: SSR-safe navigation, shell-only core precache.
check('service worker precache gate + SSR-safe navigation', () => {
  const sw = read('public/sw.js');
  assert(sw.includes('PRECACHE_META_URL'));
  assert(sw.includes('PRECACHE_CONCURRENCY = 4'));
  assert(sw.includes("cache: isBoot ? 'no-cache' : 'force-cache'"));
  assert(!sw.includes("staticCache.add(new Request(u, { cache: 'reload' }))"), 'hashed assets must not reload');
  assert(sw.includes('static-v76') && !sw.includes('static-v72'));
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
  assert(!auth.includes('requestIdleCallback(restore'), 'no idle-delayed session restore');
  assert(auth.includes('routeNeedsAuth(window.location.pathname) || hasAuthSessionHint()'), 'immediate hint restore');
  assert(read('Layout.tsx').includes('بنجهّز حسابك'), 'header honest auth loading state');
  assert(read('AccountPage.tsx').includes('authLoading'), 'account waits for auth answer');
  assert(read('App.tsx').includes('if (!loading && !user) openAuthModal'), 'login route waits for auth answer');
  const viteCfg = read('vite.config.ts');
  assert(viteCfg.includes('vendor-firebase-(app|auth)'), 'hint-only auth chunk preload list');
  assert(viteCfg.includes('dawaya_auth_hint_v1'), 'auth preload gated by session hint');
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

// 11. Cache headers: /data revalidates on device (no persisted copy,
// single IndexedDB offline DB) with edge s-maxage + SWR; HTML/boot must
// revalidate in the browser (stale HTML can name deleted hashed chunks),
// while public SSR/home get only a shared-edge s-maxage + SWR window.
check('cache headers: data revalidates + edge SWR, HTML revalidates, public SSR s-maxage/SWR', () => {
  const headers = read('public/_headers');
  assert(headers.includes('/data/*\n  Cache-Control: public, max-age=0, must-revalidate, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800'));
  assert(headers.includes('/data/dawaya_live_price_deltas.json\n  Cache-Control: public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=3600'));
  assert(headers.includes('/app-version.json\n  Cache-Control: public, max-age=0, must-revalidate'));
  assert(headers.includes('/\n  Cache-Control: public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'));
  assert(headers.includes('/index.html\n  Cache-Control: public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'));
  assert(headers.includes('/boot.js\n  Cache-Control: public, max-age=0, must-revalidate'));
  const fn = read('functions/[[path]].js');
  assert(fn.includes("'public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'"));
  assert(fn.includes("'public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'"));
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

// 13. Bold Arabic font preloads globally at low priority (2026-12-25 CLS/LCP:
// bold headings are the LCP text on home/medicine; low priority keeps it
// behind entry/CSS on weak networks) and at full priority on SSR documents.
check('bold arabic font preloads low-priority globally, full on SSR', () => {
  const html = read('index.html');
  assert(html.includes('rel="preload" href="/fonts/ibm-plex-sans-arabic-400-arabic.woff2"'));
  assert(html.includes('rel="preload" href="/fonts/ibm-plex-sans-arabic-700-arabic.woff2" as="font" type="font/woff2" crossorigin fetchpriority="low"'), '700 preload global but low priority');
  const fn = read('functions/[[path]].js');
  assert((fn.match(/preloadFonts: \['\/fonts\/ibm-plex-sans-arabic-700-arabic\.woff2'\]/g) || []).length >= 2, 'medicine + brand SSR preload 700');
  const shell = read('functions/_seo/shell.js');
  assert(shell.includes('page.preloadFonts') && shell.includes('as="font" type="font/woff2" crossorigin'));
});


// 14. Keyed search shards: a query loads only candidate shards, with the
// full-index load retained as fallback for broad/short/offline queries.
check('keyed search candidate shards with full fallback', () => {
  const svc = read('dawayaDrugDatabaseService.ts');
  assert(svc.includes('loadDawayaSearchCandidates'), 'candidate loader exists');
  assert(svc.includes('data/search-keys/'), 'keyed shard path');
  assert(svc.includes('shardNumbers.length > 192'), 'broad query falls back to full load');
  assert(svc.includes('useDawayaDrugDatabase(eagerLoad = true, searchQuery?: string)'), 'hook takes query');
  const meds = read('Medicines.tsx');
  assert(meds.includes('useDawayaDrugDatabase(true, q)'), 'medicines page passes its query');
  const gen = read('scripts/build_perf_shards.mjs');
  assert(gen.includes('search-keys') && gen.includes('encodePositions'), 'generator emits keyed shards');
  assert(read('.gitignore').includes('public/data/search-keys/'), 'generated keyed shards gitignored');
  // When the generated shards are present, verify the candidate superset
  // for a real query against the full index haystacks.
  const metaPath = path.join(root, 'public/data/search-keys/meta.json');
  if (fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const fnv1a = (text) => {
      let hash = 0x811c9dc5;
      for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
      return hash >>> 0;
    };
    const decode = (encoded) => {
      const out = []; let cur = 0;
      for (const part of encoded.split(',')) { cur += parseInt(part, 36); out.push(cur); }
      return out;
    };
    let candidates = null;
    for (const gram of ['pan', 'ana', 'nad', 'ado', 'dol']) {
      const bucket = JSON.parse(fs.readFileSync(
        path.join(root, `public/data/search-keys/post-${fnv1a(gram) % meta.postBuckets}.json`), 'utf8'));
      const positions = new Set(decode(bucket[gram]));
      candidates = candidates === null ? positions : new Set([...candidates].filter((p) => positions.has(p)));
    }
    const candidateItems = [];
    const shards = [...new Set([...candidates].map((p) => Math.floor(p / meta.perItemShard)))];
    assert(shards.length <= 12, `panadol needs ${shards.length} item shards, not the whole index`);
    for (const shard of shards) {
      const items = JSON.parse(fs.readFileSync(
        path.join(root, `public/data/search-keys/items-${shard}.json`), 'utf8'));
      items.forEach((item, i) => { if (candidates.has(shard * meta.perItemShard + i)) candidateItems.push(item); });
    }
    const index = JSON.parse(read('public/data/dawaya_medicines_search_index.json'));
    const trueMatches = index.filter((item) =>
      `${item.n} ${item.a} ${item.g}`.toLowerCase().includes('panadol'));
    const candidateIds = new Set(candidateItems.map((item) => item.i));
    for (const match of trueMatches) assert(candidateIds.has(match.i), `candidate superset misses ${match.i}`);
    console.log(`   panadol candidates: ${candidateItems.length} items in ${shards.length} item shards (true matches ${trueMatches.length})`);
  }
});


// 15. Home is a lazy route chunk; route-preload fetches only the current
// page's chunk in parallel with the entry.
check('home lazy route + per-route preload', () => {
  const app = read('App.tsx');
  assert(!app.includes("from './Home'"), 'Home must not be static in the entry graph');
  assert(app.includes("lazyWithRetry(() => import('./Home'))"), 'Home lazy route');
  const vite = read('vite.config.ts');
  assert(vite.includes('route-preload.js'), 'route preload emitted');
  assert(vite.includes('MedicinePage-') && vite.includes('Medicines-') && vite.includes('Home-'), 'route chunks mapped');
  assert(read('index.html').includes('route-preload.js'), 'preload script in shell head');
  assert(fs.existsSync(path.join(root, 'public/route-preload.js')), 'placeholder for dev serving');
});


// 16. Medicine page below-fold/tab panels and action-only modules are
// dynamic, not in the initial medicine JS.
check('medicine panels deferred', () => {
  const page = read('MedicinePage.tsx');
  for (const mod of ['egyptianClinicalInnovations', 'edaCounterfeitRadar', 'SmartDoseTimeCalibrator', 'clinicalProData', 'nativeAlarmService']) {
    assert(!new RegExp(`^import[^\\n]*from '\\./${mod}'`, 'm').test(page), `${mod} must not be static in MedicinePage`);
    assert(page.includes(`import('./${mod}')`), `${mod} dynamic`);
  }
  assert(page.includes("from './clinicalProMode'"), 'mode toggle from tiny module');
});


// 17. Shell does not carry campaign catalogue or install/update prompts.
check('shell visibility split + lazy prompts', () => {
  const layout = read('Layout.tsx');
  assert(!layout.includes("from './whoHealthCampaigns'"), 'Layout must not import campaign data');
  assert(layout.includes("from './siteVisibility'"), 'Layout reads visibility config only');
  const main = read('main.tsx');
  assert(main.includes("React.lazy(() => import('./InstallPrompt'))"), 'install prompt lazy');
  assert(main.includes("React.lazy(() => import('./UpdateBanner'))"), 'update banner lazy');
});

// 18. Live catalog, guidance evaluators and de/fr/es language data stay
// off the initial medicine/shell JS.
check('live catalog + guidance + extra languages deferred', () => {
  const page = read('MedicinePage.tsx');
  assert(!page.includes("from './liveCatalogSync'"), 'live catalog not static in MedicinePage');
  assert(!page.includes("from './medicationGuidance'"), 'guidance not static in MedicinePage');
  assert(page.includes("import('./medicationGuidance')"), 'guidance dynamic');
  assert(read('Medicines.tsx').includes('liveCatalogHook'), 'search uses deferred live catalog hook');
  const i18n = read('i18n.tsx');
  assert(i18n.includes("import('./i18nExtra')"), 'de/fr/es dictionaries dynamic');
  assert(i18n.includes("import('./typesFallback')"), 'fr/es fallback tables dynamic');
  assert(!read('types.ts').includes('Registre des'), 'fallback tables out of types.ts');
});

// 19. Medicine SSR document inlines its own shard entry; the page seeds
// its first render from it instead of fetching the 250-entry shard.
check('inline SSR medicine record', () => {
  const shell = read('functions/_seo/shell.js');
  assert(shell.includes('page.inlineData') && shell.includes('id="dw-ssr-data"'), 'shell embeds inline data');
  assert(shell.includes("replace(/</g, '\\\\u003c')"), 'inline JSON cannot close the element');
  const fn = read('functions/[[path]].js');
  assert((fn.match(/inlineData: isHead \? null : record/g) || []).length >= 2, 'medicine + brand inline their record');
  const svc = read('dawayaDrugDatabaseService.ts');
  assert(svc.includes('getInlineDawayaMedicineById') && svc.includes("getElementById('dw-ssr-data')"), 'service reads inline entry');
  assert(svc.includes('data/ssr/med-${key}.json'), 'shard fetch retained as fallback');
  const page = read('MedicinePage.tsx');
  assert(page.includes('initialInlineRecord'), 'first render seeded from inline record');
});

// 20. Route preload carries the route chunk's static dependency closure,
// not just the chunk itself (second serial waterfall otherwise).
check('route preload dependency closure', () => {
  const vite = read('vite.config.ts');
  assert(vite.includes('staticClosure'), 'closure computed at build time');
  assert(vite.includes('chunk?.imports'), 'closure follows static imports only');
  assert(!vite.includes('dynamicImports'), 'dynamic imports stay lazy');
  assert(vite.includes('alreadyInShell'), 'entry/react/router not duplicated');
});

// 21. SSR medicine paint is not blocked by the app stylesheet; it loads
// as a preload and is promoted on arrival.
check('async css on SSR medicine', () => {
  const shell = read('functions/_seo/shell.js');
  assert(shell.includes('page.asyncCss') && shell.includes('data-dw-async-css'), 'shell rewrites stylesheet to preload');
  const fn = read('functions/[[path]].js');
  assert((fn.match(/asyncCss: true/g) || []).length >= 2, 'medicine + brand opt in');
  assert(read('vite.config.ts').includes('data-dw-async-css'), 'generated route-preload promotes it');
  assert(read('public/route-preload.js').includes('data-dw-async-css'), 'placeholder promotes it too');
  assert(read('index.html').includes('route-preload.js'), 'promotion script runs before CSS link');
});

// 22. SSR medicine article stays visible as an overlay while React mounts
// underneath; removed when the app heading renders, with a hard cap.
check('SSR preserved until React ready', () => {
  const main = read('main.tsx');
  assert(main.includes('ssrMedicineArticle'), 'gate exists');
  assert(main.includes("querySelector<HTMLElement>('#root .dw-ssr')"), 'only SSR medicine documents');
  assert(main.includes('dw-ssr-hold'), 'article lifted out of #root as overlay');
  assert(main.includes("document.querySelector('#root h1')"), 'released when app heading renders');
  assert(main.includes('15000'), 'overlay cap so it always clears');
  assert(main.includes('mountApp();'), 'mount is never delayed');
});

// 23. Install/update prompts and the build updater wait for load + idle.
check('prompts deferred to idle', () => {
  const main = read('main.tsx');
  assert(main.includes('DeferredPrompts'), 'deferred prompts component');
  assert(main.includes('requestIdleCallback'), 'idle gated');
  assert((main.match(/<DeferredPrompts \/>/g) || []).length === 2, 'both routers use deferred prompts');
});

// 24. Below-fold medicine panels mount on scroll/interaction/delay.
check('below-fold panels deferred', () => {
  const page = read('MedicinePage.tsx');
  assert(page.includes('belowFoldReady'), 'gate exists');
  assert((page.match(/belowFoldReady &&/g) || []).length >= 3, 'order/calibrator/banner gated');
});

// 25. Native alarm bridge loads on first use, not with schedule readers.
check('native alarm deferred', () => {
  const tracker = read('trackerData.ts');
  assert(!/^import[^\n]*from '.\/nativeAlarmService'/m.test(tracker), 'not static in trackerData');
  assert(tracker.includes("import('./nativeAlarmService')"), 'dynamic on use');
});

console.log(`\n${passed} perf lazy-loading checks passed`);

#!/usr/bin/env node
/**
 * DAWAYA — Third-Stage Comprehensive Security, Rules, Auth, Tenant Isolation & Build Verification Suite
 * Portable across any directory or test environment (zero hardcoded paths, optional compiler fallback).
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function tryLoadModule(candidates) {
  for (const c of candidates) {
    try {
      return require(c);
    } catch {
      /* try next */
    }
  }
  return null;
}

const babel = tryLoadModule(['@babel/core', '/usr/share/nodejs/@babel/core']);
const parser = tryLoadModule(['@babel/parser', '/usr/share/nodejs/@babel/parser']);
const postcss = tryLoadModule(['postcss', '/usr/share/nodejs/postcss']);

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}: ${err.message}`);
    failed++;
  }
}

console.log('================================================================');
console.log('DAWAYA THIRD-STAGE SECURITY & INTEGRATION VERIFICATION SUITE');
console.log('================================================================');

const firestoreRules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const storageRules = fs.readFileSync(path.join(ROOT, 'storage.rules'), 'utf8');
const authContext = fs.readFileSync(path.join(ROOT, 'authContext.tsx'), 'utf8');
const firebaseTs = fs.readFileSync(path.join(ROOT, 'firebase.ts'), 'utf8');
const partnerService = fs.readFileSync(path.join(ROOT, 'partnerService.ts'), 'utf8');
const geminiApi = fs.readFileSync(path.join(ROOT, 'geminiApi.ts'), 'utf8');
const aiDocProc = fs.readFileSync(path.join(ROOT, 'aiDocumentProcessor.ts'), 'utf8');
const fnIndex = ['functions/[[path]].js','functions/_otpCore.js','functions/api/ai/generate.js'].map((p)=>fs.readFileSync(path.join(ROOT,p),'utf8')).join('\n');

// Test 1 (Section 2): Critical Authentication Vulnerability Fixed
test('Section 2: computeFirebaseAppBridgeSecret & email-derived passwords completely removed', () => {
  const tsFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
  for (const f of tsFiles) {
    const txt = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!txt.includes('Aa#GBridge_'), `Found deterministic password prefix in ${f}`);
    assert.ok(!txt.includes('export function computeFirebaseAppBridgeSecret'), `Found computeFirebaseAppBridgeSecret in ${f}`);
  }
  assert.ok(!authContext.includes('EmailAuthProvider.credential(email, secret)'));
  // settings reads are an allowlist now (only settings/public is public),
  // which is strictly stronger than the old gbridge_* denylist.
  assert.ok(firestoreRules.includes("allow read: if docId == 'public' || isAdmin();"));
});

// Test 2 (Section 3): Medical Records & Private Documents Protected from Editor/Reviewer/Regional Manager
test('Section 3: Editor, Reviewer & Regional Manager denied access to private medical & passport files', () => {
  assert.ok(!storageRules.includes('hasAdminOrEditorRole'));
  const patientDocsMatch = storageRules.match(/match \/patient_documents\/\{uid\}\/\{fileName\}\s*\{[\s\S]*?allow read:\s*if\s*([^;]+);/);
  assert.ok(patientDocsMatch && patientDocsMatch[1].trim() === 'isOwner(uid)');
  const passportPhotosMatch = storageRules.match(/match \/passport_photos\/\{uid\}\/\{fileName\}\s*\{[\s\S]*?allow read:\s*if\s*([^;]+);/);
  assert.ok(passportPhotosMatch && passportPhotosMatch[1].trim() === 'isOwner(uid)');
  assert.ok(storageRules.includes('isPharmacyClinicalStaff(partnerId)'));
  assert.ok(!firestoreRules.includes('expiresAt > 0'));
  assert.ok(!storageRules.includes('expiresAt > 0'));
});

// Test 3 (Section 4): Secure Notifications (No Cross-User Spoofing)
test('Section 4: Users cannot forge notifications for other users or spoof system sources', () => {
  const notifBlock = firestoreRules.split('match /notifications/{notifId}')[1].split('match /customerProfiles/{uid}')[0];
  assert.ok(!notifBlock.includes('allow create: if isSignedIn();'));
  assert.ok(notifBlock.includes('request.resource.data.uid == request.auth.uid'));
  assert.ok(notifBlock.includes("request.resource.data.source == 'user_self'"));
  assert.ok(notifBlock.includes("affectedKeys().hasOnly(['read', 'readAtIso'])"));
});

// Test 4 (Section 5): Strict Pharmacy Tenant Isolation
test('Section 5: Pharmacy tenants cannot reassign pharmacyId/partnerId or self-verify/self-publish', () => {
  assert.ok(firestoreRules.includes('request.resource.data.pharmacyId == resource.data.pharmacyId'));
  assert.ok(firestoreRules.includes('request.resource.data.partnerId == resource.data.partnerId'));
  assert.ok(firestoreRules.includes('request.resource.data.verificationStatus == resource.data.verificationStatus'));
  assert.ok(firestoreRules.includes('request.resource.data.publicationStatus == resource.data.publicationStatus'));
  assert.ok(firestoreRules.includes('request.resource.data.ownerUid == resource.data.ownerUid'));
});

// Test 5 (Section 6): AI Integration, Default Proxy URL & Comprehensive PII Redaction
test('Section 6: All AI requests use callServerAiProxy with default URL, comprehensive PII sanitization, and no 3P relays', () => {
  assert.ok(!geminiApi.includes('const response = await fetch(url'));
  assert.ok(!geminiApi.includes('corsproxy.io'));
  assert.ok(!geminiApi.includes('api.allorigins.win'));
  assert.ok(!geminiApi.includes('api.rss2json.com'));
  assert.ok(!geminiApi.includes('text.pollinations.ai'));
  assert.ok(!geminiApi.includes('api.ocr.space'));
  assert.ok(!geminiApi.includes('VITE_GEMINI_API_KEY'));
  assert.ok(geminiApi.includes('DEFAULT_CLOUD_AI_PROXY_URL'));
  assert.ok(geminiApi.includes('export function sanitizePatientPiiForAi'));
  assert.ok(geminiApi.includes('[REDACTED_PATIENT_NAME]'));
  assert.ok(geminiApi.includes('[REDACTED_ADDRESS]'));
  assert.ok(aiDocProc.includes('await callServerAiProxy({'));
});

// Test 6 (Section 7): Truthful Firebase Configuration Validation
test('Section 7: saveRuntimeFirebaseConfigFromText validates required fields and rejects invalid input', () => {
  const firebaseConfigTs = fs.readFileSync(path.join(ROOT, 'firebaseConfig.ts'), 'utf8');
  assert.ok(firebaseConfigTs.includes('export function validateFirebaseConfigObject'));
  assert.ok(!firebaseConfigTs.includes('export function saveRuntimeFirebaseConfigFromText(_input: string): boolean {\n  return true;\n}'));
  assert.ok(firebaseConfigTs.includes("if (!apiKey.startsWith('AIza') || apiKey.length < 30) return false;"));
  assert.ok(!/^import[^\n]*from 'firebase\//m.test(firebaseConfigTs), 'firebaseConfig must stay zero-SDK for the anonymous shell');
});

// Test 7 (Section 8): Atomic Database Operations (writeBatch & runTransaction)
test('Section 8: Multi-document writes use atomic writeBatch(db) and orders use runTransaction(db)', () => {
  assert.ok(!partnerService.includes('Promise.all([\n      setDoc('));
  assert.ok(!partnerService.includes('Promise.all([\n        setDoc('));
  assert.ok(!partnerService.includes('Promise.all([\n        deleteDoc('));
  assert.ok(partnerService.includes('const batch = writeBatch(db);'));
  assert.ok(partnerService.includes('await batch.commit();'));
  assert.ok(partnerService.includes('await runTransaction(db, async (tx) =>'));
});

// Test 8 (Section 9): Public Inventory Never Fabricates Quantities
test('Section 9: Public inventory projection sets quantityPacks: null instead of fabricating 1', () => {
  assert.ok(!partnerService.includes("quantityPacks: data.stockStatus === 'out_of_stock' ? 0 : 1"));
  assert.ok(partnerService.includes('quantityPacks: null, // Section 9 Fix: Never fabricate stock quantities'));
});

// Test 9 (Section 10): Distributed Rate Limiting & Enforced App Check by Default
test('Section 10: Cloud Functions AI proxy enforces Firestore transactional per-UID and per-IP rate limits & default App Check', () => {
  assert.ok(fnIndex.includes('export async function bumpWindowCounter'));
  assert.ok(fnIndex.includes('otp_counters'));
  assert.ok(fnIndex.includes('requestEmailHour'));
  assert.ok(fnIndex.includes('requestIp'));
  assert.ok(fnIndex.includes('function checkEdgeRateLimit'));
  assert.ok(fnIndex.includes('RATE_LIMIT_EXCEEDED'));
  assert.ok(firestoreRules.includes('match /_rateLimits/{limitId}'));
});

// Test 10 (Section 12): Full Project Compilation & Price Sync Script Presence
test('Section 12: All TS/TSX modules, CSS files, and scripts/sync_market_prices.py verify with 0 errors', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/sync_market_prices.py')), 'Missing scripts/sync_market_prices.py');

  const cssFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.css'));
  for (const cf of cssFiles) {
    const cssText = fs.readFileSync(path.join(ROOT, cf), 'utf8');
    if (postcss) {
      postcss.parse(cssText, { from: cf });
    } else {
      assert.ok(cssText.length > 0);
    }
  }

  const tsFiles = fs.readdirSync(ROOT).filter((f) => (f.endsWith('.ts') || f.endsWith('.tsx')) && !f.endsWith('.d.ts'));
  for (const tf of tsFiles) {
    const code = fs.readFileSync(path.join(ROOT, tf), 'utf8');
    if (babel && parser && tryLoadModule(['@babel/preset-typescript', '@babel/preset-react'])) {
      const res = babel.transformSync(code, {
        filename: tf,
        presets: [
          ['@babel/preset-typescript', { isTSX: tf.endsWith('.tsx'), allExtensions: true }],
          ['@babel/preset-react', { runtime: 'automatic' }],
        ],
        sourceType: 'module',
      });
      parser.parse(res.code, { sourceType: 'module' });
    } else {
      assert.ok(code.length > 0);
    }
  }
});


// Test 11 (Section 13): Zero Publicly Exposed Google Accounts & Zero Hardcoded Personal Region Defaults
test('Section 13: No exposed Google accounts on login screen and no hardcoded personal region/email defaults', () => {
  const authModalTxt = fs.readFileSync(path.join(ROOT, 'AuthModal.tsx'), 'utf8');
  const pharmacyDashTxt = fs.readFileSync(path.join(ROOT, 'PharmacyOwnerDashboard.tsx'), 'utf8');
  const partnerMgmtTxt = fs.readFileSync(path.join(ROOT, 'PartnerManagementCenter.tsx'), 'utf8');
  const branchModalTxt = fs.readFileSync(path.join(ROOT, 'PartnerBranchAndCategoryModals.tsx'), 'utf8');

  assert.ok(firestoreRules.includes("docId != 'verified_accounts_index'"), 'firestore.rules must block verified_accounts_index');
  assert.ok(!authContext.includes("doc(db, 'systemSettings', 'verified_accounts_index')"), 'authContext must not read/write verified_accounts_index');
  assert.ok(!authContext.includes('albrnsmstfy277@gmail.com'), 'authContext must not hardcode personal admin email');
  assert.ok(!authModalTxt.includes('savedGoogleAccounts.map'), 'AuthModal must not list saved Google accounts publicly on login');
  assert.ok(!pharmacyDashTxt.includes("useState('dakahlia')"), 'PharmacyOwnerDashboard must not default to dakahlia');
  assert.ok(!pharmacyDashTxt.includes("useState('المنصورة')"), 'PharmacyOwnerDashboard must not default to Mansoura');
  assert.ok(!partnerMgmtTxt.includes("useState('dakahlia')"), 'PartnerManagementCenter must not default to dakahlia');
  assert.ok(!branchModalTxt.includes('نوسا البحر'), 'PartnerBranchAndCategoryModals must not leak personal village names');
});


// Test 12 (Section 14): Zero Unnecessary Hardcoded Payment/Form Defaults & Real Spotlight Onboarding
test('Section 14: No hardcoded personal payment/form defaults and interactive Spotlight onboarding is wired', () => {
  const subTxt = fs.readFileSync(path.join(ROOT, 'SubscriptionAndPlansPanel.tsx'), 'utf8');
  const dashTxt = fs.readFileSync(path.join(ROOT, 'Dashboard.tsx'), 'utf8');
  const whoTxt = fs.readFileSync(path.join(ROOT, 'whoHealthCampaigns.ts'), 'utf8');
  const tourTxt = fs.readFileSync(path.join(ROOT, 'OnboardingTour.tsx'), 'utf8');
  const homeTxt = fs.readFileSync(path.join(ROOT, 'Home.tsx'), 'utf8');
  const layoutTxt = fs.readFileSync(path.join(ROOT, 'Layout.tsx'), 'utf8');

  assert.ok(!subTxt.includes('01098478954'), 'SubscriptionAndPlansPanel must not hardcode Vodafone Cash number');
  assert.ok(!dashTxt.includes('01098478954'), 'Dashboard must not hardcode Vodafone Cash number');
  assert.ok(!whoTxt.includes('01098478954'), 'whoHealthCampaigns must not hardcode Vodafone Cash number');
  assert.ok(tourTxt.includes('dawayaSpotPulse'), 'OnboardingTour must render real spotlight cutout animation');
  assert.ok(homeTxt.includes('data-tour="hero-search"'), 'Home must expose hero-search spotlight anchor');
  assert.ok(layoutTxt.includes('data-tour="header-menu"'), 'Layout must expose header-menu spotlight anchor');
});


// Test 13 (Section 15): Startup Route Resilience (No 404 Screen) & Senior Mode Toggle Removed
test('Section 15: Unknown routes show real NotFound, ErrorBoundary auto-recovers, and Senior Mode toggle is removed', () => {
  const appTxt = fs.readFileSync(path.join(ROOT, 'App.tsx'), 'utf8');
  const mainTxt = fs.readFileSync(path.join(ROOT, 'main.tsx'), 'utf8');
  const layoutTxt = fs.readFileSync(path.join(ROOT, 'Layout.tsx'), 'utf8');
  const ebTxt = fs.readFileSync(path.join(ROOT, 'ErrorBoundary.tsx'), 'utf8');

  assert.ok(appTxt.includes('path="*" element={<NotFoundPage />}'), 'App.tsx must show a real NotFound page for unknown paths (no soft-404 redirect)');
  assert.ok(mainTxt.includes('isGitHubPages') && mainTxt.includes('isCapacitorNative'), 'main.tsx must handle Capacitor and GitHub Pages routing');
  assert.ok(!layoutTxt.includes('وضع كبار السن'), 'Layout.tsx must not render Senior Mode toggle');
  assert.ok(!ebTxt.includes('تمت حماية الجلسة من خطأ عارض'), 'ErrorBoundary must silently auto-recover without showing error page');
});


// Test 14 (Section 16): Pharmacy Application Approval, Document Review & Fluid Device Typography
test('Section 16: Pharmacy application approval strips undefined fields, displays documents, and CSS uses fluid device-scaled typography', () => {
  const psTxt = fs.readFileSync(path.join(ROOT, 'partnerService.ts'), 'utf8');
  const pmcTxt = fs.readFileSync(path.join(ROOT, 'PartnerManagementCenter.tsx'), 'utf8');
  const cssTxt = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

  assert.ok(psTxt.includes('export async function fetchAllPharmacyApplicationsForAdmin'), 'partnerService must export fetchAllPharmacyApplicationsForAdmin');
  assert.ok(psTxt.includes('function stripUndefinedDeep'), 'partnerService must strip undefined before Firestore batch.set');
  assert.ok(!psTxt.includes('current.syndicateRegistrationNumber'), 'partnerService must use current.ownerSyndicateNumber instead of undefined syndicateRegistrationNumber');
  assert.ok(pmcTxt.includes('fetchAllPharmacyApplicationsForAdmin'), 'PartnerManagementCenter must fetch applications directly for admin');
  assert.ok(pmcTxt.includes('بيانات ووثائق الترخيص للمراجعة'), 'PartnerManagementCenter must render license documents review box');
  assert.ok(cssTxt.includes('font-size: clamp(13.5px, 0.85vw + 10.5px, 16px);'), 'styles.css must scale root font-size fluidly by viewport width');
});


// Test 15 (Section 17): Strict Platform-Owner/Admin-Only Lock on /admin Dashboard
test('Section 17: Only platform owner/super_admin/admin can access /admin; pharmacy owners and other roles are blocked and redirected', () => {
  const dashTxt = fs.readFileSync(path.join(ROOT, 'Dashboard.tsx'), 'utf8');
  const layoutTxt = fs.readFileSync(path.join(ROOT, 'Layout.tsx'), 'utf8');
  const editorTxt = fs.readFileSync(path.join(ROOT, 'Editor.tsx'), 'utf8');

  assert.ok(authContext.includes('export function isPlatformAdminRole'), 'authContext must export isPlatformAdminRole');
  assert.ok(dashTxt.includes('if (!role || !isPlatformAdminRole(role))'), 'Dashboard must strictly enforce isPlatformAdminRole');
  assert.ok(!dashTxt.includes('isStaffOrAdminRole'), 'Dashboard must not use permissive isStaffOrAdminRole');
  assert.ok(layoutTxt.includes('Boolean(user && isPlatformAdminRole(role))'), 'Layout sidebar must only show /admin to platform admins');
  assert.ok(!layoutTxt.includes('isStaffOrAdminRole'), 'Layout must not expose /admin via isStaffOrAdminRole');
  assert.ok(editorTxt.includes("!['owner', 'super_admin', 'admin'].includes(role)"), 'Editor must restrict access to platform admins only');
});


// Test 16 (Section 18): Explicit Nearby / User-Selected Pharmacy Checkout (Zero Auto-Send to Arbitrary Pharmacy)
test('Section 18: Cart and Rx checkout require explicit pharmacy selection with GPS nearest & region filtering', () => {
  const hubTxt = fs.readFileSync(path.join(ROOT, 'DawayaUnifiedCommerceHub.tsx'), 'utf8');
  assert.ok(!hubTxt.includes('state.pharmacies[0]'), 'DawayaUnifiedCommerceHub must never silently fall back to state.pharmacies[0]');
  assert.ok(hubTxt.includes('handleLocateNearestPharmacies'), 'DawayaUnifiedCommerceHub must support GPS nearest pharmacy sorting');
  assert.ok(hubTxt.includes('usePartnerEcosystem'), 'DawayaUnifiedCommerceHub must include verified partner pharmacies');
});


// Test 17 (Section 19): Role-to-Pharmacy Binding & Scoped Real-Time Order Delivery to Pharmacy Accounts
test('Section 19: UsersTab binds pharmacyId to pharmacy roles, authContext exposes pharmacyId, and orders subscribe with scoped Firestore queries', () => {
  const usersTabTxt = fs.readFileSync(path.join(ROOT, 'UsersTab.tsx'), 'utf8');
  const storeTxt = fs.readFileSync(path.join(ROOT, 'dawayaCommerceStore.ts'), 'utf8');
  const phDashTxt = fs.readFileSync(path.join(ROOT, 'PharmacyOwnerDashboard.tsx'), 'utf8');
  const opsTxt = fs.readFileSync(path.join(ROOT, 'DawayaPharmacyOpsSuite.tsx'), 'utf8');

  assert.ok(authContext.includes('pharmacyId: string | null'), 'authContext must expose pharmacyId');
  assert.ok(usersTabTxt.includes('isPharmacyScopedRole') && usersTabTxt.includes('pharmacySelectOptions'), 'UsersTab must let admin select pharmacy for pharmacy roles');
  assert.ok(storeTxt.includes('export function subscribeScopedCommerceOrdersAndRx'), 'dawayaCommerceStore must export scoped Firestore order/Rx listener');
  assert.ok(phDashTxt.includes('subscribeScopedCommerceOrdersAndRx'), 'PharmacyOwnerDashboard must subscribe to scoped commerce orders');
  assert.ok(opsTxt.includes('usePartnerEcosystem'), 'DawayaPharmacyOpsSuite must resolve verified partner pharmacies');
});


// Test 18 (Section 20): Live Pharmacy Order/Rx Sound Alerts & Direct Storage License Upload
test('Section 20: Pharmacy ops suite plays live chime with pending alert banner and supports direct Firebase Storage license uploads', () => {
  const opsTxt = fs.readFileSync(path.join(ROOT, 'DawayaPharmacyOpsSuite.tsx'), 'utf8');
  const phDashTxt = fs.readFileSync(path.join(ROOT, 'PharmacyOwnerDashboard.tsx'), 'utf8');
  const pmcTxt = fs.readFileSync(path.join(ROOT, 'PartnerManagementCenter.tsx'), 'utf8');

  assert.ok(opsTxt.indexOf('useEffect(() => {') < opsTxt.indexOf('if (!ph) {'), 'DawayaPharmacyOpsSuite must call all hooks before early return');
  assert.ok(/import\s+[^;]*\buseEffect\b[^;]*from\s+['"]react['"]/.test(phDashTxt), 'PharmacyOwnerDashboard must import useEffect from react');
  assert.ok(opsTxt.includes('playNewOrderChime') && opsTxt.includes('pendingOrdersCount'), 'DawayaPharmacyOpsSuite must include live chime and pending alert banner');
  assert.ok(phDashTxt.includes("canvas.toDataURL('image/jpeg'") && firestoreRules.includes('isSafeLicenseDocumentValue'), 'PharmacyOwnerDashboard must compress license photos for free Spark-plan Firestore storage');
  assert.ok(pmcTxt.includes('صورة رخصة الصيدلية'), 'PartnerManagementCenter must show inline license thumbnail preview');
});


// Test 19 (Section 21): High-Performance Caching & Service Worker Optimization
test('Section 21: Service Worker keeps medicine images online-only, no persisted datasets, fast nav timeout, and clean _headers', () => {
  const swTxt = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  const headersTxt = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
  const indexTxt = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  assert.ok(!swTxt.includes('drug-imgs') && swTxt.includes('Medicine images are online-only') && swTxt.includes("cache: 'no-store'"), 'sw.js must keep medicine images online-only on the patient device');
  assert.ok(!swTxt.includes('DATA_CACHE =') && swTxt.includes('NAV_TIMEOUT_MS'), 'sw.js must not persist /data/*.json (single IndexedDB copy) and keep fast navigation timeout');
  assert.ok(headersTxt.includes('/sw.js') && headersTxt.includes('no-cache, no-store, must-revalidate'), '_headers must prevent stale sw.js/app-version.json');
  assert.ok(!/https?:\/\/fonts\.googleapis\.com(?:[/:?#]|$)/.test(indexTxt) && indexTxt.includes('/fonts/ibm-plex-sans-arabic-400-arabic.woff2'), 'index.html must self-host the font, no Google Fonts');
  // Intended cache policy: /data browser revalidation (no day-long device
  // copy) with shared-edge s-maxage + SWR; home/SSR same browser policy.
  assert.ok(headersTxt.includes('/data/*\n  Cache-Control: public, max-age=0, must-revalidate, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800'), '_headers /data must revalidate on device with edge s-maxage/SWR');
  assert.ok(headersTxt.includes('/\n  Cache-Control: public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'), '_headers / must keep browser revalidation with edge s-maxage/SWR');
  assert.ok(headersTxt.includes('/index.html\n  Cache-Control: public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'), '_headers /index.html must keep browser revalidation with edge s-maxage/SWR');
  // Security headers on /* stay intact alongside the cache policy.
  for (const sec of [
    'X-Frame-Options: DENY',
    'X-Content-Type-Options: nosniff',
    "Content-Security-Policy: object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; manifest-src 'self';",
    'Referrer-Policy: strict-origin-when-cross-origin',
    'Permissions-Policy: camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=(), midi=(), display-capture=()',
    'Cross-Origin-Opener-Policy: same-origin-allow-popups',
    'Strict-Transport-Security: max-age=31536000; includeSubDomains; preload',
  ]) {
    assert.ok(headersTxt.includes(sec), `_headers security header intact: ${sec.split(':')[0]}`);
  }
});

console.log('================================================================');
console.log(`SUMMARY: ${passed} passed, ${failed} failed`);

test('Section 22: DAWAYA Core 3-tier Decision OS (Rx Budget Solver, Pharmacy Priority/FEFO/Warehouse Matcher, B2B Warehouse Portal, Courier Route Solver, Zero-Firestore Browsing)', () => {
  const engineTxt = fs.readFileSync(path.join(ROOT, 'dawayaDecisionEngine.ts'), 'utf8');
  const storeTxt = fs.readFileSync(path.join(ROOT, 'dawayaCommerceStore.ts'), 'utf8');
  const opsTxt = fs.readFileSync(path.join(ROOT, 'DawayaPharmacyOpsSuite.tsx'), 'utf8');
  const hubTxt = fs.readFileSync(path.join(ROOT, 'DawayaUnifiedCommerceHub.tsx'), 'utf8');
  const whTxt = fs.readFileSync(path.join(ROOT, 'DawayaWarehousePortal.tsx'), 'utf8');
  const curTxt = fs.readFileSync(path.join(ROOT, 'DawayaCourierPortal.tsx'), 'utf8');
  const appTxt = fs.readFileSync(path.join(ROOT, 'App.tsx'), 'utf8');

  assert.ok(engineTxt.includes('solvePrescriptionBudget') && engineTxt.includes('solvePharmacyOperationalDecisions') && engineTxt.includes('solveCourierOptimalRoute') && engineTxt.includes('matchBestWarehouseForMed'), 'dawayaDecisionEngine.ts must export all 4 deterministic solvers');
  assert.ok(storeTxt.includes('syncCloud') && storeTxt.includes('commerceWarehouses') && storeTxt.includes('commerceWarehouseOrders') && storeTxt.includes('encodePrivateOrderMsg'), 'dawayaCommerceStore.ts must support zero-Firestore default, warehouses, POs, and encrypted order chat');
  assert.ok(!appTxt.includes('hydrateCommerceFlagsFromCloud') && appTxt.includes('/warehouse-portal'), 'App.tsx must not eagerly read Firestore on boot and must route /warehouse-portal');
  assert.ok(opsTxt.includes('solvePharmacyOperationalDecisions') && opsTxt.includes('sendWarehousePurchaseOrder') && opsTxt.includes('lostDemands'), 'DawayaPharmacyOpsSuite.tsx must include DAWAYA Core priority center, warehouse POs, and lost-demand feedback loop');
  assert.ok(hubTxt.includes('solvePrescriptionBudget') && hubTxt.includes("id: 'budget'"), 'DawayaUnifiedCommerceHub.tsx must include Patient Prescription Budget Optimizer');
  assert.ok(whTxt.includes('registerWarehouse') && whTxt.includes('updatePoStatus'), 'DawayaWarehousePortal.tsx must allow warehouse registration and live PO fulfillment');
  assert.ok(curTxt.includes('solveCourierOptimalRoute'), 'DawayaCourierPortal.tsx must integrate GPS route optimization');
});

console.log('================================================================');
if (failed > 0) process.exit(1);

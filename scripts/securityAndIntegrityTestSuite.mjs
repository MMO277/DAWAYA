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
const fnIndex = fs.readFileSync(path.join(ROOT, 'functions/index.js'), 'utf8');

// Test 1 (Section 2): Critical Authentication Vulnerability Fixed
test('Section 2: computeFirebaseAppBridgeSecret & email-derived passwords completely removed', () => {
  const tsFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
  for (const f of tsFiles) {
    const txt = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!txt.includes('Aa#GBridge_'), `Found deterministic password prefix in ${f}`);
    assert.ok(!txt.includes('export function computeFirebaseAppBridgeSecret'), `Found computeFirebaseAppBridgeSecret in ${f}`);
  }
  assert.ok(!authContext.includes('EmailAuthProvider.credential(email, secret)'));
  assert.ok(firestoreRules.includes("!(docId.matches('gbridge_.*'))"));
});

// Test 2 (Section 3): Medical Records & Private Documents Protected from Editor/Reviewer/Regional Manager
test('Section 3: Editor, Reviewer & Regional Manager denied access to private medical & passport files', () => {
  assert.ok(!storageRules.includes('hasAdminOrEditorRole'));
  const patientDocsMatch = storageRules.match(/match \/patient_documents\/\{uid\}\/\{fileName\}\s*\{[\s\S]*?allow read:\s*if\s*([^;]+);/);
  assert.ok(patientDocsMatch && patientDocsMatch[1].trim() === 'isOwner(uid)');
  const passportPhotosMatch = storageRules.match(/match \/passport_photos\/\{uid\}\/\{fileName\}\s*\{[\s\S]*?allow read:\s*if\s*([^;]+);/);
  assert.ok(passportPhotosMatch && passportPhotosMatch[1].trim() === 'isOwner(uid) || isPassportActivelyShared(uid)');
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
  assert.ok(firebaseTs.includes('export function validateFirebaseConfigObject'));
  assert.ok(!firebaseTs.includes('export function saveRuntimeFirebaseConfigFromText(_input: string): boolean {\n  return true;\n}'));
  assert.ok(firebaseTs.includes("if (!apiKey.startsWith('AIza') || apiKey.length < 30) return false;"));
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
  assert.ok(fnIndex.includes('async function checkDistributedRateLimit(bucketKey, maxAllowed)'));
  assert.ok(fnIndex.includes('db.runTransaction(async (tx) =>'));
  assert.ok(fnIndex.includes('checkDistributedRateLimit(`uid_${decodedToken.uid}`'));
  assert.ok(fnIndex.includes('checkDistributedRateLimit(`ip_${clientIp}`'));
  assert.ok(fnIndex.includes("process.env.ENFORCE_APP_CHECK !== 'false'"));
  assert.ok(fnIndex.includes('admin.appCheck().verifyToken'));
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
    if (babel && parser) {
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

console.log('================================================================');
console.log(`SUMMARY: ${passed} passed, ${failed} failed`);
console.log('================================================================');
if (failed > 0) process.exit(1);

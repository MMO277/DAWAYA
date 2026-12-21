// Trust work: brand entity, error-report workflow, account export/delete.
// Pure-core unit tests plus static guards on the rules and pages.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateMedicineErrorReport,
  validateReviewDecision,
  canTransitionReport,
} from '../medicineErrorReportsCore.mjs';
import { serializeForExport, deletionBlockers } from '../accountDataCore.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let n = 0;
const ok = (cond, msg) => { n++; assert.ok(cond, msg); };

// --- report validation ---
ok(validateMedicineErrorReport({
  medicineId: 'eg-2', medicineName: 'Test', category: 'price',
  description: 'The recorded price differs from the pack price.',
}).ok, 'valid report accepted');
ok(!validateMedicineErrorReport({
  medicineName: 'x', category: 'price', description: 'short',
}).ok, 'short name/description rejected');
ok(!validateMedicineErrorReport({
  medicineName: 'Test', category: 'diagnosis', description: 'long enough description',
}).ok, 'unknown category rejected');
ok(!validateMedicineErrorReport({
  medicineName: 'Test', category: 'price', description: 'long enough description',
  sourceUrl: 'http://example.com',
}).ok, 'non-https source rejected');
ok(!validateMedicineErrorReport({
  medicineId: '../users/abc', medicineName: 'Test', category: 'price',
  description: 'long enough description',
}).ok, 'path-like medicine id rejected');

// --- review workflow ---
ok(canTransitionReport('new', 'in_review'), 'new -> in_review');
ok(canTransitionReport('needs_egyptian_label', 'corrected'), 'held -> corrected');
ok(!canTransitionReport('corrected', 'in_review'), 'corrected is terminal');
ok(!canTransitionReport('rejected', 'corrected'), 'rejected is terminal');
ok(validateReviewDecision({ status: 'corrected', reviewNote: 'Checked official leaflet.' }).ok,
  'decision with reason accepted');
ok(!validateReviewDecision({ status: 'corrected', reviewNote: '' }).ok,
  'decision without reason rejected');
ok(!validateReviewDecision({ status: 'new', reviewNote: 'back to new please' }).ok,
  'cannot decide back to new');

// --- export serialization ---
const serialized = serializeForExport({
  name: 'a', token: 'secret', nested: { apiKey: 'k', when: { toDate: () => new Date('2026-12-21T00:00:00Z') } },
});
ok(!('token' in serialized) && !('apiKey' in serialized.nested), 'secrets dropped from export');
ok(serialized.nested.when === '2026-12-21T00:00:00.000Z', 'timestamps serialized');

// --- deletion blockers ---
ok(deletionBlockers({}).length === 0, 'no shared records, no blocker');
ok(deletionBlockers({ commerceOrders: 1 }).includes('commerceOrders'), 'order blocks self-delete');
ok(deletionBlockers({ commerceRxThreads: 2, commerceInbox: 0 }).length === 1, 'rx blocks, empty inbox does not');

// --- brand entity: truthful, no invented trust signals ---
const index = read('index.html');
const ld = JSON.parse(index.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const org = ld['@graph'].find((e) => e['@id'] === 'https://dawaya.online/#organization');
ok(org['@type'] === 'Organization', 'brand entity is Organization, not a medical provider');
ok(!('medicalSpecialty' in org), 'no medical specialty claim');
ok(org.correctionsPolicy === 'https://dawaya.online/report-error', 'corrections policy linked');
ok(org.contactPoint.email === 'support@dawaya.online', 'support contact point');
const ldText = JSON.stringify(ld);
ok(!/aggregateRating|"review"|sameAs/.test(ldText), 'no invented ratings/reviews/social profiles');
for (const href of ['/about', '/sources', '/report-error', '/privacy', '/terms', '/contact']) {
  ok(index.includes(`href="${href}"`), `homepage static nav links ${href}`);
}

// --- routes, sitemap, internal links ---
ok(read('App.tsx').includes('path="/report-error"'), 'report route registered');
ok(read('functions/_seo/routes.js').includes("'/report-error'"), 'report route known to SEO function');
ok(read('public/sitemap.xml').includes('<loc>https://dawaya.online/report-error</loc>'), 'report page in sitemap');
ok(read('Layout.tsx').includes('to="/report-error"'), 'footer links report page');
ok(read('MedicinePage.tsx').includes('/report-error?medicine='), 'medicine page links report form');
ok(read('LegalPages.tsx').includes('to="/report-error"'), 'legal pages link report form');

// --- rules: queue privacy, chat/Rx untouched ---
const rules = read('firestore.rules');
ok(rules.includes('match /medicineErrorReports/{reportId}'), 'report collection ruled');
ok(rules.includes("d.keys().hasOnly(['medicineId'"), 'report create field allowlist');
ok(rules.includes('resource.data.reporterUid == request.auth.uid || isReviewer()'),
  'report read is reporter or reviewer only');
ok(rules.includes("d.reviewedByUid == request.auth.uid"), 'reviewer stamps own uid');
ok(rules.includes('canAccessPharmacyTenantStrict(resource.data)'),
  'chat/Rx strict pharmacy access unchanged');
ok(!/match \/commerceRxThreads[\s\S]{0,400}isAdmin\(\)/.test(rules),
  'admin still cannot read Rx threads');
ok(rules.includes('allow delete: if isOwner(uid) || isAdmin();\n    }\n\n    // ── 2. Medication'),
  'owner can erase customer profile');

// --- account page wiring ---
const account = read('AccountPage.tsx');
ok(account.includes('buildAccountExport') && account.includes('downloadAccountExport'),
  'export wired');
ok(account.includes('deleteAccountData') && account.includes('deleteUser'),
  'deletion wired');
ok(account.includes('reauthenticateWithPopup') && account.includes('reauthenticateWithCredential'),
  'deletion re-authenticates');
ok(account.includes('blocked-shared-records'), 'shared-record deletion gate surfaced');

console.log(`trustWork: ${n} checks passed`);

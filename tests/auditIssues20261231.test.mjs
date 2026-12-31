import test from 'node:test'; import assert from 'node:assert'; import fs from 'node:fs';
const read=f=>fs.readFileSync(f,'utf8');
test('panadol joint image not extra',()=>{const d=JSON.parse(read('public/data/dawaya_drug_images.json'));assert.match(d.byId['eg-24481'],/panadol-joint/);assert.doesNotMatch(d.byKeyword['panadol'],/extra/i);assert.match(d.byKeyword['panadol joint'],/panadol-joint/);assert.match(read('dawayaDrugDatabaseService.ts'),/eg-24481/);});
test('review contradiction fixed',()=>{assert.match(read('MedicinePage.tsx'),/requires_verification.*pending_review/s);assert.match(read('StatusBadge.tsx'),/\|\| config\.draft/);});
test('forgot wording link',()=>{assert.match(read('AuthModal.tsx'),/إرسال رابط الاستعادة/);assert.doesNotMatch(read('AuthModal.tsx'),/إرسال كود التحقق \(OTP\)/);});
test('enter closes suggestions',()=>{assert.match(read('Medicines.tsx'),/e\.key === 'Enter'\) \{\s*e\.preventDefault\(\);\s*setSearchFocused\(false\);/);});
test('dynamic counts',()=>{const m=read('Medicines.tsx');assert.match(m,/allCommercialProducts\.length\} عبوة/);assert.doesNotMatch(m,/267 عبوة و32/);});

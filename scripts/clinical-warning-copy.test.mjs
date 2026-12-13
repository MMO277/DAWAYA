import fs from 'node:fs';
import assert from 'node:assert/strict';

const root = process.cwd();
const service = fs.readFileSync(new URL('../dawayaDrugDatabaseService.ts', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../MedicinePage.tsx', import.meta.url), 'utf8');

assert.ok(service.includes('This does not establish that the medicine is warning-free or suitable for the patient'), 'English missing-warning copy must not imply safety');
assert.ok(service.includes('هذا لا يثبت خلو الدواء من التحذيرات أو ملاءمته لهذه الحالة'), 'Arabic missing-warning copy must not imply safety');
assert.ok(service.includes('A complete clinical contraindication list is not available in this record'), 'Fallback contraindications must disclose incomplete clinical data');
assert.ok(service.includes('لم تتوفر في هذا السجل قائمة سريرية مكتملة بموانع الاستعمال'), 'Arabic fallback contraindications must disclose incomplete clinical data');
assert.ok(page.includes("'No flag recorded'"), 'Unflagged conditions must be labelled as not recorded');
assert.ok(page.includes("'لا توجد إشارة مسجلة'"), 'Arabic unflagged conditions must be labelled as not recorded');
assert.ok(!page.includes("'Standard'"), 'Unflagged condition must not be presented as standard/safe');
assert.ok(!page.includes("'آمن قياسياً'"), 'Arabic unflagged condition must not be presented as safe');
assert.ok(page.includes("color: w.flag ? '#b91c1c': '#64748b'"), 'Unflagged state must use neutral color');

console.log('Clinical warning neutral-state regression checks: 9 passed.');

// CI trigger commit: execute the isolated clinical-warning regression workflow.

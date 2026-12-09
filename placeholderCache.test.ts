import assert from 'node:assert/strict';
import { buildPermittedPatientContextPrompt, isPlaceholderOnlyPatientContext } from './aiConversationContext';

// The exact placeholder lines the server will accept, kept here so a wording change in the prompt
// builder fails this test instead of silently letting a real value through.
const PLACEHOLDER_LINES = [
  '[ملف المريض الكامل المحدث في الحساب الآن]:',
  '• اسم المريض: مريض دوايا',
  '• السن: غير مسجل | الوزن: غير مسجل | فصيلة الدم: غير محددة',
  '• وظائف الكلى: طبيعية | وظائف الكبد: طبيعية',
  '• المهنة وطبيعة العمل: عام',
  '• المهنة وطبيعة العمل: general',
  '• الحساسية الدوائية الممنوعة: لا توجد حساسية مسجلة',
  '• الأمراض المزمنة: لا توجد أمراض مزمنة مسجلة',
  '• الأدوية الحالية التي يتناولها المريض بالفعل: لا توجد أدوية مسجلة حالياً',
];

const emptyProfile: any = {};
const base = { profile: emptyProfile, schedules: [] as any[], prescriptions: [] as any[] };

// 1. An empty profile is the placeholder version.
assert.equal(isPlaceholderOnlyPatientContext(base), true, 'empty profile must count as placeholder only');

// 2. The block it builds is exactly the whitelisted lines, so the server accepts it.
const contextText = buildPermittedPatientContextPrompt({ ...base, lang: 'ar' as any });
const start = contextText.indexOf('[ملف المريض');
const nextSection = contextText.indexOf('\n[', start + 1);
const block = contextText.slice(start, nextSection === -1 ? contextText.length : nextSection).trim();
const built = block.split('\n').map((l) => l.trim()).filter(Boolean);
for (const line of built) {
  assert.ok(PLACEHOLDER_LINES.includes(line), 'unexpected line in placeholder block: ' + line);
}
assert.ok(built.length > 0, 'placeholder block must not be empty');

// 2b. The default occupation values count as empty.
assert.equal(isPlaceholderOnlyPatientContext({ ...base, profile: { occupation: 'general' } as any }), true);
assert.equal(isPlaceholderOnlyPatientContext({ ...base, profile: { occupation: 'عام' } as any }), true);

// 3. Any real field makes it personal, so it can never be cached.
const cases: Array<[string, any]> = [
  ['name', { profile: { name: 'مصطفى' } }],
  ['displayName', { profile: { displayName: 'مصطفى' } }],
  ['age', { profile: { age: 41 } }],
  ['weight', { profile: { weightKg: 88 } }],
  ['bloodType', { profile: { bloodType: 'O+' } }],
  ['kidney', { profile: { renalStatus: 'impaired' } }],
  ['liver', { profile: { hepaticStatus: 'impaired' } }],
  ['occupation', { profile: { occupation: 'driver_transport' } }],
  ['occupationOther', { profile: { occupation: 'teacher' } }],
  ['allergy', { profile: { allergies: [{ drugName: 'بنسلين' }] } }],
  ['chronic', { profile: { chronicConditions: ['سكري'] } }],
  ['medicine', { profile: { medications: [{ drugName: 'باراسيتامول', status: 'active' }] } }],
  ['leaflet', { profile: { medicalDocuments: [{ category: 'leaflet', title: 'نشرة' }] } }],
  ['schedule', { schedules: [{ medicineName: 'أوجمنتين' }] }],
  ['prescription', { prescriptions: [{ medicineName: 'أوجمنتين' }] }],
];
for (const [label, patch] of cases) {
  const merged = { ...base, ...patch, profile: { ...emptyProfile, ...(patch.profile || {}) } };
  assert.equal(
    isPlaceholderOnlyPatientContext(merged as any),
    false,
    'a block with a real ' + label + ' must never be treated as placeholder only'
  );
}

// 4. Real values also change the built block away from the whitelist, which is what the server checks.
const withAge = buildPermittedPatientContextPrompt({
  profile: { age: 41 } as any,
  schedules: [],
  prescriptions: [],
  lang: 'ar' as any,
});
const aStart = withAge.indexOf('[ملف المريض');
const aNext = withAge.indexOf('\n[', aStart + 1);
const realLines = withAge.slice(aStart, aNext === -1 ? withAge.length : aNext).trim().split('\n').map((l) => l.trim()).filter(Boolean);
assert.ok(
  realLines.some((line) => !PLACEHOLDER_LINES.includes(line)),
  'a real age must produce a line the server will not accept'
);

console.log('placeholderCache: all assertions passed');

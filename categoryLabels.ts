/**
 * Therapeutic category labels, split out of dawayaDrugDatabaseService so
 * the home shell can label search suggestions without importing the whole
 * drug database service (Firestore + catalogue) into first paint.
 */
export type DawayaTherapeuticCategory =
 | 'antibiotics'
 | 'anti_infectives'
 | 'analgesics_antipyretics'
 | 'respiratory_cold_allergy'
 | 'cardiovascular'
 | 'endocrine_diabetes'
 | 'gastrointestinal'
 | 'neurology_psychiatry'
 | 'vitamins_supplements'
 | 'dermatology_personal_care'
 | 'oncology_immunology'
 | 'ophthalmology_ent'
 | 'general_medicine';

export const DAWAYA_CATEGORY_LABELS: Record<
 DawayaTherapeuticCategory,
 { ar: string; en: string; icon: string }
> = {
 antibiotics: {
 ar: 'المضادات الحيوية ومضادات البكتيريا',
 en: 'Antibiotics & Antibacterials',
 icon: 'bacteria',
 },
 anti_infectives: {
 ar: 'مضادات الفيروسات والفطريات والطفيليات',
 en: 'Antivirals, Antifungals & Antiparasitics',
 icon: 'shieldCheck',
 },
 analgesics_antipyretics: {
 ar: 'المسكنات ومضادات الالتهاب وخافضات الحرارة',
 en: 'Analgesics, NSAIDs & Antipyretics',
 icon: 'thermometer',
 },
 respiratory_cold_allergy: {
 ar: 'أدوية البرد والكحة والجهاز التنفسي والحساسية',
 en: 'Cold, Cough, Respiratory & Allergy',
 icon: 'lungs',
 },
 cardiovascular: {
 ar: 'أدوية القلب والضغط والكوليسترول والسيولة',
 en: 'Cardiovascular, Blood Pressure & Statins',
 icon: 'heart',
 },
 endocrine_diabetes: {
 ar: 'أدوية السكري والغدد الصماء',
 en: 'Diabetes & Endocrine Medications',
 icon: 'activity',
 },
 gastrointestinal: {
 ar: 'أدوية الجهاز الهضمي والمعدة والقولون',
 en: 'Gastrointestinal & Acid Control',
 icon: '',
 },
 neurology_psychiatry: {
 ar: 'أدوية الأعصاب والطب النفسي والمخ',
 en: 'Neurology & Psychiatry',
 icon: 'brain',
 },
 vitamins_supplements: {
 ar: 'الفيتامينات والمكملات الغذائية والمعادن',
 en: 'Vitamins, Minerals & Supplements',
 icon: '',
 },
 dermatology_personal_care: {
 ar: 'الأدوية الجلدية وغسولات وكريمات البشرة',
 en: 'Dermatology, Facial Cleansers & Skincare',
 icon: '',
 },
 oncology_immunology: {
 ar: 'أدوية الأورام والمناعة',
 en: 'Oncology & Immunology',
 icon: 'flaskConical',
 },
 ophthalmology_ent: {
 ar: 'أدوية العيون والأنف والأذن',
 en: 'Ophthalmology & ENT',
 icon: 'eye',
 },
 general_medicine: {
 ar: 'تخصصات دوائية وطبية أخرى',
 en: 'Other Pharmaceutical Categories',
 icon: 'pill',
 },
};


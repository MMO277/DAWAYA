/**
 * Build the per-medicine data the Pages Function needs to answer /medicine/<id>
 * with a real <head> and real content before any JavaScript runs.
 *
 * Source of truth is the same 27 full-record chunk files the app loads
 * (public/data/chunks/meds_chunk_0..26.json), plus the search index for the 25
 * skincare ids that have no full record yet. Output is one small file per id
 * bucket so a request fetches ~400 KB instead of 86 MB:
 *
 *   public/data/ssr/med-<bucket>.json
 *
 * Bucket = floor(numeric part of the id / 1000), so the Function can work out
 * which file it needs from the id alone, with no map file to fetch.
 *
 * Run: node scripts/build_ssr_medicines.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHUNKS = path.join(ROOT, 'public/data/chunks');
const INDEX = path.join(ROOT, 'public/data/dawaya_medicines_search_index.json');
const OUT = path.join(ROOT, 'public/data/ssr');
// Last CONTENT-change date per record id (correction batches), maintained by
// scripts/bump_content_updated.mjs. `upd` below is max(price date, content
// date) in the separate `cupd` field, so sitemap <lastmod> reflects
// corrections while `upd` stays the honest price-update date shown on pages.
const CONTENT_UPDATED = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/content-updated.json'), 'utf8'));
  } catch {
    return {};
  }
})();
const BUCKET_SIZE = 250;
const INDICATIONS_MAX = 420;
const ALTERNATIVES_MAX = 4;

const FORM_AR = {
  tablet: 'أقراص',
  capsule: 'كبسولات',
  suspension: 'شراب / معلق',
  sachet: 'أكياس فموية',
  topical_cream_ointment: 'كريم أو مرهم موضعي',
  oral_drops: 'نقط فموية',
  ampoule: 'أمبولات',
  vial_iv_im: 'فيال للحقن',
  suppository: 'لبوس',
  infusion: 'محلول وريدي',
  eye_ear_drops: 'نقط للعين والأذن',
  eye_drops: 'قطرة عين',
  eye_gel: 'جل عين',
  intratracheal_suspension: 'معلق داخل القصبة الهوائية',
  catheter_lock_solution: 'محلول قفل قسطرة — ليس للحقن الجهازي',
  prefilled_pen: 'قلم حقن جاهز',
  prefilled_syringe: 'سرنجة جاهزة للحقن',
  cartridge: 'خرطوشة قلم حقن',
  vial: 'فيال للحقن',
  sublingual_tablet: 'أقراص تحت اللسان',
  inhaler: 'بخاخة استنشاق',
  inhalation_capsule: 'كبسولات استنشاق',
  nebuliser_solution: 'محلول نيبولايزر',
  nasal_spray: 'بخاخ أنف',
  topical_spray: 'سبراي موضعي',
  vaginal_cream: 'كريم مهبلي',
  inhalation_liquid: 'سائل استنشاقي للتخدير',
  nasal_solution: 'محلول أنفي',
  chewable_gum: 'علكة قابلة للمضغ',
  oral_paste: 'معجون فموي',
  intrauterine_device: 'لولب رحمي',
  haemodialysis_solution: 'محلول / مركز غسيل كلى',
  transdermal_patch: 'لصقة جلدية',
  inhalation_spray: 'بخاخ استنشاق',
  contact_lens_solution: 'محلول عدسات لاصقة',
  mouthwash: 'غسول فم / مضمضة — لا يُبلع',
  impregnated_dressing: 'ضمادة مشبعة موضعية',
  eye_ointment: 'مرهم عين',
  topical_solution: 'محلول موضعي للجلد — لا يُبلع',
  orodispersible_film: 'أفلام تذوب في الفم',
  oral_gel: 'جل فموي للثة والفم',
  eye_drops: 'قطرة عين',
  eye_gel: 'جل عين',
  intratracheal_suspension: 'معلق داخل القصبة الهوائية',
  catheter_lock_solution: 'محلول قفل قسطرة — ليس للحقن الجهازي',
  oral_spray: 'بخاخ فموي',
  ear_drops: 'قطرة أذن',
  irrigation_solution: 'محلول غسيل جراحي — ليس للحقن ولا للشرب',
  foaming_solution: 'محلول مطهر رغوي موضعي — لا يُبلع',
  oral_solution: 'محلول فموي',
  lozenge: 'أقراص استحلاب',
  vaginal_suppository: 'لبوس مهبلي فقط — لا شرجي',
  solution_for_peritoneal_dialysis: 'محلول غسيل بريتوني — لا يُحقن وريديًا ولا يُشرب',
  multipurpose_contact_lens_solution: 'محلول عدسات لاصقة — لا يُقطر في العين ولا يُبلع',
  dental_cartridge: 'خرطوشة تخدير أسنان — للحقن بيد طبيب الأسنان فقط',
  topical_gel: 'جل موضعي للجلد — لا يُبلع',
  scalp_application: 'محلول موضعي لفروة الرأس — لا يُبلع',
  rectal_enema: 'حقنة شرجية / إنيما — لا تُؤخذ بالفم',
  powder: 'مسحوق',
  aerosol_powder: 'بودرة سبراي موضعية — لا تُستنشق ولا تدخل العين',
  vaginal_tablet: 'أقراص مهبلية فقط — لا تُبلع',
  topical_powder: 'بودرة موضعية للجلد — لا تُبلع',
  vaginal_ovule: 'بويضة مهبلية فقط — لا تُبلع',
  powder_for_suspension: 'مسحوق للتحضير',
  nail_solution: 'محلول أظافر موضعي — لا يُبلع',
  nasal_irrigation_kit: 'طقم غسيل أنف — لا يُبلع ولا يُحقن',
};

const ROUTE_AR = {
  oral: 'عن طريق الفم',
  parenteral_iv_im: 'حقن (وريد / عضل)',
  topical: 'استخدام موضعي',
  rectal_vaginal: 'لبوس / مهبلي',
  rectal: 'لبوس شرجي فقط — لا مهبلي',
  ophthalmic_otic: 'للعين والأذن',
  subcutaneous: 'حقن تحت الجلد',
  sublingual: 'تحت اللسان',
  intravenous: 'حقن وريدي فقط',
  intravenous_subcutaneous: 'حقن وريدي أو تحت الجلد',
  inhalation: 'استنشاق',
  nasal: 'عن طريق الأنف',
  ophthalmic: 'للعين فقط',
  vaginal: 'مهبلي',
  intravenous_subcutaneous_intrathecal: 'حقن وريدي أو تحت الجلد أو داخل القراب',
  subcutaneous_intramuscular: 'حقن تحت الجلد أو عضلي',
  intramuscular: 'حقن عضلي فقط',
  intraocular: 'داخل العين (جراحي)',
  intraperitoneal: 'داخل التجويف البريتوني',
  oral_mucosal: 'موضعي في الفم',
  haemodialysis: 'غسيل كلى فقط — لا يُؤخذ بالفم ولا يُحقن مباشرة',
  intra_articular: 'حقن داخل المفصل',
  intrauterine: 'داخل الرحم',
  local_regional_injection: 'حقن موضعي / تخدير ناحي',
  transdermal: 'لصقة على الجلد',
  intravenous_intra_arterial: 'حقن وريدي أو داخل الشريان فقط — لا عضلي ولا داخل القراب',
  intravenous_intrathecal: 'حقن وريدي أو داخل القراب حسب التركيز — لا عضلي',
  intradermal: 'حقن داخل الجلد فقط',
  intrathecal: 'حقن داخل القراب فقط — لا وريدي ولا عضلي',
  catheter_lock: 'قفل قسطرة فقط — لا يُحقن في الجسم',
  intratracheal: 'داخل القصبة الهوائية فقط — لا وريدي ولا عضلي',
  irrigation: 'غسيل جراحي فقط — لا يُحقن ولا يُشرب',
  otic: 'للأذن فقط',
  diluent_only: 'مذيب / مخفف فقط — لا يُحقن مباشرة في الوريد',
  contact_lens_care: 'للعناية بالعدسات فقط — لا يُقطر في العين ولا يُبلع',
  subcutaneous_intramuscular_intravenous: 'حقن تحت الجلد أو عضلي أو وريدي ببطء',
  dental_infiltration: 'تخدير موضعي بالحقن في الفم بيد طبيب الأسنان فقط',
  intramuscular_or_deep_subcutaneous: 'حقن عضلي أو عميق تحت الجلد فقط — لا وريدي',
  oral_rectal: 'فموي أو شرجي حسب النشرة',
  ophthalmic_device: 'للعناية بالعدسات فقط — لا يُقطر في العين ولا يُبلع',
};

function trim(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('،'), cut.lastIndexOf(' '));
  return `${cut.slice(0, stop > max * 0.6 ? stop : max).trim()}…`;
}

// Strings the import left behind when it could not match a real active
// ingredient. Printing them as "المادة الفعالة" would state something false.
const PLACEHOLDER_INGREDIENT =
  /Formulation|Complex|formula$|Supportive|Care (Complex|Formulation)|^Skin Care|^sun protection|غير متوفر|Unavailable/i;

function realIngredient(value) {
  const text = String(value || '').trim();
  if (!text || PLACEHOLDER_INGREDIENT.test(text)) return '';
  return text;
}

function bucketOf(id) {
  const numeric = /^eg-(\d+)$/.exec(id);
  if (numeric) return String(Math.floor(Number(numeric[1]) / BUCKET_SIZE));
  return 'skin';
}

const chunkFiles = fs
  .readdirSync(CHUNKS)
  .filter((file) => file.endsWith('.json'))
  .sort();

const records = [];
for (const file of chunkFiles) {
  records.push(...JSON.parse(fs.readFileSync(path.join(CHUNKS, file), 'utf8')));
}

const byId = new Map();
for (const record of records) {
  if (record && record.id) byId.set(record.id, record);
}

// The search index carries 25 skincare ids that have no full record yet. They are
// real pages in the app, so they must not 404 for a crawler.
const searchIndex = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
let indexOnly = 0;
for (const item of searchIndex) {
  if (!item || !item.i || byId.has(item.i)) continue;
  indexOnly += 1;
  byId.set(item.i, {
    id: item.i,
    brandNameAr: item.a || '',
    brandNameEn: item.n || '',
    genericName: item.g || '',
    activeIngredients: item.g ? String(item.g).split('+') : [],
    strength: item.s || '',
    dosageForm: item.f || '',
    route: item.r || '',
    manufacturer: item.c || '',
    priceEgp: item.p || 0,
    oldPriceEgp: item.op || 0,
    barcode: item.b || '',
    pharmaceuticalCategory: item.d || '',
    usesSummaryAr: '',
    indicationsAr: '',
    warningsSummaryAr: '',
    contraindicationsAr: '',
    lastPriceUpdate: '',
    partial: true,
  });
}

// Alternatives: other products with the same complete active-ingredient set,
// cheapest first. Keying on the first ingredient alone put eye drops and oral
// cold syrups in one list that the page then called "same active ingredient".
function ingredientSetKey(record) {
  const parts = (record.activeIngredients || [])
    .map((item) => String(item || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/\b\d+(?:\.\d+)?\s*(?:mg|gm|g|mcg|iu|ml|%)\b/gi, '').trim().replace(/\s+/g, ''))
    .filter((item) => item && !PLACEHOLDER_INGREDIENT.test(item));
  if (!parts.length) return '';
  return [...new Set(parts)].sort().join('+');
}

const byIngredient = new Map();
for (const record of byId.values()) {
  const key = ingredientSetKey(record);
  if (!key) continue;
  if (!byIngredient.has(key)) byIngredient.set(key, []);
  byIngredient.get(key).push(record);
}
for (const list of byIngredient.values()) {
  list.sort((a, b) => (a.priceEgp || Infinity) - (b.priceEgp || Infinity));
}

const buckets = new Map();
let droppedNoName = 0;

for (const record of byId.values()) {
  const nameAr = String(record.brandNameAr || '').trim();
  const nameEn = String(record.brandNameEn || '').trim();
  if (!nameAr && !nameEn) {
    droppedNoName += 1;
    continue;
  }

  const ingredientKey = ingredientSetKey(record);
  // Exact equivalent = same ingredient set AND same non-empty strength,
  // dosage form and route (same rule as the app classifier). Everything
  // else is same-ingredient-different-form/strength and must never be
  // presented under an exact-alternatives heading (eg-2 tablets listed
  // syrups that way). Exact matches sort first.
  const normStrength = (value) =>
    String(value || '').toLowerCase().replace(/\s+/g, '').replace(/^(حسبالعبوة.*|as labeled.*)$/i, '');
  const isExact = (other) =>
    Boolean(normStrength(record.strength)) &&
    normStrength(other.strength) === normStrength(record.strength) &&
    Boolean(record.dosageForm) &&
    other.dosageForm === record.dosageForm &&
    Boolean(record.route) &&
    other.route === record.route;
  const alternatives = (ingredientKey ? byIngredient.get(ingredientKey) || [] : [])
    .filter((other) => other.id !== record.id && other.priceEgp > 0)
    .sort((a, b) => Number(isExact(b)) - Number(isExact(a)))
    .slice(0, ALTERNATIVES_MAX)
    .map((other) => ({
      i: other.id,
      n: String(other.brandNameAr || other.brandNameEn || '').trim(),
      s: String(other.strength || '').trim(),
      p: other.priceEgp,
      fm: FORM_AR[other.dosageForm] || String(other.dosageForm || '').trim(),
      x: isExact(other) ? 1 : 0,
    }));

  const entry = {
    i: record.id,
    ar: nameAr,
    en: nameEn,
    ing: realIngredient(record.genericName),
    act: (record.activeIngredients || []).filter((item) => realIngredient(item)).slice(0, 8),
    st: String(record.strength || '').trim(),
    fm: record.dosageForm || '',
    fmAr: FORM_AR[record.dosageForm] || '',
    rt: record.route || '',
    rtAr: ROUTE_AR[record.route] || '',
    mf: String(record.manufacturer || '').trim(),
    pr: Number(record.priceEgp) || 0,
    op: Number(record.oldPriceEgp) || 0,
    upd: String(record.lastPriceUpdate || '').slice(0, 10),
    cupd: /^\d{4}-\d{2}-\d{2}$/.test(CONTENT_UPDATED[record.id] || '') ? CONTENT_UPDATED[record.id] : '',
    bc: String(record.barcode || '').trim(),
    cat: String(record.pharmaceuticalCategory || '').trim(),
    ind: trim(record.indicationsAr || record.usesSummaryAr, INDICATIONS_MAX),
    warn: trim(record.warningsSummaryAr, 220),
    alt: alternatives,
  };
  if (record.partial) entry.p = 1;

  const bucket = bucketOf(record.id);
  if (!buckets.has(bucket)) buckets.set(bucket, []);
  buckets.get(bucket).push(entry);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let totalBytes = 0;
let totalRecords = 0;
let biggest = 0;
for (const [bucket, entries] of [...buckets.entries()].sort()) {
  entries.sort((a, b) => a.i.localeCompare(b.i, 'en', { numeric: true }));
  const json = JSON.stringify(entries);
  const bytes = Buffer.byteLength(json);
  totalBytes += bytes;
  totalRecords += entries.length;
  biggest = Math.max(biggest, bytes);
  fs.writeFileSync(path.join(OUT, `med-${bucket}.json`), json);
}

console.log(
  JSON.stringify(
    {
      fullRecords: records.length,
      indexOnly,
      droppedNoName,
      files: buckets.size,
      records: totalRecords,
      totalMB: +(totalBytes / 1024 / 1024).toFixed(2),
      biggestFileKB: Math.round(biggest / 1024),
      averageBytesPerRecord: Math.round(totalBytes / totalRecords),
    },
    null,
    2,
  ),
);

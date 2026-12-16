import { norm } from './search';

/**
 * Arabic spellings for catalogue ingredients.
 *
 * The catalogue stores ingredients in English only ("amiodarone",
 * "hydrochlorothiazide"), so an Arabic ingredient name had nothing to match
 * against and the suggestion list came back empty. These forms are appended to
 * each medicine's search haystack, which makes Arabic ingredient queries work
 * without touching the catalogue data itself.
 */

/** Hand-checked spellings for ingredients where transliteration is not enough. */
const CURATED: Record<string, string> = {
  paracetamol: 'باراسيتامول باراسيتامول بارسيتامول',
  acetaminophen: 'اسيتامينوفين',
  amoxicillin: 'اموكسيسيلين اموكسيسيللين',
  'clavulanic acid': 'كلافولانيك كلافولانات',
  'hydrochlorothiazide': 'هيدروكلوروثيازيد هيدروكلوروثيازايد',
  amiodarone: 'اميودارون اميودرون',
  omeprazole: 'اوميبرازول اوميبرازول',
  esomeprazole: 'ايزوميبرازول ايسوميبرازول',
  ranitidine: 'رانيتيدين زانتاك',
  famotidine: 'فاموتيدين',
  metformin: 'ميتفورمين ميتفورمن',
  glimepiride: 'جليمبريد جل يمبريد اماريل',
  gliclazide: 'جليكلازيد',
  sitagliptin: 'سيتاجليبتين',
  empagliflozin: 'امباجليفلوزين',
  dapagliflozin: 'داباجليفلوزين',
  insulin: 'انسولين',
  warfarin: 'وارفارين',
  acenocoumarol: 'اسينوكومارول',
  rivaroxaban: 'ريفاروكسابان',
  apixaban: 'ابيكسابان',
  dabigatran: 'دابيغاتران دابيجاتران',
  clopidogrel: 'كلوبيدوجريل كلوبيدوجريل',
  ticagrelor: 'تيكاجريلور',
  aspirin: 'اسبرين اسبرين اسيتيل ساليسيليك',
  atorvastatin: 'اتورفاستاتين',
  simvastatin: 'سيمفاستاتين',
  rosuvastatin: 'روزوفاستاتين',
  amlodipine: 'املوديبين املوديبين',
  bisoprolol: 'بيسوبرولول',
  atenolol: 'اتينولول',
  carvedilol: 'كارفيديلول',
  metoprolol: 'ميتوبرولول',
  losartan: 'لوسارتان',
  valsartan: 'فالسارتان',
  enalapril: 'اينالابريل انالابريل',
  captopril: 'كابتويريل كابتوبريل',
  lisinopril: 'ليزينوبريل',
  ramipril: 'راميبريل',
  furosemide: 'فوروسيميد فورسيما',
  spironolactone: 'سبيرونولاكتون الداكتون',
  indapamide: 'انداباميد',
  nitroglycerin: 'نيتروجليسرين',
  isosorbide: 'ايزوسوربايد',
  sildenafil: 'سيلدينافيل',
  tamsulosin: 'تامسولوسين',
  digoxin: 'ديكوكسين ديجوكسين',
  levothyroxine: 'ليفوثيروكسين',
  carbamazepine: 'كاربامازيبين',
  valproate: 'فالبروات فالبرويت',
  'sodium valproate': 'فالبروات الصوديوم',
  lamotrigine: 'لاموتريجين',
  levetiracetam: 'ليفيتيراسيتام',
  pregabalin: 'بريجابالين',
  gabapentin: 'جابابنتين جابابنتين',
  sertraline: 'سيرترالين',
  fluoxetine: 'فلوكستين فلوكسيتين',
  paroxetine: 'باروكستين',
  escitalopram: 'ايسيتالوبرام',
  citalopram: 'سيتالوبرام',
  venlafaxine: 'فينلافاكسين',
  duloxetine: 'دولوكسيتين',
  amitriptyline: 'اميتريبتيلين',
  alprazolam: 'البرازولام زاناكس',
  diazepam: 'ديازيبام',
  clonazepam: 'كلونازيبام',
  lorazepam: 'لورازيبام',
  tramadol: 'ترامادول',
  morphine: 'مورفين',
  codeine: 'كودايين',
  ibuprofen: 'ايبوبروفين بروفين',
  diclofenac: 'ديكلوفيناك فولتارين',
  naproxen: 'نابروكسين',
  ketoprofen: 'كيتوبروفين',
  celecoxib: 'سيليكوكسيب',
  prednisolone: 'بريدنيزولون',
  prednisone: 'بريدنيزون',
  dexamethasone: 'ديكساميثازون',
  betamethasone: 'بيتاميثازون',
  hydrocortisone: 'هيدروكورتيزون',
  azithromycin: 'ازيثرومايسين ازيثروميسين زيثروماكس',
  clarithromycin: 'كلاريثرومايسين كلاسيد',
  erythromycin: 'اريثرومايسين',
  ciprofloxacin: 'سيبروفلوكساسين',
  levofloxacin: 'ليفوفلوكساسين',
  moxifloxacin: 'موكسيفلوكساسين',
  metronidazole: 'ميترونيدازول فلاجيل',
  ceftriaxone: 'سيفترياكسون',
  cefixime: 'سيفيكسيم',
  doxycycline: 'دوكسيسيكلين',
  fluconazole: 'فلوكونازول',
  itraconazole: 'ايتراكونازول',
  acyclovir: 'اسيكلوفير',
  ondansetron: 'اوندانسيترون',
  domperidone: 'دومبيريدون موتيليوم',
  metoclopramide: 'ميتوكلوبراميد',
  'vitamin d3': 'فيتامين د فيتامين د٣',
  'vitamin c': 'فيتامين سي فيتامين ج',
  'vitamin b12': 'فيتامين ب١٢ فيتامين ب12',
  'folic acid': 'حمض الفوليك فوليك',
  iron: 'حديد حديد',
  calcium: 'كالسيوم',
  potassium: 'بوتاسيوم',
  magnesium: 'ماغنيسيوم مغنيسيوم',
  zinc: 'زنك زنك',
};

/** English digraphs and letters to Arabic, applied longest-first. */
const TRANSLIT_RULES: Array<[string, string]> = [
  ['sch', 'ش'], ['sh', 'ش'], ['ch', 'ك'], ['kh', 'خ'], ['gh', 'غ'],
  ['ph', 'ف'], ['th', 'ث'], ['ck', 'ك'], ['qu', 'كو'], ['oo', 'و'],
  ['ee', 'ي'], ['ea', 'ي'], ['ai', 'اي'], ['ay', 'اي'], ['ou', 'و'],
  ['ow', 'او'], ['ie', 'ي'], ['ya', 'يا'], ['yo', 'يو'],
  ['a', 'ا'], ['b', 'ب'], ['c', 'ك'], ['d', 'د'], ['e', ''], ['f', 'ف'],
  ['g', 'ج'], ['h', 'ه'], ['i', 'ي'], ['j', 'ج'], ['k', 'ك'], ['l', 'ل'],
  ['m', 'م'], ['n', 'ن'], ['o', 'و'], ['p', 'ب'], ['q', 'ق'], ['r', 'ر'],
  ['s', 'س'], ['t', 'ت'], ['u', 'و'], ['v', 'ف'], ['w', 'و'], ['x', 'كس'],
  ['y', 'ي'], ['z', 'ز'],
];

/** Rough Arabic transliteration of an English ingredient token. */
export function transliterateIngredient(token: string): string {
  let rest = token.toLowerCase().replace(/[^a-z]/g, '');
  if (!rest) return '';
  if (rest.endsWith('e') && rest.length > 3) rest = rest.slice(0, -1);
  let out = '';
  let i = 0;
  while (i < rest.length) {
    const three = rest.slice(i, i + 3);
    const two = rest.slice(i, i + 2);
    const threeRule = TRANSLIT_RULES.find(([k]) => k.length === 3 && k === three);
    const twoRule = TRANSLIT_RULES.find(([k]) => k.length === 2 && k === two);
    const oneRule = TRANSLIT_RULES.find(([k]) => k.length === 1 && k === rest[i]);
    const rule = threeRule || twoRule || oneRule;
    if (!rule) { i += 1; continue; }
    // A word-initial o/u is written with alef in Arabic transliteration
    // ("omeprazole" -> اوميبرازول, not ومبرازول).
    if (i === 0 && (rest[0] === 'o' || rest[0] === 'u') && rule[0].length === 1) out += 'ا';
    out += rule[1];
    i += rule[0].length;
  }
  return out;
}

const formCache = new Map<string, string>();

/**
 * Arabic search forms for a whole ingredient string such as
 * "hydrochlorothiazide+losartan", ready to append to a haystack.
 */
export function arabicFormsForIngredients(ingredientString: string): string {
  const raw = (ingredientString || '').toLowerCase();
  const cached = formCache.get(raw);
  if (cached !== undefined) return cached;
  const parts = raw.split(/[+,;/|]/).map((p) => p.trim()).filter(Boolean);
  const forms = new Set<string>();
  for (const part of parts) {
    const curated = CURATED[part];
    if (curated) curated.split(/\s+/).filter(Boolean).forEach((f) => forms.add(norm(f)));
    const translit = transliterateIngredient(part);
    if (translit.length >= 3) forms.add(norm(translit));
  }
  const joined = Array.from(forms).join(' ');
  formCache.set(raw, joined);
  return joined;
}


/**
 * Egyptian trade names whose product is not in the catalogue under that name,
 * mapped to the ingredient they contain. Typing the brand then finds every
 * product that actually contains that ingredient, instead of returning noise.
 */
export const BRAND_TO_INGREDIENT: Record<string, string> = {
  زانتاك: 'ranitidine',
  لوسيك: 'omeprazole',
  لوزيك: 'omeprazole',
  انتودين: 'famotidine',
  فولتارين: 'diclofenac',
  كاتافلام: 'diclofenac',
  بروفين: 'ibuprofen',
  بنادول: 'paracetamol',
  بانادول: 'paracetamol',
  سيتامول: 'paracetamol',
  اوجمنتين: 'amoxicillin',
  زيثروماكس: 'azithromycin',
  زيثروماكس: 'azithromycin',
  كلاسيد: 'clarithromycin',
  فلاجيل: 'metronidazole',
  ماريفان: 'warfarin',
  بلافيكس: 'clopidogrel',
  اسبرين: 'aspirin',
  زوكور: 'simvastatin',
  ليبيتور: 'atorvastatin',
  كريستور: 'rosuvastatin',
  كونكور: 'bisoprolol',
  تينورمين: 'atenolol',
  كارجيل: 'carvedilol',
  لوبريسور: 'metoprolol',
  نورميتنس: 'losartan',
  ديوفان: 'valsartan',
  كابوتين: 'captopril',
  رينيتك: 'enalapril',
  زستريل: 'lisinopril',
  تريتاس: 'ramipril',
  لازيكس: 'furosemide',
  الداكتون: 'spironolactone',
  الدكتون: 'spironolactone',
  ناتريليكس: 'indapamide',
  اماريل: 'glimepiride',
  امارى: 'glimepiride',
  جانوفيا: 'sitagliptin',
  جارديانس: 'empagliflozin',
  فورسيجا: 'dapagliflozin',
  جلوكوفاج: 'metformin',
  لانتوس: 'insulin',
  نوفورابيد: 'insulin',
  ليفوثيروكس: 'levothyroxine',
  التروكسين: 'levothyroxine',
  ديباكين: 'valproate',
  تيجريتول: 'carbamazepine',
  لاميكتال: 'lamotrigine',
  ليريكا: 'pregabalin',
  نيورونتين: 'gabapentin',
  زولوفت: 'sertraline',
  بروزاك: 'fluoxetine',
  سيروكسات: 'paroxetine',
  سيبرالكس: 'escitalopram',
  افيكسور: 'venlafaxine',
  سيمبالتا: 'duloxetine',
  زاناكس: 'alprazolam',
  فاليز: 'diazepam',
  ترامال: 'tramadol',
  اندوسيد: 'ibuprofen',
  كيتوفان: 'ketoprofen',
  سيليبركس: 'celecoxib',
  بريدنيزولون: 'prednisolone',
  ديكساميثازون: 'dexamethasone',
  موتيليوم: 'domperidone',
  بريمبران: 'metoclopramide',
  زوفران: 'ondansetron',
  ديفلوكان: 'fluconazole',
  زوفيراكس: 'acyclovir',
  كوردارون: 'amiodarone',
  اميودارون: 'amiodarone',
  لانوكسين: 'digoxin',
  فياجرا: 'sildenafil',
  اومنيك: 'tamsulosin',
  كارديور: 'aspirin',
};


/** Ingredient for a known Egyptian brand name, or null when the name is unknown. */
export function brandAliasIngredient(query: string): string | null {
  const token = norm(query || '').split(/\s+/).filter(Boolean)[0];
  if (!token) return null;
  return BRAND_TO_INGREDIENT[token] || null;
}

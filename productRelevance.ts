import type { DawayaCompactIndexItem, DawayaTherapeuticCategory } from './dawayaDrugDatabaseService';

/**
 * Product relevance for a symptom answer.
 *
 * The safety gate decides what must NOT be offered. This module decides what BELONGS in the
 * answer, which is a different question and the one that used to be answered by keyword search
 * alone. The failure it fixes: a cold answer whose only surviving product was a fish-oil
 * supplement, because "123" fuzzy-matched "اوميجراند 1230 مجم".
 *
 * A product is relevant when its therapeutic category is one the symptom is treated in, or when
 * its active ingredient is one used for that symptom. Category alone is too loose (the whole
 * respiratory category covers cough, cold and allergy) and ingredient alone misses combination
 * products whose ingredient string is spelled differently, so both are checked.
 */

export interface ProfileRelevance {
  categories: DawayaTherapeuticCategory[];
  ingredients: string[];
}

export const PROFILE_RELEVANCE: Record<string, ProfileRelevance> = {
  migraine: {
    categories: ['analgesics_antipyretics', 'neurology_psychiatry'],
    ingredients: ['paracetamol', 'caffeine', 'aspirin', 'ibuprofen', 'naproxen', 'sumatriptan', 'ergotamine', 'metoclopramide'],
  },
  headache: {
    categories: ['analgesics_antipyretics'],
    ingredients: ['paracetamol', 'ibuprofen', 'aspirin', 'caffeine', 'diclofenac', 'naproxen', 'ketoprofen'],
  },
  fever: {
    categories: ['analgesics_antipyretics'],
    ingredients: ['paracetamol', 'ibuprofen', 'metamizole', 'diclofenac'],
  },
  cold: {
    categories: ['respiratory_cold_allergy', 'analgesics_antipyretics', 'ophthalmology_ent'],
    ingredients: [
      'paracetamol',
      'chlorpheniramine',
      'chlorpheneramine', // the catalogue spells it this way on some records
      'dexchlorpheniramine',
      'brompheniramine',
      'carbinoxamine',
      'diphenhydramine',
      'doxylamine',
      'triprolidine',
      'cetirizine',
      'loratadine',
      'pseudoephedrine',
      'pseudoephr', // truncated in some catalogue records
      'phenylephrine',
      'phenylephri', // truncated in some catalogue records
      'oxymetazoline',
      'xylometazoline',
      'dextromethorphan',
      'guaifenesin',
      'naphazoline',
      'caffeine',
      'menthol',
    ],
  },
  acidity: {
    categories: ['gastrointestinal'],
    ingredients: ['omeprazole', 'pantoprazole', 'esomeprazole', 'lansoprazole', 'ranitidine', 'famotidine', 'alginate', 'sodium alginate', 'domperidone', 'simethicone', 'bicarbonate'],
  },
  colic: {
    categories: ['gastrointestinal'],
    ingredients: ['hyoscine', 'drotaverine', 'mebeverine', 'tiemonium', 'alverine', 'simethicone', 'dimethicone', 'silicon dioxide', 'papaverine', 'charcoal', 'trimebutine'],
  },
  cough: {
    categories: ['respiratory_cold_allergy'],
    ingredients: ['dextromethorphan', 'guaifenesin', 'bromhexine', 'ambroxol', 'carbocisteine', 'codeine', 'hedera', 'ivy', 'butamirate', 'oxolamine'],
  },
  allergy: {
    categories: ['respiratory_cold_allergy', 'dermatology_personal_care'],
    ingredients: ['cetirizine', 'levocetirizine', 'loratadine', 'desloratadine', 'fexofenadine', 'chlorpheniramine', 'bilastine', 'hydroxyzine'],
  },
  pain_tooth_back: {
    categories: ['analgesics_antipyretics'],
    ingredients: ['ibuprofen', 'diclofenac', 'paracetamol', 'naproxen', 'ketoprofen', 'mefenamic', 'celecoxib', 'nimesulide'],
  },
};

function ingredientText(m: DawayaCompactIndexItem): string {
  return `${m.g || ''} ${m.a || ''} ${m.n || ''}`.toLowerCase();
}

/** Splits a raw ingredient string into base words: "chlorpheniramine+paracetamol(acetaminophen)" -> both. */
function activeIngredients(g: string): string[] {
  return String(g || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .split(/[+/,;]/)
    .map((s) => s.replace(/[0-9.]+\s*(mg|mcg|g|ml|iu|%|mg\/ml)?/g, ' ').trim())
    .filter((s) => s.length > 2);
}

/**
 * True when the product treats this symptom.
 *
 * Every active ingredient has to be one used for this symptom. Category alone is far too loose:
 * the respiratory category contains salbutamol inhalers and the analgesia category contains
 * everything from paracetamol to a back-pain gel. Allowing one matching ingredient is too loose
 * in the other direction: it lets a product through on the paracetamol it carries alongside
 * something unrelated. Requiring all of them gives the answer "this is a cold medicine", which is
 * the question being asked.
 */
export function isRelevantToProfile(m: DawayaCompactIndexItem, profileId: string): boolean {
  const spec = PROFILE_RELEVANCE[profileId];
  if (!spec) return true;
  const actives = activeIngredients(m.g || '');
  if (!actives.length) {
    // No ingredient string to judge: fall back to the therapeutic category.
    return Boolean(m.k && spec.categories.includes(m.k));
  }
  return actives.every((a) => spec.ingredients.some((ing) => a.includes(ing) || ing.includes(a)));
}

/**
 * Keeps the products that belong in the answer and drops the rest. Order is preserved so the
 * keyword priority the profile already encodes still decides which relevant product comes first.
 */
export function filterRelevantToProfile(
  meds: DawayaCompactIndexItem[],
  profileId: string
): { kept: DawayaCompactIndexItem[]; dropped: DawayaCompactIndexItem[] } {
  const kept: DawayaCompactIndexItem[] = [];
  const dropped: DawayaCompactIndexItem[] = [];
  for (const m of meds) {
    (isRelevantToProfile(m, profileId) ? kept : dropped).push(m);
  }
  return { kept, dropped };
}


const ORAL_FORMS = new Set(['tablet', 'capsule', 'suspension', 'syrup', 'oral_drops', 'sachet', 'granules', 'effervescent']);

/**
 * Ranking for the fallback list. Warnings first, then a form someone can actually take for a cold
 * (a suppository is not the first thing to offer), then a plain single-ingredient analgesic before
 * a combination or a metamizole product, then price.
 */

const AR_INGREDIENT_WORDS = [
  'باراسيتامول', 'كلورفينيرامين', 'ايبوبروفين', 'إيبوبروفين', 'ديكلوفيناك',
  'سودوإيفيدرين', 'فينيليفرين', 'كلورفينiramين', 'ميتاميزول', 'ديكسترو',
];

/**
 * A product whose Arabic name is just the ingredient plus pack size ("باراسيتامول 500مجم 20 قرص
 * -فاركو") is a fine medicine but a poor first suggestion: people look for a brand they know. This
 * penalty pushes those behind an equivalent brand without excluding them.
 */
function genericNamePenalty(m: DawayaCompactIndexItem): number {
  const a = String(m.a || '').trim();
  if (!a) return 25;
  return AR_INGREDIENT_WORDS.some((w) => a.startsWith(w)) ? 25 : 0;
}


/**
 * Where the product's main ingredient sits in the profile's own order. For a cold that order puts
 * paracetamol first, because it is what actually eases the symptoms, and an antihistamine second.
 */
function classRank(m: DawayaCompactIndexItem, profileId: string): number {
  const spec = PROFILE_RELEVANCE[profileId];
  if (!spec) return 0;
  const actives = activeIngredients(m.g || '');
  let best = spec.ingredients.length;
  for (const a of actives) {
    const idx = spec.ingredients.findIndex((ing) => a.includes(ing) || ing.includes(a));
    if (idx >= 0 && idx < best) best = idx;
  }
  return best;
}

function score(m: DawayaCompactIndexItem, profileId: string): number {
  let n = Number(m.w) || 0;
  let warnings = 0;
  while (n > 0) {
    warnings += n & 1;
    n >>= 1;
  }
  const form = String(m.f || '').toLowerCase();
  const oral = ORAL_FORMS.has(form) ? 0 : 100;
  const g = String(m.g || '').toLowerCase();
  const metamizole = /dipyrone|metamizole/.test(g) ? 50 : 0;
  const combo = g.includes('+') ? 5 : 0;
  const price = Math.min(Number(m.p) || 0, 100) / 1000;
  return warnings * 1000 + oral + metamizole + combo + genericNamePenalty(m) + classRank(m, profileId) * 20 + price;
}

/**
 * Fallback pool, used when the safety gate has emptied the list: search the catalogue for other
 * products that treat this symptom, keep only ones the gate allows, and rank them by fewest
 * recorded warnings and then price. This is what lets a cold with high blood pressure still be
 * offered paracetamol instead of nothing.
 */
export function relevanceFallback(
  allMeds: DawayaCompactIndexItem[],
  profileId: string,
  gateAllows: (m: DawayaCompactIndexItem) => boolean,
  limit = 3
): DawayaCompactIndexItem[] {
  const spec = PROFILE_RELEVANCE[profileId];
  if (!spec) return [];
  const candidates = allMeds.filter((m) => {
    if (!m || !m.i) return false;
    if (!(Number(m.p) > 0)) return false;
    if (!isRelevantToProfile(m, profileId)) return false;
    return gateAllows(m);
  });
  candidates.sort((a, b) => score(a, profileId) - score(b, profileId));
  const out: DawayaCompactIndexItem[] = [];
  const seen = new Set<string>();
  const seenIngredients = new Set<string>();
  for (const m of candidates) {
    if (seen.has(m.i)) continue;
    seen.add(m.i);
    // One product per ingredient combination: three brands of plain chlorpheniramine is not a
    // choice, it is the same choice three times.
    const sig = String(m.g || '').toLowerCase().split('+').map((s) => s.trim()).sort().join('+');
    if (sig && seenIngredients.has(sig)) continue;
    if (sig) seenIngredients.add(sig);
    out.push(m);
    if (out.length >= limit) break;
  }
  return out;
}

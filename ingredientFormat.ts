/**
 * Ingredient display.
 *
 * The catalogue stores actives as a raw machine string: "chlorpheniramine+paracetamol(acetaminophen)+
 * pseudoephedrine". That is readable to a pharmacist and noise to everyone else, and it is the
 * first line of every product in an answer.
 *
 * This turns it into Arabic names with the English once in brackets, spaces around the joins:
 * "كلورفينيرامين (chlorpheniramine) + باراسيتامول (paracetamol) + سودوإيفيدرين (pseudoephedrine)".
 * An active with no Arabic name here keeps its English name alone rather than inventing a
 * transliteration.
 */

const AR_ACTIVE: Record<string, string> = {
  paracetamol: 'باراسيتامول',
  acetaminophen: 'باراسيتامول',
  chlorpheniramine: 'كلورفينيرامين',
  chlorpheneramine: 'كلورفينيرامين',
  dexchlorpheniramine: 'ديكسكلورفينيرامين',
  brompheniramine: 'برومفينيرامين',
  pseudoephedrine: 'سودوإيفيدرين',
  phenylephrine: 'فينيلفرين',
  oxymetazoline: 'أوكسي ميتازولين',
  xylometazoline: 'زايلوميتازولين',
  ibuprofen: 'إيبوبروفين',
  diclofenac: 'ديكلوفيناك',
  naproxen: 'نابروكسين',
  ketoprofen: 'كيتوبروفين',
  mefenamic: 'ميفيناميك',
  aspirin: 'أسبرين',
  caffeine: 'كافيين',
  diphenhydramine: 'ديفينهيدرامين',
  doxylamine: 'دوكسيلامين',
  cetirizine: 'سيتيريزين',
  levocetirizine: 'ليفوسيتيريزين',
  loratadine: 'لوراتادين',
  desloratadine: 'ديسلوراتادين',
  fexofenadine: 'فيكسوفينادين',
  bilastine: 'بيلاستين',
  hydroxyzine: 'هيدروكسيزين',
  dextromethorphan: 'ديكستروميثورفان',
  guaifenesin: 'جوايفينيزين',
  bromhexine: 'برومهيكسين',
  ambroxol: 'أمبروكسول',
  carbocisteine: 'كاربوسيستين',
  codeine: 'كودايين',
  omeprazole: 'أوميبرازول',
  pantoprazole: 'بانتوبرازول',
  esomeprazole: 'إيزوميبرازول',
  lansoprazole: 'لانسوبرازول',
  ranitidine: 'رانيتيدين',
  famotidine: 'فاموتيدين',
  domperidone: 'دومبيريدون',
  simethicone: 'سيميثيكون',
  hyoscine: 'هيوسين',
  drotaverine: 'دروتافيرين',
  mebeverine: 'ميبيفيرين',
  metamizole: 'ميتاميزول',
  dipyrone: 'ميتاميزول',
  salbutamol: 'سالبوتامول',
  cinnarizine: 'سيناريزين',
  menthol: 'منثول',
  vitamin: 'فيتامين',
  'vit e': 'فيتامين هـ',
};


/** The known active this fragment belongs to, if any: "pseudoephedr" -> "pseudoephedrine". */
function canonicalActive(base: string): string | null {
  if (base.length < 5) return null;
  for (const key of Object.keys(AR_ACTIVE)) {
    if (key.length < 5) continue;
    if (key.startsWith(base) || base.startsWith(key)) return key;
  }
  return null;
}

function baseName(token: string): string {
  return token
    .replace(/\([^)]*\)/g, ' ') // drop bracketed synonyms
    .replace(/[0-9.]+\s*(mg|mcg|g|ml|iu|%|mg\/ml)?/gi, ' ')
    .replace(/[^a-z\u0600-\u06FF\s.'-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** One active ingredient, Arabic with the English once in brackets where the Arabic is known. */
export function formatActiveIngredient(token: string): string {
  const raw = token.trim();
  if (!raw) return '';
  const base = baseName(raw);
  if (!base) return raw;
  const exact = AR_ACTIVE[base];
  if (exact) return `${exact} (${base})`;
  // The catalogue truncates some names ("pseudoephedr", "chlorphenir"), so match on the stem and
  // print the canonical English rather than the truncated fragment.
  const canon = canonicalActive(base);
  if (canon) return `${AR_ACTIVE[canon]} (${canon})`;
  // Try the first word only, so "vit e 30mg" or "iron 100mg" still resolve.
  const first = base.split(' ')[0];
  if (AR_ACTIVE[first]) return `${AR_ACTIVE[first]} (${first})`;
  return raw.replace(/\s*\+\s*/g, ' + ').trim();
}

/** A whole ingredient string, spaced around the joins. */
export function formatIngredients(g: string): string {
  const parts = String(g || '')
    // "+" and "," are the usual joins; the catalogue also uses "-" and "." between actives.
    .split(/[+/,;.\-]/)
    .map((p) => p.trim())
    .filter((p) => p.replace(/[^a-z\u0600-\u06FF]/gi, '').length >= 3)
    .map(formatActiveIngredient)
    .filter(Boolean);
  const seen = new Set<string>();
  const unique = parts.filter((p) => {
    if (seen.has(p)) return false;
    seen.add(p);
    return true;
  });
  return unique.join(' + ');
}

import type { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';
import { getDawayaSearchSuggestions, DAWAYA_CATEGORY_LABELS } from './dawayaDrugDatabaseService';
import { applyGate } from './clinicalGate';
import { formatIngredients, formatActiveIngredient } from './ingredientFormat';

/**
 * Product and comparison answers.
 *
 * Two problems this fixes. Naming a medicine alongside a condition used to produce a "shall I save
 * hypertension to your profile?" card instead of an answer about the medicine, because the local
 * clinical engine declined and the action engine took the turn. And a product answer used to be the
 * raw catalogue row. Both are now the product shape: the product, what is in it, what it costs, and
 * the safety line for the condition that was mentioned, in prose.
 */

const STOPWORDS = new Set([
  'عندي', 'عندى', 'وأنا', 'وانا', 'أنا', 'انا', 'ينفع', 'ينفعني', 'آخد', 'اخد', 'أخد', 'أاخد',
  'أقدر', 'اقدر', 'ممكن', 'إيه', 'ايه', 'إيش', 'ايه؟', 'عن', 'في', 'فى', 'من', 'مع', 'لو', 'ده',
  'دي', 'هو', 'هي', 'كام', 'بكام', 'سعر', 'سعره', 'أفضل', 'افضل', 'أرخص', 'ارخص', 'ولا', 'أو',
  'او', 'الفرق', 'بين', 'مقارنة', 'جرعة', 'جرعته', 'إزاي', 'ازاي', 'هل', 'بياخد', 'بيتاخد',
  'وأنا', 'ضغط', 'عالي', 'عالية', 'حامل', 'الحمل', 'سكر', 'السكر', 'كلى', 'الكلى', 'كبد',
  'الكبد', 'قلب', 'القلب', 'برد', 'رشح', 'زكام', 'صداع', 'حرارة', 'كحة', 'حموضة', 'مغص',
  'حساسية', 'أسنان', 'اسنان', 'ضهر', 'مفاصل', 'مناسب', 'مناسبة', 'حالة', 'الحالة',
]);

export function normalizeAr(s: string): string {
  return String(s || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics and tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u060C\u061B\u061F\u066A-\u066D\u06D4]/g, ' ') // Arabic punctuation, including ؟
    .replace(/[^\u0600-\u06FFa-zA-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Runs of meaningful words from the question, longest first: candidates for a product name. */
export function productNameCandidates(question: string): string[] {
  const tokens = normalizeAr(question)
    .split(' ')
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  const out: string[] = [];
  for (let size = Math.min(4, tokens.length); size >= 1; size--) {
    for (let i = 0; i + size <= tokens.length; i++) {
      out.push(tokens.slice(i, i + size).join(' '));
    }
  }
  return out;
}

/**
 * The products actually named in the question. A candidate counts only when the catalogue name
 * contains it (or it contains the name, for a name typed with extra words), so a symptom word or a
 * condition can never be mistaken for a medicine.
 */
export function findNamedProducts(
  question: string,
  allMeds: DawayaCompactIndexItem[],
  max = 3
): DawayaCompactIndexItem[] {
  const found: DawayaCompactIndexItem[] = [];
  const seen = new Set<string>();
  const matchedNames: string[] = [];
  for (const candidate of productNameCandidates(question)) {
    if (candidate.length < 4) continue;
    // Once a product is found, its shorter word-runs are the same product, not a second one.
    if (matchedNames.some((n) => n.includes(candidate) || candidate.includes(n))) continue;
    const queries = [candidate];
    const bare = candidate.split(' ').map((w) => w.replace(/^ال/, '')).join(' ').trim();
    if (bare && bare !== candidate) queries.push(bare);
    const res = queries.flatMap((query) => getDawayaSearchSuggestions(allMeds, query, 4).items || []);
    for (const item of res) {
      if (!item || seen.has(item.i)) continue;
      const nameA = normalizeAr(item.a);
      const nameN = normalizeAr(item.n);
      // Whole-word match only: a fuzzy skeleton match turned "حرارة خفيفة" into a thermometer.
      const hit = containsWords(nameA, candidate) || containsWords(nameN, candidate);
      if (!hit) continue;
      seen.add(item.i);
      found.push(item);
      matchedNames.push(nameA, nameN);
      break;
    }
    if (found.length >= max) break;
  }
  return found;
}


/** Strips the definite article so "الباراسيتامول" matches "باراسيتامول". */
function bareWord(w: string): string {
  return w.replace(/^ال/, '');
}

/** True when every word of the candidate appears as a whole word in the name. */
function containsWords(name: string, candidate: string): boolean {
  if (!name) return false;
  const nameWords = new Set(name.split(' ').filter(Boolean).map(bareWord));
  const candWords = candidate.split(' ').filter(Boolean).map(bareWord);
  if (!candWords.length) return false;
  return candWords.every((w) => nameWords.has(w));
}

/** The brand part of a catalogue name: "كونجستال 20 قرص للبرد للكبار" -> "كونجستال". */
export function displayName(item: DawayaCompactIndexItem): string {
  const raw = String(item.a || item.n || '').trim();
  const cut = raw
    .replace(/\s*[0-9٠-٩].*$/, '')
    .replace(/\s*(قرص|اقراص|أقراص|كبسولة|كبيول|كبسولات|شراب|مل|مجم|ملي|اكياس|أكياس|لبوس|امبول|أمبول|فيال).*$/, '')
    .trim();
  return cut || raw;
}

function priceLine(item: DawayaCompactIndexItem): string {
  const price = Number(item.p) > 0 ? `${item.p} ج.م` : 'السعر غير مسجل';
  return price;
}

function activesLine(item: DawayaCompactIndexItem): string {
  return item.g ? formatIngredients(item.g) : 'المادة الفعالة غير مسجلة';
}


/** Actives of a product, normalised, for comparing one product with another. */
export function activeSet(item: DawayaCompactIndexItem): Set<string> {
  return new Set(
    String(item.g || '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .split(/[+/,;.\-]/)
      .map((s) => s.replace(/[0-9.]+\s*(mg|mcg|g|ml|iu|%|mg\/ml)?/g, ' ').trim())
      .filter((s) => s.length > 2)
  );
}

/** True when two products share at least one active ingredient. */
export function sharesActive(a: DawayaCompactIndexItem, b: DawayaCompactIndexItem): boolean {
  const sa = activeSet(a);
  for (const x of activeSet(b)) if (sa.has(x)) return true;
  return false;
}

/** The product shape: what it is, what is in it, what it costs, and its safety for this reader. */
export function buildProductAnswer(
  item: DawayaCompactIndexItem,
  question: string,
  alternatives: DawayaCompactIndexItem[] = [],
  options: { concise?: boolean } = {}
): string {
  const lines: string[] = [];
  // Factual question: one sentence, no blocks. "إيه الباراسيتامول؟" wants an answer, not a card.
  if (options.concise) {
    const category = item.k ? DAWAYA_CATEGORY_LABELS[item.k]?.ar : '';
    const ing = [...activeSet(item)][0] || '';
    const ingLabel = ing ? formatActiveIngredient(ing) : '';
    const name = displayName(item);
    const askedAboutIngredient = ing && normalizeAr(name).startsWith(normalizeAr(ingLabel.split(' (')[0]));
    if (askedAboutIngredient) {
      // "إيه الباراسيتامول؟" is a question about an ingredient, not about one pack of it.
      // No brand examples here: the cheapest packs that share the ingredient are often names nobody
      // recognises, and a wrong example is worse than a plain sentence.
      return `**${ingLabel}:** من ${category || 'الأدوية الشائعة'}.`;
    }
    const what = category ? `، وهو من ${category}` : '';
    return `**${name} (${priceLine(item)}):** ${activesLine(item)}${what}.`;
  }
  lines.push(`**${displayName(item)} (${priceLine(item)}):** ${activesLine(item)}.`);

  const gate = applyGate(question, [item as unknown as Record<string, unknown>]);
  const blocked = gate.kept.length === 0;
  if (blocked) {
    const why = gate.removed[0]?.becauseAr || 'فيه تحذير مسجّل مع الحالة اللي ذكرتها';
    lines.push(`مع الحالة اللي ذكرتها: ${why}، فالأفضل تبعد عنه.`);
    const safe = alternatives.filter((alt) => alt.i !== item.i && applyGate(question, [alt as unknown as Record<string, unknown>]).kept.length > 0);
    if (safe.length) {
      lines.push(
        `البديل الأنسب في حالتك: ${safe
          .slice(0, 2)
          .map((alt) => `${displayName(alt)} (${priceLine(alt)})`)
          .join('، ')}.`
      );
    } else {
      lines.push('مفيش بديل مناسب في القائمة اللي عندي — اسأل الصيدلي قبل ما تاخده.');
    }
  } else if (gate.conditions.length) {
    lines.push(`مفيش تحذير مسجّل مع ${gate.conditions[0].labelAr} في قاعدة بيانات دوايا، وبرضه أكده مع الصيدلي قبل ما تاخده.`);
  }
  // Escalation survives in every clinical shape: one sentence here, the full section in a symptom
  // answer, and deliberately absent from a comparison or a factual answer.
  if (gate.conditions.length) {
    lines.push('ولو حسّيت بأي عرض مقلق أو الحالة كملت، راجع الدكتور.');
  }
  return lines.join('\n\n');
}

/** The comparison shape: two products, the difference that matters, and a pick. */
export function buildComparisonAnswer(
  first: DawayaCompactIndexItem,
  second: DawayaCompactIndexItem,
  question: string
): string {
  const lines: string[] = [];
  const describe = (m: DawayaCompactIndexItem) =>
    `**${displayName(m)} (${priceLine(m)}):** ${activesLine(m)}.`;
  lines.push(describe(first));
  lines.push(describe(second));

  const p1 = Number(first.p) || 0;
  const p2 = Number(second.p) || 0;
  if (p1 > 0 && p2 > 0 && p1 !== p2) {
    const cheaper = p1 < p2 ? first : second;
    const diff = Math.abs(p1 - p2).toFixed(2).replace(/\.00$/, '');
    lines.push(`الفرق في السعر: ${displayName(cheaper)} أرخص بـ${diff} ج.م.`);
  }

  const g1 = applyGate(question, [first as unknown as Record<string, unknown>]);
  const g2 = applyGate(question, [second as unknown as Record<string, unknown>]);
  if (g1.kept.length === 0 && g2.kept.length === 0) {
    lines.push('والاتنين فيهم تحذير مع الحالة اللي ذكرتها، فمش مناسبين ليك — اسأل الصيدلي عن بديل.');
  } else if (g1.kept.length === 0) {
    lines.push(`لكن ${displayName(first)} فيه تحذير مع الحالة اللي ذكرتها، فالأفضل ${displayName(second)}.`);
  } else if (g2.kept.length === 0) {
    lines.push(`لكن ${displayName(second)} فيه تحذير مع الحالة اللي ذكرتها، فالأفضل ${displayName(first)}.`);
  }
  return lines.join('\n\n');
}

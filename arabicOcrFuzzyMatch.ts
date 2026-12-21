/**
 * DAWAYA | دوايا — Arabic OCR fuzzy matcher for medicine names read off a box.
 *
 * The catalogue holds 26,572 medicines (26,597 search-index rows with skincare). Reading the Arabic brand name off a printed
 * box is never perfect: dots are lost, hamza forms change, ta marbuta and alef maqsura
 * come back as ه / ي, a letter is doubled or dropped, and the printed word is often
 * split across two lines. A single wrong letter must not lose the medicine.
 *
 * This module is deliberately free of React / Firebase / DOM imports so it can be
 * tested on its own and used from every scan path.
 */

export interface OcrFuzzyIndexItem {
  i: string;
  n: string;
  a: string;
  g?: string;
  s?: string;
  f?: string;
  c?: string;
}

export interface OcrFuzzyCandidate<T extends OcrFuzzyIndexItem = OcrFuzzyIndexItem> {
  item: T;
  score: number;
  /** 0..1 similarity between the read token and the matched catalogue word. */
  similarity: number;
  /** 'high' may be accepted without asking; 'medium' should be offered as a choice; 'low' is never a match. */
  confidence: 'high' | 'medium' | 'low';
  matchedToken: string;
  matchedOn: 'arabic' | 'english' | 'generic';
  reasonAr: string;
  reasonEn: string;
}

const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ARABIC_INDIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;

/** Words that appear on every box and carry no identity. */
const OCR_STOP_WORDS = new Set<string>([
  'اقراص', 'قرص', 'كبسول', 'كبسولات', 'كبسوله', 'شراب', 'معلق', 'امبول', 'امبولات', 'فيال',
  'كريم', 'مرهم', 'جل', 'نقط', 'بخاخ', 'بخاخه', 'لبوس', 'اقماع', 'اكياس', 'كيس', 'فوار',
  'مجم', 'ملجم', 'جم', 'جرام', 'مل', 'وحده', 'دوليه', 'فيلم', 'ذائب', 'بالفم',
  'شركه', 'ادويه', 'القاهره', 'مصر', 'يحفظ', 'بعيدا', 'متناول', 'الاطفال', 'درجه', 'حراره',
  'عبوه', 'شريط', 'علبه', 'للاطفال', 'للكبار', 'مركب', 'التركيز', 'الاسم', 'التجارى',
  'tab', 'tabs', 'tablet', 'tablets', 'cap', 'caps', 'capsule', 'capsules', 'syr', 'syrup',
  'susp', 'suspension', 'vial', 'amp', 'ampoule', 'cream', 'ointment', 'gel', 'drops',
  'spray', 'mg', 'gm', 'ml', 'mcg', 'iu', 'fct', 'f.c.t', 'pharma', 'egypt',
]);

/**
 * Folds Arabic text into one canonical form: presentation forms, diacritics,
 * tatweel, hamza seats, ta marbuta, alef maqsura and Arabic-Indic digits.
 */
export function normalizeArabicOcrText(input: string): string {
  let s = String(input || '');
  try {
    // NFKC turns Arabic presentation forms (U+FE70..U+FEFF) into their base letters,
    // which some OCR engines still emit for connected script.
    s = s.normalize('NFKC');
  } catch {
    /* older engines without String.prototype.normalize */
  }
  s = s.replace(ARABIC_DIACRITICS, '');
  s = s.replace(ARABIC_INDIC_DIGITS, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
  s = s
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئي]/g, 'ي')
    .replace(/[ةه]/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ء/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return s;
}

/**
 * Letter-shape skeleton: letters that differ only in dots or in dot position are
 * collapsed, which is exactly the error Arabic OCR makes most often.
 */
const SHAPE_GROUPS: Record<string, string> = {
  ا: 'ا', ل: 'ل', م: 'م', و: 'و', ه: 'ه', ك: 'ك', ع: 'ع', غ: 'ع',
  ب: 'ب', ت: 'ب', ث: 'ب', ن: 'ب', ي: 'ب', پ: 'ب',
  ج: 'ج', ح: 'ج', خ: 'ج', چ: 'ج',
  د: 'د', ذ: 'د', ر: 'ر', ز: 'ر', ژ: 'ر',
  س: 'س', ش: 'س', ص: 'ص', ض: 'ص', ط: 'ط', ظ: 'ط', ف: 'ف', ق: 'ف',
};

export function arabicOcrSkeleton(normalized: string): string {
  let out = '';
  for (const ch of normalized) {
    out += SHAPE_GROUPS[ch] || ch;
  }
  return out;
}

/** Normalized Levenshtein distance, 0..1 where 1 is identical. */
export function similarityRatio(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) / Math.max(la, lb) > 0.6) return 0;
  const prev = new Array<number>(lb + 1);
  const cur = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = cur[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      cur[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
    }
    for (let j = 0; j <= lb; j++) prev[j] = cur[j];
  }
  return 1 - prev[lb] / Math.max(la, lb);
}

function strengthNumbers(text: string): Set<string> {
  const out = new Set<string>();
  const re = /(\d+(?:\.\d+)?)\s*(mg|gm|g|mcg|ml|%|مجم|ملجم|جم|جرام|مل)?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const num = m[1];
    if (!num) continue;
    out.add(num);
    if ((m[2] || '').toLowerCase() === 'g' && num === '1') out.add('1000');
    if (num === '1000' && (m[2] || '').toLowerCase() === 'mg') out.add('1');
  }
  return out;
}

interface IndexEntry<T> {
  item: T;
  token: string;
  tokenSkeleton: string;
}

export interface OcrFuzzyIndex<T extends OcrFuzzyIndexItem> {
  size: number;
  buckets: Map<string, IndexEntry<T>[]>;
}

/**
 * Builds the lookup once per catalogue. Buckets are keyed on the first two
 * skeleton letters of each brand word, so a query only compares against words
 * that could plausibly be the same word.
 */
export function buildOcrFuzzyIndex<T extends OcrFuzzyIndexItem>(
  items: T[]
): OcrFuzzyIndex<T> {
  const buckets = new Map<string, IndexEntry<T>[]>();
  const push = (key: string, entry: IndexEntry<T>) => {
    const list = buckets.get(key);
    if (list) list.push(entry);
    else buckets.set(key, [entry]);
  };

  for (const item of items || []) {
    const seen = new Set<string>();
    const arWords = normalizeArabicOcrText(item.a).split(' ').filter(Boolean).slice(0, 3);
    const enWords = normalizeArabicOcrText(item.n).split(' ').filter(Boolean).slice(0, 3);
    for (const word of arWords) {
      if (word.length < 3 || OCR_STOP_WORDS.has(word) || /^\d+$/.test(word)) continue;
      const skel = arabicOcrSkeleton(word);
      if (seen.has(skel)) continue;
      seen.add(skel);
      push(skel.slice(0, 2), { item, token: word, tokenSkeleton: skel });
    }
    for (const word of enWords) {
      if (word.length < 4 || OCR_STOP_WORDS.has(word) || /^\d+$/.test(word)) continue;
      const skel = arabicOcrSkeleton(word);
      if (seen.has(skel)) continue;
      seen.add(skel);
      push(skel.slice(0, 2), { item, token: word, tokenSkeleton: skel });
    }
  }

  return { size: items ? items.length : 0, buckets };
}

const FORM_HINTS: Array<{ re: RegExp; forms: string[] }> = [
  { re: /(اقراص|قرص|tab|tablet|f\.c|fct)/i, forms: ['tablet'] },
  { re: /(كبسول|cap|capsule)/i, forms: ['capsule'] },
  { re: /(شراب|معلق|syr|syrup|susp|suspension)/i, forms: ['suspension', 'syrup'] },
  { re: /(امبول|فيال|حقن|vial|amp|ampoule|injection)/i, forms: ['vial', 'ampoule', 'infusion', 'vial_iv_im'] },
  { re: /(كريم|مرهم|جل|cream|ointment|gel|lotion)/i, forms: ['topical_cream_ointment', 'cream'] },
  { re: /(نقط|قطره|drops)/i, forms: ['eye_ear_drops', 'drops'] },
  { re: /(بخاخ|سبراي|spray)/i, forms: ['spray'] },
  { re: /(لبوس|اقماع|supp|suppository)/i, forms: ['suppository'] },
  { re: /(اكياس|كيس|فوار|sachet|effervescent)/i, forms: ['sachet'] },
];

function formHintOf(text: string): string[] {
  for (const hint of FORM_HINTS) {
    if (hint.re.test(text)) return hint.forms;
  }
  return [];
}

/**
 * Ranks catalogue medicines against whatever text a reader produced for a box.
 * Returns candidates ordered by score; `confidence` says whether the top one may
 * be accepted without asking the user.
 */
export function findOcrFuzzyMedicineCandidates<T extends OcrFuzzyIndexItem>(
  rawText: string,
  index: OcrFuzzyIndex<T>,
  maxResults = 6
): OcrFuzzyCandidate<T>[] {
  const normalized = normalizeArabicOcrText(rawText);
  if (!normalized || normalized.length < 3 || !index || index.size === 0) return [];

  const tokens = normalized
    .split(' ')
    .filter((t) => t.length >= 3 && !OCR_STOP_WORDS.has(t) && !/^\d+(\.\d+)?$/.test(t));
  if (tokens.length === 0) return [];

  const wantedStrengths = strengthNumbers(normalized);
  const wantedForms = formHintOf(normalized);

  interface Accum {
    item: T;
    similarity: number;
    token: string;
    matchedOn: 'arabic' | 'english' | 'generic';
  }
  const best = new Map<string, Accum>();

  for (const token of tokens) {
    const tokenSkel = arabicOcrSkeleton(token);
    const bucketKeys = new Set<string>([tokenSkel.slice(0, 2)]);
    // One-letter slip in the first two letters changes the bucket; try neighbours too.
    if (tokenSkel.length >= 3) bucketKeys.add(tokenSkel.slice(0, 1) + tokenSkel[2]);

    for (const key of bucketKeys) {
      const entries = index.buckets.get(key);
      if (!entries) continue;
      for (const entry of entries) {
        let sim = similarityRatio(token, entry.token);
        if (sim < 0.75) {
          const skelSim = similarityRatio(tokenSkel, entry.tokenSkeleton);
          if (skelSim > sim) sim = skelSim * 0.97; // dot-level agreement is weaker evidence
        }
        if (sim < 0.7) continue;
        const current = best.get(entry.item.i);
        if (!current || sim > current.similarity) {
          const isGeneric = entry.token.length >= 4 && (entry.item.g || '').toLowerCase().includes(entry.token);
          best.set(entry.item.i, {
            item: entry.item,
            similarity: sim,
            token: entry.token,
            matchedOn: /[\u0600-\u06FF]/.test(entry.token) ? 'arabic' : isGeneric ? 'generic' : 'english',
          });
        }
      }
    }
  }

  if (best.size === 0) return [];

  const scored = Array.from(best.values()).map((acc) => {
    let score = acc.similarity * 100;
    const itemStrength = strengthNumbers(`${acc.item.s || ''} ${acc.item.n || ''}`);
    if (wantedStrengths.size > 0 && itemStrength.size > 0) {
      let shared = false;
      wantedStrengths.forEach((n) => {
        if (itemStrength.has(n)) shared = true;
      });
      score += shared ? 12 : -8;
    }
    if (wantedForms.length > 0 && acc.item.f) {
      if (wantedForms.includes(acc.item.f)) score += 6;
      else score -= 4;
    }
    if (acc.matchedOn === 'generic') score -= 18; // a generic word is a weaker brand signal
    return { acc, score };
  });

  scored.sort((x, y) => y.score - x.score);

  const top = scored.slice(0, Math.max(1, maxResults));
  const topScore = top[0].score;
  const secondScore = top.length > 1 ? top[1].score : 0;

  return top.map(({ acc, score }, idx) => {
    const isTop = idx === 0;
    const closeRival = isTop && secondScore > 0 && topScore - secondScore < 4;
    let confidence: 'high' | 'medium' | 'low' = 'low';
    if (acc.similarity >= 0.87 && !closeRival) confidence = 'high';
    else if (acc.similarity >= 0.82) confidence = 'medium';
    else confidence = 'low';

    return {
      item: acc.item,
      score: Math.round(score),
      similarity: Number(acc.similarity.toFixed(3)),
      confidence,
      matchedToken: acc.token,
      matchedOn: acc.matchedOn,
      reasonAr: `تطابق ${Math.round(acc.similarity * 100)}% مع «${acc.item.a}»`,
      reasonEn: `${Math.round(acc.similarity * 100)}% match with "${acc.item.n}"`,
    } satisfies OcrFuzzyCandidate<T>;
  });
}

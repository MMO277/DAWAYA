/** Presentation helpers for assistant replies. Pure, so they can be tested without React. */

/** Splits a reply line into plain and bold parts, keeping every character of the words. */
export function inlineParts(text: string): string[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter((p) => p !== '');
}

/** The visible text of one line: bold markers removed, every other character kept. */
export function inlineVisibleText(text: string): string {
  return inlineParts(text)
    .map((part) => (part.startsWith('**') && part.endsWith('**') && part.length > 4 ? part.slice(2, -2) : part))
    .join('');
}

/**
 * Tappable medicine names inside an assistant reply.
 *
 * Mostafa asked that a medicine the assistant suggests can be tapped to open
 * its page instead of copying the name into search. Only names that exist in
 * the Dawaya catalogue (or in the reply's own medicine links) become links;
 * nothing is invented and generic words never link. A catalogue name shared
 * by several variants links to the medicines search for that exact name, so
 * the user picks the strength/form instead of landing on a wrong variant.
 */
export interface MedicineNameCandidate {
  name: string;
  to: string;
}

export interface MedicineLinkPart {
  text: string;
  to?: string;
}

/** Generic words that must never become a medicine link on their own. */
const GENERIC_NAME_WORDS = new Set([
  'دواء', 'دوا', 'علاج', 'قرص', 'اقراص', 'كبسولات', 'كبسوله', 'شراب', 'كريم',
  'مرهم', 'قطره', 'حقنه', 'مسكن', 'مضاد', 'فيتامين', 'فيتامينات', 'لبوس',
  'فوار', 'جل', 'بخاخ', 'نقط', 'حبوب',
  'medicine', 'tablet', 'tablets', 'capsule', 'capsules', 'syrup', 'cream',
  'ointment', 'drops', 'injection', 'vitamin', 'vitamins', 'painkiller',
]);

const MEDICINE_ROUTE_RE = /^\/medicine\/[A-Za-z0-9_-]+$/;

/** Normalizes a name for lookup only; the displayed text is never changed. */
export function normalizeMedicineName(value: string): string {
  return String(value || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    // Strengths are written glued or spaced («50مجم» / «50 مجم» / «50مج»):
    // canonicalize so every spelling matches the catalogue name.
    .replace(/(\d)(?=[a-z؀-ۿ])/g, '$1 ')
    .replace(/([a-z؀-ۿ])(\d)/g, '$1 $2')
    .replace(/(^| )مج(?= |$)/g, '$1مجم')
    .trim()
    .replace(/\s+/g, ' ');
}

function usableName(normalized: string): boolean {
  if (normalized.length < 4) return false;
  if (/^\d+$/.test(normalized.replace(/\s/g, ''))) return false;
  const words = normalized.split(' ');
  if (words.length === 1 && GENERIC_NAME_WORDS.has(words[0])) return false;
  return true;
}

/**
 * Builds normalized catalogue name -> destination. `items` are compact index
 * rows ({ i, n, a }). A name owned by more than one variant points at the
 * exact-name search; a unique name points at its medicine page.
 */
export function buildMedicineNameIndex(
  items: Array<{ i?: unknown; n?: unknown; a?: unknown }> | null | undefined,
): Map<string, string> {
  const owners = new Map<string, Set<string>>();
  const display = new Map<string, string>();
  for (const item of items || []) {
    const id = typeof item?.i === 'string' ? item.i : '';
    if (!/^[A-Za-z0-9_-]+$/.test(id)) continue;
    for (const raw of [item.a, item.n]) {
      if (typeof raw !== 'string') continue;
      const name = raw.trim();
      const key = normalizeMedicineName(name);
      if (!usableName(key)) continue;
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key)!.add(id);
      if (!display.has(key)) display.set(key, name);
    }
  }
  const index = new Map<string, string>();
  for (const [key, ids] of owners) {
    index.set(
      key,
      ids.size === 1
        ? `/medicine/${[...ids][0]}`
        : `/medicines?q=${encodeURIComponent(display.get(key) || key)}`,
    );
  }
  return index;
}

/** Medicine candidates from a reply's own links (exact variant wins). */
export function medicineCandidatesFromLinks(
  links: Array<{ to?: unknown; label?: unknown }> | null | undefined,
): MedicineNameCandidate[] {
  const out: MedicineNameCandidate[] = [];
  for (const link of links || []) {
    const to = typeof link?.to === 'string' ? link.to : '';
    if (!MEDICINE_ROUTE_RE.test(to)) continue;
    const label = link.label;
    const labels =
      typeof label === 'string'
        ? [label]
        : label && typeof label === 'object'
          ? Object.values(label as Record<string, unknown>).filter(
              (v): v is string => typeof v === 'string',
            )
          : [];
    for (const raw of labels) {
      const name = raw
        .replace(/^(فتح\s+صفحة|صفحة|open)\s+/i, '')
        .replace(/\s+page$/i, '')
        .trim();
      if (usableName(normalizeMedicineName(name))) out.push({ name, to });
    }
  }
  return out;
}

const TOKEN_RE = /[A-Za-z0-9؀-ۿ]+(?:[.'-][A-Za-z0-9؀-ۿ]+)*/g;
// Full catalogue variant names are long («دوسباتالين 135 مجم 50 قرص» is five
// tokens, «فلاتيديل 30% نقط 10 مل» five, English forms more). A four-token cap
// linked only the first, shortest suggestion. Exact catalogue matching keeps
// a generous cap safe: nothing links unless the whole name exists.
const MAX_NAME_WORDS = 12;

/**
 * Splits reply text into plain and linked parts. Priority candidates (the
 * reply's own medicine links) win over the catalogue index; longest name
 * wins at each position. Every character of the original text is preserved.
 */
export function medicineLinkParts(
  text: string,
  index: Map<string, string> | null | undefined,
  priority: MedicineNameCandidate[] = [],
): MedicineLinkPart[] {
  const source = String(text || '');
  if (!source) return [];
  const priorityMap = new Map<string, string>();
  for (const candidate of priority) {
    if (!MEDICINE_ROUTE_RE.test(candidate.to)) continue;
    const key = normalizeMedicineName(candidate.name);
    if (usableName(key) && !priorityMap.has(key)) priorityMap.set(key, candidate.to);
  }
  if (priorityMap.size === 0 && (!index || index.size === 0)) return [{ text: source }];

  const tokens: Array<{ start: number; end: number; key: string }> = [];
  for (const match of source.matchAll(TOKEN_RE)) {
    tokens.push({
      start: match.index,
      end: match.index + match[0].length,
      key: normalizeMedicineName(match[0]),
    });
  }
  if (!tokens.length) return [{ text: source }];

  const parts: MedicineLinkPart[] = [];
  let cursor = 0;
  let t = 0;
  while (t < tokens.length) {
    let hit: { words: number; to: string } | null = null;
    for (let words = Math.min(MAX_NAME_WORDS, tokens.length - t); words >= 1; words--) {
      // Words of one name sit next to each other: spaces, a hyphen, or the
      // strength marks % and / («30% نقط», «5mg/2ml») may separate them,
      // never sentence punctuation or a line break.
      let adjacent = true;
      for (let k = 1; k < words; k++) {
        const gap = source.slice(tokens[t + k - 1].end, tokens[t + k].start);
        const prev = source.slice(tokens[t + k - 1].start, tokens[t + k - 1].end);
        // «f.c. tabs»: a dot after a dotted abbreviation is part of the name,
        // a dot after a normal word ends the sentence and breaks the name.
        const abbreviationDot = /^\.[ \t]+$/.test(gap) && prev.includes('.');
        if (!/^[ \t\-/%]+$/.test(gap) && !abbreviationDot) {
          adjacent = false;
          break;
        }
      }
      if (!adjacent) continue;
      const key = tokens
        .slice(t, t + words)
        .map((token) => token.key)
        .join(' ');
      if (!usableName(key)) continue;
      const to = priorityMap.get(key) || index?.get(key);
      if (to) {
        hit = { words, to };
        break;
      }
    }
    if (!hit) {
      t++;
      continue;
    }
    const start = tokens[t].start;
    const end = tokens[t + hit.words - 1].end;
    if (start > cursor) parts.push({ text: source.slice(cursor, start) });
    parts.push({ text: source.slice(start, end), to: hit.to });
    cursor = end;
    t += hit.words;
  }
  if (cursor < source.length) parts.push({ text: source.slice(cursor) });
  return parts.length ? parts : [{ text: source }];
}

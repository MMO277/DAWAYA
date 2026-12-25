/**
 * Order assistant (مساعد الطلب) — deterministic, on-device parsing.
 *
 * The patient types what they need in their own words in the assistant
 * box (NOT the pharmacy chat). This module splits the text into lines,
 * extracts quantities, and matches each line against the local
 * catalogue index the app already downloads. Matched lines become
 * normal catalogue cart lines (server-priced, Rx review enforced
 * server-side); unmatched non-medicine lines become special
 * (non-catalogue) items the pharmacy prices or rejects, and the
 * patient approves the final total before payment.
 *
 * Privacy: this never reads the patient-pharmacy chat or any doctor
 * conversation, sends nothing anywhere, and the raw typed text is
 * never stored or transmitted — only the item lines the patient
 * reviews and confirms leave the device, through the trusted order
 * endpoint. No external AI, no cost.
 *
 * Safety: a line that names a controlled/Rx medicine, a dosage form
 * or a strength is never turned into a special item; it is flagged
 * `needsPharmacist` so the patient picks it from the catalogue or
 * sends a prescription instead. The server re-checks all of this.
 */

export interface AssistantCatalogueEntry {
  id: string;
  nameAr: string;
  nameEn: string;
  price: number | null;
  category?: string;
  ingredient?: string;
}

export type AssistantLine =
  | { kind: 'catalogue'; medId: string; name: string; qty: number; unitPrice: number | null }
  | { kind: 'custom'; name: string; qty: number }
  | { kind: 'needsPharmacist'; name: string; qty: number; reason: string };

export interface AssistantParseResult {
  lines: AssistantLine[];
  /** Lines the patient still has to resolve before sending. */
  blocked: AssistantLine[];
}

export const ORDER_ASSISTANT_ENABLED: boolean =
  (import.meta as any).env?.VITE_ORDER_ASSISTANT_ENABLED === 'true';

const QTY_WORDS: Record<string, number> = {
  'واحد': 1, 'واحدة': 1, 'واحده': 1, 'اتنين': 2, 'اثنين': 2, 'تنين': 2,
  'تلاتة': 3, 'تلاته': 3, 'ثلاثة': 3, 'اربعة': 4, 'أربعة': 4, 'خمسة': 5,
  'ستة': 6, 'سبعة': 7, 'تمانية': 8, 'ثمانية': 8, 'تسعة': 9, 'عشرة': 10,
  'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
};

const FILLER = new Set([
  'عايز', 'عاوز', 'عايزة', 'محتاج', 'محتاجة', 'هات', 'هاتلي', 'جيب', 'جيبلي',
  'لو', 'سمحت', 'من', 'فضلك', 'فضلكم', 'يا', 'ريت', 'ممكن', 'طلب', 'اطلب',
  'كمان', 'برضو', 'برضه', 'i', 'want', 'need', 'please', 'get', 'me',
]);

export function normalizeAssistantText(raw: string): string {
  return String(raw || '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim().replace(/\s+/g, ' ');
}

const BLOCKED_PHRASES = [
  'pregabalin', 'gabapentin', 'tramadol', 'codeine', 'morphine', 'fentanyl',
  'oxycodone', 'alprazolam', 'clonazepam', 'diazepam', 'lorazepam', 'zolpidem',
  'lyrica', 'xanax', 'valium', 'rivotril', 'concerta', 'ritalin',
  'بريجابالين', 'ليريكا', 'جابابنتين', 'ترامادول', 'كودايين', 'مورفين',
  'البرازولام', 'زاناكس', 'كلونازيبام', 'ريفوتريل', 'ديازيبام', 'فاليوم',
  'مضاد حيوي', 'antibiotic', 'روشتة', 'روشته', 'prescription',
  'أقراص', 'اقراص', 'كبسولات', 'حقن', 'حقنة', 'مرهم', 'لبوس', 'تحاميل',
  'قطرة عين', 'قطره عين',
];

export function isMedicineLikeName(name: string): boolean {
  const raw = String(name || '').toLowerCase();
  if (/\d+\s*(mg|mcg|ml|iu|مجم|ملجم|ميكروجرام)\b/.test(raw)) return true;
  const n = ` ${normalizeAssistantText(name)} `;
  return BLOCKED_PHRASES.some((phrase) => n.includes(` ${normalizeAssistantText(phrase)}`));
}

const RX_CATEGORIES = new Set([
  'antibiotics', 'neurology_psychiatry', 'cardiovascular',
  'endocrine_diabetes', 'oncology_immunology',
]);

function arabicDigitsToLatin(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function splitSegments(text: string): string[] {
  return arabicDigitsToLatin(String(text || ''))
    .split(/[,،+؛;\n]+|\s+و(?=[\u0600-\u06FF0-9])|\s+and\s+/i)
    .map((seg) => seg.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function parseSegment(seg: string): { name: string; qty: number } | null {
  let qty = 1;
  let rest = ` ${seg.trim()} `;
  const numMatch = rest.match(/(?:^|\s)(\d{1,2})(?:\s*(?:x|×|عدد|حبة|حبه|قطعة|قطعه))?(?=\s|$)/i);
  if (numMatch) {
    qty = Math.max(1, Math.min(20, Number(numMatch[1]) || 1));
    rest = rest.replace(numMatch[0], ' ');
  } else {
    for (const [word, value] of Object.entries(QTY_WORDS)) {
      const re = new RegExp(`(^|\\s)${word}(?=\\s|$)`, 'i');
      if (re.test(rest)) { qty = value; rest = rest.replace(re, ' '); break; }
    }
  }
  const name = rest.trim().split(/\s+/)
    .filter((w) => w && !FILLER.has(normalizeAssistantText(w)))
    .join(' ').trim();
  if (name.length < 2) return null;
  return { name: name.slice(0, 80), qty };
}

function matchCatalogue(
  name: string,
  catalogue: AssistantCatalogueEntry[],
): { entry: AssistantCatalogueEntry; exact: boolean } | null {
  const wanted = normalizeAssistantText(name);
  if (!wanted) return null;
  let best: { entry: AssistantCatalogueEntry; exact: boolean; score: number } | null = null;
  for (const entry of catalogue) {
    for (const candidate of [entry.nameAr, entry.nameEn]) {
      const c = normalizeAssistantText(candidate || '');
      if (!c) continue;
      let score = 0;
      if (c === wanted) score = 100;
      else if (` ${c} `.includes(` ${wanted} `) && wanted.length >= 4) score = 80;
      else if (` ${wanted} `.includes(` ${c} `) && c.length >= 4) score = 70;
      if (score && (!best || score > best.score))
        best = { entry, exact: score === 100, score };
    }
  }
  return best ? { entry: best.entry, exact: best.exact } : null;
}

/**
 * Parse the patient's own typed request. Catalogue matches keep their
 * catalogue price for the review screen (the server reprices anyway);
 * unmatched lines are special items unless they look like medicine.
 * A near-match to an Rx-category medicine is never guessed: it is
 * flagged for the pharmacist/catalogue instead of becoming special.
 */
export function parseOrderAssistantText(
  text: string,
  catalogue: AssistantCatalogueEntry[],
): AssistantParseResult {
  const lines: AssistantLine[] = [];
  for (const seg of splitSegments(text)) {
    const parsed = parseSegment(seg);
    if (!parsed) continue;
    const { name, qty } = parsed;
    const match = matchCatalogue(name, catalogue);
    if (match && (match.exact || match.entry.price !== null)) {
      // Exact catalogue hit always wins; a partial hit only when the
      // entry is priced, otherwise the patient reviews it as special
      // or pharmacist-flagged below instead of a guessed medicine.
      if (match.exact || !RX_CATEGORIES.has(String(match.entry.category || ''))) {
        lines.push({
          kind: 'catalogue', medId: match.entry.id,
          name: match.entry.nameAr || match.entry.nameEn || name,
          qty, unitPrice: match.entry.price,
        });
        continue;
      }
    }
    if (match && RX_CATEGORIES.has(String(match.entry.category || ''))) {
      lines.push({
        kind: 'needsPharmacist', name, qty,
        reason: 'الاسم ده قريب من دواء محتاج روشتة، فاختاره من موسوعة دوايا أو ابعت الروشتة للصيدلي.',
      });
      continue;
    }
    if (isMedicineLikeName(name)) {
      lines.push({
        kind: 'needsPharmacist', name, qty,
        reason: 'ده شكله دواء، فما ينفعش يتبعت كطلب خاص. اختاره من موسوعة دوايا أو ابعت الروشتة للصيدلي.',
      });
      continue;
    }
    const existing = lines.find(
      (l) => l.kind === 'custom' && normalizeAssistantText(l.name) === normalizeAssistantText(name),
    );
    if (existing && existing.kind === 'custom') existing.qty = Math.min(20, existing.qty + qty);
    else lines.push({ kind: 'custom', name, qty });
  }
  return { lines, blocked: lines.filter((l) => l.kind === 'needsPharmacist') };
}

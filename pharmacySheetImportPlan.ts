/**
 * Matching + review layer for the pharmacy stock sheet import.
 *
 * Parsing lives in pharmacySheetImporter.ts; this module turns parsed rows into a
 * reviewable plan (what each row binds to, and how sure we are) so nothing is
 * written before a pharmacist confirms it.
 */
import { ParsedSheetRow } from './pharmacySheetImporter';

export type SheetMatchKind = 'barcode' | 'exact' | 'fuzzy' | 'mapped' | 'review' | 'unmatched' | 'ignored';

export interface SheetMedRef {
  i: string;
  a?: string;
  n?: string;
  b?: string;
  p?: number;
}

export interface SheetRowPlan {
  /** 1-based row number inside the sheet, for the pharmacist to find it. */
  line: number;
  row: ParsedSheetRow;
  kind: SheetMatchKind;
  medId?: string;
  medName?: string;
  /** 0..1 confidence of the binding (1 = exact barcode/name). */
  score: number;
  /** A candidate we are not sure enough about to bind on our own. */
  suggestionId?: string;
  suggestionName?: string;
  /** Why a row is ignored, or how a binding was made. */
  note?: string;
  oldBoxes: number;
  newBoxes: number;
  oldPrice: number;
  newPrice: number;
}

/** Bind suggestions at or above this confidence; below it the pharmacist decides. */
export const SHEET_AUTO_BIND_SCORE = 0.86;
/** Below this, we do not even offer a suggestion. */
export const SHEET_SUGGEST_SCORE = 0.55;

export function normalizeMedicineName(input: string): string {
  return String(input || '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    const swap = prev;
    prev = cur;
    cur = swap;
  }
  return prev[b.length];
}

/** 0..1 similarity between two medicine names. */
export function nameSimilarity(left: string, right: string): number {
  const a = normalizeMedicineName(left);
  const b = normalizeMedicineName(right);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const ratio = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const ta = a.split(' ');
  const tb = b.split(' ');
  const shared = ta.filter((t) => tb.includes(t) && t.length > 1).length;
  const tokenScore = shared / Math.max(ta.length, tb.length);
  const containment =
    a.includes(b) || b.includes(a) ? 0.9 * Math.min(a.length, b.length) / Math.max(a.length, b.length) : 0;

  return Math.max(ratio, tokenScore, containment);
}

export interface SheetMatchInput {
  rows: ParsedSheetRow[];
  meds: SheetMedRef[];
  /** Previously saved sheet-key -> medId decisions for this pharmacy. */
  savedMappings?: Record<string, string>;
  /** Existing shelf boxes per medId, for the before/after column. */
  existingBoxes?: Record<string, number>;
  /** Existing box price per medId. */
  existingPrices?: Record<string, number>;
  /** Suggest candidates for a free-text name (usually getDawayaSearchSuggestions). */
  suggest?: (query: string, limit: number) => SheetMedRef[];
}

/** Stable key for a sheet row, used to remember a pharmacist's mapping. */
export function sheetRowKey(row: ParsedSheetRow): string {
  const barcode = String(row.barcode || '').trim();
  if (barcode) return `barcode:${barcode}`;
  return `name:${normalizeMedicineName(row.medName)}`;
}

export function planSheetImport(input: SheetMatchInput): SheetRowPlan[] {
  const { rows, meds, savedMappings = {}, existingBoxes = {}, existingPrices = {}, suggest } = input;
  const byBarcode = new Map<string, SheetMedRef>();
  const byName = new Map<string, SheetMedRef>();
  meds.forEach((m) => {
    if (m.b) byBarcode.set(String(m.b).trim(), m);
    if (m.a) byName.set(normalizeMedicineName(m.a), m);
    if (m.n) byName.set(normalizeMedicineName(m.n), m);
  });
  const byId = new Map<string, SheetMedRef>();
  meds.forEach((m) => byId.set(m.i, m));

  const seenKeys = new Set<string>();

  return rows.map((row, idx) => {
    const line = idx + 1;
    const key = sheetRowKey(row);
    const boxes = Math.max(0, Number(row.qty) || 0);
    const base = {
      line,
      row,
      oldBoxes: 0,
      newBoxes: boxes,
      oldPrice: 0,
      newPrice: Math.max(0, Number(row.publicPrice) || 0),
    };

    // Duplicate lines inside one sheet: the first wins, the rest are reported.
    if (seenKeys.has(key)) {
      return { ...base, kind: 'ignored' as SheetMatchKind, score: 0, note: 'مكرر داخل الملف — أول سطر هو المعتمد' };
    }
    seenKeys.add(key);

    // 1. A mapping the pharmacist already made for this exact sheet key.
    const saved = savedMappings[key];
    if (saved && byId.get(saved)) {
      const med = byId.get(saved) as SheetMedRef;
      return {
        ...base,
        kind: 'exact',
        medId: med.i,
        medName: med.a || med.n || med.i,
        score: 1,
        note: 'تعيين محفوظ من استيراد سابق',
        oldBoxes: existingBoxes[med.i] || 0,
        oldPrice: existingPrices[med.i] || 0,
      };
    }

    // 2. Exact barcode.
    const barcode = String(row.barcode || '').trim();
    if (barcode && byBarcode.get(barcode)) {
      const med = byBarcode.get(barcode) as SheetMedRef;
      return {
        ...base,
        kind: 'barcode',
        medId: med.i,
        medName: med.a || med.n || med.i,
        score: 1,
        oldBoxes: existingBoxes[med.i] || 0,
        oldPrice: existingPrices[med.i] || 0,
      };
    }

    // 3. Exact name (Arabic or English, normalised).
    const exact = row.medName ? byName.get(normalizeMedicineName(row.medName)) : undefined;
    if (exact) {
      return {
        ...base,
        kind: 'exact',
        medId: exact.i,
        medName: exact.a || exact.n || exact.i,
        score: 1,
        oldBoxes: existingBoxes[exact.i] || 0,
        oldPrice: existingPrices[exact.i] || 0,
      };
    }

    // 4. Suggestions, scored locally. High confidence binds, medium asks the pharmacist.
    const candidates: Array<{ med: SheetMedRef; score: number }> = [];
    const pushCandidate = (med: SheetMedRef) => {
      if (!med || candidates.some((c) => c.med.i === med.i)) return;
      const score = Math.max(
        nameSimilarity(row.medName, med.a || ''),
        nameSimilarity(row.medName, med.n || '')
      );
      candidates.push({ med, score });
    };
    if (suggest && row.medName) suggest(row.medName, 4).forEach(pushCandidate);
    if (!candidates.length && row.medName) {
      // Cheap fallback when the index search returns nothing.
      meds.slice(0, 4000).forEach((m) => {
        const score = Math.max(nameSimilarity(row.medName, m.a || ''), nameSimilarity(row.medName, m.n || ''));
        if (score >= SHEET_SUGGEST_SCORE) candidates.push({ med: m, score });
      });
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];

    if (best && best.score >= SHEET_AUTO_BIND_SCORE) {
      return {
        ...base,
        kind: 'fuzzy',
        medId: best.med.i,
        medName: best.med.a || best.med.n || best.med.i,
        score: best.score,
        note: 'مطابقة بالتشابه — راجعها',
        oldBoxes: existingBoxes[best.med.i] || 0,
        oldPrice: existingPrices[best.med.i] || 0,
      };
    }

    if (best && best.score >= SHEET_SUGGEST_SCORE) {
      return {
        ...base,
        kind: 'review',
        score: best.score,
        suggestionId: best.med.i,
        suggestionName: best.med.a || best.med.n || best.med.i,
        note: 'تشابه غير كافٍ — يحتاج قرارك',
      };
    }

    return { ...base, kind: 'unmatched', score: best ? best.score : 0, note: 'مفيش صنف مطابق في موسوعة دوايا' };
  });
}

export interface SheetPlanCounts {
  barcode: number;
  exact: number;
  fuzzy: number;
  mapped: number;
  review: number;
  unmatched: number;
  ignored: number;
  willWrite: number;
  changed: number;
}

export function countSheetPlan(plan: SheetRowPlan[]): SheetPlanCounts {
  const counts: SheetPlanCounts = {
    barcode: 0,
    exact: 0,
    fuzzy: 0,
    mapped: 0,
    review: 0,
    unmatched: 0,
    ignored: 0,
    willWrite: 0,
    changed: 0,
  };
  plan.forEach((p) => {
    counts[p.kind] += 1;
    if (p.kind !== 'ignored' && p.kind !== 'unmatched' && p.kind !== 'review' && p.medId) {
      counts.willWrite += 1;
      if (p.oldBoxes !== p.newBoxes || (p.newPrice > 0 && p.newPrice !== p.oldPrice)) counts.changed += 1;
    }
  });
  return counts;
}

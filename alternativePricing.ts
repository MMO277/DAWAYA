/**
 * Unit-price normalisation for medicine alternatives.
 *
 * Pack prices are not comparable across pack sizes: a 20-tablet pack at
 * 1.50 EGP is not a 97% saving on a 24-tablet pack at 46 EGP, and a
 * 7-tablet pack is not cheaper than a 14-tablet pack just because the
 * sticker price is lower. Every "cheaper / save X%" claim must therefore
 * be computed per unit (per tablet/capsule/sachet/... or per ml), and
 * only when both pack sizes are actually known from the record.
 *
 * The catalogue's `u` field counts strips, not units (24 tablets = 2
 * strips), so it must never be used as the unit count. The unit count
 * lives in the product name / pack details ("24 f.c. tabs", "14 قرص",
 * "70 ml"), which is what parsePackSize reads. When no count can be
 * read, the size is unknown and no saving may be claimed.
 */

export type PackSizeKind = 'unit' | 'ml';

export interface PackSize {
  /** Number of units (tablets, capsules, ...) or millilitres in the pack. */
  count: number;
  kind: PackSizeKind;
}

export interface PricedPack {
  priceEgp: number | null | undefined;
  /** Free text that may carry the pack size: names and pack details. */
  packText: string;
}

export interface UnitPriceComparison {
  kind: PackSizeKind;
  targetCount: number;
  alternativeCount: number;
  targetUnitPrice: number;
  alternativeUnitPrice: number;
  /** Saving per unit, EGP. Positive means the alternative is cheaper per unit. */
  savedPerUnit: number;
  /** Per-unit saving as a percentage of the target's unit price. */
  savedPct: number;
  /** What the alternative would cost for the same number of units as the target pack. */
  equivalentAlternativePrice: number;
  /** Saving for one target-sized pack's worth of units, EGP. */
  savedForTargetPack: number;
}

function normalizeDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

const UNIT_WORDS_EN =
  'tabs?|tablets?|caps?|capsules?|sachets?|ampoules?|amps?|vials?|suppositories|supp|ovules?|pieces?|pcs|strips?|lozenges?|patches?|syringes?|pens?|inhalers?';
const UNIT_WORDS_AR =
  'قرص|أقراص|اقراص|كبسولة|كبسولات|كيس|أكياس|اكياس|أمبول|امبول|أمبولات|فيال|لبوسة|لبوس|تحميلة|تحاميل|شريط|شرائط|قطعة|لاصقة|حقنة';

/**
 * Reads the pack size from product text. Returns null when the text does
 * not state a count — callers must then not compare prices at all.
 */
export function parsePackSize(packText: string): PackSize | null {
  if (!packText) return null;
  const text = normalizeDigits(packText).toLowerCase();

  // "2 strips x 7 tablets" / "شريطان × 7 أقراص": the total is stated first
  // in our pack details, but a bare "2x7" style product means 14 units.
  const multiplier = new RegExp(
    `(\\d+)\\s*(?:x|×)\\s*(\\d+)\\s*(?:f\\.?c\\.?\\s*)?(?:${UNIT_WORDS_EN}|${UNIT_WORDS_AR})(?![a-z])`,
    'i'
  ).exec(text);
  if (multiplier) {
    const total = Number(multiplier[1]) * Number(multiplier[2]);
    if (total > 0) return { count: total, kind: 'unit' };
  }

  const unit = new RegExp(
    `(\\d+)\\s*(?:f\\.?c\\.?\\s*)?(?:${UNIT_WORDS_EN}|${UNIT_WORDS_AR})(?![a-z])`,
    'i'
  ).exec(text);
  if (unit) {
    const count = Number(unit[1]);
    if (count > 0) return { count, kind: 'unit' };
  }

  // Liquids: the largest ml figure is the bottle volume; smaller ones are
  // the concentration denominator ("457mg/5ml susp. 70 ml" -> 70).
  const volumes = Array.from(text.matchAll(/(\d+(?:\.\d+)?)\s*(?:ml|مل)(?![a-z])/gi)).map((m) =>
    Number(m[1])
  );
  if (volumes.length > 0) {
    const volume = Math.max(...volumes);
    if (volume > 0) return { count: volume, kind: 'ml' };
  }

  return null;
}

export function unitPriceOf(pack: PricedPack): { size: PackSize; unitPrice: number } | null {
  if (!pack.priceEgp || pack.priceEgp <= 0) return null;
  const size = parsePackSize(pack.packText);
  if (!size) return null;
  return { size, unitPrice: pack.priceEgp / size.count };
}

/**
 * Compares an alternative against the target pack per unit. Returns null
 * when either pack size is unknown, the sizes are of different kinds
 * (units vs ml), or a price is missing — in all those cases no saving
 * claim is supportable.
 */
export function compareUnitPrices(
  target: PricedPack,
  alternative: PricedPack
): UnitPriceComparison | null {
  const t = unitPriceOf(target);
  const a = unitPriceOf(alternative);
  if (!t || !a || t.size.kind !== a.size.kind) return null;
  const savedPerUnit = t.unitPrice - a.unitPrice;
  return {
    kind: t.size.kind,
    targetCount: t.size.count,
    alternativeCount: a.size.count,
    targetUnitPrice: t.unitPrice,
    alternativeUnitPrice: a.unitPrice,
    savedPerUnit,
    savedPct: t.unitPrice > 0 ? Math.round((savedPerUnit / t.unitPrice) * 100) : 0,
    equivalentAlternativePrice: a.unitPrice * t.size.count,
    savedForTargetPack: savedPerUnit * t.size.count,
  };
}

/**
 * Sort comparator: cheapest per unit first; packs whose size cannot be
 * read sort after every pack with a known unit price (their sticker
 * price says nothing about value), then by sticker price.
 */
export function byUnitPrice<T>(toPricedPack: (item: T) => PricedPack) {
  return (x: T, y: T): number => {
    const ux = unitPriceOf(toPricedPack(x));
    const uy = unitPriceOf(toPricedPack(y));
    if (ux && uy && ux.size.kind === uy.size.kind) return ux.unitPrice - uy.unitPrice;
    if (ux && !uy) return -1;
    if (!ux && uy) return 1;
    return (toPricedPack(x).priceEgp ?? 999999) - (toPricedPack(y).priceEgp ?? 999999);
  };
}

/** Human label for a unit price, e.g. "1.92 ج.م/قرص" or "0.50 EGP/ml". */
export function formatUnitPrice(unitPrice: number, kind: PackSizeKind, isAr: boolean): string {
  const per = kind === 'ml' ? (isAr ? 'مل' : 'ml') : isAr ? 'وحدة' : 'unit';
  return `${unitPrice.toFixed(2)} ${isAr ? 'ج.م' : 'EGP'}/${per}`;
}

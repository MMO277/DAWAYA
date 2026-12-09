/**
 * Arabic agreement for machine-composed lines.
 *
 * Three separate bugs in two days came from the same place: a sentence built around a noun whose
 * gender nobody checked ("الكافيين ... مش مناسبة", "مش مناسبة ليك" said to a child, "فشيلتهم" after
 * "دواء واحد"). This module is the one rule they all go through.
 *
 * Arabic gender here is decided by the shape of the head noun: a word ending in ة, ه, اء, ى or a
 * sound feminine plural ات is feminine; everything else is masculine. A short exception list
 * covers the masculine words that end in a feminine-looking letter (قهوة is feminine, دعاء is
 * masculine, and the drug names below are masculine however they look).
 */

const MASCULINE_EXCEPTIONS = new Set([
  'كافيين',
  'باراسيتامول',
  'ايبوبروفين',
  'إيبوبروفين',
  'ديكلوفيناك',
  'أسبرين',
  'اسبرين',
  'كودايين',
  'منثول',
  'باراسيتامول(اسيتامينوفين)',
  'دعاء',
  'بناء',
  'سماء',
]);

/** Strips the definite article and any trailing punctuation so the ending can be read. */
function bare(word: string): string {
  return String(word || '')
    .trim()
    .replace(/^ال/, '')
    .replace(/[^\u0600-\u06FFa-zA-Z]+$/g, '');
}

export function isFeminineNoun(phrase: string): boolean {
  const head = bare(String(phrase || '').trim().split(/\s+/)[0] || '');
  if (!head) return false;
  if (MASCULINE_EXCEPTIONS.has(head)) return false;
  if (/(ة|ه|اء|ى|ات)$/.test(head)) return true;
  return false;
}

/** "مش مناسب" / "مش مناسبة" for the noun the sentence is about. */
export function notSuitable(phrase: string): string {
  return isFeminineNoun(phrase) ? 'مش مناسبة' : 'مش مناسب';
}

/** "مناسب" / "مناسبة". */
export function suitable(phrase: string): string {
  return isFeminineNoun(phrase) ? 'مناسبة' : 'مناسب';
}

/** "فشيلته" for one thing, "فشيلتهم" for several. */
export function removedPronoun(count: number): string {
  return count === 1 ? 'فشيلته' : 'فشيلتهم';
}

/**
 * "أو كان الطفل رضيعاً" — a clause about a child, built from the gender rule instead of typed by
 * hand, so the same sentence stays correct if the subject changes.
 */
export function infantClauseAr(subject = 'الطفل'): string {
  const feminine = isFeminineNoun(subject);
  return `أو ${feminine ? 'كانت' : 'كان'} ${subject} ${feminine ? 'رضيعة' : 'رضيعاً'}`;
}

/**
 * Which shape an answer should take, decided from the question before anything is composed.
 *
 * The complaint this answers: five fixed headings on every question is a form, and a reader can see
 * the form. A one-line factual question should get a sentence; a symptom question needs the safety
 * structure; "which of these two" wants a comparison; a product question wants the product.
 *
 * The classifier is deliberately dumb: explicit cues, scored, and ambiguity resolves upward on a
 * safety ladder. No model decides the shape, so the decision can be tested and cannot drift.
 */

export type AnswerShape =
  | 'emergency'
  | 'symptom_condition'
  | 'symptom'
  | 'comparison'
  | 'product'
  | 'factual'
  | 'unknown'
  | 'conversational';

/** Safer shapes win ties: a question that might be a symptom is treated as one. */
const SAFETY_ORDER: AnswerShape[] = [
  'emergency',
  'symptom_condition',
  'symptom',
  'comparison',
  'factual',
  'product',
  'unknown',
  // Small talk resolves below everything: if any clinical cue is present, the clinical shape wins.
  'conversational',
];

export const EMERGENCY_CUES =
  /(تشنج|بيتشنج|تشنّج|ألم في الصدر|وجع في الصدر|ألم بالصدر|ضيق نفس|مش قادر أتنفس|بيتنفس بصعوبة|فقد الوعي|مغمى|نزيف شديد|شرب حاجة سامة|جرعة زيادة|convuls|seizure|chest pain|can'?t breathe|unconscious|overdose)/i;

export const COMPARISON_CUES = /(ولا|الفرق بين|أفضل من|أحسن من|أرخص من|مقارنة|قارن|vs|versus|which is better)/i;

export const CONVERSATIONAL_CUES =
  /^(ازيك|إزيك|السلام عليكم|صباح الخير|مساء الخير|اهلا|أهلا|هاي|hi|hello|شكرا|شكرًا|متشكر|تسلم|تسلمي|thanks|thank you|سلام|باي|bye|اخبارك|أخبارك|عامل ايه|انت مين|مين انت|who are you)[\s!.,،؟?]*$/i;

export const FACTUAL_CUES =
  /^(إيه|ايه|إيش|ما هو|ما هي|كام|بكام|سعر|أسعار|جرعة|جرعته|إزاي|ازاي|هل|what is|what's|how much|how do|dose)/i;

export interface ShapeInput {
  question: string;
  /** Set by the caller, which already runs the symptom patterns and the condition reader. */
  symptomMatched: boolean;
  conditions: string[];
  /** Catalogue names found in the question, longest match first, duplicates removed. */
  namedProducts: string[];
}

export interface ShapeDecision {
  shape: AnswerShape;
  cues: string[];
}

export function classifyQuestion(input: ShapeInput): ShapeDecision {
  const q = String(input.question || '');
  const cues: string[] = [];
  const candidates: AnswerShape[] = [];

  if (EMERGENCY_CUES.test(q)) {
    candidates.push('emergency');
    cues.push('emergency phrase');
  }
  if (input.symptomMatched) {
    if (input.conditions.length) {
      candidates.push('symptom_condition');
      cues.push(`symptom + condition (${input.conditions.join(',')})`);
    }
    candidates.push('symptom');
    cues.push('symptom phrase');
  }
  if (COMPARISON_CUES.test(q) && input.namedProducts.length >= 2) {
    candidates.push('comparison');
    cues.push(`comparison phrase + ${input.namedProducts.length} products named`);
  }
  // A factual opener wins over "a product was named": "بكام سيتال؟" and "إيه الباراسيتامول؟" are
  // questions about the medicine, and the answer is a sentence. Safety classes still beat it above.
  if (FACTUAL_CUES.test(q.trim())) {
    candidates.push('factual');
    cues.push('factual opener');
  }
  if (input.namedProducts.length >= 1) {
    candidates.push('product');
    cues.push(`product named (${input.namedProducts[0]})`);
  }

  if (CONVERSATIONAL_CUES.test(q.trim())) {
    candidates.push('conversational');
    cues.push('small talk');
  }

  if (!candidates.length) return { shape: 'unknown', cues: ['no cue matched'] };

  // The safest matching shape wins, so an ambiguous question never loses its safety structure.
  const shape = SAFETY_ORDER.find((s) => candidates.includes(s)) || 'unknown';
  return { shape, cues };
}

/** True when the shape carries the four-part clinical structure. */
export function isClinicalShape(shape: AnswerShape): boolean {
  return shape === 'symptom' || shape === 'symptom_condition' || shape === 'emergency';
}

/**
 * How much structure a clinical answer should show. Short answers read as prose with run-in bold
 * labels; only an answer long enough to need signposting gets separate labelled sections.
 */
export const STRUCTURE_THRESHOLD_CHARS = 900;

export function shouldShowSectionLabels(bodyLength: number): boolean {
  return bodyLength >= STRUCTURE_THRESHOLD_CHARS;
}

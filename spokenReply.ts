/**
 * The spoken form of an answer (`spokenReply.ts`).
 *
 * The call screen speaks what the chat writes: four labelled sections, a price and an ingredient
 * list per product, bullets. Read aloud that is a minute of list, not a doctor talking. This turns
 * the written answer into what a person would say on the phone: what it is in one line, what to do
 * now, at most one medicine named without its price, and the escalation line word for word.
 *
 * Safety never shortens: an emergency answer, and the escalation line of every symptom answer, are
 * spoken in full. The written answer is untouched; this is only what goes to the voice.
 */

const MARKUP = /(\*\*|__|^\s*#+\s*|^\s*[-•*]\s*)/gm;

function plain(text: string): string {
  return String(text || '')
    .replace(MARKUP, '')
    .replace(/\((?:[^()]*?(?:ج\.م|جنيه|mg|مجم)[^()]*?)\)/gi, '')
    // Latin transliterations in brackets are for the eye, not the ear.
    .replace(/\([A-Za-z][^()]*\)/g, '')
    .replace(/المادة الفعالة:[^.\n]*/gi, '')
    .replace(/\s*[•·]\s*/g, ' ')
    // List numbers are for the eye: "1." and "2)" are not read aloud.
    .replace(/\s\d+[).]\s/g, ' ')
    .replace(/\s*\d+[).]$/, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

function sentences(text: string): string[] {
  return plain(text)
    .split(/(?<=[.!؟?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function firstSentence(text: string): string {
  return sentences(text)[0] || plain(text);
}

/**
 * Cuts at a word count but ends on a comma if there is one, so the sentence stops somewhere a
 * person would stop rather than mid-clause. No ellipsis: it is read aloud, not seen.
 */
function clip(text: string, maxWords: number): string {
  const clean = plain(text);
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return clean;
  const cut = words.slice(0, maxWords).join(' ');
  const comma = Math.max(cut.lastIndexOf('،'), cut.lastIndexOf(','));
  const base = comma > cut.length * 0.5 ? cut.slice(0, comma) : cut;
  return base.replace(/[،,]$/, '') + '.';
}

/** Section bodies of a four-part clinical answer, keyed by their Arabic label. */
function sections(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const labels = ['إيه ده؟', 'تعمل إيه؟', 'تتجنب إيه وليه؟', 'لو احتجت دوا', 'امتى ترجع للدكتور؟'];
  const cleaned = String(text || '').replace(MARKUP, '\n');
  for (let i = 0; i < labels.length; i += 1) {
    const start = cleaned.indexOf(labels[i]);
    if (start < 0) continue;
    const from = start + labels[i].length;
    const next = labels.slice(i + 1).map((l) => cleaned.indexOf(l)).filter((n) => n > from);
    const end = next.length ? Math.min(...next) : cleaned.length;
    out[labels[i]] = cleaned.slice(from, end);
  }
  return out;
}

/** True when the answer is an emergency answer: those are spoken whole. */
export function isEmergencyAnswer(text: string): boolean {
  return /(123|طوارئ|الإسعاف|الاسعاف)/.test(String(text || ''));
}

/**
 * What the call screen should say out loud for a written answer.
 * Short, plain, no lists, no prices, escalation kept verbatim.
 */
export function spokenReply(written: string, isAr = true): string {
  const raw = String(written || '').trim();
  if (!raw) return '';

  // Emergency: no shortening at all. Every line here can change what someone does next.
  if (isEmergencyAnswer(raw)) {
    return plain(raw).replace(/…/g, '').trim();
  }

  const s = sections(raw);

  // A four-part symptom answer.
  if (s['تعمل إيه؟'] || s['امتى ترجع للدكتور؟']) {
    const parts: string[] = [];
    const what = s['إيه ده؟'] ? clip(firstSentence(s['إيه ده؟']), 18) : '';
    if (what) parts.push(what);
    const doNow = s['تعمل إيه؟'] ? clip(firstSentence(s['تعمل إيه؟']), 22) : '';
    if (doNow) parts.push(doNow);
    const meds = s['لو احتجت دوا'] || '';
    if (meds) {
      const name = (meds.match(/[\u0621-\u064A][\u0621-\u064A\s]*?(?=\s*\d|\s*—|\s*\()/) || [''])[0].trim();
      parts.push(name ? `ولو محتاج دوا، ممكن ${name}، بس جرّب اللي فوق الأول.` : 'ولو محتاج دوا، جرّب اللي فوق الأول.');
    }
    const when = s['امتى ترجع للدكتور؟'] ? plain(s['امتى ترجع للدكتور؟']) : '';
    if (when) parts.push(when);
    return parts.filter(Boolean).join(' ');
  }

  // Anything else: the opening of the answer, cut where a person would stop.
  const ss = sentences(raw)
    .map((x) => x.replace(/^\d+[).]\s*/, '').trim())
    .filter(Boolean);
  const short = ss.slice(0, 2).join(' ');
  const body = clip(short || raw, 40);
  // If the written answer carries a red-flag sentence later in the text, it is said out loud too:
  // a short spoken answer must never drop the line that tells someone when to get help.
  const warning = ss.find((x) => /(راجع الدكتور|راجع الطبيب|اتصل بالإسعاف|الطوارئ|طوارئ|لازم طبيب|استشر الطبيب|روح أقرب مستشفى)/.test(x));
  if (warning && !body.includes(warning)) {
    return `${body} ${clip(warning, 25)}`;
  }
  return body;
}

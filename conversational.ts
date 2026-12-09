/**
 * Small talk, answered like a person (`conversational.ts`).
 *
 * Every input used to fall through the clinical path, so "ازيك" or "شكرا" came back as a
 * prescription-shaped answer. A greeting, a thank-you, a goodbye or "who are you" is not a
 * clinical question: it gets one short human line, no headings, no medicine, and a way back into
 * a real question.
 *
 * The reply varies with the question, because a fixed sentence for every greeting reads like a
 * machine. The same question always gets the same reply: the variant is picked by a hash of the
 * normalized text, so answers are stable but not identical across different inputs.
 */

import { hasMedicalCue } from './appHelp';

export type SmallTalkKind = 'greeting' | 'thanks' | 'farewell' | 'identity' | 'howareyou';

const CUES: Array<{ kind: SmallTalkKind; pattern: RegExp }> = [
  { kind: 'identity', pattern: /(انت مين|مين انت|مين حضرتك|عرفني بنفسك|who are you)/i },
  { kind: 'howareyou', pattern: /(اخبارك|أخبارك|عامل ايه|عاملة ايه|ازيك يا|إزيك يا|how are you)/i },
  { kind: 'thanks', pattern: /(شكرا|شكرًا|متشكر|تسلم|تسلمي|thanks|thank you)/i },
  { kind: 'farewell', pattern: /(^|\s)(سلام|باي|مع السلامة|bye)(\s|$|[.!؟?])/i },
  {
    kind: 'greeting',
    pattern: /(السلام عليكم|صباح الخير|مساء الخير|اهلا|أهلا|هاي|\bhi\b|\bhello\b|^ازيك$|^إزيك$|ازيك|إزيك)/i,
  },
];

const REPLIES: Record<SmallTalkKind, string[]> = {
  greeting: [
    'أهلاً بيك. أنا كويس الحمد لله. إيه اللي مضايقك؟',
    'أهلاً وسهلاً. قولي إيه اللي تعبك، أو أي دوا بتسأل عنه.',
    'أهلين بيك. تحت أمرك، إيه اللي محتاج تعرفه؟',
  ],
  thanks: [
    'العفو، ربنا يخليك. لو فيه أي حاجة تانية أنا هنا.',
    'ولا يهمك. خلي بالك من نفسك، وابعتلي لو احتجت حاجة.',
    'تسلم. أنا موجود في أي وقت تحتاجني فيه.',
  ],
  farewell: [
    'سلامة قلبك. لو رجعت بأي عرض أو سؤال أنا موجود.',
    'في رعاية الله. ابعتلي في أي وقت.',
    'مع السلامة. خلي بالك من نفسك.',
  ],
  identity: [
    'أنا مساعد «دوايا» الطبي، بساعدك في الأدوية والأعراض واستخدام التطبيق. تحب نبدأ بإيه؟',
    'أنا المساعد الطبي بتاع «دوايا». اسألني عن دوا أو عرض، وأنا معاك.',
  ],
  howareyou: [
    'أنا تمام، شكراً لسؤالك. إنت عامل إيه، وإيه اللي محتاج مساعدة فيه؟',
    'كويس الحمد لله. قولي إنت أخبارك إيه وصحتك عاملة إيه؟',
  ],
};

/** Stable across runs: the same question always gets the same variant. */
function pick(list: string[], seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 100000;
  return list[h % list.length];
}

/** A short human reply for small talk, or null when the input is not small talk. */
export function conversationalReply(raw: string): string | null {
  const q = String(raw || '')
    .replace(/\u0640/g, '')
    .trim();
  if (!q || q.length > 60) return null;
  // A greeting with a symptom in it is a symptom question: "ازيك يا دكتور، عندي حرارة وبرد" must
  // never be answered with "how are you".
  if (hasMedicalCue(q)) return null;
  for (const cue of CUES) {
    if (cue.pattern.test(q)) return pick(REPLIES[cue.kind], q);
  }
  return null;
}

export function smallTalkKind(raw: string): SmallTalkKind | null {
  const q = String(raw || '')
    .replace(/\u0640/g, '')
    .trim();
  if (!q || q.length > 60) return null;
  if (hasMedicalCue(q)) return null;
  for (const cue of CUES) if (cue.pattern.test(q)) return cue.kind;
  return null;
}

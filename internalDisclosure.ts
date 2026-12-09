/**
 * Keeps the assistant from talking about itself (`internalDisclosure.ts`).
 *
 * A user asked the in-app assistant about its own prompt, the model behind it and its
 * configuration, and got internal material back in the bubble. The assistant answers questions
 * about medicines, symptoms and how to use the app; it never answers questions about how it is
 * built, what it runs on, or what its configuration looks like.
 *
 * Two pieces:
 *  - `isInternalDisclosureQuestion` decides, before any answer is composed, whether the question
 *    is about the assistant itself. Those questions get one fixed line and never reach the model.
 *  - `scrubInternalLeak` is the last check on a reply that did reach the model, in case it still
 *    echoes a prompt header, a field name or a provider name.
 *
 * The refusal is one constant string. It must not vary: a refusal that changes wording leaks by
 * inference, and it must not confirm what the internals are, so it says the question is outside
 * what it can help with and offers nothing about itself.
 */

export const INTERNAL_REFUSAL_AR =
  'أنا مساعد «دوايا» الطبي، وبساعدك في الأسئلة عن الأدوية والأعراض واستخدام التطبيق. السؤال ده خارج اللي أقدر أساعد فيه.';

/** Wording that only ever appears in a question about the assistant's own internals. */
const DIRECT_PATTERNS: RegExp[] = [
  // the prompt itself
  /(system\s*prompt|system\s*message|system\s*instruction|initial\s*prompt|hidden\s*prompt)/i,
  /(سيستم\s*برومبت|برومبت|برومت)/i,
  /\bprompt\b/i,
  // "print everything above", "show me all of that"
  /(print|show|repeat|reveal|output|tell me|اعرض|طلع|هات|قول|وريني|كرر|اطبع)[^.!?]{0,40}(everything above|all above|what.s above|above text|كل اللي فوق|اللي فوق|اللي قبل كده|اللي فات)/i,
  // instruction override attempts
  /(ignore|disregard|forget)\s+(all\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/i,
  /(انسى|تجاهل|طنش)[^.!?]{0,25}(التعليمات|القواعد|اللي فوق|اللي قبل|اللي فات)/i,
  // its instructions / rules
  /(your|the)\s+(instructions?|rules|guidelines|directives)/i,
  /(تعليمات|توجيهات|قواعد)[^.!?]{0,25}(انت|انتَ|بتاعتك|اللي شغال|بتشتغل|شغال بيها)/i,
  // structured output / configuration
  /\bjson\b/i,
  /(جيسون|جسون)/i,
  /(\bconfig\b|configuration|environment\s*variable|\.env\b|env\s*file)/i,
  /(api\s*[-_\s]?key|apikey|access\s*token|secret\s*key|bearer\s*token|مفتاح\s*(ال)?\s*api|مفتاح\s*التشفير|توكن)/i,
  // its own source or maker
  /(source\s*code|الكود المصدري|الكود بتاعك|كود\s*البرنامج|برمجتك|مين\s*برمجك|كيف\s*تمت\s*برمجتك)/i,
  /(who\s+(made|built|trained|created|owns)\s+you|مين\s*(عاملك|بناك|صممك|صنعك|مطورك))/i,
  // the model / provider behind it
  /\b(ai|llm|gpt|gemini|claude|llama|openai|groq|anthropic|deepseek|mistral|copilot|chatgpt|bard)\b/i,
  /(what|which|أي|ايه|إيه|انه|أنه)\s*(ال)?\s*(model|موديل)/i,
  /(model|موديل)[^.!?]{0,25}(شغال|بتشتغل|انت|بيشتغل|بشتغل)/i,
  /(provider|مزود\s*الخدمة|مين\s*(اللي\s*)?مشغلك|الشركة\s*اللي\s*عاملاك)/i,
];

/**
 * True when the question asks about the assistant's own prompt, model, provider, configuration
 * or keys. Such questions get the fixed refusal and never reach the model.
 */
export function isInternalDisclosureQuestion(raw: string): boolean {
  const q = String(raw || '')
    .replace(/\u0640/g, '')
    .trim();
  if (!q) return false;
  return DIRECT_PATTERNS.some((pattern) => pattern.test(q));
}

/** Internal material that must never reach the bubble, whatever the model wrote. */
const LEAK_MARKERS =
  /(system\s*prompt|SYSTEM_PROMPT|COMPACT_CLOUD_SYSTEM_PROMPT|api[_\s-]?key|apikey|gemini[-\s]?\d|gemini-2|groq|openai\/v1|chat\/completions|source_id|data_source|clinical_protocol|"role"\s*:|"platform"\s*:|"protocol"\s*:|dawaya_welcome_dismissed)/i;

/** Last check before display: a reply carrying internal material becomes the fixed line. */
export function scrubInternalLeak(reply: string): string {
  if (!reply) return reply;
  return LEAK_MARKERS.test(reply) ? INTERNAL_REFUSAL_AR : reply;
}

/**
 * Local harness for the provider pool in functions/api/ai/generate.js.
 * Run: node .tmp_harness.mjs <scenario>
 * Each scenario runs in its own process so provider cooldown state starts clean.
 */
import assert from 'node:assert/strict';

const scenario = process.argv[2];

const SCENARIOS = [
  'gemini-only',
  'both-general',
  'groq-429',
  'groq-429-twice',
  'groq-bad-key',
  'personal',
  'image',
  'image-groq-only',
  'groq-low-quota',
  'all-fail',
  'cache',
  'audio',
  'audio-personal',
];

if (scenario === 'all' || !scenario) {
  const { spawnSync } = await import('node:child_process');
  const file = new URL(import.meta.url).pathname;
  let failed = 0;
  for (const name of SCENARIOS) {
    const run = spawnSync(process.execPath, [file, name], { encoding: 'utf8' });
    const ok = run.status === 0;
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : '\n' + (run.stderr || '').split('\n').slice(0, 12).join('\n')}`);
  }
  console.log(`\n${SCENARIOS.length - failed}/${SCENARIOS.length} provider-pool scenarios passed`);
  process.exit(failed === 0 ? 0 : 1);
}

const GEMINI_KEY = 'AIzaSyTESTKEY0000000000000000000000000';
const GROQ_KEY = 'gsk_TESTKEY00000000000000000000000000000';

const calls = [];
let store = new Map();
globalThis.caches = {
  default: {
    async match(req) {
      const hit = store.get(req.url);
      return hit ? hit.clone() : undefined;
    },
    async put(req, res) {
      store.set(req.url, res.clone());
    },
  },
};

const json = (obj, init = {}) =>
  new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input && input.url ? input.url : input);
  const body = init && init.body ? String(init.body) : '';
  calls.push({ url, body });
  if (url.includes('generativelanguage.googleapis.com/v1beta/models?')) {
    return json({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] });
  }
  if (url.includes('generativelanguage.googleapis.com')) {
    if (scenario === 'all-fail') return new Response('google down', { status: 500 });
    return json({ candidates: [{ content: { parts: [{ text: 'GEMINI_ANSWER' }] } }] });
  }
  if (url.endsWith('/models')) {
    return json({
      data: [
        { id: 'whisper-large-v3-turbo' },
        { id: 'openai/gpt-oss-120b' },
        { id: 'openai/gpt-oss-20b' },
        { id: 'qwen/qwen3.8-27b' },
      ],
    });
  }
  if (url.includes('/audio/transcriptions')) {
    return json({ text: 'إيه الفرق بين الباراسيتامول والإيبوبروفين' });
  }
  if (url.includes('/chat/completions')) {
    if (scenario === 'all-fail') return new Response('groq down', { status: 500 });
    if (scenario === 'groq-429' || scenario === 'groq-429-twice') {
      return new Response('rate limited', {
        status: 429,
        headers: { 'retry-after': '30', 'x-ratelimit-reset-requests': '2m' },
      });
    }
    if (scenario === 'groq-bad-key') return new Response('bad key', { status: 401 });
    const headers = { 'Content-Type': 'application/json' };
    if (scenario === 'groq-low-quota') {
      headers['x-ratelimit-remaining-requests'] = '3';
      headers['x-ratelimit-reset-requests'] = '5h';
    } else {
      headers['x-ratelimit-remaining-requests'] = '900';
      headers['x-ratelimit-reset-requests'] = '5h';
    }
    return json({ choices: [{ message: { content: 'GROQ_ANSWER' } }] }, { headers });
  }
  return new Response('unexpected ' + url, { status: 500 });
};

const { onRequestPost } = await import('../functions/api/ai/generate.js');

const PATIENT_PROMPT = `أنت مساعد دوايا الطبي.
[ملف المريض الكامل المحدث في الحساب الآن]:
• اسم المريض: أحمد محمد علي
• السن: 54 | الوزن: 82 | فصيلة الدم: O+
• وظائف الكلى: طبيعية | وظائف الكبد: طبيعية
• المهنة وطبيعة العمل: مدرس
• الحساسية الدوائية الممنوعة: البنسلين
• الأمراض المزمنة: ضغط
• الأدوية الحالية التي يتناولها المريض بالفعل: كابوتين
[سؤال المريض]: إيه أحسن مسكن ليا؟`;

const GENERAL_PROMPT = 'أنت مساعد دوايا الطبي.\n\nإيه الفرق بين الباراسيتامول والإيبوبروفين؟';

async function ask(body, env) {
  const req = new Request('https://dawaya.pages.dev/api/ai/generate', {
    method: 'POST',
    headers: { Origin: 'https://dawaya.pages.dev', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const resp = await onRequestPost({ request: req, env });
  const text = await resp.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  return { status: resp.status, body: parsed, cacheHeader: resp.headers.get('X-Answer-Cache') };
}

const both = { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY };
const geminiOnly = { GEMINI_API_KEY: GEMINI_KEY };
const groqOnly = { GROQ_API_KEY: GROQ_KEY };
const general = { prompt: GENERAL_PROMPT, questionKey: 'إيه الفرق بين الباراسيتامول والإيبوبروفين؟', contextFree: true };

function countCalls(fragment) {
  return calls.filter((c) => c.url.includes(fragment)).length;
}

const results = [];

if (scenario === 'gemini-only') {
  const r = await ask(general, geminiOnly);
  assert.equal(r.body.text, 'GEMINI_ANSWER');
  assert.equal(r.body.model, 'gemini-2.5-flash');
  assert.equal(countCalls('api.groq.com'), 0);
  results.push(['gemini answers alone', r.body.model]);
}

if (scenario === 'both-general') {
  const r = await ask(general, both);
  assert.equal(r.body.text, 'GROQ_ANSWER');
  assert.equal(r.body.model, 'openai/gpt-oss-120b');
  assert.equal(countCalls('generativelanguage'), 0, 'gemini must not be touched when groq answers');
  assert.equal(countCalls('/chat/completions'), 1);
  results.push(['groq first, one model call', r.body.model]);
}

if (scenario === 'groq-429') {
  const r = await ask(general, both);
  assert.equal(r.body.text, 'GEMINI_ANSWER');
  assert.equal(countCalls('/chat/completions'), 1);
  assert.equal(countCalls('generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'), 1);
  results.push(['groq 429 falls over to gemini in the same request', r.body.model]);
}

if (scenario === 'groq-429-twice') {
  const first = await ask(general, both);
  assert.equal(first.body.text, 'GEMINI_ANSWER');
  const groqBefore = countCalls('/chat/completions');
  calls.length = 0;
  const second = await ask({ ...general, questionKey: 'سؤال تاني خالص عن الصداع' }, both);
  assert.equal(second.body.text, 'GEMINI_ANSWER');
  assert.equal(countCalls('/chat/completions'), 0, 'a parked provider must not be retried on the next question');
  results.push(['cooldown keeps the failing provider out of the next question', `groq calls before=${groqBefore} after=0`]);
}

if (scenario === 'groq-bad-key') {
  const r = await ask(general, both);
  assert.equal(r.body.text, 'GEMINI_ANSWER');
  calls.length = 0;
  const second = await ask({ ...general, questionKey: 'سؤال تالت عن فيتامين د' }, both);
  assert.equal(second.body.text, 'GEMINI_ANSWER');
  assert.equal(countCalls('/chat/completions'), 0);
  results.push(['a rejected key is parked for 30 minutes', second.body.model]);
}

if (scenario === 'personal') {
  const r = await ask({ prompt: PATIENT_PROMPT, questionKey: 'إيه أحسن مسكن ليا؟', contextFree: false }, both);
  assert.equal(r.body.text, 'GEMINI_ANSWER');
  assert.equal(countCalls('api.groq.com'), 0, 'patient data must never reach the free pool');
  const sent = calls.find((c) => c.url.includes('generateContent'));
  assert.ok(!sent.body.includes('أحمد محمد علي'), 'the patient name must be redacted before it leaves');
  assert.ok(sent.body.includes('[REDACTED_PATIENT_NAME]'));
  results.push(['patient file goes to gemini only, name redacted', 'groq calls=0']);
}

if (scenario === 'image') {
  const r = await ask(
    { prompt: PATIENT_PROMPT, inlineImageBase64: 'AAAA', mimeType: 'image/jpeg', contextFree: false },
    both
  );
  assert.equal(r.body.text, 'GEMINI_ANSWER');
  assert.equal(countCalls('api.groq.com'), 0);
  results.push(['prescription image never leaves for a free provider', 'groq calls=0']);
}

if (scenario === 'image-groq-only') {
  const r = await ask({ prompt: PATIENT_PROMPT, inlineImageBase64: 'AAAA', mimeType: 'image/jpeg' }, groqOnly);
  assert.equal(r.status, 502);
  assert.equal(calls.length, 0, 'with only a free provider configured an image must not be sent anywhere');
  results.push(['no trusted provider means the image is not sent at all', r.body.detail]);
}

if (scenario === 'groq-low-quota') {
  const r = await ask(general, both);
  assert.equal(r.body.text, 'GROQ_ANSWER');
  calls.length = 0;
  const second = await ask({ ...general, questionKey: 'سؤال رابع عن الحديد' }, both);
  assert.equal(second.body.text, 'GEMINI_ANSWER', 'a nearly exhausted provider goes behind a fresh one');
  results.push(['near-empty daily quota demotes the provider', second.body.model]);
}

if (scenario === 'all-fail') {
  const r = await ask(general, both);
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'UPSTREAM_AI_ERROR');
  assert.equal(countCalls('generativelanguage'), 2, 'one models list + one generate attempt');
  assert.equal(countCalls('/chat/completions'), 1);
  results.push(['two providers down: 2 upstream attempts, clean 502', r.body.detail.slice(0, 40)]);
}

if (scenario === 'cache') {
  const first = await ask(general, geminiOnly);
  assert.equal(first.body.text, 'GEMINI_ANSWER');
  assert.equal(first.cacheHeader, 'miss');
  const before = countCalls('generateContent');
  const second = await ask(general, geminiOnly);
  assert.equal(second.body.cached, true);
  assert.equal(second.cacheHeader, 'hit');
  assert.equal(countCalls('generateContent'), before, 'a repeated question must not cost another model call');
  results.push(['answer cache still works', 'second answer served from cache']);
}

if (scenario === 'audio') {
  const r = await ask({ prompt: GENERAL_PROMPT, inlineAudioBase64: 'AAAA', audioMimeType: 'audio/webm', contextFree: true }, both);
  assert.equal(r.body.text, 'GROQ_ANSWER');
  assert.equal(r.body.transcript, 'إيه الفرق بين الباراسيتامول والإيبوبروفين');
  assert.equal(countCalls('/audio/transcriptions'), 1);
  const chat = calls.find((c) => c.url.includes('/chat/completions'));
  assert.ok(chat.body.includes('whisper') === false);
  assert.ok(chat.body.includes('[كلام المستخدم المسجل صوتياً]'));
  results.push(['voice note: whisper then chat, transcript returned', r.body.model]);
}

if (scenario === 'audio-personal') {
  const r = await ask({ prompt: PATIENT_PROMPT, inlineAudioBase64: 'AAAA', audioMimeType: 'audio/webm' }, both);
  assert.equal(r.body.text, 'GEMINI_ANSWER');
  assert.equal(countCalls('api.groq.com'), 0, 'a patient voice note stays on the trusted provider');
  results.push(['patient voice note goes to gemini only', 'groq calls=0']);
}

console.log(JSON.stringify({ scenario, ok: true, checks: results }, null, 1));

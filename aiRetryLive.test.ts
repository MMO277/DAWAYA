import assert from 'node:assert/strict';

// A fake network: the status probe says the proxy is configured, the proxy answers according to the
// scenario under test, and nothing else is reachable. Each question is then counted by how many
// times the app actually asks the model.
let generateCalls = 0;
let scenario: 'ok' | 'server_error' | 'rate_limited' | 'empty' = 'ok';
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any) => {
  const url = String((input && input.url) || input);
  if (url.includes('/api/ai/status')) {
    return new Response(JSON.stringify({ configured: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const isModelCall = url.includes('/api/ai/generate') || url.includes('generativelanguage.googleapis.com') || url.includes('api.groq.com');
  if (isModelCall) generateCalls += 1;
  if (url.includes('/api/ai/generate')) {
    if (scenario === 'server_error') return new Response('upstream boom', { status: 500 });
    if (scenario === 'rate_limited') return new Response('{"error":"RATE_LIMIT_EXCEEDED"}', { status: 429 });
    if (scenario === 'empty') {
      return new Response(JSON.stringify({ text: '' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        text: 'الفرق إن الباراسيتامول ألطف على المعدة، والإيبوبروفين أقوى في الالتهاب لكن لازم يتاخد بعد الأكل عشان المعدة.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  return new Response('', { status: 500 });
}) as any;

const { askGemini } = await import('./geminiApi');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function measure(label: string, kind: typeof scenario) {
  await sleep(1700); // the app's own gap between questions
  scenario = kind;
  generateCalls = 0;
  let reply = '';
  try {
    reply = await askGemini('إيه الفرق بين الباراسيتامول والإيبوبروفين؟', [], 'إيه الفرق بين الباراسيتامول والإيبوبروفين؟');
  } catch {
    reply = '';
  }
  console.log(JSON.stringify({ label, modelCalls: generateCalls, gotAnswer: reply.length > 0 }));
  return generateCalls;
}

const ok = await measure('a normal question', 'ok');
const server = await measure('upstream 500', 'server_error');
const limited = await measure('rate limited (429)', 'rate_limited');
const empty = await measure('empty answer from the model', 'empty');

assert.equal(ok, 1, 'a good answer must cost one model call');
assert.equal(limited, 1, 'a rate limit must not be retried');
assert.ok(server >= 1 && server <= 2, 'a server error earns at most one retry');
assert.ok(empty >= 1 && empty <= 2, 'an empty answer earns at most one retry');
for (const n of [ok, server, limited, empty]) assert.ok(n <= 2, 'never more than two model calls per question');

globalThis.fetch = realFetch;
console.log('aiRetryLive: all assertions passed');

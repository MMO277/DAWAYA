import assert from 'node:assert/strict';
import {
  canSpendAiAttempt,
  classifyAiAttempt,
  createAiAttemptBudget,
  isRetryableAiAttempt,
  shouldTryAnotherAiAttempt,
  spendAiAttempt,
  type AiAttemptOutcome,
} from './aiRetry';

// 1. Classification: only failures another model could plausibly fix are retryable.
const table: Array<[number | undefined, boolean, AiAttemptOutcome]> = [
  [500, false, 'server_error'],
  [503, false, 'server_error'],
  [429, false, 'rate_limited'],
  [408, false, 'timeout'],
  [504, false, 'timeout'],
  [400, false, 'bad_request'],
  [403, false, 'bad_request'],
  [200, false, 'empty_answer'],
  [undefined, false, 'network'],
  [200, true, 'timeout'],
  [500, true, 'timeout'],
];
for (const [status, timedOut, expected] of table) {
  assert.equal(classifyAiAttempt(status, timedOut), expected, `status ${status} timedOut ${timedOut}`);
}
assert.equal(isRetryableAiAttempt('server_error'), true);
assert.equal(isRetryableAiAttempt('network'), true);
assert.equal(isRetryableAiAttempt('empty_answer'), true);
assert.equal(isRetryableAiAttempt('timeout'), false);
assert.equal(isRetryableAiAttempt('rate_limited'), false);
assert.equal(isRetryableAiAttempt('bad_request'), false);

// 2. The allowance is spent, never refilled, and never goes negative.
const budget = createAiAttemptBudget();
assert.equal(budget.remaining, 2);
assert.equal(spendAiAttempt(budget), true);
assert.equal(spendAiAttempt(budget), true);
assert.equal(spendAiAttempt(budget), false);
assert.equal(canSpendAiAttempt(budget), false);
assert.equal(shouldTryAnotherAiAttempt(budget, 'server_error'), false);

// 3. What one question costs now, per failure kind, walking the same path the client walks:
//    the model loop, the proxy call, then at most one direct-key attempt.
function modelCallsForFailure(outcome: AiAttemptOutcome): number {
  const b = createAiAttemptBudget();
  let calls = 0;
  for (const _model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
    if (!canSpendAiAttempt(b)) break;
    // proxy attempt
    spendAiAttempt(b);
    calls += 1;
    if (outcome === 'ok') return calls;
    // direct-key fallback, only when the failure is retryable and the allowance is left
    if (!shouldTryAnotherAiAttempt(b, outcome)) break;
    spendAiAttempt(b);
    calls += 1;
  }
  return calls;
}

const costs: Record<string, number> = {
  ok: 1,
  server_error: 2,
  network: 2,
  empty_answer: 2,
  timeout: 1,
  rate_limited: 1,
  bad_request: 1,
};
for (const [outcome, expected] of Object.entries(costs)) {
  assert.equal(modelCallsForFailure(outcome as AiAttemptOutcome), expected, `cost for ${outcome}`);
}

// 4. The old shape, for comparison: two client models, each allowed a proxy attempt plus a
//    direct-key loop over up to six models, retried on every failure.
function oldModelCallsForFailure(): number {
  let calls = 0;
  for (const _clientModel of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
    calls += 1; // proxy attempt
    calls += 6; // direct-key loop, up to six candidate models
  }
  return calls;
}
const oldWorst = oldModelCallsForFailure();
assert.equal(oldWorst, 14);
for (const outcome of Object.keys(costs)) {
  assert.ok(modelCallsForFailure(outcome as AiAttemptOutcome) <= 2, 'never more than two model calls');
  assert.ok(modelCallsForFailure(outcome as AiAttemptOutcome) <= oldWorst);
}

console.log('aiRetry: all assertions passed (worst case per question: 14 model calls before, 2 after)');

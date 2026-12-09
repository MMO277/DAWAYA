/**
 * How many model calls one question is allowed to cost, and which failures deserve another one.
 *
 * The old behaviour retried on every failure: two client models, each of which could fall through a
 * proxy attempt plus a direct-key loop of up to six models. A question that failed on a slow or
 * rate-limited key could therefore cost a dozen model calls before the visitor saw anything.
 *
 * The rules here are deliberately narrow: at most two model attempts per question, and only a server
 * error, a dropped connection or an empty answer earns the second one. A timeout already spent the
 * call, a rate limit will not clear by asking again, and a bad request will fail the same way.
 */
export type AiAttemptOutcome =
  | 'ok'
  | 'timeout'
  | 'rate_limited'
  | 'server_error'
  | 'network'
  | 'empty_answer'
  | 'bad_request';

export interface AiAttemptBudget {
  remaining: number;
}

export const AI_MAX_ATTEMPTS_PER_QUESTION = 2;

export function createAiAttemptBudget(maxAttempts: number = AI_MAX_ATTEMPTS_PER_QUESTION): AiAttemptBudget {
  const safe = Number.isFinite(maxAttempts) ? Math.floor(maxAttempts) : AI_MAX_ATTEMPTS_PER_QUESTION;
  return { remaining: Math.max(1, safe) };
}

export function classifyAiAttempt(status?: number, timedOut = false): AiAttemptOutcome {
  if (timedOut) return 'timeout';
  if (typeof status !== 'number' || status <= 0) return 'network';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  if (status >= 400) return 'bad_request';
  return 'empty_answer';
}

export function isRetryableAiAttempt(outcome: AiAttemptOutcome | null | undefined): boolean {
  return outcome === 'server_error' || outcome === 'network' || outcome === 'empty_answer';
}

export function canSpendAiAttempt(budget: AiAttemptBudget): boolean {
  return Boolean(budget) && budget.remaining > 0;
}

export function spendAiAttempt(budget: AiAttemptBudget): boolean {
  if (!canSpendAiAttempt(budget)) return false;
  budget.remaining -= 1;
  return true;
}

export function shouldTryAnotherAiAttempt(
  budget: AiAttemptBudget,
  outcome: AiAttemptOutcome | null | undefined
): boolean {
  return canSpendAiAttempt(budget) && isRetryableAiAttempt(outcome);
}

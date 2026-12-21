import { useEffect, useState } from 'react';
import {
  evaluateMedicationSafety,
  evaluateMedicationSafetyAsync,
  SafetyAssessmentResult,
  SafetyEngineInput,
} from './medicationSafetyEngine';

/**
 * Safety assessment that starts from the synchronous result (unloaded
 * interaction-rule shards read as unverified/incomplete, never safe) and
 * re-renders with the complete result once the candidate rule shards for
 * these medications have downloaded.
 */
export function useMedicationSafetyAssessment(
  input: SafetyEngineInput,
  deps: unknown[]
): SafetyAssessmentResult {
  const [result, setResult] = useState<SafetyAssessmentResult>(() =>
    evaluateMedicationSafety(input)
  );
  useEffect(() => {
    let alive = true;
    setResult(evaluateMedicationSafety(input));
    void evaluateMedicationSafetyAsync(input)
      .then((complete) => {
        if (alive) setResult(complete);
      })
      .catch(() => {
        /* keep the incomplete-safe synchronous result */
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return result;
}

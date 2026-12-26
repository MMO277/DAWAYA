import { configured } from './firebase';
import { postPublicWrite } from './publicWriteClient';

const SESSION_KEY = 'amr_anonymous_learning_session_id';
// Pair secrets live in memory only, never in web storage.
const pairSecrets = new Map<string, string>();

export function getOrCreateSessionId(): string {
  let sid = sessionStorage.getItem(SESSION_KEY);
  if (!sid) {
    sid = 's_'+ Math.random().toString(36).substring(2, 11) + '_'+ Date.now().toString(36);
    sessionStorage.setItem(SESSION_KEY, sid);
  }
  return sid;
}

export function markTopicStartedLocally(topicId: string): boolean {
  const key = `amr_started_${topicId}`;
  if (sessionStorage.getItem(key)) {
    return false;
  }
  sessionStorage.setItem(key, '1');
  return true;
}

export function markTopicCompletedLocally(topicId: string): boolean {
  const key = `amr_completed_${topicId}`;
  if (sessionStorage.getItem(key)) {
    return false;
  }
  sessionStorage.setItem(key, '1');
  return true;
}

export interface PairedAssessmentRecord {
  pairId?: string;
  topicId: string;
  createdMs: number;
  completedMs?: number;
  preScore: number;
  preTotal: number;
  postScore?: number;
  postTotal?: number;
  scoreDelta?: number;
  improved?: boolean;
  status: 'started'| 'completed'| 'abandoned';
}

export async function recordPreAssessment(
  topicId: string,
  preScore: number,
  preTotal: number
): Promise<string | null> {
  if (!configured) return null;
  try {
    // Per-pair secret: the post-assessment update must present it, so
    // nobody can falsify another learner's pair by guessing its id.
    const pairSecret = Array.from(crypto.getRandomValues(new Uint8Array(24)))
      .map((b) => b.toString(16).padStart(2, '0')).join('');
    // Server endpoint only (rate-limited); direct anonymous creates
    // are denied in firestore.rules. 429/failure keeps the existing
    // safe-offline behaviour: no pair is recorded, learning continues.
    const result = await postPublicWrite({
      kind: 'assessment-start', topicId, preScore, preTotal, pairSecret,
    });
    if (!result.ok || !result.id) return null;
    sessionStorage.setItem(`amr_pair_doc_${topicId}`, result.id);
    pairSecrets.set(topicId, pairSecret);
    return result.id;
  } catch (err) {
    console.warn('Learning analytics write skipped (safe offline mode):', err);
    return null;
  }
}

export async function recordPostAssessment(
  topicId: string,
  postScore: number,
  postTotal: number,
  preScore: number
): Promise<boolean> {
  if (!configured) return false;
  const docId = sessionStorage.getItem(`amr_pair_doc_${topicId}`);
  if (!docId) return false;

  void preScore; // server recomputes delta/improved from the stored pair
  try {
    const result = await postPublicWrite({
      kind: 'assessment-complete',
      id: docId,
      pairSecret: pairSecrets.get(topicId) || '',
      postScore,
      postTotal,
    });
    return result.ok;
  } catch (err) {
    console.warn('Learning analytics update skipped:', err);
    return false;
  }
}

export async function logLearningEvent(
  eventType: 'lesson_start'| 'lesson_complete'| 'quiz_start'| 'quiz_complete',
  topicId: string
) {
  if (!configured) return;
  try {
    await postPublicWrite({ kind: 'analytics', eventType, topicId });
  } catch (e) {
    console.warn('Analytics event skipped:', e);
  }
}

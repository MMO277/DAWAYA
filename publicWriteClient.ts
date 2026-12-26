/**
 * Client for POST /api/public-write — the rate-limited server path for
 * survey responses, assessment pairs and learning analytics. Direct
 * anonymous Firestore creates for those collections are denied in
 * firestore.rules; there is deliberately no fallback to them.
 */
import { trustedAcceptBaseUrl } from './trustedOrderAcceptClient';

export interface PublicWriteResult {
  ok: boolean;
  id?: string;
  status: number;
  error?: string;
}

function publicWriteUrl(): string {
  const base = trustedAcceptBaseUrl();
  if (base) return `${base}/api/public-write`;
  // Native shell (capacitor://localhost) has no same-origin API.
  if (typeof window !== 'undefined'
      && !/^https?:$/.test(window.location.protocol)) {
    return 'https://dawaya.online/api/public-write';
  }
  return '/api/public-write';
}

export async function postPublicWrite(
  body: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<PublicWriteResult> {
  try {
    const resp = await fetchFn(publicWriteUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => ({} as Record<string, unknown>));
    const ok = resp.ok && (data as { ok?: unknown })?.ok === true;
    return {
      ok,
      status: resp.status,
      id: typeof (data as { id?: unknown })?.id === 'string'
        ? String((data as { id: string }).id) : undefined,
      error: ok ? undefined : String((data as { error?: unknown })?.error || `HTTP_${resp.status}`),
    };
  } catch {
    return { ok: false, status: 0, error: 'NETWORK' };
  }
}

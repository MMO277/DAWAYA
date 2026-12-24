/**
 * Client request coalescing for read-only catalogue / config / pharmacy-list
 * loaders.
 *
 * Several screens (and React StrictMode double effects) can ask for the same
 * list in the same tick. Without this, each caller starts its own Firestore
 * read or GET even though every caller wants the identical result. Here the
 * first caller starts the load and every concurrent caller with the same
 * scope + key shares that one in-flight promise.
 *
 * Deliberately in-flight only: the entry is dropped as soon as the load
 * settles, so this is never a stale-data cache and a failed load can be
 * retried by the next caller. Longer-lived caching stays where it already
 * lives (Service Worker data cache, IndexedDB catalogue snapshot,
 * localStorage config snapshots with their own TTLs).
 *
 * The scope is part of the key on purpose: a public pharmacy list and the
 * admin list (which also reads private records) must never share a promise,
 * and a forced refresh must not join an ordinary cached-config load.
 */

export const DAILY_SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;

const inFlight = new Map<string, Promise<unknown>>();

function coalesceKey(scope: string, key: string): string {
  return `${scope}\n${key}`;
}

/**
 * Normalizes a GET URL for use as a coalescing key: relative and absolute
 * spellings of the same path collapse, and the fragment (never sent to the
 * server) is dropped. The query string is kept verbatim — it can select a
 * different document, so reordering or dropping it would be wrong.
 */
export function coalesceUrlKey(url: string): string {
  try {
    const base =
      typeof window !== 'undefined' ? window.location.href : 'https://dawaya.invalid/';
    const parsed = new URL(url, base);
    const origin = parsed.origin === 'https://dawaya.invalid' ? '' : parsed.origin;
    return `${origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return String(url || '').split('#')[0];
  }
}

/**
 * Runs `loader` once per scope + key while it is in flight; concurrent
 * callers receive the identical promise (same result, same rejection).
 */
export function coalesceRequest<T>(
  scope: string,
  key: string,
  loader: () => Promise<T>,
): Promise<T> {
  const mapKey = coalesceKey(scope, key);
  const existing = inFlight.get(mapKey);
  if (existing) return existing as Promise<T>;

  let resolveLoad!: (value: T) => void;
  let rejectLoad!: (err: unknown) => void;
  const shared = new Promise<T>((resolve, reject) => {
    resolveLoad = resolve;
    rejectLoad = reject;
  });
  // Register before running the loader so a loader that (indirectly) asks
  // for the same scope + key joins this load instead of recursing.
  inFlight.set(mapKey, shared);
  const forget = () => {
    if (inFlight.get(mapKey) === shared) inFlight.delete(mapKey);
  };
  shared.then(forget, forget);

  try {
    loader().then(resolveLoad, rejectLoad);
  } catch (err) {
    rejectLoad(err);
  }
  return shared;
}

/** True while a load for this scope + key is already running. */
export function hasCoalescedRequest(scope: string, key: string): boolean {
  return inFlight.has(coalesceKey(scope, key));
}

/** The in-flight promise for this scope + key, or null if none is running. */
export function coalescedRequestIfInFlight<T>(scope: string, key: string): Promise<T> | null {
  const existing = inFlight.get(coalesceKey(scope, key));
  return existing ? (existing as Promise<T>) : null;
}

/**
 * Coalesced GET-JSON for static catalogue/config files. Resolves to null on
 * a non-OK response or a network failure instead of rejecting, matching the
 * "page still renders without this panel" handling at the call sites.
 * Callers that must distinguish failure keep using fetch directly.
 */
export function coalesceGetJson<T>(scope: string, url: string): Promise<T | null> {
  return coalesceRequest(scope, coalesceUrlKey(url), async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    }
  });
}

/**
 * A stored snapshot is fresh for one day from when it was saved. A missing
 * or unparseable timestamp (snapshots written by older builds) counts as
 * stale, so the next load refreshes it once and stamps it; a timestamp in
 * the future (device clock moved) also counts as stale rather than pinning
 * the snapshot forever.
 */
export function isDailySnapshotFresh(
  savedAt: number | null | undefined,
  now: number = Date.now(),
  ttlMs: number = DAILY_SNAPSHOT_TTL_MS,
): boolean {
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt) || savedAt <= 0) return false;
  const age = now - savedAt;
  return age >= 0 && age < ttlMs;
}

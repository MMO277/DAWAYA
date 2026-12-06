/**
 * Delta sync for the commerce collections.
 *
 * Firestore bills one read per document returned, not per query, so the only way to
 * stop paying for the whole catalogue on every app open is to stop asking for it: each
 * device remembers when it last synced and asks only for documents updated since then.
 * A pull that finds nothing costs zero document reads.
 *
 * This module holds the decision logic on its own so it can be tested without a
 * browser or a database: give it a `fetchSince` and a `store` and it does the rest.
 */

export interface DeltaDoc {
  id: string;
  data: Record<string, unknown>;
}

export interface DeltaDeps {
  /** Documents of that collection updated strictly after `sinceMs`. */
  fetchSince: (collectionName: string, sinceMs: number) => Promise<DeltaDoc[]>;
  /** Merge one collection's changed documents into the app state. */
  apply: (collectionName: string, docs: DeltaDoc[]) => void;
  getLastSync: () => number;
  setLastSync: (atMs: number) => void;
  now: () => number;
  /**
   * Documents written while a pull is in flight would otherwise fall between two
   * windows, so the next window starts a little before the moment we finished.
   */
  overlapMs?: number;
}

export interface DeltaReport {
  firstRun: boolean;
  collections: Array<{ collection: string; documents: number }>;
  documents: number;
}

const DEFAULT_OVERLAP_MS = 60 * 1000;

/**
 * Pulls every collection in `collections` since this device's last sync.
 * A device that has never synced gets everything, which is exactly the old behaviour.
 */
export async function pullCommerceDeltas(
  collections: string[],
  deps: DeltaDeps
): Promise<DeltaReport> {
  const since = Number(deps.getLastSync() || 0);
  const firstRun = since <= 0;
  const startedAt = deps.now();
  const report: DeltaReport = { firstRun, collections: [], documents: 0 };

  for (const name of collections) {
    let docs: DeltaDoc[] = [];
    try {
      docs = await deps.fetchSince(name, since);
    } catch {
      // Offline or refused: keep the cache we already have and try again next pull.
      report.collections.push({ collection: name, documents: 0 });
      continue;
    }
    if (Array.isArray(docs) && docs.length > 0) deps.apply(name, docs);
    const count = Array.isArray(docs) ? docs.length : 0;
    report.documents += count;
    report.collections.push({ collection: name, documents: count });
  }

  const overlap = Math.max(0, deps.overlapMs ?? DEFAULT_OVERLAP_MS);
  deps.setLastSync(Math.max(since, startedAt - overlap));
  return report;
}

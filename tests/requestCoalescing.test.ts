import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_SNAPSHOT_TTL_MS,
  coalesceGetJson,
  coalesceRequest,
  coalesceUrlKey,
  hasCoalescedRequest,
  isDailySnapshotFresh,
} from '../requestCoalescing.ts';

test('concurrent callers with same scope+key share one load', async () => {
  let calls = 0;
  let release!: (v: string[]) => void;
  const loader = () => {
    calls += 1;
    return new Promise<string[]>((resolve) => { release = resolve; });
  };
  const a = coalesceRequest('pharmacy-list', 'public', loader);
  const b = coalesceRequest('pharmacy-list', 'public', loader);
  assert.equal(a, b, 'identical in-flight promise');
  assert.equal(calls, 1, 'loader ran once');
  assert.equal(hasCoalescedRequest('pharmacy-list', 'public'), true);
  release(['ph-1']);
  assert.deepEqual(await a, ['ph-1']);
  assert.deepEqual(await b, ['ph-1']);
  assert.equal(hasCoalescedRequest('pharmacy-list', 'public'), false, 'dropped after settle');
});

test('different scope or key never shares (public vs admin, force vs cached)', async () => {
  let calls = 0;
  const loader = async () => { calls += 1; return calls; };
  const results = await Promise.all([
    coalesceRequest('pharmacy-list', 'public', loader),
    coalesceRequest('pharmacy-list:admin', 'public', loader),
    coalesceRequest('pharmacy-list', 'admin', loader),
  ]);
  assert.equal(calls, 3);
  assert.deepEqual([...results].sort(), [1, 2, 3]);
});

test('a settled load is not cached: the next caller loads again', async () => {
  let calls = 0;
  const loader = async () => { calls += 1; return calls; };
  assert.equal(await coalesceRequest('catalogue', 'approved', loader), 1);
  assert.equal(await coalesceRequest('catalogue', 'approved', loader), 2);
});

test('rejection is shared in flight, then the next caller can retry', async () => {
  let calls = 0;
  const failing = async (): Promise<string> => { calls += 1; throw new Error('offline'); };
  const a = coalesceRequest('config', 'subscription', failing);
  const b = coalesceRequest('config', 'subscription', failing);
  await assert.rejects(a, /offline/);
  await assert.rejects(b, /offline/);
  assert.equal(calls, 1);
  assert.equal(await coalesceRequest('config', 'subscription', async () => 'ok'), 'ok');
});

test('a synchronously throwing loader rejects instead of throwing to caller', async () => {
  await assert.rejects(
    coalesceRequest('config', 'sync-throw', () => { throw new Error('boom'); }),
    /boom/,
  );
  assert.equal(hasCoalescedRequest('config', 'sync-throw'), false);
});

test('url key collapses relative/absolute spellings and drops the fragment', () => {
  assert.equal(coalesceUrlKey('./data/chunks/meds_chunk_1.json'), '/data/chunks/meds_chunk_1.json');
  assert.equal(coalesceUrlKey('/data/chunks/meds_chunk_1.json#top'), '/data/chunks/meds_chunk_1.json');
  assert.equal(
    coalesceUrlKey('https://dawaya.online/app-version.json'),
    'https://dawaya.online/app-version.json',
  );
  assert.notEqual(
    coalesceUrlKey('/data/dawaya_drug_images.json?v=1'),
    coalesceUrlKey('/data/dawaya_drug_images.json?v=2'),
    'query string selects the document and stays in the key',
  );
});

test('coalesceGetJson dedupes concurrent GETs and resolves null on failure', async () => {
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  try {
    globalThis.fetch = (async () => {
      fetches += 1;
      return { ok: true, json: async () => ({ marker: 'x' }) };
    }) as typeof fetch;
    const [a, b] = await Promise.all([
      coalesceGetJson('config:app-version', './app-version.json'),
      coalesceGetJson('config:app-version', '/app-version.json'),
    ]);
    assert.deepEqual(a, { marker: 'x' });
    assert.deepEqual(b, { marker: 'x' });
    assert.equal(fetches, 1);

    globalThis.fetch = (async () => ({ ok: false, json: async () => ({}) })) as typeof fetch;
    assert.equal(await coalesceGetJson('catalogue-json', '/data/missing.json'), null);

    globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    assert.equal(await coalesceGetJson('catalogue-json', '/data/offline.json'), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('daily snapshot freshness: fresh within a day, stale after, unknown is stale', () => {
  const now = 1_800_000_000_000;
  assert.equal(isDailySnapshotFresh(now, now), true);
  assert.equal(isDailySnapshotFresh(now - DAILY_SNAPSHOT_TTL_MS + 1, now), true);
  assert.equal(isDailySnapshotFresh(now - DAILY_SNAPSHOT_TTL_MS, now), false, 'exactly a day old refreshes');
  assert.equal(isDailySnapshotFresh(now - 7 * DAILY_SNAPSHOT_TTL_MS, now), false);
  assert.equal(isDailySnapshotFresh(null, now), false, 'legacy unstamped snapshot refreshes once');
  assert.equal(isDailySnapshotFresh(undefined, now), false);
  assert.equal(isDailySnapshotFresh(0, now), false);
  assert.equal(isDailySnapshotFresh(now + 60_000, now), false, 'future stamp does not pin the snapshot');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Loads public/sw.js with mocked SW globals and drives its fetch handler,
// so the /data/*.json daily-snapshot + coalescing behaviour is tested as
// behaviour, not as source text.
function loadServiceWorker(fetchImpl) {
  const handlers = {};
  const stores = new Map();

  const cacheFor = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    const keyOf = (req, ignoreSearch) => {
      const url = new URL(typeof req === 'string' ? req : req.url, 'https://dawaya.online/');
      return ignoreSearch ? url.origin + url.pathname : url.href;
    };
    return {
      async match(req, opts = {}) {
        const hit = store.get(keyOf(req, opts.ignoreSearch));
        return hit ? hit.clone() : undefined;
      },
      async put(req, res) {
        store.set(keyOf(req, false), res.clone ? res.clone() : res);
      },
      async keys() {
        return [...store.keys()].map((url) => ({ url }));
      },
      async delete(req) {
        return store.delete(keyOf(req, false));
      },
      _store: store,
    };
  };

  const sandbox = {
    console,
    URL,
    Headers,
    Response,
    Request,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    caches: {
      open: async (name) => cacheFor(name),
      match: async (req, opts = {}) => {
        for (const name of stores.keys()) {
          const hit = await cacheFor(name).match(req, opts);
          if (hit) return hit;
        }
        return undefined;
      },
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
    },
  };
  sandbox.self = {
    location: { origin: 'https://dawaya.online' },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), sandbox);

  const dataCache = () => cacheFor('dawaya-speed-cache-data-v71');

  async function fetchData(path) {
    const waits = [];
    let responded;
    handlers.fetch({
      request: {
        method: 'GET',
        url: `https://dawaya.online${path}`,
        mode: 'cors',
        cache: 'default',
      },
      respondWith: (p) => { responded = Promise.resolve(p); },
      waitUntil: (p) => { waits.push(Promise.resolve(p)); },
    });
    const res = await responded;
    await Promise.all(waits);
    return res;
  }

  return { fetchData, dataCache };
}

function jsonResponse(body, headers = {}) {
  const res = new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
  // A same-origin browser response (and its clones) has type 'basic';
  // Node's Response defaults to 'default' and clone() drops the override,
  // so re-apply it on every clone.
  const markBasic = (r) => {
    Object.defineProperty(r, 'type', { value: 'basic' });
    const clone = r.clone.bind(r);
    r.clone = () => markBasic(clone());
    return r;
  };
  return markBasic(res);
}

test('SW data: concurrent cache-miss GETs for one dataset share one fetch', async () => {
  let fetches = 0;
  const { fetchData } = loadServiceWorker(async () => {
    fetches += 1;
    await new Promise((r) => setTimeout(r, 10));
    return jsonResponse({ n: fetches });
  });

  const [a, b] = await Promise.all([
    fetchData('/data/search-shards/index-0.json'),
    fetchData('/data/search-shards/index-0.json'),
  ]);
  assert.equal(fetches, 1, 'one network fetch for both callers');
  assert.deepEqual(await a.json(), { n: 1 });
  assert.deepEqual(await b.json(), { n: 1 });
});

test('SW data: fresh daily snapshot serves with no network', async () => {
  let fetches = 0;
  const { fetchData, dataCache } = loadServiceWorker(async () => {
    fetches += 1;
    return jsonResponse({ n: fetches });
  });

  const first = await fetchData('/data/dawaya_import_report.json');
  assert.deepEqual(await first.json(), { n: 1 });
  assert.equal(fetches, 1);

  // The stored entry is stamped, so the next visit is cache-only.
  const stored = [...dataCache()._store.values()][0];
  assert.ok(Number(stored.headers.get('x-dawaya-cached-at')) > 0, 'entry stamped on store');

  const second = await fetchData('/data/dawaya_import_report.json');
  assert.deepEqual(await second.json(), { n: 1 });
  assert.equal(fetches, 1, 'no refetch within the day');
});

test('SW data: stale snapshot serves immediately, refreshes once in background', async () => {
  let fetches = 0;
  const { fetchData, dataCache } = loadServiceWorker(async () => {
    fetches += 1;
    await new Promise((r) => setTimeout(r, 10));
    return jsonResponse({ n: 'fresh' });
  });

  const dayAgo = Date.now() - 25 * 60 * 60 * 1000;
  await dataCache().put(
    { url: 'https://dawaya.online/data/chunks/meds_chunk_1.json' },
    jsonResponse({ n: 'stale' }, { 'x-dawaya-cached-at': String(dayAgo) }),
  );

  const [a, b] = await Promise.all([
    fetchData('/data/chunks/meds_chunk_1.json'),
    fetchData('/data/chunks/meds_chunk_1.json'),
  ]);
  assert.deepEqual(await a.json(), { n: 'stale' }, 'stale snapshot paints first');
  assert.deepEqual(await b.json(), { n: 'stale' });
  assert.equal(fetches, 1, 'concurrent stale hits share one background refresh');

  const after = await fetchData('/data/chunks/meds_chunk_1.json');
  assert.deepEqual(await after.json(), { n: 'fresh' }, 'refreshed snapshot now serves');
  assert.equal(fetches, 1, 'and is fresh for the rest of the day');
});

test('SW data: legacy unstamped entry refreshes once and gets stamped', async () => {
  let fetches = 0;
  const { fetchData, dataCache } = loadServiceWorker(async () => {
    fetches += 1;
    return jsonResponse({ n: 'fresh' });
  });

  await dataCache().put(
    { url: 'https://dawaya.online/data/dawaya_live_price_deltas.json' },
    jsonResponse({ n: 'legacy' }),
  );

  const res = await fetchData('/data/dawaya_live_price_deltas.json');
  assert.deepEqual(await res.json(), { n: 'legacy' });
  assert.equal(fetches, 1, 'unstamped entry is treated as stale');

  const after = await fetchData('/data/dawaya_live_price_deltas.json');
  assert.deepEqual(await after.json(), { n: 'fresh' });
  assert.equal(fetches, 1);
});

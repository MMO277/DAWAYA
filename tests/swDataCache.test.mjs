import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Loads public/sw.js with mocked SW globals and drives its handlers, so
// the v76 behaviour is tested as behaviour, not as source text:
// - /data/*.json is coalesced but never persisted (single compressed
//   IndexedDB copy; the old ~100MB data cache is deleted on activate),
// - offline navigation serves the last-opened shell from ANY cache,
// - an asset 404 never deletes the shell,
// - medicine images are fetched no-store (online-only).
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
    AbortController,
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

  async function dispatchFetch(request) {
    const waits = [];
    let responded;
    handlers.fetch({
      request,
      respondWith: (p) => { responded = Promise.resolve(p); },
      waitUntil: (p) => { waits.push(Promise.resolve(p)); },
    });
    const res = responded ? await responded : undefined;
    await Promise.allSettled(waits);
    return res;
  }

  const fetchData = (path) => dispatchFetch({
    method: 'GET',
    url: `https://dawaya.online${path}`,
    mode: 'cors',
    cache: 'default',
  });

  async function dispatchLifecycle(type) {
    const waits = [];
    handlers[type]({ waitUntil: (p) => { waits.push(Promise.resolve(p)); } });
    await Promise.all(waits);
  }

  return { fetchData, dispatchFetch, dispatchLifecycle, cacheFor, stores };
}

function basicResponse(body, headers = {}) {
  const res = new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
  const markBasic = (r) => {
    Object.defineProperty(r, 'type', { value: 'basic' });
    const clone = r.clone.bind(r);
    r.clone = () => markBasic(clone());
    return r;
  };
  return markBasic(res);
}

test('SW data: concurrent GETs for one dataset share one fetch', async () => {
  let fetches = 0;
  const { fetchData } = loadServiceWorker(async () => {
    fetches += 1;
    await new Promise((r) => setTimeout(r, 10));
    return basicResponse({ n: fetches });
  });

  const [a, b] = await Promise.all([
    fetchData('/data/search-shards/index-0.json'),
    fetchData('/data/search-shards/index-0.json'),
  ]);
  assert.equal(fetches, 1, 'one network fetch for both callers');
  assert.deepEqual(await a.json(), { n: 1 });
  assert.deepEqual(await b.json(), { n: 1 });
});

test('SW data: datasets are never persisted by the worker', async () => {
  let fetches = 0;
  const { fetchData, stores } = loadServiceWorker(async () => {
    fetches += 1;
    return basicResponse({ n: fetches });
  });

  await fetchData('/data/chunks/meds_chunk_1.json');
  const second = await fetchData('/data/chunks/meds_chunk_1.json');
  assert.equal(fetches, 2, 'no SW snapshot: online data refetches (edge/revalidate)');
  assert.deepEqual(await second.json(), { n: 2 });
  for (const [name, store] of stores) {
    assert.equal(store.size, 0, `nothing stored in ${name}`);
  }
});

test('SW data: legacy cached entry still answers offline until activate', async () => {
  const { fetchData, cacheFor } = loadServiceWorker(async () => {
    throw new Error('offline');
  });
  await cacheFor('dawaya-speed-cache-data-v71').put(
    { url: 'https://dawaya.online/data/chunks/meds_chunk_1.json' },
    basicResponse({ n: 'legacy' }),
  );
  const res = await fetchData('/data/chunks/meds_chunk_1.json');
  assert.deepEqual(await res.json(), { n: 'legacy' });
});

test('SW activate: old data cache deleted, old shell kept until new verified', async () => {
  const { dispatchLifecycle, cacheFor, stores } = loadServiceWorker(async () => {
    throw new Error('offline');
  });
  await cacheFor('dawaya-speed-cache-data-v71').put(
    { url: 'https://dawaya.online/data/chunks/meds_chunk_1.json' },
    basicResponse({ n: 1 }),
  );
  await cacheFor('dawaya-speed-cache-shell-v75').put(
    { url: 'https://dawaya.online/' },
    basicResponse('<html>shell</html>'),
  );
  // New shell cache exists but unverified (no './' + offline yet).
  await cacheFor('dawaya-speed-cache-shell-v76').put(
    { url: 'https://dawaya.online/manifest.webmanifest' },
    basicResponse({}),
  );
  await dispatchLifecycle('activate');
  assert.ok(!stores.has('dawaya-speed-cache-data-v71'), '~100MB data cache freed');
  assert.ok(stores.has('dawaya-speed-cache-shell-v75'), 'old shell kept as fallback');
});

test('SW navigation offline: shell from a previous cache version serves', async () => {
  const { dispatchFetch, cacheFor } = loadServiceWorker(async () => {
    throw new Error('offline');
  });
  await cacheFor('dawaya-speed-cache-shell-v75').put(
    { url: 'https://dawaya.online/' },
    basicResponse('<html>last-opened shell</html>', { 'content-type': 'text/html' }),
  );
  const res = await dispatchFetch({
    method: 'GET',
    url: 'https://dawaya.online/',
    mode: 'navigate',
    cache: 'default',
  });
  assert.equal(await res.text(), '<html>last-opened shell</html>');
});

test('SW asset 404: SSR entries dropped, shell kept', async () => {
  const { dispatchFetch, cacheFor } = loadServiceWorker(async () => {
    const res = new Response('not found', { status: 404 });
    Object.defineProperty(res, 'type', { value: 'basic' });
    return res;
  });
  const shell = cacheFor('dawaya-speed-cache-shell-v76');
  await shell.put({ url: 'https://dawaya.online/' }, basicResponse('<html>shell</html>'));
  await shell.put({ url: 'https://dawaya.online/offline' }, basicResponse('<html>offline</html>'));
  await shell.put({ url: 'https://dawaya.online/medicine/eg-1' }, basicResponse('<html>ssr</html>'));
  await dispatchFetch({
    method: 'GET',
    url: 'https://dawaya.online/assets/dead-chunk.js',
    mode: 'cors',
    cache: 'default',
  });
  const keys = [...shell._store.keys()];
  assert.ok(keys.includes('https://dawaya.online/'), 'shell survives asset 404');
  assert.ok(keys.includes('https://dawaya.online/offline'), 'offline page survives');
  assert.ok(!keys.includes('https://dawaya.online/medicine/eg-1'), 'stale SSR dropped');
});

test('SW medicine images: fetched no-store, never persisted', async () => {
  const seen = [];
  const { dispatchFetch, stores } = loadServiceWorker(async (req) => {
    seen.push(req.cache);
    return basicResponse('img', { 'content-type': 'image/png' });
  });
  const res = await dispatchFetch(new Request('https://dawaya.online/medicines/eg-1.png'));
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ['no-store']);
  for (const store of stores.values()) assert.equal(store.size, 0);
});

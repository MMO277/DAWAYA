#!/usr/bin/env node
/**
 * Generates the perf shards the client loads instead of two monoliths:
 *
 * 1) Image map (public/data/dawaya_drug_images.json, ~3.1MB):
 *    - data/image-shards/id-<bucket>.json   bucket = floor((egNum-1)/100)
 *      (~6-10KB each: one medicine page/list row pays for ~100 ids, not 22,523)
 *    - data/image-shards/kw-<0..127>.json   keyword fallback, sharded by
 *      FNV-1a(first token) % 128 (~8-13KB each, fetched only on an id miss)
 *
 * 2) Search index (public/data/dawaya_medicines_search_index.json, ~8.5MB):
 *    - data/search-shards/index-<0..7>.json in verified-first order, so
 *      shard 0 renders the medicines list / first suggestions while the
 *      remaining shards stream in and merge.
 *    - data/search-keys/ keyed shards (see below), so a query downloads
 *      only the posting buckets and item shards that can match it instead
 *      of all 8 list shards (~1.69MB gzip).
 *
 * Generated output is gitignored and rebuilt by `prebuild` (seo:refresh).
 * The client falls back to the monolith files if a shard is missing, so a
 * build that skips prebuild still works, just slower.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'public/data');

export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
  return fs.statSync(file).size;
}

// ---- image shards -------------------------------------------------------
const imageMap = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'dawaya_drug_images.json'), 'utf8'),
);
const imageDir = path.join(dataDir, 'image-shards');
fs.rmSync(imageDir, { recursive: true, force: true });

const idBuckets = new Map();
for (const [id, url] of Object.entries(imageMap.byId || {})) {
  const match = /^eg-(\d+)$/.exec(id);
  const bucket = match ? Math.floor((Number(match[1]) - 1) / 100) : 'other';
  if (!idBuckets.has(bucket)) idBuckets.set(bucket, {});
  idBuckets.get(bucket)[id] = url;
}
let maxIdShard = 0;
for (const [bucket, byId] of idBuckets) {
  const size = writeJson(path.join(imageDir, `id-${bucket}.json`), { byId });
  maxIdShard = Math.max(maxIdShard, size);
}

const KW_SHARDS = 128;
const kwBuckets = Array.from({ length: KW_SHARDS }, () => ({}));
for (const [keyword, url] of Object.entries(imageMap.byKeyword || {})) {
  const firstToken = keyword.trim().toLowerCase().split(/\s+/)[0] || '';
  kwBuckets[fnv1a(firstToken) % KW_SHARDS][keyword] = url;
}
let maxKwShard = 0;
kwBuckets.forEach((byKeyword, i) => {
  const size = writeJson(path.join(imageDir, `kw-${i}.json`), { byKeyword });
  maxKwShard = Math.max(maxKwShard, size);
});

// ---- search shards ------------------------------------------------------
const index = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'dawaya_medicines_search_index.json'), 'utf8'),
);
// Same order the client pre-sorts to (verified, barcode, name), so shard 0
// is exactly the head of the medicines list.
const sorted = [...index].sort((a, b) => {
  if (a.v !== b.v) return b.v - a.v;
  const aHasB = Boolean(a.b);
  const bHasB = Boolean(b.b);
  if (aHasB !== bHasB) return aHasB ? -1 : 1;
  return a.n < b.n ? -1 : a.n > b.n ? 1 : 0;
});
const SEARCH_SHARDS = 8;
const searchDir = path.join(dataDir, 'search-shards');
fs.rmSync(searchDir, { recursive: true, force: true });
const perShard = Math.ceil(sorted.length / SEARCH_SHARDS);
const shardSizes = [];
for (let i = 0; i < SEARCH_SHARDS; i++) {
  shardSizes.push(
    writeJson(
      path.join(searchDir, `index-${i}.json`),
      sorted.slice(i * perShard, (i + 1) * perShard),
    ),
  );
}

// ---- keyed search shards --------------------------------------------------
// The 8 shards above are slices of the verified-first list: fine for
// browsing, but any query had to download all of them (~1.69MB gzip)
// because a match can sit in any slice. These keyed shards let a query
// download only what can match it:
//
//   data/search-keys/post-<0..8191>.json  gram -> positions of items whose
//     search haystack contains that bigram/trigram (bucket = fnv1a(gram))
//   data/search-keys/items-<0..255>.json  the index items themselves,
//     sorted by active ingredient so same-ingredient matches (the common
//     search) cluster into one or two files
//   data/search-keys/meta.json            catalogue counts for the UI
//
// A query token matches an item only if the haystack contains the token
// (or an alias/skeleton variant), which implies it contains every trigram
// of that token — so intersecting the trigram posting lists gives an exact
// superset of the matches, and the client then runs the unchanged search
// logic over just those candidate items. The haystack fields and the
// normalisation below must stay identical to getFastItemHaystack() in
// dawayaDrugDatabaseService.ts and norm() in search.ts.
const norm = (s) =>
  (s || '')
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
const arabicConsonantSkeleton = (s) => s.replace(/([ء-ي])([اوي]+)/g, '$1');

const KEY_ITEM_SHARDS = 256;
const KEY_POST_BUCKETS = 8192;
const keyDir = path.join(dataDir, 'search-keys');
fs.rmSync(keyDir, { recursive: true, force: true });

const byIngredient = [...index].sort((a, b) => {
  const ga = norm(a.g || '');
  const gb = norm(b.g || '');
  if (ga !== gb) return ga < gb ? -1 : 1;
  if (a.n !== b.n) return a.n < b.n ? -1 : 1;
  return a.i < b.i ? -1 : a.i > b.i ? 1 : 0;
});
const keyPerShard = Math.ceil(byIngredient.length / KEY_ITEM_SHARDS);
let maxKeyItemShard = 0;
for (let i = 0; i < KEY_ITEM_SHARDS; i++) {
  const size = writeJson(
    path.join(keyDir, `items-${i}.json`),
    byIngredient.slice(i * keyPerShard, (i + 1) * keyPerShard),
  );
  maxKeyItemShard = Math.max(maxKeyItemShard, size);
}

const postings = new Map();
byIngredient.forEach((item, position) => {
  const hay = norm(`${item.n} ${item.a} ${item.g} ${item.c} ${item.s} ${item.d} ${item.b} ${item.i}`);
  const text = `${hay} ${arabicConsonantSkeleton(hay)}`;
  const seen = new Set();
  for (const gramSize of [2, 3]) {
    for (let j = 0; j + gramSize <= text.length; j++) {
      const gram = text.slice(j, j + gramSize);
      if (seen.has(gram)) continue;
      seen.add(gram);
      if (!postings.has(gram)) postings.set(gram, []);
      postings.get(gram).push(position);
    }
  }
});
// Positions are delta-encoded base36 strings ("1a,3,2f,..."): a common
// gram's posting list shrinks ~5x versus a JSON number array, which is
// what keeps a bucket download in single-digit KB.
const encodePositions = (positions) => {
  let prev = 0;
  const parts = [];
  for (const position of positions) {
    parts.push((position - prev).toString(36));
    prev = position;
  }
  return parts.join(',');
};
const postBuckets = Array.from({ length: KEY_POST_BUCKETS }, () => ({}));
for (const [gram, positions] of postings) {
  postBuckets[fnv1a(gram) % KEY_POST_BUCKETS][gram] = encodePositions(positions);
}
let maxPostBucket = 0;
postBuckets.forEach((bucket, i) => {
  maxPostBucket = Math.max(maxPostBucket, writeJson(path.join(keyDir, `post-${i}.json`), bucket));
});

// Compact server catalogue shards: trusted order/accept endpoints load
// only the bucket(s) containing the requested medicine ids instead of
// parsing the full 8.5MB search index in every fresh Worker isolate.
const serverDir = path.join(dataDir, 'server-catalogue');
fs.rmSync(serverDir, { recursive: true, force: true });
const serverBuckets = new Map();
for (const item of index) {
  const match = /^eg-(\d+)$/.exec(item.i || '');
  if (!match) continue;
  const bucket = Math.floor((Number(match[1]) - 1) / 100);
  if (!serverBuckets.has(bucket)) serverBuckets.set(bucket, {});
  serverBuckets.get(bucket)[item.i] = [
    item.a || item.n || item.i, item.g || '', Number(item.p) || null,
    item.f || '', item.r || '', item.s || '', item.k || '',
  ];
}
let maxServerShard = 0;
for (const [bucket, entries] of serverBuckets) {
  maxServerShard = Math.max(maxServerShard,
    writeJson(path.join(serverDir, `id-${bucket}.json`), entries));
}

const catalogue = index.filter((item) => /^eg-\d+$/.test(item.i));
writeJson(path.join(keyDir, 'meta.json'), {
  totalRows: index.length,
  catalogueRecords: catalogue.length,
  withBarcode: catalogue.filter((item) => Boolean(item.b)).length,
  withoutBarcode: catalogue.filter((item) => !item.b).length,
  itemShards: KEY_ITEM_SHARDS,
  postBuckets: KEY_POST_BUCKETS,
  perItemShard: keyPerShard,
});

console.log(
  `perf shards: ${idBuckets.size} image id shards (max ${(maxIdShard / 1024).toFixed(1)}KB), ` +
    `${KW_SHARDS} keyword shards (max ${(maxKwShard / 1024).toFixed(1)}KB), ` +
    `${SEARCH_SHARDS} search shards (${shardSizes.map((s) => `${(s / 1024).toFixed(0)}KB`).join('/')}), ` +
    `${KEY_ITEM_SHARDS} keyed item shards (max ${(maxKeyItemShard / 1024).toFixed(1)}KB), ` +
    `${KEY_POST_BUCKETS} keyed posting buckets (max ${(maxPostBucket / 1024).toFixed(1)}KB, ${postings.size} grams)`,
);

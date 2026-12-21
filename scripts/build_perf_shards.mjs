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

console.log(
  `perf shards: ${idBuckets.size} image id shards (max ${(maxIdShard / 1024).toFixed(1)}KB), ` +
    `${KW_SHARDS} keyword shards (max ${(maxKwShard / 1024).toFixed(1)}KB), ` +
    `${SEARCH_SHARDS} search shards (${shardSizes.map((s) => `${(s / 1024).toFixed(0)}KB`).join('/')})`,
);

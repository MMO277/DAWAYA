/**
 * Maintains scripts/content-updated.json: { "<medicine id>": "YYYY-MM-DD" }
 * = the last date that record's CONTENT changed (correction batches), in
 * Africa/Cairo dates. scripts/build_ssr_medicines.mjs folds this into the SSR
 * `upd` field (max of content date and lastPriceUpdate), and
 * scripts/build_sitemaps.mjs turns `upd` into sitemap <lastmod>. Without this,
 * correction batches changed chunk records but never bumped any date, so the
 * sitemap kept advertising 2026-10-14 and Google had no recrawl signal.
 *
 * Modes:
 *   node scripts/bump_content_updated.mjs --from-working-tree [--date YYYY-MM-DD]
 *     Default in `npm run seo:refresh` (prebuild): compares chunk records in
 *     the working tree against HEAD and bumps every changed record id to
 *     today (Africa/Cairo). Run BEFORE committing a correction batch and
 *     commit scripts/content-updated.json + public/data/ssr +
 *     public/sitemap-medicines.xml together with the chunk changes.
 *     A clean tree (CI build after commit) is a no-op.
 *   node scripts/bump_content_updated.mjs --ids eg-1,eg-2 [--date YYYY-MM-DD]
 *   node scripts/bump_content_updated.mjs --from-commits <rev-range>
 *     Backfill: for each commit in the range (oldest first) that touched
 *     chunk files, diff records against the parent and stamp changed ids
 *     with that commit's Africa/Cairo date. Later commits overwrite earlier
 *     ones, so each id ends with its most recent provable change date.
 *     Nothing is stamped without a record-level diff proving the change.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const MANIFEST = path.join(ROOT, 'scripts', 'content-updated.json');
const CHUNK_DIR = 'public/data/chunks';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cairoDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(date);
}

function git(args, maxBuffer = 512 * 1024 * 1024) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer });
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST)) return {};
  const parsed = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  return parsed && typeof parsed === 'object' ? parsed : {};
}

function saveManifest(manifest) {
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
  fs.writeFileSync(MANIFEST, `${JSON.stringify(sorted)}\n`, 'utf8');
}

function recordsById(jsonText) {
  const rows = JSON.parse(jsonText);
  const map = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row && typeof row.id === 'string') map.set(row.id, JSON.stringify(row));
  }
  return map;
}

function changedIds(beforeText, afterText) {
  const before = beforeText ? recordsById(beforeText) : new Map();
  const after = afterText ? recordsById(afterText) : new Map();
  const changed = [];
  for (const [id, json] of after) {
    if (before.get(id) !== json) changed.push(id);
  }
  return changed;
}

function chunkFilesAt(rev) {
  return git(['ls-tree', '-r', '--name-only', rev, '--', CHUNK_DIR])
    .split('\n')
    .filter((f) => f.endsWith('.json'));
}

function showFile(rev, file) {
  try {
    return git(['show', `${rev}:${file}`]);
  } catch {
    return null;
  }
}

function bump(manifest, ids, date) {
  let stamped = 0;
  for (const id of ids) {
    if (!manifest[id] || manifest[id] < date) {
      manifest[id] = date;
      stamped += 1;
    }
  }
  return stamped;
}

function fromWorkingTree(manifest, date) {
  const changedFiles = git(['diff', '--name-only', 'HEAD', '--', CHUNK_DIR])
    .split('\n')
    .filter((f) => f.endsWith('.json'));
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', CHUNK_DIR])
    .split('\n')
    .filter((f) => f.endsWith('.json'));
  let total = 0;
  for (const file of [...new Set([...changedFiles, ...untracked])]) {
    const before = showFile('HEAD', file);
    const afterPath = path.join(ROOT, file);
    const after = fs.existsSync(afterPath) ? fs.readFileSync(afterPath, 'utf8') : null;
    total += bump(manifest, changedIds(before, after), date);
  }
  return total;
}

function fromCommits(manifest, range) {
  const commits = git(['rev-list', '--reverse', range, '--', CHUNK_DIR]).split('\n').filter(Boolean);
  let total = 0;
  for (const commit of commits) {
    const iso = git(['show', '-s', '--format=%cI', commit]).trim();
    const date = cairoDate(new Date(iso));
    const files = git(['diff-tree', '--no-commit-id', '--name-only', '-r', commit, '--', CHUNK_DIR])
      .split('\n')
      .filter((f) => f.endsWith('.json'));
    let stamped = 0;
    for (const file of files) {
      const before = showFile(`${commit}^`, file);
      const after = showFile(commit, file);
      stamped += bump(manifest, changedIds(before, after), date);
    }
    total += stamped;
    console.log(`${commit.slice(0, 7)} ${date} ${files.length} chunk files, ${stamped} records stamped`);
  }
  return total;
}

function main() {
  const args = process.argv.slice(2);
  const dateIdx = args.indexOf('--date');
  const date = dateIdx >= 0 ? args[dateIdx + 1] : cairoDate();
  if (!DATE_RE.test(date || '')) throw new Error(`bad --date: ${date}`);
  const manifest = loadManifest();
  let stamped = 0;

  if (args.includes('--from-working-tree')) {
    stamped = fromWorkingTree(manifest, date);
  } else if (args.includes('--from-commits')) {
    const range = args[args.indexOf('--from-commits') + 1];
    if (!range) throw new Error('--from-commits needs a rev range, e.g. HEAD~200..HEAD');
    stamped = fromCommits(manifest, range);
  } else if (args.includes('--ids')) {
    const ids = (args[args.indexOf('--ids') + 1] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length) throw new Error('--ids needs a comma-separated id list');
    stamped = bump(manifest, ids, date);
  } else {
    throw new Error('usage: --from-working-tree | --from-commits <range> | --ids eg-1,eg-2 [--date YYYY-MM-DD]');
  }

  saveManifest(manifest);
  console.log(`content-updated.json: ${Object.keys(manifest).length} ids, ${stamped} stamped in this run`);
}

main();

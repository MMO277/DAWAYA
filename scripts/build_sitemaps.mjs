/**
 * Rebuilds the medicine sitemap with a real <lastmod> per URL, taken from the
 * `upd` field every record already carries in public/data/ssr/.
 *
 * Why it matters: with 26,572 URLs and no dates, Google has nothing to schedule
 * recrawls against. A lastmod on each URL is the only signal in a sitemap that
 * tells a crawler which of those pages actually changed.
 *
 * The URL set is unchanged: the same records that are in the sitemap today, in
 * the same order, plus a date. Records without a usable `upd` are left out
 * exactly as they are now (the 25 eg-skin-* index-only records), and the script
 * refuses to write if the URL set would drift from what is already committed.
 *
 * Usage: node scripts/build_sitemaps.mjs [--check]
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SSR_DIR = path.join(ROOT, 'public', 'data', 'ssr');
const MEDICINES_SITEMAP = path.join(ROOT, 'public', 'sitemap-medicines.xml');
const STATIC_SITEMAP = path.join(ROOT, 'public', 'sitemap.xml');
const ORIGIN = 'https://dawaya.online';
const INDEX_URL = `${ORIGIN}/medicines-index`;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The one URL this change adds to the static sitemap. */
const INDEX_LAST_MOD = new Date().toISOString().slice(0, 10);

async function loadRecords() {
  const files = (await readdir(SSR_DIR)).filter((f) => /^med-.*\.json$/.test(f));
  const records = [];
  for (const file of files) {
    const entries = JSON.parse(await readFile(path.join(SSR_DIR, file), 'utf8'));
    for (const entry of entries) {
      if (entry && typeof entry.i === 'string') records.push(entry);
    }
  }
  return records;
}

function currentLocSet(xml) {
  return new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
}

function buildMedicineSitemap(preamble, dated) {
  const lines = dated.map(
    ({ id, upd }) => `  <url><loc>${ORIGIN}/medicine/${id}</loc><lastmod>${upd}</lastmod></url>`,
  );
  return `${preamble}\n${lines.join('\n')}\n</urlset>\n`;
}

async function main() {
  const check = process.argv.includes('--check');
  const existing = await readFile(MEDICINES_SITEMAP, 'utf8');
  const headerEnd = existing.indexOf('>', existing.indexOf('<urlset')) + 1;
  const preamble = existing.slice(0, headerEnd);

  const records = await loadRecords();
  const dated = records
    .filter((r) => typeof r.upd === 'string' && DATE_RE.test(r.upd.trim()))
    .map((r) => ({ id: r.i, upd: r.upd.trim() }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const before = currentLocSet(existing);
  const after = new Set(dated.map((r) => `${ORIGIN}/medicine/${r.id}`));
  const missing = [...before].filter((u) => !after.has(u));
  const added = [...after].filter((u) => !before.has(u));

  console.log(`records with a valid upd: ${dated.length}`);
  console.log(`sitemap URLs before: ${before.size}  after: ${after.size}`);
  if (missing.length || added.length) {
    console.error(`URL SET DRIFT - refusing to write. missing: ${missing.length} e.g. ${missing.slice(0, 3)}; added: ${added.length} e.g. ${added.slice(0, 3)}`);
    process.exit(1);
  }

  const next = buildMedicineSitemap(preamble, dated);
  if (check) {
    console.log(next === existing ? 'medicine sitemap already up to date' : 'medicine sitemap WOULD change');
  } else {
    await writeFile(MEDICINES_SITEMAP, next, 'utf8');
    console.log('wrote public/sitemap-medicines.xml');
  }

  // The static sitemap keeps its own hand-kept dates; the only change here is
  // making sure the new index page is listed, once.
  const staticXml = await readFile(STATIC_SITEMAP, 'utf8');
  if (staticXml.includes(`<loc>${INDEX_URL}</loc>`)) {
    console.log('index page already listed in public/sitemap.xml');
    return;
  }
  const entry = `  <url>\n    <loc>${INDEX_URL}</loc>\n    <lastmod>${INDEX_LAST_MOD}</lastmod>\n  </url>\n`;
  const nextStatic = staticXml.replace('</urlset>', `${entry}</urlset>`);
  if (check) {
    console.log('static sitemap WOULD gain the index page');
  } else {
    await writeFile(STATIC_SITEMAP, nextStatic, 'utf8');
    console.log(`added ${INDEX_URL} to public/sitemap.xml`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

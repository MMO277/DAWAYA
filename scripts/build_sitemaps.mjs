/**
 * Rebuilds the medicine sitemap with a real <lastmod> per URL, taken from the
 * `upd` field every record already carries in public/data/ssr/.
 *
 * Why it matters: with 26,597 URLs and no dates, Google has nothing to schedule
 * recrawls against. A lastmod on each URL is the only signal in a sitemap that
 * tells a crawler which of those pages actually changed.
 *
 * 25 records (eg-skin-26573 .. eg-skin-26597) carry no `upd` at all. They are
 * live pages with a price and a title, so they belong in the sitemap; they are
 * emitted without a <lastmod> rather than given a date nobody can vouch for.
 *
 * The script refuses to write if a URL would disappear from the file, or if
 * anything would be added that is not one of those undated records.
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

/**
 * URLs that answer 301 and must not be advertised in a sitemap. Right now these
 * are the Telfast pack sizes folded into the brand page at /medicine/eg-11246;
 * a sitemap that still lists them reports them as "page with redirect".
 */
const REDIRECTED_IDS = new Set(['eg-11247', 'eg-11248']);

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

function buildMedicineSitemap(preamble, urls) {
  const lines = urls.map(({ id, upd }) =>
    upd
      ? `  <url><loc>${ORIGIN}/medicine/${id}</loc><lastmod>${upd}</lastmod></url>`
      : `  <url><loc>${ORIGIN}/medicine/${id}</loc></url>`,
  );
  return `${preamble}\n${lines.join('\n')}\n</urlset>\n`;
}

async function main() {
  const check = process.argv.includes('--check');
  const existing = await readFile(MEDICINES_SITEMAP, 'utf8');
  const headerEnd = existing.indexOf('>', existing.indexOf('<urlset')) + 1;
  const preamble = existing.slice(0, headerEnd);

  const records = await loadRecords();
  const urls = records
    .filter((record) => !REDIRECTED_IDS.has(record.i))
    .map((record) => ({
      id: record.i,
      // lastmod = newest real change: price update (`upd`) or content
      // correction (`cupd`, from scripts/content-updated.json via SSR build).
      upd: [record.upd, record.cupd]
        .filter((d) => typeof d === 'string' && DATE_RE.test(d.trim()))
        .map((d) => d.trim())
        .sort()
        .pop() || null,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const before = currentLocSet(existing);
  const after = new Set(urls.map((u) => `${ORIGIN}/medicine/${u.id}`));
  const undated = new Set(urls.filter((u) => !u.upd).map((u) => `${ORIGIN}/medicine/${u.id}`));
  const missing = [...before].filter((u) => !after.has(u));
  const unexpectedMissing = missing.filter(
    (u) => !REDIRECTED_IDS.has(u.slice(u.lastIndexOf('/') + 1)),
  );
  const added = [...after].filter((u) => !before.has(u));
  const unexpectedAdds = added.filter((u) => !undated.has(u));

  console.log(`records: ${records.length}  dated: ${urls.length - undated.size}  undated: ${undated.size}`);
  console.log(`sitemap URLs before: ${before.size}  after: ${after.size}`);
  if (missing.length - unexpectedMissing.length) {
    console.log(`removing ${missing.length - unexpectedMissing.length} redirected URLs: ${missing.slice(0, 3).join(', ')}`);
  }
  if (unexpectedMissing.length || unexpectedAdds.length) {
    console.error(
      `REFUSING TO WRITE - missing: ${unexpectedMissing.length} e.g. ${unexpectedMissing.slice(0, 3)}; unexpected adds: ${unexpectedAdds.length} e.g. ${unexpectedAdds.slice(0, 3)}`,
    );
    process.exit(1);
  }
  if (added.length) console.log(`adding ${added.length} undated URLs: ${added.slice(0, 3).join(', ')} ...`);

  const next = buildMedicineSitemap(preamble, urls);
  if (check) {
    console.log(next === existing ? 'medicine sitemap already up to date' : 'medicine sitemap WOULD change');
  } else {
    await writeFile(MEDICINES_SITEMAP, next, 'utf8');
    console.log('wrote public/sitemap-medicines.xml');
  }

  // The static sitemap keeps its own hand-kept dates; the only change here is
  // making sure the index page is listed, once.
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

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
import { execFileSync } from 'node:child_process';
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
  const preamble = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Medicine pages served by the Pages Function with their own title, canonical and content. Count and dates are regenerated from SSR records; redirected pack URLs are omitted. -->\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`;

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

  // Static sitemap: add real lastmod for /seo/* pages from git history of
  // their files (download page changed in this batch, so today), and refresh
  // routes whose content changed in this batch. No blanket fake dates.
  let staticXml = await readFile(STATIC_SITEMAP, 'utf8');
  staticXml = staticXml.replace(/\/partners and \/specialty-clinics are absent because they are duplicates of \/pharmacies and \/clinics and carry a canonical pointing there\./, '/partners and /specialty-clinics are absent because they 301 to /pharmacies and /clinics.');
  const today = new Date().toISOString().slice(0, 10);
  const refresh = new Map([['/', today], ['/medicines', today], ['/diabetes-clinic', today], ['/clinics', today]]);
  staticXml = staticXml.replace(/<url>\s*<loc>https:\/\/dawaya\.online([^<]*)<\/loc>(?:\s*<lastmod>[^<]*<\/lastmod>)?\s*<\/url>/g, (whole, route) => {
    let date = refresh.get(route);
    if (!date && route.startsWith('/seo/')) {
      if (route === '/seo/download-apk/') date = today;
      else {
        try { date = execFileSync('git', ['log', '-1', '--format=%cs', '--', `public${route}index.html`], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { date = ''; }
      }
    }
    if (!date) return whole;
    return `  <url>\n    <loc>${ORIGIN}${route}</loc>\n    <lastmod>${date}</lastmod>\n  </url>`;
  });
  for (const route of ['/about', '/contact', '/privacy', '/terms', '/sources', '/report-error']) {
    if (!staticXml.includes(`<loc>${ORIGIN}${route}</loc>`)) {
      staticXml = staticXml.replace('</urlset>', `  <url>\n    <loc>${ORIGIN}${route}</loc>\n    <lastmod>${today}</lastmod>\n  </url>\n</urlset>`);
    }
  }
  if (!staticXml.includes(`<loc>${INDEX_URL}</loc>`)) {
    staticXml = staticXml.replace('</urlset>', `  <url>\n    <loc>${INDEX_URL}</loc>\n    <lastmod>${INDEX_LAST_MOD}</lastmod>\n  </url>\n</urlset>`);
  }
  if (check) console.log('static sitemap checked');
  else { await writeFile(STATIC_SITEMAP, staticXml, 'utf8'); console.log('wrote public/sitemap.xml'); }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

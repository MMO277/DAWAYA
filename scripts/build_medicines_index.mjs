/**
 * Builds a static, crawlable index of every medicine page.
 *
 * Why: a /medicine/<id> page links to only five other medicine URLs (itself and
 * its four alternatives), so the only route a crawler has into 26,595 canonical pages is
 * the sitemap. This gives Google a real path: home -> /medicines-index -> one of
 * 27 listing pages -> every medicine page, all plain HTML with no JavaScript.
 *
 * Output (served straight from public/, so no Pages Function is involved):
 *   public/medicines-index.html        the hub, linked from the site footer
 *   public/medicines-index-1..N.html   one page per 1,000 medicines
 *
 * Usage: node scripts/build_medicines_index.mjs
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SSR_DIR = path.join(ROOT, 'public', 'data', 'ssr');
const OUT_DIR = path.join(ROOT, 'public');
const ORIGIN = 'https://dawaya.online';
const PER_PAGE = 1000;

const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pageShell({ title, description, canonical, body, prev, next }) {
  const nav = [];
  if (prev) nav.push(`<a href="${prev.href}">→ ${escapeHtml(prev.label)}</a>`);
  if (next) nav.push(`<a href="${next.href}">${escapeHtml(next.label)} ←</a>`);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}" />
<link rel="canonical" href="${canonical}" />
<meta name="robots" content="index, follow" />
<meta property="og:site_name" content="دوايا | DAWAYA" />
<meta property="og:title" content="${escapeHtml(title)}" />
<meta property="og:description" content="${escapeHtml(description)}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${canonical}" />
<meta property="og:image" content="https://dawaya.online/og-image.png" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(title)}" />
<meta name="twitter:description" content="${escapeHtml(description)}" />
<meta name="twitter:image" content="https://dawaya.online/og-image.png" />
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description, url: canonical, inLanguage: 'ar-EG', isPartOf: { '@type': 'WebSite', name: 'دوايا | DAWAYA', url: 'https://dawaya.online/' } })}</script>
<style>
  body{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;margin:0;background:#f8fafc;color:#0f172a;line-height:1.7}
  .wrap{max-width:920px;margin:0 auto;padding:24px 18px 64px}
  h1{font-size:1.5rem;margin:18px 0 6px}
  p.lede{color:#475569;margin:0 0 18px}
  ul{list-style:none;padding:0;margin:0}
  li{padding:7px 0;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  a{color:#0f766e;text-decoration:none}
  a:hover{text-decoration:underline}
  .price{color:#64748b;font-size:.9rem;white-space:nowrap}
  .nav{display:flex;justify-content:space-between;gap:12px;margin:20px 0;flex-wrap:wrap}
  .top{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:8px}
  .count{color:#64748b;font-size:.9rem}
</style>
</head>
<body>
<div class="wrap">
<div class="top"><a href="/">دوايا — الصفحة الرئيسية</a><a href="/medicines-index">فهرس كل الأدوية</a><a href="/medicines">دليل الأدوية</a></div>
${body}
${nav.length ? `<div class="nav">${nav.join('')}</div>` : ''}
</div>
</body>
</html>
`;
}

async function loadRecords() {
  const files = (await readdir(SSR_DIR)).filter((f) => /^med-.*\.json$/.test(f));
  const records = [];
  for (const file of files) {
    const entries = JSON.parse(await readFile(path.join(SSR_DIR, file), 'utf8'));
    for (const entry of entries) {
      if (entry && typeof entry.i === 'string' && typeof entry.ar === 'string' && entry.ar.trim()) {
        records.push(entry);
      }
    }
  }
  return records;
}

function hrefFor(page) {
  return page === 1 ? '/medicines-index-1' : `/medicines-index-${page}`;
}

async function main() {
  const REDIRECTED_IDS = new Set(['eg-11247', 'eg-11248']);
  const records = (await loadRecords()).filter((r) => !REDIRECTED_IDS.has(r.i)).sort((a, b) => collator.compare(a.ar, b.ar));
  const total = records.length;
  const pageCount = Math.ceil(total / PER_PAGE);
  console.log(`records: ${total}, pages: ${pageCount} of ${PER_PAGE}`);

  const pages = [];
  for (let index = 0; index < pageCount; index += 1) {
    pages.push(records.slice(index * PER_PAGE, (index + 1) * PER_PAGE));
  }

  for (let index = 0; index < pages.length; index += 1) {
    const pageNumber = index + 1;
    const rows = pages[index];
    const first = rows[0];
    const last = rows[rows.length - 1];
    const items = rows
      .map((record) => {
        const price = Number(record.pr) > 0 ? `<span class="price">${escapeHtml(record.pr)} ج.م</span>` : '';
        return `<li><a href="/medicine/${escapeHtml(record.i)}">${escapeHtml(record.ar)}</a>${price}</li>`;
      })
      .join('\n');

    const title = `فهرس صفحات الأدوية — جزء ${pageNumber} من ${pageCount} (${first.ar} إلى ${last.ar}) | دوايا`;
    const description = `روابط مباشرة إلى ${rows.length} صفحة دواء في دوايا، من ${first.ar} إلى ${last.ar}، بالاسم والسعر.`;
    const body = `<h1>فهرس صفحات الأدوية — جزء ${pageNumber} من ${pageCount}</h1>
<p class="lede">${escapeHtml(first.ar)} ← ${escapeHtml(last.ar)} · <span class="count">${rows.length} صفحة في هذا الجزء، ${total} صفحة دواء وعناية بالبشرة في الفهرس كله</span></p>
<ul>
${items}
</ul>`;

    const html = pageShell({
      title,
      description,
      canonical: `${ORIGIN}${hrefFor(pageNumber)}`,
      body,
      prev: pageNumber > 1 ? { href: hrefFor(pageNumber - 1), label: `جزء ${pageNumber - 1}` } : null,
      next: pageNumber < pageCount ? { href: hrefFor(pageNumber + 1), label: `جزء ${pageNumber + 1}` } : null,
    });
    await writeFile(path.join(OUT_DIR, `medicines-index-${pageNumber}.html`), html, 'utf8');
  }

  const hubLinks = pages
    .map((rows, index) => {
      const pageNumber = index + 1;
      const first = rows[0].ar;
      const last = rows[rows.length - 1].ar;
      return `<li><a href="${hrefFor(pageNumber)}">جزء ${pageNumber}</a><span class="price">${escapeHtml(first)} ← ${escapeHtml(last)} · ${rows.length}</span></li>`;
    })
    .join('\n');

  const hubBody = `<h1>فهرس كل صفحات الأدوية في دوايا</h1>
<p class="lede">${total} صفحة مستحضر (26,572 دواء + 25 منتج عناية بالبشرة)، كل واحدة بعنوانها وسعرها وبدائلها. مقسّمة إلى ${pageCount} جزء للتصفّح السريع.</p>
<ul>
${hubLinks}
</ul>`;

  const hub = pageShell({
    title: `فهرس كل صفحات الأدوية في دوايا (${total} مستحضر) | دوايا`,
    description: `فهرس كامل لصفحات الأدوية في دوايا: ${total} مستحضر بالاسم والسعر، مقسّمة إلى ${pageCount} جزء.`,
    canonical: `${ORIGIN}/medicines-index`,
    body: hubBody,
  });
  await writeFile(path.join(OUT_DIR, 'medicines-index.html'), hub, 'utf8');
  console.log('wrote public/medicines-index.html and', pageCount, 'chunk pages');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

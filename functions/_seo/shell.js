/**
 * Writes a real page into the app shell the asset server already holds.
 *
 * The shell (index.html) is the home page: one title, one description, one
 * canonical pointing at "/", and the home page's JSON-LD. A crawler that asks
 * for /medicine/eg-1 today gets that shell byte for byte, which is why 26,572
 * sitemap URLs all look like copies of the home page. These helpers swap the
 * head for the page's own and put the page's content inside #root, where React
 * replaces it on mount.
 */

export const SITE_ORIGIN = 'https://dawaya.online';
export const ORG_ID = `${SITE_ORIGIN}/#organization`;
export const SITE_ID = `${SITE_ORIGIN}/#website`;

const RE = {
  title: /<title>[\s\S]*?<\/title>/i,
  description: /<meta\s+name="description"[^>]*>/i,
  canonical: /<link\s+rel="canonical"[^>]*>/i,
  robots: /<meta\s+name="robots"[^>]*>/i,
  ogType: /<meta\s+property="og:type"[^>]*>/i,
  ogTitle: /<meta\s+property="og:title"[^>]*>/i,
  ogDescription: /<meta\s+property="og:description"[^>]*>/i,
  ogUrl: /<meta\s+property="og:url"[^>]*>/i,
  twitterTitle: /<meta\s+name="twitter:title"[^>]*>/i,
  twitterDescription: /<meta\s+name="twitter:description"[^>]*>/i,
  hreflangAr: /<link\s+rel="alternate"\s+hreflang="ar(?:-[A-Za-z]{2})?"[^>]*>/i,
  hreflangDefault: /<link\s+rel="alternate"\s+hreflang="x-default"[^>]*>/i,
  jsonLd: /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
  rootOpen: /<div\s+id="root">/i,
  htmlTag: /<html\b[^>]*>/i,
};

export function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON-LD must not be able to close the script element it sits in. */
export function jsonLdScript(data) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return `<script type="application/ld+json">${json}</script>`;
}

/** The publisher and site nodes every page carries, identical to index.html's. */
export function siteGraph(origin = SITE_ORIGIN) {
  const ORG_ID = `${origin}/#organization`;
  const SITE_ID = `${origin}/#website`;
  return [
    {
      '@type': 'Organization',
      '@id': ORG_ID,
      name: 'دوايا',
      alternateName: ['DAWAYA', 'دوايا | DAWAYA', 'منصة دوايا', 'دوايا مصر', 'دوايا أونلاين'],
      url: `${origin}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${origin}/pwa-512.png`,
        width: 512,
        height: 512,
      },
      image: `${origin}/og-image.png`,
      description:
        'منصة دوايا الرقمية للرعاية الصحية والأمان الدوائي في مصر: قاعدة بيانات 26,572 مستحضراً دوائياً بأسعارها، البدائل بنفس المادة الفعالة، وفحص التداخلات الدوائية، مع حالة تحقق ظاهرة لكل مستحضر.',
      areaServed: { '@type': 'Country', name: 'مصر', identifier: 'EG' },
      knowsLanguage: ['ar', 'en'],
      knowsAbout: [
        'أسعار الأدوية في مصر',
        'بدائل الأدوية بنفس المادة الفعالة',
        'التداخلات الدوائية',
        'قراءة الروشتة',
        'سلامة الدواء',
        'Medication safety',
        'Drug interactions',
      ],
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: 'support@dawaya.online',
        url: `${origin}/contact`,
        availableLanguage: ['ar', 'en'],
      },
      publishingPrinciples: `${origin}/methodology`,
      correctionsPolicy: `${origin}/report-error`,
      ethicsPolicy: `${origin}/about`,
    },
    {
      '@type': 'WebSite',
      '@id': SITE_ID,
      url: `${origin}/`,
      name: 'دوايا',
      alternateName: ['DAWAYA', 'دوايا | DAWAYA', 'منصة دوايا', 'دوايا مصر', 'دوايا أونلاين'],
      inLanguage: 'ar-EG',
      publisher: { '@id': ORG_ID },
      // The app's medicine search reads ?q=, so this is a URL that actually works.
      potentialAction: {
        '@type': 'SearchAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: `${origin}/medicines?q={search_term_string}`,
        },
        'query-input': 'required name=search_term_string',
      },
    },
  ];
}

export function breadcrumb(items) {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${items[items.length - 1].url}#breadcrumb`,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

function put(html, pattern, replacement) {
  if (pattern.test(html)) return html.replace(pattern, replacement);
  return html.replace(/<\/head>/i, `    ${replacement}\n  </head>`);
}

/**
 * @param {string} html the shell as served from /index.html
 * @param {object} page {title, description, canonical, origin, image, type, robots, graph, ssr, body}
 */
export function renderPage(html, page) {
  const origin = page.origin || SITE_ORIGIN;
  const canonical = page.canonical.startsWith('http') ? page.canonical : `${origin}${page.canonical}`;
  const image = page.image || `${origin}/og-image.png`;
  const description = String(page.description || '').replace(/\s+/g, ' ').trim();
  const title = String(page.title || '').replace(/\s+/g, ' ').trim();

  let out = html;

  out = put(out, RE.title, `<title>${escapeHtml(title)}</title>`);
  out = put(out, RE.description, `<meta name="description" content="${escapeHtml(description)}" />`);
  out = put(out, RE.canonical, `<link rel="canonical" href="${escapeHtml(canonical)}" />`);
  out = put(out, RE.ogType, `<meta property="og:type" content="${page.type || 'website'}" />`);
  out = put(out, RE.ogTitle, `<meta property="og:title" content="${escapeHtml(title)}" />`);
  out = put(
    out,
    RE.ogDescription,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
  );
  out = put(out, RE.ogUrl, `<meta property="og:url" content="${escapeHtml(canonical)}" />`);
  out = put(out, RE.twitterTitle, `<meta name="twitter:title" content="${escapeHtml(title)}" />`);
  out = put(
    out,
    RE.twitterDescription,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
  );
  out = put(
    out,
    RE.hreflangAr,
    `<link rel="alternate" hreflang="ar-EG" href="${escapeHtml(canonical)}" />`,
  );
  out = put(
    out,
    RE.hreflangDefault,
    `<link rel="alternate" hreflang="x-default" href="${escapeHtml(canonical)}" />`,
  );
  if (image !== `${origin}/og-image.png`) {
    out = put(
      out,
      /<meta\s+property="og:image"[^>]*>/i,
      `<meta property="og:image" content="${escapeHtml(image)}" />`,
    );
  }
  if (page.robots) {
    out = put(out, RE.robots, `<meta name="robots" content="${escapeHtml(page.robots)}" />`);
  }

  if (page.graph) {
    const graph = { '@context': 'https://schema.org', '@graph': page.graph };
    out = put(out, RE.jsonLd, jsonLdScript(graph));
  }

  // Route-level font preloads (medicine pages only): start the bold Arabic
  // subset with the document instead of after CSS/layout discovers the H1
  // needs it. Other routes keep the lighter 400-only preload in index.html.
  for (const href of page.preloadFonts || []) {
    const link = `<link rel="preload" href="${escapeHtml(href)}" as="font" type="font/woff2" crossorigin />`;
    if (!out.includes(link)) {
      out = out.replace(
        /(<link\s+rel="preload"[^>]*ibm-plex-sans-arabic-400-arabic\.woff2[^>]*>)/i,
        `$1\n    ${link}`,
      );
      if (!out.includes(link)) out = out.replace(/<\/head>/i, `    ${link}\n  </head>`);
    }
  }

  if (page.ssr) {
    out = out.replace(RE.htmlTag, (tag) => {
      const clean = tag
        .replace(/\sdata-ssr="[^"]*"/, '')
        .replace(/\sdata-ssr-path="[^"]*"/, '');
      return clean.replace(
        />$/,
        ` data-ssr="${escapeHtml(page.ssr)}" data-ssr-path="${escapeHtml(page.ssrPath || '')}">`,
      );
    });
  }

  if (page.body) {
    // Replace the home-page fallback (its own <h1> + splash) rather than
    // prepending: otherwise every SSR page carried two H1s and the splash
    // covered the real content until JavaScript mounted.
    out = out.replace(
      /(<div\s+id="root">)[\s\S]*?(<\/div>\s*<noscript>)/i,
      (match, open, close) => `${open}${page.body}${close}`,
    );
  }

  if (page.asyncCss) {
    // The SSR article carries its own inline styling, so the app stylesheet
    // (215KB raw / ~40KB gz) must not block its first paint: on weak
    // networks the drug name waited seconds behind CSS it does not use,
    // starved by the font/JS preloads sharing the same pipe. Load it as a
    // preload instead; route-preload.js promotes it to a stylesheet the
    // moment it arrives, and the app mount waits for that promotion, so
    // React never paints unstyled either.
    out = out.replace(
      /<link\s+rel="stylesheet"([^>]*?)>/i,
      '<link rel="preload" as="style" data-dw-async-css$1>',
    );
  }

  if (page.inlineData) {
    // The medicine's own shard entry (~1KB), read synchronously by the app
    // (getInlineDawayaMedicineById) so its first render already shows the
    // name/price/alternatives instead of fetching the 250-entry shard
    // after the JS runs and repainting the drug name late (the old LCP).
    // application/json is data, not executable script, so CSP script-src
    // is untouched. "<" is escaped so no value can close the element.
    const json = JSON.stringify(page.inlineData).replace(/</g, '\\u003c');
    out = out.replace(/<\/body>/i, `    <script type="application/json" id="dw-ssr-data">${json}</script>\n  </body>`);
  }

  return out;
}

/** Shared inline styling so the server-rendered block is readable before any CSS loads. */
export const SSR_STYLE = `
<style>
  .dw-ssr{max-width:820px;margin:0 auto;padding:20px 18px 40px;font-family:'IBM Plex Sans Arabic','IBM Plex Sans Arabic Fallback',system-ui,-apple-system,'Segoe UI',Tahoma,Arial,sans-serif;color:#241610;background:#FBF3E9;line-height:1.85;direction:rtl;text-align:right}
  .dw-ssr a{color:#5C3420;text-decoration:none}
  .dw-ssr a:hover{text-decoration:underline}
  .dw-ssr h1{font-size:1.6rem;line-height:1.4;margin:6px 0 12px;color:#241610}
  .dw-ssr h2{font-size:1.15rem;margin:26px 0 10px;color:#241610}
  .dw-ssr .dw-ssr-lead{font-size:1.02rem;color:#5C3420;margin:0 0 18px}
  .dw-ssr .dw-ssr-crumbs{font-size:.85rem;color:#7A5C44;margin-bottom:8px}
  .dw-ssr table{width:100%;border-collapse:collapse;margin:14px 0;background:#fff;border:1px solid #F9E4D8;border-radius:12px;overflow:hidden}
  .dw-ssr th,.dw-ssr td{padding:9px 12px;border-bottom:1px solid #F9E4D8;font-size:.95rem;text-align:right;vertical-align:top}
  .dw-ssr th{background:#FBF3E9;font-weight:700;width:38%;color:#241610}
  .dw-ssr ul{padding-inline-start:20px;margin:10px 0}
  .dw-ssr li{margin-bottom:7px}
  .dw-ssr .dw-ssr-price{font-size:1.15rem;font-weight:800;color:#5C3420}
  .dw-ssr .dw-ssr-note{font-size:.88rem;color:#6B4E36;background:#FFFBEB;border:1px solid #FDE68A;border-radius:12px;padding:12px 14px;margin:20px 0}
  .dw-ssr h3{font-size:1rem;margin:18px 0 6px;color:#241610}
  .dw-ssr thead th{background:#F9E4D8;font-size:.88rem;width:auto}
  .dw-ssr .dw-ssr-prices td:first-child{font-weight:700}
  .dw-ssr .dw-ssr-meta{font-size:.78rem;color:#7A5C44;margin-top:3px;line-height:1.5}
  .dw-ssr .dw-ssr-st{white-space:nowrap}
  .dw-ssr .dw-ssr-prices td:last-child{white-space:nowrap}
  .dw-ssr .dw-ssr-src{font-size:.85rem;color:#6B4E36}
  .dw-ssr .dw-ssr-src li{margin-bottom:6px}
  .dw-ssr table{table-layout:auto;word-break:break-word}
  @media (max-width:480px){.dw-ssr{padding:16px 12px 34px}.dw-ssr th,.dw-ssr td{padding:7px 8px;font-size:.87rem}.dw-ssr h1{font-size:1.35rem}}
  .dw-ssr .dw-ssr-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
  .dw-ssr .dw-ssr-links a{border:1px solid #F3C6A5;border-radius:999px;padding:6px 14px;font-size:.9rem;background:#fff}
</style>`;

export function articleWrap(inner) {
  return `<div class="dw-ssr" lang="ar" dir="rtl">${SSR_STYLE}${inner}</div>`;
}

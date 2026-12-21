/**
 * The Telfast brand page.
 *
 * One URL carries the whole brand family instead of one thin page per pack size.
 * Prices and the alternatives list come from the generated family file at request
 * time, so a price change reaches the page without touching this code. The words
 * come from public/data/brand-pages/telfast.json, which cites the EDA-approved
 * leaflet as published by the manufacturer.
 *
 * Routing lives here, not in the JSON: the two pack-size URLs that duplicate this
 * page's intent answer with a 301, and the decongestant keeps its own page.
 */
import { articleWrap, breadcrumb, escapeHtml } from '../shell.js';

export const TELFAST_CANONICAL_ID = 'eg-11246';

/** Pack-size URLs that fold into the family page. 301, not 302: the move is permanent. */
export const BRAND_REDIRECTS = {
  'eg-11247': TELFAST_CANONICAL_ID,
  'eg-11248': TELFAST_CANONICAL_ID,
};

export function brandRedirectFor(id) {
  return BRAND_REDIRECTS[id] || null;
}

const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function formatPrice(value) {
  const price = Number(value);
  if (!price || price <= 0) return '';
  return Number.isInteger(price) ? String(price) : price.toFixed(2);
}

function formatDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!match) return '';
  const month = AR_MONTHS[Number(match[2]) - 1];
  if (!month) return '';
  return `${Number(match[3])} ${month} ${match[1]}`;
}

function table(columns, rows, className = '') {
  const head = columns.map((column) => `<th scope="col">${escapeHtml(column)}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('');
  return `<table class="${className}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function priceTable(family, canonicalId) {
  // Three columns, not five: at 390px a five-column table wraps every cell to
  // three lines. The date and the old price ride under the price they belong to.
  const rows = family.own.map((item) => {
    const price = formatPrice(item.p);
    const old = formatPrice(item.op);
    const date = formatDate(item.upd);
    const label = escapeHtml(item.n);
    const name =
      item.i === canonicalId || BRAND_REDIRECTS[item.i]
        ? label
        : `<a href="/medicine/${encodeURIComponent(item.i)}">${label}</a>`;
    return [
      `<div>${name}</div>${date ? `<div class="dw-ssr-meta">آخر تحديث ${escapeHtml(date)}</div>` : ''}`,
      `<span class="dw-ssr-st">${escapeHtml(item.st || '—')}</span>`,
      `<div>${price ? `${escapeHtml(price)} ج.م` : '—'}</div>${
        old && old !== price ? `<div class="dw-ssr-meta">كان ${escapeHtml(old)} ج.م</div>` : ''
      }`,
    ];
  });
  return table(['العبوة', 'التركيز', 'السعر'], rows, 'dw-ssr-prices');
}

function alternativesTable(family) {
  const rows = family.alternatives.map((item) => {
    const price = formatPrice(item.p);
    const meta = [item.st, item.fmAr || item.fm]
      .filter(Boolean)
      .map((part) => escapeHtml(part))
      .join(' · ');
    return [
      `<div><a href="/medicine/${encodeURIComponent(item.i)}">${escapeHtml(item.n)}</a></div>${
        meta ? `<div class="dw-ssr-meta">${meta}</div>` : ''
      }`,
      price ? `${escapeHtml(price)} ج.م` : '—',
    ];
  });
  return table(['الدواء', 'السعر'], rows, 'dw-ssr-alts');
}

function faqHtml(faq) {
  if (!faq || !faq.items || !faq.items.length) return '';
  return `<h2>${escapeHtml(faq.heading)}</h2>${faq.items
    .map((item) => `<h3>${escapeHtml(item.q)}</h3><p>${escapeHtml(item.a)}</p>`)
    .join('')}`;
}

export function brandTitle(editorial) {
  return editorial.title;
}

export function brandDescription(editorial) {
  return editorial.description;
}

export function brandGraph(editorial, family, canonical) {
  const origin = new URL(canonical).origin;
  const ORG_ID = `${origin}/#organization`;
  const SITE_ID = `${origin}/#website`;
  const drugId = `${canonical}#drug`;
  const webPageId = `${canonical}#webpage`;

  const variants = family.own.map((item) => {
    const price = formatPrice(item.p);
    const props = [];
    if (item.st) props.push({ '@type': 'PropertyValue', name: 'التركيز', value: item.st });
    if (price) props.push({
      '@type': 'PropertyValue',
      name: 'السعر الاسترشادي المسجل (جنيه مصري)',
      value: price,
      description: item.upd
        ? `سعر السوق المصري كما سجلته دوايا في ${formatDate(item.upd)}، وليس عرض بيع`
        : 'سعر استرشادي، وليس عرض بيع',
    });
    const node = {
      // Drug, not Product/Offer: information only, commerce closed.
      '@type': 'Drug',
      name: item.n,
      additionalProperty: props.length ? props : undefined,
    };
    if (item.en) node.alternateName = item.en;
    return node;
  });

  const drug = {
    '@type': 'Drug',
    '@id': drugId,
    name: 'تلفاست',
    alternateName: 'Telfast',
    nonProprietaryName: family.ingredient,
    activeIngredient: family.ingredient,
    manufacturer: { '@type': 'Organization', name: 'sanofi' },
    url: canonical,
    description: editorial.intro && editorial.intro[0],
    isPartOf: { '@id': SITE_ID },
    hasVariant: variants,
  };

  const medicalPage = {
    '@type': 'MedicalWebPage',
    '@id': webPageId,
    url: canonical,
    name: editorial.title,
    description: editorial.description,
    inLanguage: 'ar-EG',
    isPartOf: { '@id': SITE_ID },
    about: { '@id': drugId },
    publisher: { '@id': ORG_ID },
    specialty: 'PharmacySpecialty',
    audience: {
      '@type': 'PeopleAudience',
      geographicArea: { '@type': 'Country', name: 'Egypt' },
    },
  };

  const crumbs = breadcrumb([
    { name: 'الرئيسية', url: `${origin}/` },
    { name: 'دليل الأدوية والأسعار', url: `${origin}/medicines` },
    { name: 'تلفاست', url: canonical },
  ]);

  const nodes = [drug, medicalPage, crumbs];

  if (editorial.faq && editorial.faq.items && editorial.faq.items.length >= 2) {
    nodes.push({
      '@type': 'FAQPage',
      '@id': `${canonical}#faq`,
      inLanguage: 'ar-EG',
      isPartOf: { '@id': SITE_ID },
      mainEntity: editorial.faq.items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    });
  }

  return nodes;
}

export function brandArticle(editorial, family, canonicalId) {
  const intro = (editorial.intro || []).map((p) => `<p class="dw-ssr-lead">${escapeHtml(p)}</p>`).join('');

  const guide = editorial.strengthGuide
    ? `<h2>${escapeHtml(editorial.strengthGuide.heading)}</h2>${table(
        editorial.strengthGuide.columns,
        editorial.strengthGuide.rows.map((row) => row.map((cell) => escapeHtml(cell))),
      )}${editorial.strengthGuide.note ? `<p>${escapeHtml(editorial.strengthGuide.note)}</p>` : ''}`
    : '';

  const dosing = editorial.dosing
    ? `<h2>${escapeHtml(editorial.dosing.heading)}</h2>${table(
        editorial.dosing.columns,
        editorial.dosing.rows.map((row) => row.map((cell) => escapeHtml(cell))),
      )}<p class="dw-ssr-note">${escapeHtml(editorial.dosing.note)}</p>`
    : '';

  const warnings = editorial.warnings
    ? `<h2>${escapeHtml(editorial.warnings.heading)}</h2><ul>${editorial.warnings.items
        .map((item) => `<li>${escapeHtml(item)}</li>`)
        .join('')}</ul>`
    : '';

  const decongestant = editorial.decongestant
    ? `<h2>${escapeHtml(editorial.decongestant.heading)}</h2><p>${escapeHtml(
        editorial.decongestant.body,
      )}</p><p><a href="/medicine/${encodeURIComponent(editorial.decongestant.linkId)}">${escapeHtml(
        editorial.decongestant.linkLabel,
      )}</a></p>`
    : '';

  const sources = editorial.sources
    ? `<h2>المصادر</h2><ul class="dw-ssr-src">${editorial.sources
        .map(
          (source) =>
            `<li><a href="${escapeHtml(source.url)}" rel="nofollow noopener" target="_blank">${escapeHtml(
              source.label,
            )}</a></li>`,
        )
        .join('')}</ul>`
    : '';

  return articleWrap(`
<nav class="dw-ssr-crumbs" aria-label="مسار التنقل"><a href="/">الرئيسية</a> › <a href="/medicines">دليل الأدوية</a> › <span>تلفاست</span></nav>
<h1>${escapeHtml(editorial.h1)}</h1>
${intro}
<h2>أسعار تلفاست في مصر</h2>
${priceTable(family, canonicalId)}
<p>الأسعار كما سجلتها دوايا في التاريخ المذكور بجانب كل شكل، وقد تختلف في الصيدلية. حجوم العبوات مختلفة، فقارن العبوة بالعبوة.</p>
${guide}
${dosing}
${warnings}
${decongestant}
<h2>البدائل بنفس المادة الفعالة (${family.alternatives.length})</h2>
<p>كل هؤلاء يحتوي على فيكسوفينادين، مرتبين من الأرخص. عدد الأقراص في العبوة يختلف من دواء لآخر، فالسعر وحده لا يكفي للمقارنة. الاختيار بينها للصيدلي أو الطبيب.</p>
${alternativesTable(family)}
${faqHtml(editorial.faq)}
${sources}
<p class="dw-ssr-note">هذه الصفحة معلومات دوائية من قاعدة بيانات دوايا ومن النشرة المعتمدة، وليست وصفة ولا تشخيصًا. السعر المسجل هو سعر السوق المصري في تاريخ آخر تحديث، وقد يتغير في الصيدلية. استبدال الدواء أو تغيير الجرعة قرار الطبيب أو الصيدلي.</p>
<div class="dw-ssr-links">
  <a href="/medicines">دليل الأدوية والأسعار</a>
  <a href="/interactions">فحص التداخلات الدوائية</a>
  <a href="/cost-saver">موفّر تكلفة الدواء</a>
  <a href="/scan">قراءة الروشتة</a>
</div>
`);
}

/**
 * /medicine/<id> for crawlers.
 *
 * Data comes from the shards scripts/build_ssr_medicines.mjs writes to
 * public/data/ssr/. The shard is worked out from the id itself (numeric part /
 * 250), so there is no lookup file to fetch, and the parsed shard is kept in
 * module memory for the life of the isolate: the first request in a bucket pays
 * the ~250 KB read, the rest pay nothing.
 *
 * Nothing here touches the app bundle. React mounts into #root and replaces the
 * article, so a visitor sees the same app as before.
 */
import { articleWrap, breadcrumb, escapeHtml } from './shell.js';

const SHARD_SIZE = 250;
const SHARD_CACHE_LIMIT = 24;
const shardCache = new Map();
const shardPending = new Map();
const shardNegative = new Map(); // key -> expiry; bogus ids must not refetch per request
const NEGATIVE_TTL_MS = 60 * 1000;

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

function shardKey(id) {
  const numeric = /^eg-(\d+)$/.exec(id);
  if (numeric) return String(Math.floor(Number(numeric[1]) / SHARD_SIZE));
  if (/^eg-skin-\d+$/.test(id)) return 'skin';
  return null;
}

export function isMedicineId(id) {
  return shardKey(id) !== null;
}

async function readShard(env, origin, key) {
  if (shardCache.has(key)) return shardCache.get(key);
  if ((shardNegative.get(key) || 0) > Date.now()) return null;
  if (shardPending.has(key)) return shardPending.get(key);

  const task = (async () => {
    try {
      const response = await env.ASSETS.fetch(new URL(`/data/ssr/med-${key}.json`, origin));
      if (!response.ok) { if (key !== '0') shardNegative.set(key, Date.now() + NEGATIVE_TTL_MS); return null; }
      const entries = await response.json();
      const byId = new Map(entries.map((entry) => [entry.i, entry]));
      if (shardCache.size >= SHARD_CACHE_LIMIT) {
        shardCache.delete(shardCache.keys().next().value);
      }
      shardNegative.delete(key);
      shardCache.set(key, byId);
      return byId;
    } catch {
      if (key !== '0') shardNegative.set(key, Date.now() + NEGATIVE_TTL_MS);
      return null;
    } finally {
      shardPending.delete(key);
    }
  })();

  shardPending.set(key, task);
  return task;
}

const normStrength = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^(حسبالعبوة.*|as labeled.*)$/i, '');

export async function findMedicine(env, origin, id) {
  const key = shardKey(id);
  if (!key) return null;
  const shard = await readShard(env, origin, key);
  if (!shard) {
    // A missing bucket is a genuine "no such medicine" (the builder only
    // writes non-empty shards; ids past the catalogue end land here) and
    // must answer a real 404, not a soft-404 shell. Only when a known
    // shard is missing too is this a partial deploy, where serving the
    // shell (200, noindex) beats false-404ing every medicine page.
    if (key !== '0') {
      const probe = await readShard(env, origin, '0');
      if (probe) return null;
    }
    return { __shardUnavailable: true };
  }
  const record = shard.get(id) || null;
  if (!record || !Array.isArray(record.alt)) return record;
  // Classify alternatives at read time from the alternatives' own
  // records: exact = same non-empty strength, dosage form and route.
  // Older shards carry no x/fm on alt entries (eg-2 tablets listed
  // syrups under an exact-alternatives heading); annotating here fixes
  // every page without regenerating 32 MB of shard data. Shards are
  // cached, so this costs at most a few cached lookups.
  await Promise.all(
    record.alt.map(async (alt) => {
      if (alt.x === 0 || alt.x === 1) return;
      const otherKey = shardKey(alt.i);
      const otherShard = otherKey ? await readShard(env, origin, otherKey) : null;
      const other = otherShard ? otherShard.get(alt.i) : null;
      if (!other) {
        alt.x = 0;
        return;
      }
      alt.fm = other.fmAr || other.fm || '';
      alt.x =
        normStrength(record.st) &&
        normStrength(other.st) === normStrength(record.st) &&
        record.fm &&
        other.fm === record.fm &&
        record.rt &&
        other.rt === record.rt
          ? 1
          : 0;
    }),
  );
  return record;
}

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

function strengthLabel(record) {
  if (!record.st) return '';
  return /^\d+(?:\.\d+)?\s*(?:ml|l)$/i.test(String(record.st).trim()) ? ` عبوة ${record.st}` : ` بتركيز ${record.st}`;
}

function displayName(record) {
  return record.ar || record.en || record.i;
}

/** Arabic title: the exact shape RouteSeoManager uses, so the client cannot undo it. */
export function medicineTitle(record) {
  return `سعر وبدائل ${displayName(record)} في مصر | دوايا`;
}

export function medicineDescription(record) {
  const name = displayName(record);
  const price = formatPrice(record.pr);
  const ingredient = record.ing || (record.act || []).join(' + ');
  // Search snippets cut around 160 characters, so the price and the ingredient
  // come first and the rest is dropped whole rather than mid-word.
  const parts = [];
  if (price) parts.push(`سعر ${name} في مصر ${price} جنيهًا مصريًا`);
  else parts.push(`صفحة ${name} على منصة دوايا`);
  if (ingredient) parts.push(`المادة الفعالة ${ingredient}`);
  let text = `${parts.join('، ')}.`;
  if (text.length > 158) return text.slice(0, text.lastIndexOf(' ') + 1).trim();
  if (record.alt && record.alt.length) text += ` ${record.alt.length} بدائل بنفس المادة الفعالة.`;
  if (text.length > 158) return text.slice(0, text.lastIndexOf(' ') + 1).trim();
  return `${text} دواعي الاستعمال والتحذيرات.`;
}

function faqEntries(record) {
  const name = displayName(record);
  const price = formatPrice(record.pr);
  const date = formatDate(record.upd);
  const ingredient = record.ing || (record.act || []).join(' + ');
  const entries = [];

  if (price) {
    entries.push({
      question: `كم سعر ${name} في مصر؟`,
      answer: `سعر ${name}${strengthLabel(record)} في السوق المصري ${price} جنيهًا مصريًا${
        date ? `، حسب آخر تحديث للسعر على منصة دوايا في ${date}` : ''
      }. الأسعار تتغير، فراجع الصيدلية قبل الشراء.`,
    });
  }

  if (ingredient) {
    entries.push({
      question: `ما هي المادة الفعالة في ${name}؟`,
      answer: `المادة الفعالة في ${name} هي ${ingredient}${
        strengthLabel(record)
      }${record.fmAr ? `، والشكل الدوائي ${record.fmAr}` : ''}${
        record.mf ? `، وتُصنّعه ${record.mf}` : ''
      }.`,
    });
  }

  if (record.alt && record.alt.length) {
    const list = record.alt
      .slice(0, 4)
      .map((alt) => `${alt.n}${alt.p ? ` (${formatPrice(alt.p)} ج.م)` : ''}`)
      .join('، ');
    entries.push({
      question: `هل يوجد بديل لـ ${name} بنفس المادة الفعالة؟`,
      answer: `نعم، تعرض دوايا بدائل بنفس المادة الفعالة منها: ${list}. البديل المناسب يحدده الصيدلي أو الطبيب، ولا يجوز تغيير الدواء من تلقاء نفسك.`,
    });
  }

  if (record.ind) {
    entries.push({
      question: `فيمَ يُستخدم ${name}؟`,
      answer: record.ind,
    });
  }

  return entries.slice(0, 4);
}

export function medicineGraph(record, canonical) {
  const origin = new URL(canonical).origin;
  const ORG_ID = `${origin}/#organization`;
  const SITE_ID = `${origin}/#website`;
  const name = displayName(record);
  const drugId = `${canonical}#drug`;
  const webPageId = `${canonical}#webpage`;
  const price = formatPrice(record.pr);
  const date = formatDate(record.upd);

  const drug = {
    // Drug only, never Product: Dawaya is an information platform, commerce
    // is closed, and there is no verified availability/shipping/returns/
    // rating data. Product+Offer markup made Google treat every medicine
    // page as a merchant listing (Search Console 2026-12-20).
    '@type': 'Drug',
    '@id': drugId,
    name,
    alternateName: record.en && record.en !== name ? record.en : undefined,
    nonProprietaryName: record.ing || undefined,
    activeIngredient: record.act && record.act.length ? record.act : undefined,
    dosageForm: record.fmAr || record.fm || undefined,
    administrationRoute: record.rtAr || record.rt || undefined,
    url: canonical,
    image: `${origin}/og-image.png`,
    description: record.ind || medicineDescription(record),
    isPartOf: { '@id': SITE_ID },
    isProprietary: true,
  };
  if (record.mf) drug.manufacturer = { '@type': 'Organization', name: record.mf };
  // GTIN only when the barcode itself is verified; an unverified or
  // duplicated barcode must not be published as a global identifier.
  if (record.bcVerified && record.bc && /^\d{8,14}$/.test(record.bc)) drug.gtin13 = record.bc;
  if (record.st) {
    drug.availableStrength = {
      '@type': 'DrugStrength',
      strengthUnit: record.st,
      activeIngredient: record.ing || undefined,
    };
  }
  if (record.warn) drug.warning = record.warn;
  if (price) {
    // Indicative recorded price as a property, not an Offer: Dawaya does
    // not sell this medicine and cannot truthfully state availability,
    // shipping or returns.
    drug.additionalProperty = [{
      '@type': 'PropertyValue',
      name: 'السعر الاسترشادي المسجل (جنيه مصري)',
      value: price,
      description: date ? `سعر السوق المصري كما سجلته دوايا في ${date}، وليس عرض بيع` : 'سعر استرشادي، وليس عرض بيع',
    }];
  }

  const medicalPage = {
    '@type': 'MedicalWebPage',
    '@id': webPageId,
    url: canonical,
    name: medicineTitle(record),
    description: medicineDescription(record),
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
  // cupd = last content correction; upd = last price update. lastReviewed
  // tracks content, dateModified tracks whichever changed most recently.
  const contentDate = record.cupd || record.upd;
  if (contentDate) medicalPage.lastReviewed = contentDate;
  const modified = [record.upd, record.cupd].filter(Boolean).sort().pop();
  if (modified) medicalPage.dateModified = modified;

  const nodes = [drug, medicalPage];
  const crumbs = breadcrumb([
    { name: 'الرئيسية', url: `${origin}/` },
    { name: 'دليل الأدوية والأسعار', url: `${origin}/medicines` },
    { name, url: canonical },
  ]);
  nodes.push(crumbs);

  const faq = faqEntries(record);
  if (faq.length >= 2) {
    nodes.push({
      '@type': 'FAQPage',
      '@id': `${canonical}#faq`,
      inLanguage: 'ar-EG',
      isPartOf: { '@id': SITE_ID },
      mainEntity: faq.map((entry) => ({
        '@type': 'Question',
        name: entry.question,
        acceptedAnswer: { '@type': 'Answer', text: entry.answer },
      })),
    });
  }

  return nodes;
}

export function medicineArticle(record, canonical) {
  const name = displayName(record);
  const price = formatPrice(record.pr);
  const oldPrice = formatPrice(record.op);
  const date = formatDate(record.upd);
  const ingredient = record.ing || (record.act || []).join(' + ');
  const faq = faqEntries(record);

  const rows = [
    ['الاسم التجاري', record.ar],
    ['الاسم الإنجليزي', record.en],
    ['المادة الفعالة', ingredient],
    ['التركيز', record.st],
    ['الشكل الدوائي', record.fmAr || record.fm],
    ['طريقة الاستخدام', record.rtAr || record.rt],
    ['الشركة المصنعة', record.mf],
    ['الفئة الدوائية', record.cat],
    ['الباركود', record.bc],
    [
      'السعر في مصر',
      price ? `${price} جنيهًا مصريًا${date ? ` — آخر تحديث ${date}` : ''}` : '',
    ],
    ['السعر السابق', oldPrice && oldPrice !== price ? `${oldPrice} جنيهًا مصريًا` : ''],
  ]
    .filter(([, value]) => value)
    .map(
      ([label, value]) =>
        `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`,
    )
    .join('');

  const altItem = (alt) =>
    `<li><a href="/medicine/${encodeURIComponent(alt.i)}">${escapeHtml(
      alt.n || alt.i,
    )}</a>${alt.fm ? ` — ${escapeHtml(alt.fm)}` : ''}${
      alt.s ? ` — ${escapeHtml(alt.s)}` : ''
    }${alt.p ? ` — ${escapeHtml(formatPrice(alt.p))} ج.م` : ''}</li>`;
  const exactAlternatives = (record.alt || []).filter((alt) => alt.x === 1);
  const differentAlternatives = (record.alt || []).filter((alt) => alt.x !== 1);
  const alternatives = `${
    exactAlternatives.length
      ? `<ul>${exactAlternatives.map(altItem).join('')}</ul>`
      : `<p>لا يوجد بديل مطابق تمامًا مسجل لهذا المستحضر في المادة الفعالة والتركيز والشكل الدوائي وطريق الاستخدام حتى الآن — لا تستبدله من نفسك، واسأل الصيدلي.</p>`
  }${
    differentAlternatives.length
      ? `<h3>نفس المادة الفعالة بتركيز أو شكل مختلف — ليست بديلًا تلقائيًا</h3><p>هذه المستحضرات تشترك في المادة الفعالة فقط؛ التركيز أو الشكل الدوائي مختلف، فلا تُستبدل دون ضبط الجرعة مع الطبيب أو الصيدلي.</p><ul>${differentAlternatives
          .map(altItem)
          .join('')}</ul>`
      : ''
  }`;

  const faqHtml = faq.length
    ? `<h2>أسئلة شائعة عن ${escapeHtml(name)}</h2>${faq
        .map(
          (entry) =>
            `<div><h3>${escapeHtml(entry.question)}</h3><p>${escapeHtml(entry.answer)}</p></div>`,
        )
        .join('')}`
    : '';

  return articleWrap(`
<nav class="dw-ssr-crumbs" aria-label="مسار التنقل"><a href="/">الرئيسية</a> › <a href="/medicines">دليل الأدوية</a> › <span>${escapeHtml(
    name,
  )}</span></nav>
<h1>سعر وبدائل ${escapeHtml(name)} في مصر</h1>
${price ? `<p class="dw-ssr-price">${escapeHtml(price)} جنيهًا مصريًا${date ? ` · آخر تحديث ${escapeHtml(date)}` : ''}</p>` : ''}
${record.ind && !price ? `<p class="dw-ssr-lead">${escapeHtml(record.ind)}</p>` : ''}
<table><tbody>${rows}</tbody></table>
${record.ind ? `<h2>دواعي الاستعمال</h2><p>${escapeHtml(record.ind)}</p>` : ''}
${record.warn ? `<h2>التحذيرات</h2><p>${escapeHtml(record.warn)}</p>` : ''}
${!record.ing && !(record.act || []).length ? '<p class="dw-ssr-note">المادة الفعالة لهذا المستحضر غير مسجلة في السجل الذي استوردته دوايا. اسأل الصيدلي عن المادة الفعالة قبل الاستخدام.</p>' : ''}
<h2>البدائل المطابقة بنفس المادة الفعالة والتركيز والشكل</h2>${alternatives}
${faqHtml}
<p class="dw-ssr-note">هذه الصفحة معلومات دوائية من قاعدة بيانات دوايا، وليست وصفة ولا تشخيصًا. السعر المسجل هو سعر السوق المصري في تاريخ آخر تحديث، وقد يتغير في الصيدلية. استبدال الدواء أو تغيير الجرعة قرار الطبيب أو الصيدلي.</p>
<div class="dw-ssr-links">
  <a href="/medicine/${encodeURIComponent(record.i)}">صفحة ${escapeHtml(name)} التفاعلية</a>
  <a href="/medicines">دليل الأدوية والأسعار</a>
  <a href="/interactions">فحص التداخلات الدوائية</a>
  <a href="/cost-saver">موفّر تكلفة الدواء</a>
  <a href="/scan">قراءة الروشتة</a>
</div>
`);
}

/**
 * Server-rendered body for an app route that has real copy of its own
 * (ROUTE_SEO in ./routes.js). Same shape as the medicine article: a breadcrumb,
 * an h1, the intro paragraph, the key points, and links onward.
 */
import { articleWrap, escapeHtml } from './shell.js';

const RELATED = {
  '/medicines': ['/interactions', '/cost-saver', '/scan', '/compare'],
  '/pharmacies': ['/medicines', '/shop', '/scan', '/methodology'],
  '/clinics': ['/medicines', '/symptom-triage', '/interactions', '/articles'],
  '/scan': ['/medicines', '/interactions', '/pharmacies', '/assistant'],
  '/interactions': ['/medicines', '/allergy-checker', '/side-effects', '/assistant'],
  '/cost-saver': ['/medicines', '/green-prescription', '/compare', '/pharmacies'],
  '/pediatric-helper': ['/medicines', '/interactions', '/symptom-triage', '/articles'],
  '/family-care': ['/medicines', '/home-cabinet', '/pediatric-helper', '/articles'],
  '/symptom-triage': ['/clinics', '/medicines', '/interactions', '/articles'],
  '/articles': ['/medicines', '/clinics', '/methodology', '/assistant'],
  '/shop': ['/pharmacies', '/medicines', '/scan', '/cart'],
  '/assistant': ['/medicines', '/interactions', '/scan', '/methodology'],
  '/methodology': ['/medicines', '/articles', '/pharmacies', '/'],
  '/about': ['/methodology', '/sources', '/contact', '/medicines'],
  '/contact': ['/about', '/privacy', '/sources', '/medicines'],
  '/privacy': ['/terms', '/sources', '/contact', '/about'],
  '/terms': ['/privacy', '/sources', '/contact', '/about'],
  '/sources': ['/methodology', '/about', '/contact', '/medicines'],
  '/compare': ['/medicines', '/cost-saver', '/green-prescription', '/interactions'],
  '/green-prescription': ['/medicines', '/cost-saver', '/pharmacies', '/compare'],
  '/travel-kit': ['/medicines', '/home-cabinet', '/articles', '/safe-disposal'],
  '/home-cabinet': ['/medicines', '/safe-disposal', '/travel-kit', '/family-care'],
  '/allergy-checker': ['/medicines', '/interactions', '/side-effects', '/scan'],
  '/side-effects': ['/medicines', '/interactions', '/allergy-checker', '/articles'],
  '/safe-disposal': ['/home-cabinet', '/medicines', '/articles', '/methodology'],
};

const LABELS = {
  '/': 'الرئيسية',
  '/medicines': 'أسعار الأدوية في مصر وبدائلها',
  '/pharmacies': 'دليل الصيدليات',
  '/clinics': 'العيادات التخصصية',
  '/scan': 'قراءة الروشتة الطبية',
  '/interactions': 'فحص التداخلات الدوائية',
  '/cost-saver': 'بدائل الأدوية الأرخص بنفس المادة الفعالة',
  '/pediatric-helper': 'جرعات الأطفال',
  '/family-care': 'الرعاية العائلية',
  '/symptom-triage': 'الفرز الطبي',
  '/articles': 'المقالات',
  '/shop': 'طلب دواء',
  '/assistant': 'المساعد الذكي',
  '/methodology': 'منهجية البيانات',
  '/compare': 'مقارنة الأدوية',
  '/green-prescription': 'الروشتة الخضراء',
  '/travel-kit': 'حقيبة السفر',
  '/home-cabinet': 'خزانة الأدوية',
  '/allergy-checker': 'فحص الحساسية',
  '/side-effects': 'الأعراض الجانبية',
  '/safe-disposal': 'التخلص الآمن',
  '/about': 'عن دوايا',
  '/contact': 'تواصل معنا',
  '/privacy': 'سياسة الخصوصية',
  '/terms': 'شروط الاستخدام',
  '/sources': 'المصادر',
};

export function routeArticle(path, entry) {
  const bullets = (entry.bullets || [])
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');
  const related = (RELATED[path] || ['/medicines', '/pharmacies', '/clinics'])
    .filter((target) => target !== path)
    .map(
      (target) =>
        `<a href="${escapeHtml(target)}">${escapeHtml(LABELS[target] || target)}</a>`,
    )
    .join('');

  return articleWrap(`
<nav class="dw-ssr-crumbs" aria-label="مسار التنقل"><a href="/">الرئيسية</a> › <span>${escapeHtml(
    entry.h1,
  )}</span></nav>
<h1>${escapeHtml(entry.h1)}</h1>
<p class="dw-ssr-lead">${escapeHtml(entry.lead)}</p>
${bullets ? `<ul>${bullets}</ul>` : ''}
<p class="dw-ssr-note">دوايا منصة معلومات دوائية وأسعار، وليست جهة علاجية. الطبيب أو الصيدلي هو من يقرر العلاج، والصيدلية هي من تصرف الدواء.</p>
<div class="dw-ssr-links">${related}</div>
`);
}

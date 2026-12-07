import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ensureDawayaDatabaseLoaded, findDawayaIndexItemSync } from './dawayaDrugDatabaseService';

const CANONICAL_OVERRIDES: Record<string, string> = {
  '/partners': '/pharmacies',
};

interface SeoMetaEntry {
  title: string;
  description: string;
}

const BASE_ORIGIN = 'https://dawaya.pages.dev';

const ROUTE_SEO_MAP: Record<string, SeoMetaEntry> = {
  '/': {
    title: 'دوايا | DAWAYA — قراءة الروشتة، أسعار وبدائل الأدوية في مصر، وطلب الدواء من أقرب صيدلية',
    description:
      'منصة دوايا الرقمية للرعاية الصحية في مصر: قراءة الروشتة بالذكاء الاصطناعي مجاناً، دليل أسعار 26,572+ دواء وبدائل النواقص، فحص التفاعلات الدوائية، وطلب الدواء من أقرب صيدلية.',
  },
  '/scan': {
    title: 'قراءة الروشتة الطبية بالذكاء الاصطناعي مجاناً (فك خط الدكتور) | دوايا',
    description:
      'صوّر الروشتة الطبية أو علبة الدواء ليقرأها الذكاء الاصطناعي فوراً، يوضح لك أسماء الأدوية والجرعات والتفاعلات الدوائية، ويرسلها لأقرب صيدلية مجاناً عبر دوايا.',
  },
  '/medicines': {
    title: 'دليل أسعار الأدوية في مصر 2026 والبدائل بنفس المادة الفعالة | دوايا',
    description:
      'ابحث في قاعدة بيانات أكثر من 26,572 دواء في مصر بالأسعار المحدثة يومياً، واكتشف بدائل الأدوية الناقصة والمثائل الأرخص بنفس المادة الفعالة.',
  },
  '/shop': {
    title: 'طلب دواء أونلاين وإرسال الروشتة لأقرب صيدلية في مصر | دوايا',
    description:
      'اطلب أدويتك أو أرسل صورة الروشتة مباشرة إلى أقرب صيدلية شريكة داخل تطبيق دوايا بدون واتساب، مع متابعة فورية وتوصيل سريع.',
  },
  '/pharmacies': {
    title: 'دليل الصيدليات الشريكة المعتمدة في مصر | دوايا',
    description:
      'تصفح الصيدليات المعتمدة في منطقتك، تواصل مع الصيدلي مباشرة بالروشتة، واطلب أدويتك بأسرع توصيل عبر شبكة دوايا.',
  },
  '/interactions': {
    title: 'فحص التفاعلات الدوائية وتعارض الأدوية مجاناً | دوايا',
    description:
      'تأكد من أمان أدويتك قبل تناولها عبر محرك فحص التداخلات الدوائية والغذائية وتعارض الأدوية مع بعضها مجاناً على منصة دوايا.',
  },
  '/cost-saver': {
    title: 'موفّر تكلفة الدواء — بدائل الأدوية الأرخص بنفس المادة الفعالة في مصر | دوايا',
    description:
      'اكتشف البديل الأرخص لأي دواء بنفس المادة الفعالة والتركيز في السوق المصري ووفّر في فاتورة علاجك الشهرية مع دوايا.',
  },
  '/pediatric-helper': {
    title: 'حاسبة جرعات أدوية الأطفال بالوزن (خافض حرارة ومضاد حيوي) | دوايا',
    description:
      'احسب الجرعة الدقيقة لأدوية الأطفال حسب الوزن والعمر بدقة وأمان مع تنبيهات السلامة الدوائية على منصة دوايا.',
  },
  '/family-care': {
    title: 'الرعاية العائلية — متابعة أدوية الوالدين وكبار السن عن بُعد | دوايا',
    description:
      'اربط حسابك بحساب والديك لتنظيم مواعيد أدويتهم، تلقي تنبيهات أخذ الجرعة، والاطمئنان على التزامهم بالعلاج يومياً عبر دوايا.',
  },
  '/symptom-triage': {
    title: 'الفرز الطبي الذكي وتحليل الأعراض | دوايا',
    description:
      'قيّم أعراضك مبدئياً وتعرف على التخصص الطبي المناسب ومتى يجب التوجه للطوارئ عبر مساعد الفرز الذكي في دوايا.',
  },
  '/body-map': {
    title: 'خريطة الجسم التفاعلية للأعراض والتخصصات الطبية | دوايا',
    description:
      'حدد موضع الألم على خريطة الجسم التفاعلية للحصول على إرشادات طبية موثوقة ومعرفة التخصص المناسب عبر دوايا.',
  },
  '/pharmacy-portal': {
    title: 'بوابة الصيدليات الشريكة وكشف الحساب الرسمي | دوايا',
    description:
      'إدارة طلبات وروشتات الصيدلية، استخراج كشف الحساب والمبيعات الرسمي بعد المرتجعات، وإرسال أكواد الخصم لأكثر 10 عملاء عبر بوابة دوايا.',
  },
  '/articles': {
    title: 'المقالات الطبية والتوعية الدوائية الموثوقة | دوايا',
    description:
      'مقالات طبية مبسطة حول الاستخدام الآمن للمضادات الحيوية، أدوية الأمراض المزمنة، وصحة الأسرة على منصة دوايا.',
  },
};

function upsertMeta(selector: string, attrName: string, attrVal: string, content: string) {
  let el = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrVal);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export default function RouteSeoManager() {
  const location = useLocation();

  useEffect(() => {
    const pathname = location.pathname || '/';
    let entry = ROUTE_SEO_MAP[pathname];

    if (!entry) {
      if (pathname.startsWith('/medicine/')) {
        const slug = decodeURIComponent(pathname.replace('/medicine/', '')).replace(/-/g, ' ');
        entry = {
          title: `سعر وبدائل وجرعة ${slug} في مصر | دوايا`,
          description: `تعرف على السعر المحدث، المادة الفعالة، البدائل المتوفرة، دواعي الاستعمال، والتحذيرات لدواء ${slug} في مصر عبر منصة دوايا.`,
        };
      } else {
        entry = ROUTE_SEO_MAP['/'];
      }
    }

    document.title = entry.title;
    // The canonical has to be the live URL of the page it is on. window.location.origin is
    // whichever host actually served it (production, a preview deployment, or a custom
    // domain later), so it can never point at a URL that 404s.
    const origin = typeof window !== 'undefined' ? window.location.origin : BASE_ORIGIN;
    // /partners and /pharmacies render the same directory; the canonical keeps the
    // duplicate route from competing with the one in the sitemap.
    const canonicalPath = CANONICAL_OVERRIDES[pathname] || (pathname === '/' ? '/' : pathname);
    const canonicalUrl = `${origin}${canonicalPath}`;

    upsertMeta('meta[name="description"]', 'name', 'description', entry.description);
    upsertMeta('meta[property="og:title"]', 'property', 'og:title', entry.title);
    upsertMeta('meta[property="og:description"]', 'property', 'og:description', entry.description);
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', entry.title);
    upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', entry.description);

    let canonicalEl = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);

    // Medicine pages: the title and description must carry the drug name, not the id.
    if (pathname.startsWith('/medicine/')) {
      const medicineId = decodeURIComponent(pathname.slice('/medicine/'.length));
      let alive = true;
      ensureDawayaDatabaseLoaded()
        .then(() => {
          if (!alive) return;
          const item = findDawayaIndexItemSync(medicineId);
          const name = (item && (item.a || item.n)) || '';
          if (!name) return;
          const medTitle = `سعر وبدائل ${name} في مصر | دوايا`;
          const medDesc = `سعر ${name} في مصر، المادة الفعالة، البدائل المتوفرة بنفس التركيز، دواعي الاستعمال والتحذيرات. أسعار الأدوية في مصر محدثة على منصة دوايا.`;
          document.title = medTitle;
          upsertMeta('meta[property="og:title"]', 'property', 'og:title', medTitle);
          upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', medTitle);
          upsertMeta('meta[name="description"]', 'name', 'description', medDesc);
          upsertMeta('meta[property="og:description"]', 'property', 'og:description', medDesc);
          upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', medDesc);
        })
        .catch(() => {
          /* the slug-based title from ROUTE_SEO_MAP stays as the fallback */
        });
      return () => {
        alive = false;
      };
    }
  }, [location.pathname]);

  return null;
}

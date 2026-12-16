import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
// Plain ESM shared with the Pages Function in functions/_seo/routes.js, so the server
// head and the client head read one map. The shape is asserted below. (A .d.ts cannot
// live beside it: the Pages Functions bundler compiles every file under functions/,
// and a declaration file is not valid JavaScript.)
// @ts-ignore
import { CANONICAL_OVERRIDES as RAW_CANONICAL_OVERRIDES, ROUTE_SEO as RAW_ROUTE_SEO, isKnownAppRoute, PRIVATE_PREFIXES as RAW_PRIVATE_PREFIXES } from './functions/_seo/routes.js';
import { ensureDawayaDatabaseLoaded, findDawayaIndexItemSync } from './dawayaDrugDatabaseService';

interface SeoEntry {
  title: string;
  description: string;
}

const ROUTE_SEO = RAW_ROUTE_SEO as Record<string, SeoEntry>;
const CANONICAL_OVERRIDES = RAW_CANONICAL_OVERRIDES as Record<string, string>;
const PRIVATE_PREFIXES = RAW_PRIVATE_PREFIXES as string[];

const BASE_ORIGIN = 'https://dawaya.online';

function upsertMeta(selector: string, attrName: string, attrVal: string, content: string) {
  let el = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrVal);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function applyMeta(title: string, description: string, canonicalUrl: string) {
  document.title = title;
  upsertMeta('meta[name="description"]', 'name', 'description', description);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', description);
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
}

/**
 * Keeps the head right as the app navigates.
 *
 * The route titles live in functions/_seo/routes.js, the same map the Pages
 * Function reads, so the title a crawler sees in the HTML and the title the app
 * sets after it loads cannot drift apart. A /medicine/<id> page arrives from the
 * server with its own title, description and structured data; that one is left
 * alone, and only a client-side move to a different medicine re-derives it.
 */
export default function RouteSeoManager() {
  const location = useLocation();

  useEffect(() => {
    const pathname = location.pathname || '/';
    // The canonical has to be the live URL of the page it is on. window.location.origin is
    // whichever host actually served it (production, a preview deployment, or a custom
    // domain later), so it can never point at a URL that 404s.
    const origin = typeof window !== 'undefined'? window.location.origin : BASE_ORIGIN;
    // /partners redirects to /pharmacies (the directory in the sitemap);
    // the canonical override is kept for any copy served before the redirect.
    const canonicalPath = CANONICAL_OVERRIDES[pathname] || (pathname === '/'? '/': pathname);
    const canonicalUrl = `${origin}${canonicalPath}`;

    let canonicalEl = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);

    const html = document.documentElement;
    if (html.dataset.ssr === 'medicine'&& html.dataset.ssrPath === pathname) return;

    if (pathname.startsWith('/medicine/')) {
      const slug = decodeURIComponent(pathname.slice('/medicine/'.length)).replace(/-/g, ' ');
      applyMeta(
        `سعر وبدائل ${slug} في مصر | داويا`,
        `تعرف على السعر المحدث، المادة الفعالة، البدائل المتوفرة، دواعي الاستعمال، والتحذيرات لدواء ${slug} في مصر عبر منصة داويا.`,
        canonicalUrl,
      );
      const medicineId = decodeURIComponent(pathname.slice('/medicine/'.length));
      let alive = true;
      ensureDawayaDatabaseLoaded()
        .then(() => {
          if (!alive) return;
          const item = findDawayaIndexItemSync(medicineId);
          const name = (item && (item.a || item.n)) || '';
          if (!name) return;
          applyMeta(
            `سعر وبدائل ${name} في مصر | داويا`,
            `سعر ${name} في مصر، المادة الفعالة، البدائل المتوفرة بنفس التركيز، دواعي الاستعمال والتحذيرات. أسعار الأدوية في مصر محدثة على منصة داويا.`,
            canonicalUrl,
          );
        })
        .catch(() => {
          /* the slug-based title stays as the fallback */
        });
      return () => {
        alive = false;
      };
    }

    if (!isKnownAppRoute(pathname)) {
      // Real 404 (the server answers 404 too): own title, noindex, and no
      // home-page metadata pretending this URL is the home page.
      applyMeta(
        'الصفحة غير موجودة (404) | داويا',
        'هذه الصفحة غير موجودة على منصة داويا. ابحث في دليل الأدوية والأسعار أو ارجع للصفحة الرئيسية.',
        canonicalUrl,
      );
      upsertMeta('meta[name="robots"]', 'name', 'robots', 'noindex, follow');
      return;
    }
    const isPrivate = PRIVATE_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    const robotsEl = document.head.querySelector('meta[name="robots"]');
    if (!isPrivate && robotsEl && (robotsEl.getAttribute('content') || '').includes('noindex')) {
      robotsEl.setAttribute('content', 'index, follow');
    }
    const entry = ROUTE_SEO[pathname] || ROUTE_SEO['/'];
    if (entry) applyMeta(entry.title, entry.description, canonicalUrl);
  }, [location.pathname]);

  return null;
}

/**
 * Brand pages: one URL carries a whole brand family instead of one thin page per
 * pack size.
 *
 * The server renders these pages from functions/_seo/brandPages/, reading the
 * same two JSON files this config points at, so the client and the crawler show
 * the same content. The redirects here mirror BRAND_REDIRECTS on the server: a
 * crawler gets a 301 from the Function, and a visitor who reaches a folded URL
 * by in-app navigation gets the same move from the router.
 */
export type BrandPageConfig = {
  /** The family page heading, kept in step with the JSON the page fetches. */
  h1: string;
  editorialUrl: string;
  familyUrl: string;
};

export const BRAND_REDIRECTS: Record<string, string> = {
  'eg-11247': 'eg-11246',
  'eg-11248': 'eg-11246',
};

export const BRAND_PAGES: Record<string, BrandPageConfig> = {
  'eg-11246': {
    h1: 'تلفاست: الأسعار والجرعات والبدائل في مصر',
    editorialUrl: '/data/brand-pages/telfast.json',
    familyUrl: '/data/ssr/family-fexofenadine.json',
  },
};

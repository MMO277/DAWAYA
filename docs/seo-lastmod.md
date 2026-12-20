# Sitemap lastmod pipeline

Medicine sitemap `<lastmod>` must reflect the last real change to a record —
content corrections included, not only price updates.

- `scripts/content-updated.json` maps medicine id → last content-change date
  (Africa/Cairo, `YYYY-MM-DD`). It is maintained by
  `scripts/bump_content_updated.mjs`.
- `npm run seo:refresh` (also `prebuild`) runs, in order:
  1. `bump_content_updated.mjs --from-working-tree` — diffs chunk records
     against `HEAD` and stamps every changed record id with today's Cairo
     date. A clean tree (CI build after commit) is a no-op.
  2. `build_ssr_medicines.mjs` — SSR `upd` = max(`lastPriceUpdate`,
     content-updated date).
  3. `build_sitemaps.mjs` — sitemap `<lastmod>` from SSR `upd`.

## Correction batch publish checklist

1. Apply the batch to `public/data/chunks/*` (and search index as usual).
2. Run `npm run seo:refresh` **before committing** so changed records get
   stamped and SSR + sitemap regenerate from the corrected data.
3. Commit chunk changes **together with** `scripts/content-updated.json`,
   `public/data/ssr/*`, and `public/sitemap-medicines.xml`.
4. Build/publish, then verify live: sitemap dates for corrected ids and a
   medicine page returning 200 with full SSR content.

Never stamp a date without a record-level diff or an explicit `--ids` list
from the batch's apply summary. Backfill of already-published batches uses
`--from-commits <range>` (record diff per commit, Cairo commit date) or the
batch apply-summary record lists with their publish dates.

/**
 * The one place catalogue counts are stated.
 *
 * The search index file holds 26,597 rows, but 25 of them are hand-added
 * skincare rows (`eg-skin-*`) that are not part of the medicine catalogue.
 * The catalogue itself — the `eg-<number>` records from eg_drugs.csv, the
 * chunk files, and the sitemap — is 26,572 medicines. Pages quoted both
 * numbers (26,572 on the home page, 26,597 in placeholders and the admin
 * tab), which read as two different databases.
 *
 * Where a count can be derived from loaded data, derive it
 * (countCatalogueRecords / the import report) instead of using these
 * constants; they exist for static copy that renders before data loads.
 * Keep them in step with public/data/dawaya_import_report.json.
 */
export const CATALOGUE_MEDICINE_COUNT = 26572;
export const CATALOGUE_MEDICINE_COUNT_LABEL = '26,572';
/** Search-index rows: 26,572 medicines + 25 skincare rows. */
export const CATALOGUE_INDEX_ROW_COUNT = 26597;
/**
 * Canonical medicine-page URLs in the sitemap / medicines index:
 * 26,597 rows minus eg-11247/eg-11248, whose pack URLs redirect to the
 * Telfast brand page. 26,572 (medicines) / 26,597 (index rows) /
 * 26,595 (canonical pages) are three views of the same catalogue —
 * never quote one where another is meant.
 */
export const CATALOGUE_CANONICAL_PAGE_COUNT = 26595;
/** verifiedBarcodesCount in the import report. */
export const CATALOGUE_BARCODE_COUNT = 10527;
export const CATALOGUE_BARCODE_COUNT_LABEL = '10,527';
/** uniqueActiveIngredientCombinations in the import report. */
export const CATALOGUE_INGREDIENT_COMBINATIONS = 8991;
/** uniqueManufacturersCount in the import report. */
export const CATALOGUE_MANUFACTURER_COUNT = 5303;

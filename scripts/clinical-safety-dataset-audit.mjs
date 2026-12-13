import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const chunksDir = path.join(root, 'public', 'data', 'chunks');
const files = fs.readdirSync(chunksDir)
  .filter((name) => /^meds_chunk_\\d+\\.json$/.test(name))
  .sort((a, b) => Number(a.match(/\\d+/)[0]) - Number(b.match(/\\d+/)[0]));

const keys = ['highBloodPressure', 'diabetes', 'pregnancy', 'lactation', 'kidney', 'liver', 'heart'];
const stats = {
  generatedAt: new Date().toISOString(),
  chunkFiles: files.length,
  totalRecords: 0,
  verificationStatus: {},
  warningFlags: {
    recordsWithFlagsObject: 0,
    recordsMissingFlagsObject: 0,
    recordsAllSevenFalse: 0,
    recordsAtLeastOneTrue: 0,
    recordsWithNonBooleanFlag: 0,
    trueByCondition: Object.fromEntries(keys.map((key) => [key, 0])),
  },
  sourceQuality: {
    recordsWithReferenceSources: 0,
    recordsWithoutReferenceSources: 0,
    recordsWithOnlyGenericLandingPageSources: 0,
    recordsWithProductSpecificLookingSourceUrl: 0,
    verifiedRecordsWithNoReferenceSources: 0,
    verifiedRecordsWithOnlyGenericLandingPageSources: 0,
  },
  identityAndCompleteness: {
    missingActiveIngredients: 0,
    missingStrength: 0,
    missingDosageForm: 0,
    missingRoute: 0,
    verifiedRecordsWithOneOrMoreMissingIdentityFields: 0,
    recordsWhereMatchedFdaIngredientsExactlyCopiesActiveIngredients: 0,
    recordsWithMissingFieldsArrayNonEmpty: 0,
  },
  examples: {
    allFalseFlagRecords: [],
    verifiedGenericSourceRecords: [],
    missingIdentityRecords: [],
  },
};

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
function isGenericLandingUrl(raw) {
  if (!hasText(raw)) return true;
  try {
    const u = new URL(raw);
    const p = u.pathname.replace(/\\/+$/, '');
    return p === '' || p === '/' || p === '/druginformation.html' || p === '/';
  } catch {
    return true;
  }
}
function addExample(list, record, extra) {
  if (list.length < 10) list.push({
    id: record.id,
    brandNameEn: record.brandNameEn,
    genericName: record.genericName,
    ...extra,
  });
}

for (const file of files) {
  const fullPath = path.join(chunksDir, file);
  const records = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  if (!Array.isArray(records)) throw new Error(file + ' is not a JSON array');

  for (const r of records) {
    stats.totalRecords += 1;
    const status = r.verificationStatus || 'missing';
    stats.verificationStatus[status] = (stats.verificationStatus[status] || 0) + 1;

    const flags = r.warningsFlags;
    if (!flags || typeof flags !== 'object') {
      stats.warningFlags.recordsMissingFlagsObject += 1;
    } else {
      stats.warningFlags.recordsWithFlagsObject += 1;
      const values = keys.map((key) => flags[key]);
      if (values.some((v) => typeof v !== 'boolean')) stats.warningFlags.recordsWithNonBooleanFlag += 1;
      const allFalse = keys.every((key) => flags[key] === false);
      const anyTrue = keys.some((key) => flags[key] === true);
      if (allFalse) {
        stats.warningFlags.recordsAllSevenFalse += 1;
        addExample(stats.examples.allFalseFlagRecords, r, { verificationStatus: status });
      }
      if (anyTrue) stats.warningFlags.recordsAtLeastOneTrue += 1;
      for (const key of keys) if (flags[key] === true) stats.warningFlags.trueByCondition[key] += 1;
    }

    const sources = Array.isArray(r.referenceSources) ? r.referenceSources : [];
    if (sources.length) {
      stats.sourceQuality.recordsWithReferenceSources += 1;
      const allGeneric = sources.every((s) => isGenericLandingUrl(s?.url));
      if (allGeneric) {
        stats.sourceQuality.recordsWithOnlyGenericLandingPageSources += 1;
        if (status === 'verified') {
          stats.sourceQuality.verifiedRecordsWithOnlyGenericLandingPageSources += 1;
          addExample(stats.examples.verifiedGenericSourceRecords, r, { sources, verificationStatus: status });
        }
      } else {
        stats.sourceQuality.recordsWithProductSpecificLookingSourceUrl += 1;
      }
    } else {
      stats.sourceQuality.recordsWithoutReferenceSources += 1;
      if (status === 'verified') stats.sourceQuality.verifiedRecordsWithNoReferenceSources += 1;
    }

    const missingIdentity = [];
    if (!hasText(r.genericName) || (Array.isArray(r.activeIngredients) && r.activeIngredients.length === 0)) {
      stats.identityAndCompleteness.missingActiveIngredients += 1;
      missingIdentity.push('activeIngredients');
    }
    if (!hasText(r.strength)) {
      stats.identityAndCompleteness.missingStrength += 1;
      missingIdentity.push('strength');
    }
    if (!hasText(r.dosageForm)) {
      stats.identityAndCompleteness.missingDosageForm += 1;
      missingIdentity.push('dosageForm');
    }
    if (!hasText(r.route)) {
      stats.identityAndCompleteness.missingRoute += 1;
      missingIdentity.push('route');
    }
    if (status === 'verified' && missingIdentity.length) {
      stats.identityAndCompleteness.verifiedRecordsWithOneOrMoreMissingIdentityFields += 1;
      addExample(stats.examples.missingIdentityRecords, r, { missingIdentity, verificationStatus: status });
    }
    if (Array.isArray(r.activeIngredients) && Array.isArray(r.matchedFdaIngredients)
      && JSON.stringify(r.activeIngredients) === JSON.stringify(r.matchedFdaIngredients)) {
      stats.identityAndCompleteness.recordsWhereMatchedFdaIngredientsExactlyCopiesActiveIngredients += 1;
    }
    if (Array.isArray(r.missingFields) && r.missingFields.length) {
      stats.identityAndCompleteness.recordsWithMissingFieldsArrayNonEmpty += 1;
    }
  }
}

const summary = JSON.stringify(stats, null, 2);
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '\n## DAWAYA Clinical Safety Dataset Structural Audit\n\n```json\n' + summary + '\n```\n');
}

// Workflow revision trigger: include this dataset audit in the branch CI run.

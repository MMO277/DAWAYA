// Pure validation shared by the report form and its tests.
// The Firestore rules enforce the same bounds server-side; this module only
// gives the user a clear message before anything is written.

export const REPORT_CATEGORIES = [
  'price',
  'identity',
  'composition',
  'safety',
  'barcode',
  'availability',
  'other',
];

export const REPORT_STATUSES = [
  'new',
  'in_review',
  'corrected',
  'rejected',
  'needs_egyptian_label',
];

// Reviewer transitions. A corrected/rejected report is terminal in the queue:
// reopening means a new report, so the audit trail of the first decision stays.
export const REPORT_TRANSITIONS = {
  new: ['in_review', 'corrected', 'rejected', 'needs_egyptian_label'],
  in_review: ['corrected', 'rejected', 'needs_egyptian_label'],
  needs_egyptian_label: ['in_review', 'corrected', 'rejected'],
  corrected: [],
  rejected: [],
};

const MEDICINE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HTTPS_URL = /^https:\/\/[^\s<>"`]{3,500}$/;

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * Returns { ok, errors, value }. `value` is the exact field set written to
 * Firestore (minus reporterUid/status/timestamps, which the caller adds).
 * No email, phone or health details are part of a report by design.
 */
export function validateMedicineErrorReport(input = {}) {
  const value = {
    medicineId: clean(input.medicineId, 64),
    medicineName: clean(input.medicineName, 160),
    category: clean(input.category, 32),
    description: clean(input.description, 1000),
    suggestedCorrection: clean(input.suggestedCorrection, 1000),
    sourceUrl: clean(input.sourceUrl, 500),
  };
  const errors = [];
  if (value.medicineId && !MEDICINE_ID.test(value.medicineId)) errors.push('medicineId');
  if (value.medicineName.length < 2) errors.push('medicineName');
  if (!REPORT_CATEGORIES.includes(value.category)) errors.push('category');
  if (value.description.length < 10) errors.push('description');
  if (value.sourceUrl && !HTTPS_URL.test(value.sourceUrl)) errors.push('sourceUrl');
  return { ok: errors.length === 0, errors, value };
}

export function canTransitionReport(from, to) {
  return Boolean(REPORT_TRANSITIONS[from]?.includes(to));
}

export function validateReviewDecision(input = {}) {
  const status = clean(input.status, 32);
  const reviewNote = clean(input.reviewNote, 1000);
  const errors = [];
  if (!REPORT_STATUSES.includes(status) || status === 'new') errors.push('status');
  // A decision without a reason is not a review. The note is what the
  // reporter (and a later pharmacist) can audit.
  if (reviewNote.length < 5) errors.push('reviewNote');
  return { ok: errors.length === 0, errors, value: { status, reviewNote } };
}

import {
  addDoc,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  doc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
// @ts-ignore plain ESM core shared with node tests
import { validateMedicineErrorReport, validateReviewDecision, canTransitionReport } from './medicineErrorReportsCore.mjs';

export interface MedicineErrorReport {
  id: string;
  medicineId: string;
  medicineName: string;
  category: string;
  description: string;
  suggestedCorrection: string;
  sourceUrl: string;
  status: string;
  reporterUid: string;
  reviewNote?: string;
  reviewedByUid?: string;
  createdAt?: unknown;
  reviewedAt?: unknown;
}

const COLLECTION = 'medicineErrorReports';

export async function submitMedicineErrorReport(
  reporterUid: string,
  input: Record<string, unknown>,
): Promise<string> {
  const { ok, errors, value } = validateMedicineErrorReport(input);
  if (!ok) throw new Error(`invalid-report:${errors.join(',')}`);
  const ref = await addDoc(collection(db, COLLECTION), {
    ...value,
    status: 'new',
    reporterUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function listMyMedicineErrorReports(uid: string): Promise<MedicineErrorReport[]> {
  const snap = await getDocs(
    query(collection(db, COLLECTION), where('reporterUid', '==', uid), limit(50)),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MedicineErrorReport, 'id'>) }));
}

/**
 * Reviewer queue. Firestore rules restrict this read to the existing
 * reviewer/regional-manager/admin/owner roles. A pharmacist reviewer is granted the
 * reviewer role by the platform owner after their credentials are checked
 * outside the app; the app never invents or displays credentials.
 */
export async function listMedicineErrorReviewQueue(): Promise<MedicineErrorReport[]> {
  const snap = await getDocs(
    query(collection(db, COLLECTION), orderBy('createdAt', 'desc'), limit(50)),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MedicineErrorReport, 'id'>) }));
}

export async function reviewMedicineErrorReport(
  report: MedicineErrorReport,
  reviewerUid: string,
  input: Record<string, unknown>,
): Promise<void> {
  const { ok, errors, value } = validateReviewDecision(input);
  if (!ok) throw new Error(`invalid-review:${errors.join(',')}`);
  if (!canTransitionReport(report.status, value.status)) {
    throw new Error(`invalid-transition:${report.status}->${value.status}`);
  }
  await updateDoc(doc(db, COLLECTION, report.id), {
    status: value.status,
    reviewNote: value.reviewNote,
    reviewedByUid: reviewerUid,
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

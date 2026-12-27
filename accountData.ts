import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  type DocumentReference,
  type Query,
} from 'firebase/firestore';
import { db } from './firebase';
import { loadFirebaseStorage } from './firebaseStorage';
// @ts-ignore plain ESM core shared with node tests
import { serializeForExport, deletionBlockers, SHARED_WITH_PHARMACY_COLLECTIONS } from './accountDataCore.mjs';

const EXPORT_LIMIT = 500;

interface SectionResult {
  documents?: Array<{ id: string; data: unknown }>;
  document?: unknown;
  truncated?: boolean;
  error?: string;
}

async function readDocSection(reference: DocumentReference): Promise<SectionResult> {
  try {
    const snap = await getDoc(reference);
    return { document: snap.exists() ? serializeForExport(snap.data()) : null };
  } catch (err) {
    return { error: String((err as { code?: string })?.code || 'read-failed') };
  }
}

async function readQuerySection(q: Query): Promise<SectionResult> {
  try {
    const snap = await getDocs(q);
    return {
      documents: snap.docs.map((d) => ({ id: d.id, data: serializeForExport(d.data()) })),
      truncated: snap.docs.length >= EXPORT_LIMIT,
    };
  } catch (err) {
    return { error: String((err as { code?: string })?.code || 'read-failed') };
  }
}

const byField = (name: string, field: string, uid: string) =>
  query(collection(db, name), where(field, '==', uid), limit(EXPORT_LIMIT));

/**
 * Everything the signed-in user can read about themselves, as one JSON file
 * downloaded to their own device. Nothing is sent anywhere. Sections that
 * fail are named with their error code instead of silently omitted, and a
 * section capped at the export limit says so.
 */
export async function buildAccountExport(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
  providerData?: Array<{ providerId: string }>;
}) {
  const uid = user.uid;
  const sections: Record<string, SectionResult> = {};
  const jobs: Array<[string, Promise<SectionResult>]> = [
    ['profile', readDocSection(doc(db, 'users', uid))],
    ['customerProfile', readDocSection(doc(db, 'customerProfiles', uid))],
    ['passportShare', readDocSection(doc(db, 'passportShares', uid))],
    ['medicalDocuments', readQuerySection(query(collection(db, 'users', uid, 'medicalDocuments'), limit(EXPORT_LIMIT)))],
    ['reminders', readQuerySection(query(collection(db, 'users', uid, 'reminders'), limit(EXPORT_LIMIT)))],
    ['gameProgress', readQuerySection(query(collection(db, 'users', uid, 'gameProgress'), limit(EXPORT_LIMIT)))],
    ['notifications', readQuerySection(query(collection(db, 'users', uid, 'notifications'), limit(EXPORT_LIMIT)))],
    ['medicineErrorReports', readQuerySection(byField('medicineErrorReports', 'reporterUid', uid))],
    ['quizResults', readQuerySection(byField('quizResults', 'uid', uid))],
    ['familyLinksAsPatient', readQuerySection(byField('family_links', 'patientUid', uid))],
    ['familyLinksAsCaregiver', readQuerySection(byField('family_links', 'caregiverUid', uid))],
    ['familySchedulesAsPatient', readQuerySection(byField('family_med_schedules', 'patientUid', uid))],
    ['familySchedulesAsCaregiver', readQuerySection(byField('family_med_schedules', 'caregiverUid', uid))],
    // The user's own orders, Rx threads, chat and contact details. These are
    // private to the patient and the assigned pharmacy; exporting them to
    // the patient themselves does not widen that access.
    ['orders', readQuerySection(byField('commerceOrders', 'patientUid', uid))],
    ['prescriptionThreads', readQuerySection(byField('commerceRxThreads', 'patientUid', uid))],
    ['orderContacts', readQuerySection(byField('commerceOrderContacts', 'patientUid', uid))],
    ['orderChats', readQuerySection(byField('commerceOrderChats', 'patientUid', uid))],
    ['pharmacyInbox', readQuerySection(byField('commerceInbox', 'targetPatientUid', uid))],
  ];
  for (const [name, job] of jobs) sections[name] = await job;

  return {
    exportedAt: new Date().toISOString(),
    account: {
      uid,
      email: user.email,
      displayName: user.displayName,
      signInProviders: (user.providerData || []).map((p) => p.providerId),
    },
    note: 'DAWAYA account export. Sections with an error field could not be read; truncated sections are capped at 500 documents and the remainder can be requested from support@dawaya.online.',
    sections,
  };
}

export function downloadAccountExport(payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dawaya-account-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function countSharedRecords(uid: string): Promise<Record<string, number>> {
  const fields: Record<string, string> = {
    commerceOrders: 'patientUid',
    commerceRxThreads: 'patientUid',
    commerceOrderContacts: 'patientUid',
    commerceOrderChats: 'patientUid',
    commerceInbox: 'targetPatientUid',
  };
  const counts: Record<string, number> = {};
  for (const name of SHARED_WITH_PHARMACY_COLLECTIONS as string[]) {
    const snap = await getDocs(
      query(collection(db, name), where(fields[name], '==', uid), limit(1)),
    );
    counts[name] = snap.docs.length;
  }
  return counts;
}

async function deleteQueryDocs(q: Query): Promise<void> {
  const snap = await getDocs(q);
  for (const d of snap.docs) await deleteDoc(d.ref);
}

async function deleteStorageFolder(path: string): Promise<void> {
  const loaded = await loadFirebaseStorage();
  if (!loaded) return;
  const { storage, ref, listAll, deleteObject } = loaded;
  const listing = await listAll(ref(storage, path));
  for (const item of listing.items) await deleteObject(item);
  for (const prefix of listing.prefixes) await deleteStorageFolder(prefix.fullPath);
}

export type AccountDeletionResult =
  | { status: 'blocked-shared-records'; blockers: string[] }
  | { status: 'data-deleted' };

/**
 * Deletes the user's own Firestore/Storage data. The caller deletes the
 * Firebase Auth user afterwards, and only on 'data-deleted'.
 *
 * Fail-closed: any failed deletion throws before the auth user is touched,
 * so the user can sign in again and retry. If order/Rx/chat records shared
 * with a pharmacy exist, nothing is deleted and the caller routes the user
 * to support for server-side erasure/anonymisation — client rules deny
 * deleting those records for patient, pharmacy and admin alike.
 */
export async function deleteAccountData(uid: string): Promise<AccountDeletionResult> {
  const blockers = deletionBlockers(await countSharedRecords(uid)) as string[];
  if (blockers.length > 0) return { status: 'blocked-shared-records', blockers };

  for (const sub of ['medicalDocuments', 'reminders', 'gameProgress', 'notifications', 'auditLogs']) {
    await deleteQueryDocs(collection(db, 'users', uid, sub));
  }
  await deleteQueryDocs(collection(db, 'passportShares', uid, 'accessLogs'));
  await deleteQueryDocs(byField('medicineErrorReports', 'reporterUid', uid));
  await deleteQueryDocs(byField('quizResults', 'uid', uid));
  await deleteQueryDocs(byField('family_links', 'patientUid', uid));
  await deleteQueryDocs(byField('family_links', 'caregiverUid', uid));
  await deleteQueryDocs(byField('family_med_schedules', 'patientUid', uid));
  await deleteQueryDocs(byField('family_med_schedules', 'caregiverUid', uid));

  await deleteStorageFolder(`patient_documents/${uid}`);
  await deleteStorageFolder(`passport_photos/${uid}`);

  await deleteDoc(doc(db, 'customerProfiles', uid));
  await deleteDoc(doc(db, 'passportShares', uid));
  await deleteDoc(doc(db, 'users', uid));
  return { status: 'data-deleted' };
}

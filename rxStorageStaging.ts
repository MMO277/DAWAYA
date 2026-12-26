/**
 * Staging-only private Rx image upload (2026-12-26 track).
 *
 * Fail-closed by construction: unless this build is explicitly a
 * staging build (VITE_APP_ENV=staging + VITE_RX_STORAGE_STAGING=true)
 * AND the active Firebase project is the staging project AND a
 * storage bucket is configured, every call throws
 * RX_STORAGE_NOT_CONFIGURED before touching the network. Production
 * builds therefore cannot upload anywhere through this module, and
 * no UI imports it yet (no visual change anywhere).
 *
 * Path/metadata contract mirrors storage.rules rx_private:
 *   rx_private/{pharmacyId}/{patientUid}/{uuid}.{ext}
 *   customMetadata { ownerUid, pharmacyId, expiresAt } (<=24h)
 * Only the patient and the assigned pharmacy's clinical staff can
 * read it back; platform admin cannot. The returned value is the
 * storage path only — never a public download URL.
 */
import { appEnv, activeFirebaseConfig, hasStorageBucket } from './firebaseConfig';
import { loadFirebaseStorage } from './firebaseClient';

export const RX_STORAGE_STAGING_ENABLED: boolean =
  appEnv === 'staging'
  && (import.meta as any).env?.VITE_RX_STORAGE_STAGING === 'true'
  && activeFirebaseConfig?.projectId === 'dawaya-staging-962ea'
  && hasStorageBucket;

export const RX_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
const RX_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export class RxStorageNotConfiguredError extends Error {
  code = 'RX_STORAGE_NOT_CONFIGURED';
  constructor() {
    super('تخزين صور الروشتات لسه مش مهيأ في بيئة التجربة، فمفيش صورة اترفعت.');
  }
}

export async function uploadRxImageStaging(input: {
  pharmacyId: string;
  patientUid: string;
  file: File;
}): Promise<{ path: string; expiresAt: number }> {
  if (!RX_STORAGE_STAGING_ENABLED) throw new RxStorageNotConfiguredError();
  const { pharmacyId, patientUid, file } = input;
  if (!ID_RE.test(pharmacyId) || !ID_RE.test(patientUid)) {
    throw new Error('بيانات الرفع غير صالحة.');
  }
  const ext = RX_TYPES[file.type];
  if (!ext) throw new Error('نوع الصورة مش مدعوم، ارفع JPG أو PNG أو WebP.');
  if (!file.size || file.size > RX_UPLOAD_MAX_BYTES) {
    throw new Error('حجم الصورة أكبر من الحد المسموح (٤ ميجا).');
  }
  const loaded = await loadFirebaseStorage();
  if (!loaded) throw new RxStorageNotConfiguredError();
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  const path = `rx_private/${pharmacyId}/${patientUid}/${crypto.randomUUID()}.${ext}`;
  const ref = loaded.ref(loaded.storage, path);
  await loaded.uploadBytes(ref, file, {
    contentType: file.type,
    customMetadata: {
      ownerUid: patientUid,
      pharmacyId,
      expiresAt: String(expiresAt),
    },
  });
  return { path, expiresAt };
}

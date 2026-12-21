/**
 * On-demand Firebase Storage loader.
 * `firebase/storage` is a separate chunk fetched only when a signed-in user
 * actually uploads or deletes a file — never on homepage/boot.
 */
export async function loadFirebaseStorage() {
  const [{ app, configured, hasStorageBucket }, storageMod] = await Promise.all([
    import('./firebase'),
    import('firebase/storage'),
  ]);
  if (!configured || !app || !hasStorageBucket) return null;
  return { ...storageMod, storage: storageMod.getStorage(app) };
}

/**
 * Lazy Firebase SDK loader.
 *
 * Nothing here statically imports firebase/*: every loader dynamic-imports
 * exactly the product it needs, so the anonymous shell ships zero Firebase
 * SDK bytes and no firebase chunk is modulepreloaded. Callers trigger this
 * on login/account/cart/chat/admin intent, when the AuthModal opens, or at
 * idle when a previous session hint exists (see firebaseConfig.ts).
 *
 * The legacy synchronous module (firebase.ts, used by lazy route chunks
 * that pass `db`/`auth` straight into Firestore/Auth calls) initializes the
 * same default app; getApps()/getApp() plus the initializeFirestore
 * try/catch keep whichever path runs first authoritative.
 */
import { activeFirebaseConfig, configured } from './firebaseConfig';

export { configured };

type FirebaseAppModule = typeof import('firebase/app');
type FirebaseAuthModule = typeof import('firebase/auth');
type FirebaseFirestoreModule = typeof import('firebase/firestore');
type FirebaseStorageModule = typeof import('firebase/storage');

export interface FirebaseAppClient {
  appMod: FirebaseAppModule;
  app: ReturnType<FirebaseAppModule['initializeApp']>;
}
export interface FirebaseAuthClient extends FirebaseAppClient {
  authMod: FirebaseAuthModule;
  auth: ReturnType<FirebaseAuthModule['getAuth']>;
}
export interface FirebaseFirestoreClient extends FirebaseAppClient {
  firestoreMod: FirebaseFirestoreModule;
  db: ReturnType<FirebaseFirestoreModule['getFirestore']>;
}
export interface FirebaseClient extends FirebaseAuthClient, FirebaseFirestoreClient {}

let appPromise: Promise<FirebaseAppClient | null> | null = null;
let authPromise: Promise<FirebaseAuthClient | null> | null = null;
let firestorePromise: Promise<FirebaseFirestoreClient | null> | null = null;
let storagePromise: Promise<(FirebaseStorageModule & { storage: ReturnType<FirebaseStorageModule['getStorage']> }) | null> | null = null;

export function loadFirebaseApp(): Promise<FirebaseAppClient | null> {
  if (!configured || !activeFirebaseConfig) return Promise.resolve(null);
  if (!appPromise) {
    const config = activeFirebaseConfig;
    appPromise = import('firebase/app').then((appMod) => ({
      appMod,
      app: appMod.getApps().length === 0 ? appMod.initializeApp(config) : appMod.getApp(),
    }));
  }
  return appPromise;
}

export function loadFirebaseAuth(): Promise<FirebaseAuthClient | null> {
  if (!authPromise) {
    authPromise = Promise.all([loadFirebaseApp(), import('firebase/auth')]).then(
      ([base, authMod]) => (base ? { ...base, authMod, auth: authMod.getAuth(base.app) } : null),
    );
  }
  return authPromise;
}

export function loadFirebaseFirestore(): Promise<FirebaseFirestoreClient | null> {
  if (!firestorePromise) {
    firestorePromise = Promise.all([loadFirebaseApp(), import('firebase/firestore')]).then(
      ([base, firestoreMod]) => {
        if (!base) return null;
        let db: ReturnType<FirebaseFirestoreModule['getFirestore']>;
        try {
          db = firestoreMod.initializeFirestore(base.app, {
            localCache: firestoreMod.persistentLocalCache({
              tabManager: firestoreMod.persistentMultipleTabManager(),
            }),
          });
        } catch {
          // Already initialized (legacy firebase.ts ran first, or a second tab).
          db = firestoreMod.getFirestore(base.app);
        }
        return { ...base, firestoreMod, db };
      },
    );
  }
  return firestorePromise;
}

/** Auth + Firestore together, for screens that need both. */
export async function loadFirebaseClient(): Promise<FirebaseClient | null> {
  const [authClient, firestoreClient] = await Promise.all([
    loadFirebaseAuth(),
    loadFirebaseFirestore(),
  ]);
  if (!authClient || !firestoreClient) return null;
  return { ...authClient, ...firestoreClient };
}

/** Storage SDK: upload/delete intent only, never boot. */
export function loadFirebaseStorage() {
  if (!storagePromise) {
    storagePromise = Promise.all([loadFirebaseApp(), import('firebase/storage')]).then(
      ([base, storageMod]) => {
        if (!base || !activeFirebaseConfig?.storageBucket?.trim()) return null;
        return { ...storageMod, storage: storageMod.getStorage(base.app) };
      },
    );
  }
  return storagePromise;
}

/** True once any loader has started (used by tests/diagnostics). */
export function firebaseClientStarted(): boolean {
  return Boolean(appPromise || authPromise || firestorePromise || storagePromise);
}

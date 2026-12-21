/**
 * Legacy synchronous Firebase module for lazy route chunks only.
 *
 * Screens that pass `db`/`auth` straight into Firestore/Auth calls import
 * from here; because those screens are route-lazy (account/cart/chat/admin
 * and friends), the SDK chunks download with the screen that needs them.
 *
 * The anonymous shell must NEVER import this file: it statically pulls
 * firebase/app + firebase/auth + firebase/firestore (~700KB raw) into the
 * boot graph and modulepreload. Shell code imports `configured` and the
 * session hint from './firebaseConfig' (zero SDK) and loads the SDK on
 * intent via './firebaseClient'.
 */
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  Firestore,
} from 'firebase/firestore';
import { getAuth, Auth } from 'firebase/auth';
import { activeFirebaseConfig, configured } from './firebaseConfig';

export {
  appEnv,
  configured,
  hasStorageBucket,
  saveRuntimeFirebaseConfigFromText,
  validateFirebaseConfigObject,
} from './firebaseConfig';
export type { DawayaFirebaseConfig } from './firebaseConfig';

export const app: FirebaseApp | null =
  configured && activeFirebaseConfig
    ? getApps().length === 0
      ? initializeApp(activeFirebaseConfig)
      : getApp()
    : null;

function createPersistentFirestore(firebaseApp: FirebaseApp): Firestore {
  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    return getFirestore(firebaseApp);
  }
}

export const db: Firestore = (app ? createPersistentFirestore(app) : null) as unknown as Firestore;
export const auth: Auth = (app ? getAuth(app) : null) as unknown as Auth;

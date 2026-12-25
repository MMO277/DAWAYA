/**
 * Firebase configuration only — zero Firebase SDK imports.
 *
 * The anonymous shell (home / medicine / medicines) imports `configured`
 * from here, so this module must never pull firebase/app, firebase/auth or
 * firebase/firestore into the boot graph. The SDK itself is loaded lazily
 * by firebaseClient.ts on login/account/cart/chat/admin intent, on the
 * AuthModal opening, or immediately when a previous session hint exists.
 */

export interface DawayaFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

const RUNTIME_FIREBASE_CONFIG_KEY = 'dawaya_runtime_firebase_config_v1';

export const appEnv: 'development'| 'staging'| 'production'=
  (typeof import.meta !== 'undefined'&&
    (import.meta.env?.VITE_APP_ENV as 'development'| 'staging'| 'production')) ||
  'production';

// Default Web SDK Public Client Identifiers for DAWAYA (Project: dawaya-343f8)
// Can be disabled by setting VITE_DISABLE_DEFAULT_FIREBASE_CONFIG='true'
const DEFAULT_PUBLIC_WEB_CONFIG: DawayaFirebaseConfig = {
  apiKey: 'AIzaSyAO4QpSm9mKGoa9XLWogBDMvP6EfMxjwQU',
  authDomain: 'dawaya-343f8.firebaseapp.com',
  projectId: 'dawaya-343f8',
  storageBucket: 'dawaya-343f8.firebasestorage.app',
  messagingSenderId: '587128607410',
  appId: '1:587128607410:web:7664a329cb54eb17c9efab',
};

export function validateFirebaseConfigObject(
  candidate: Partial<DawayaFirebaseConfig> | null | undefined
): candidate is DawayaFirebaseConfig {
  if (!candidate || typeof candidate !== 'object') return false;
  const apiKey = typeof candidate.apiKey === 'string'? candidate.apiKey.trim() : '';
  const authDomain = typeof candidate.authDomain === 'string'? candidate.authDomain.trim() : '';
  const projectId = typeof candidate.projectId === 'string'? candidate.projectId.trim() : '';
  const appId = typeof candidate.appId === 'string'? candidate.appId.trim() : '';

  if (!apiKey.startsWith('AIza') || apiKey.length < 30) return false;
  if (!authDomain.includes('.') || authDomain.length < 6) return false;
  if (!/^[a-z0-9-]+$/i.test(projectId) || projectId.length < 4) return false;
  if (!appId.includes(':web:') && !appId.includes(':android:') && !appId.includes(':ios:')) {
    return false;
  }
  return true;
}

function loadSavedRuntimeFirebaseConfig(): DawayaFirebaseConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(RUNTIME_FIREBASE_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // The apiKey is never persisted (see save below). A saved config for the
    // default project reuses the baked-in public web identifier; a saved
    // config for any other project without a key is rejected.
    if (parsed && typeof parsed === 'object' && !parsed.apiKey &&
        parsed.projectId === DEFAULT_PUBLIC_WEB_CONFIG.projectId) {
      parsed.apiKey = DEFAULT_PUBLIC_WEB_CONFIG.apiKey;
    }
    return validateFirebaseConfigObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Parses, validates, and saves a Firebase Web configuration object from JSON or JS snippet text.
 * Returns true ONLY if all required fields (apiKey, authDomain, projectId, appId) are valid and saved.
 */
export function saveRuntimeFirebaseConfigFromText(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim();
  if (!trimmed) return false;

  const extractField = (key: string): string => {
    const regex = new RegExp(`["']?${key}["']?\\s*:\\s*["']([^"']+)["']`);
    const match = trimmed.match(regex);
    return match ? match[1].trim() : '';
  };

  let candidate: Partial<DawayaFirebaseConfig> | null = null;
  try {
    candidate = JSON.parse(trimmed);
  } catch {
    candidate = {
      apiKey: extractField('apiKey'),
      authDomain: extractField('authDomain'),
      projectId: extractField('projectId'),
      storageBucket: extractField('storageBucket'),
      messagingSenderId: extractField('messagingSenderId'),
      appId: extractField('appId'),
    };
  }

  if (!validateFirebaseConfigObject(candidate)) {
    return false;
  }

  const normalized: DawayaFirebaseConfig = {
    apiKey: candidate.apiKey.trim(),
    authDomain: candidate.authDomain.trim(),
    projectId: candidate.projectId.trim(),
    storageBucket: (candidate.storageBucket || `${candidate.projectId.trim()}.appspot.com`).trim(),
    messagingSenderId: (candidate.messagingSenderId || '').trim(),
    appId: candidate.appId.trim(),
  };

  if (typeof window !== 'undefined') {
    try {
      // Never persist the apiKey in clear text. Only the non-sensitive routing
      // fields are stored; on load, the default project's public web identifier
      // is restored from the baked-in config (other projects must come from env).
      const persistable = {
        authDomain: normalized.authDomain,
        projectId: normalized.projectId,
        storageBucket: normalized.storageBucket,
        messagingSenderId: normalized.messagingSenderId,
        appId: normalized.appId,
      };
      localStorage.setItem(RUNTIME_FIREBASE_CONFIG_KEY, JSON.stringify(persistable));
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

function resolveActiveFirebaseConfig(): DawayaFirebaseConfig | null {
  const runtimeSaved = loadSavedRuntimeFirebaseConfig();
  if (runtimeSaved) return runtimeSaved;

  const envConfig: Partial<DawayaFirebaseConfig> = {
    apiKey: typeof import.meta !== 'undefined'? import.meta.env?.VITE_FIREBASE_API_KEY : '',
    authDomain: typeof import.meta !== 'undefined'? import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN : '',
    projectId: typeof import.meta !== 'undefined'? import.meta.env?.VITE_FIREBASE_PROJECT_ID : '',
    storageBucket: typeof import.meta !== 'undefined'? import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET : '',
    messagingSenderId: typeof import.meta !== 'undefined'? import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID : '',
    appId: typeof import.meta !== 'undefined'? import.meta.env?.VITE_FIREBASE_APP_ID : '',
  };

  if (validateFirebaseConfigObject(envConfig)) {
    return envConfig;
  }

  const disableFallback =
    typeof import.meta !== 'undefined'&&
    import.meta.env?.VITE_DISABLE_DEFAULT_FIREBASE_CONFIG === 'true';

  if (disableFallback) {
    return null;
  }

  return validateFirebaseConfigObject(DEFAULT_PUBLIC_WEB_CONFIG)
    ? DEFAULT_PUBLIC_WEB_CONFIG
    : null;
}

export const activeFirebaseConfig = resolveActiveFirebaseConfig();
export const configured: boolean = Boolean(activeFirebaseConfig);


export const hasStorageBucket: boolean = Boolean(activeFirebaseConfig?.storageBucket?.trim());

const AUTH_HINT_KEY = 'dawaya_auth_hint_v1';

/** Remember (non-sensitive, boolean only) that this device had a session. */
export function setAuthSessionHint(active: boolean): void {
  try {
    if (active) localStorage.setItem(AUTH_HINT_KEY, '1');
    else localStorage.removeItem(AUTH_HINT_KEY);
  } catch { /* private mode */ }
}

/**
 * True when restoring a session is plausible: our own hint, a cached staff
 * role, or Firebase Auth's own persisted user key. Anonymous first visits
 * return false and never download the Auth/Firestore SDK.
 */
export function hasAuthSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(AUTH_HINT_KEY) === '1') return true;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || '';
      if (key.startsWith('firebase:authUser:') || key.startsWith('aa_cached_role_')) return true;
    }
    // Session-only persistence (rememberMe=false) lives in sessionStorage.
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i) || '';
      if (key.startsWith('firebase:authUser:')) return true;
    }
  } catch { /* storage unavailable */ }
  return false;
}

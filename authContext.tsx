import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from 'react';
import type { User } from 'firebase/auth';
import { configured, hasAuthSessionHint, setAuthSessionHint } from './firebaseConfig';
import {
  loadFirebaseAuth,
  loadFirebaseFirestore,
  type FirebaseAuthClient,
} from './firebaseClient';
import {
  clearBiometricLockBinding,
  isAndroidAppShell,
  registerBiometricFallbackHandler,
} from './biometricLock';

/**
 * Routes that need a real session answer on arrival. Everywhere else the
 * anonymous shell stays SDK-free: Auth/Firestore load on AuthModal open,
 * on a 'dawaya:need-auth' intent event (chat/cart/account taps), or at
 * idle when a previous session hint exists.
 */
const AUTH_ROUTE_RE =
  /^\/(login|account|cart|orders|shop|admin|dashboard|patient-dashboard|pharmacy-portal|pharmacy-dashboard|warehouse-portal|courier|family-care|passport|smart-passport|health-profile|tracker|assistant)(\/|$)/;

export function routeNeedsAuth(pathname: string): boolean {
  return AUTH_ROUTE_RE.test(pathname || '/');
}

/** Ask the provider to load the Auth SDK now (chat/cart/account intent). */
export function requestAuthClient(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('dawaya:need-auth'));
  }
}

export type AuthMode = 'login'| 'register'| 'forgot';
export type Role =
  | 'owner'
  | 'super_admin'
  | 'admin'
  | 'regional_manager'
  | 'reviewer'
  | 'editor'
  | 'chain_owner'
  | 'pharmacy_owner'
  | 'warehouse_owner'
  | 'pharmacy_manager'
  | 'pharmacist'
  | 'employee'
  | 'courier'
  | 'viewer'
  | 'customer'
  | 'user';

export const ROLES: Role[] = [
  'owner',
  'super_admin',
  'admin',
  'regional_manager',
  'reviewer',
  'editor',
  'chain_owner',
  'pharmacy_owner',
  'warehouse_owner',
  'pharmacy_manager',
  'pharmacist',
  'employee',
  'courier',
  'viewer',
  'customer',
];

export const STAFF_ADMIN_ROLES: Role[] = [
  'owner',
  'super_admin',
  'admin',
  'regional_manager',
  'reviewer',
  'editor',
  'chain_owner',
  'pharmacy_owner',
  'warehouse_owner',
  'pharmacy_manager',
  'pharmacist',
  'employee',
  'courier',
  'viewer',
];

export function isStaffOrAdminRole(role: Role | null | undefined): boolean {
  if (!role || role === 'customer'|| role === 'user') return false;
  return STAFF_ADMIN_ROLES.includes(role);
}

// Strict Platform Admin/Owner Guard: ONLY site owner & super_admin/admin may access /admin Dashboard
export const PLATFORM_ADMIN_ROLES: Role[] = ['owner', 'super_admin', 'admin'];

export function isPlatformAdminRole(role: Role | null | undefined): boolean {
  if (!role) return false;
  return PLATFORM_ADMIN_ROLES.includes(role);
}

export const GUEST_MODE_KEY = 'aa_guest_mode';
const ROLE_CACHE_PREFIX = 'aa_cached_role_';
export const SAVED_GOOGLE_ACCOUNTS_KEY = 'aa_saved_google_accounts_v1';

export interface SavedGoogleAccount {
  email: string;
  displayName: string;
  uid: string;
  photoURL?: string | null;
  lastUsedAt: number;
}

/**
 * Resolves a real Google Account Profile Photo URL for any Google email.
 */
export function resolveGoogleAvatarUrl(email: string, existingPhotoUrl?: string | null): string {
  if (
    existingPhotoUrl &&
    (existingPhotoUrl.startsWith('http://') ||
      existingPhotoUrl.startsWith('https://') ||
      existingPhotoUrl.startsWith('data:'))
  ) {
    return existingPhotoUrl;
  }
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return '';
  return ''; // Never send the user's email to an external avatar service.
}

export function formatDisplayNameFromEmail(email: string): string {
  const prefix = (email || '').split('@')[0] || 'Google User';
  const cleaned = prefix
    .replace(/[._-]+/g, ' ')
    .replace(/\d+$/g, '')
    .trim();
  if (!cleaned) return prefix;
  return cleaned
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

// Section 2 Security Fix: Removed deterministic email-derived password generation (computeFirebaseAppBridgeSecret)
// and public Firestore OAuth token bridge (getEmailBridgeDocId). Authentication strictly uses standard Firebase Auth.

export function getSavedDeviceGoogleAccounts(): SavedGoogleAccount[] {
  // Privacy & Security Fix: Never surface cached Google accounts publicly on the login screen.
  return [];
}

export function saveDeviceGoogleAccount(_account: SavedGoogleAccount): void {
  // Privacy & Security Fix: Do not persist public Google account lists in localStorage.
}

export function removeSavedDeviceGoogleAccount(_email: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(SAVED_GOOGLE_ACCOUNTS_KEY);
  } catch {
    /* ignore */
  }
}

export async function fetchCloudSyncedGoogleAccounts(): Promise<SavedGoogleAccount[]> {
  // Privacy & Security Fix: Never fetch or broadcast other users'Google accounts from Firestore.
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(SAVED_GOOGLE_ACCOUNTS_KEY);
    } catch {
      /* ignore */
    }
  }
  return [];
}

export function isGuestModeActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (
      sessionStorage.getItem(GUEST_MODE_KEY) === '1'||
      localStorage.getItem(GUEST_MODE_KEY) === '1'
    ) {
      return true;
    }
    if (typeof navigator !== 'undefined'&& navigator.onLine === false) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function setGuestModeActive(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      sessionStorage.setItem(GUEST_MODE_KEY, '1');
      localStorage.setItem(GUEST_MODE_KEY, '1');
    } else {
      sessionStorage.removeItem(GUEST_MODE_KEY);
      localStorage.removeItem(GUEST_MODE_KEY);
    }
  } catch {}
}

export interface NativePickedGoogleProfile {
  email: string;
  displayName?: string;
  photoURL?: string;
  idToken?: string;
  accessToken?: string;
  uid?: string;
}

export interface AuthContextType {
  user: User | null;
  role: Role | null;
  pharmacyId: string | null;
  warehouseId: string | null;
  roleStatus: string;
  loading: boolean;
  error: string | null;
  clearError: () => void;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
  register: (email: string, password: string, displayName?: string, rememberMe?: boolean) => Promise<void>;
  loginWithGoogle: (loginHintEmail?: string) => Promise<void>;
  loginWithNativeGoogleAccount: (profile: NativePickedGoogleProfile) => Promise<void>;
  activateAppBridgeNow: (hintEmail?: string) => Promise<boolean>;
  needsAppBridgeActivation: boolean;
  hasNativeGoogleAccountPicker: () => boolean;
  triggerNativeGoogleAccountPicker: () => Promise<string | null>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  requestPasswordResetOtp: (email: string) => Promise<{ mode: 'otp'; challengeToken: string } | { mode: 'link'}>;
  verifyPasswordResetOtp: (email: string, otp: string, newPassword: string, challengeToken: string) => Promise<void>;
  modalOpen: boolean;
  modalMode: AuthMode;
  openAuthModal: (mode?: AuthMode) => void;
  closeAuthModal: () => void;
  logoutModalOpen: boolean;
  openLogoutModal: () => void;
  closeLogoutModal: () => void;
  isGuest: boolean;
  authSlow: boolean;
  continueAsGuest: () => void;
  exitGuestMode: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  role: null,
  pharmacyId: null,
  warehouseId: null,
  roleStatus: '',
  loading: false,
  error: null,
  clearError: () => {},
  login: async () => {},
  register: async () => {},
  loginWithGoogle: async () => {},
  loginWithNativeGoogleAccount: async () => {},
  activateAppBridgeNow: async () => false,
  needsAppBridgeActivation: false,
  hasNativeGoogleAccountPicker: () => false,
  triggerNativeGoogleAccountPicker: async () => null,
  logout: async () => {},
  resetPassword: async () => {},
  requestPasswordResetOtp: async () => ({ mode: 'link'}),
  verifyPasswordResetOtp: async () => {},
  modalOpen: false,
  modalMode: 'login',
  openAuthModal: () => {},
  closeAuthModal: () => {},
  logoutModalOpen: false,
  openLogoutModal: () => {},
  closeLogoutModal: () => {},
  isGuest: false,
  authSlow: false,
  continueAsGuest: () => {},
  exitGuestMode: () => {},
});

export const useAuth = () => useContext(AuthContext);

export function translateAuthError(errCode: string, isAr = true): string {
  if (errCode === 'native/update-required') {
    return isAr
      ? 'نسخة التطبيق دي قديمة ومش بتدعم تسجيل الدخول بجوجل من جوه التطبيق. حدّث تطبيق دوايا لأحدث نسخة وجرب تاني.'
      : 'This app version is too old for in-app Google sign-in. Update the Dawaya app and try again.';
  }
  if (errCode.startsWith('native/google-')) {
    const reason = errCode.slice('native/google-'.length);
    const base = reason.startsWith('no-credential')
      ? (isAr
          ? 'مفيش حساب Google متاح على الموبايل. ضيف حساب Google من إعدادات الجهاز وجرب تاني.'
          : 'No Google account is available on this device. Add one in device settings and try again.')
      : (isAr
          ? 'تعذر تسجيل الدخول بحساب Google من التطبيق.'
          : 'Google sign-in from the app failed.');
    return base + '('+ reason + ')';
  }
  switch (errCode) {
    case 'auth/unconfigured':
      return isAr
        ? 'خدمة الحسابات السحابية غير مفعّلة في هذه النسخة (إعدادات Firebase غير متوفرة). يمكنك الاستمرار في استخدام كافة أدوات الموقع كزائر بكل أمان.'
        : 'Cloud accounts are not configured in this build. You can safely continue using all platform features as a guest.';
    case 'auth/invalid-email':
      return isAr ? 'صيغة البريد الإلكتروني غير صحيحة.': 'Invalid email address format.';
    case 'auth/user-not-found':
      return isAr ? 'الإيميل ده مش مسجل عندنا في دوايا. اتأكد من الإيميل أو اعمل حساب جديد.': 'This email is not registered with Dawaya. Check the email or create a new account.';
    case 'auth/google-only-account':
      return isAr ? 'الإيميل ده مسجل عندنا بحساب Google من غير كلمة مرور. سجل دخول بجوجل على طول.': 'This email is registered with Google sign-in and has no password. Sign in with Google instead.';
    case 'auth/client-rate-locked':
      return isAr
 ? 'تم إيقاف المحاولات مؤقتاً لمدة 30 ثانية لحماية الحساب من التخمين المتكرر. يرجى الانتظار قليلاً ثم المحاولة.'
 : 'Too many failed attempts. Locked for 30 seconds to protect your account.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return isAr ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.': 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return isAr ? 'هذا البريد الإلكتروني مسجل بالفعل. يرجى تسجيل الدخول بدلاً من ذلك.': 'This email is already registered. Please sign in instead.';
    case 'auth/weak-password':
      return isAr ? 'كلمة المرور ضعيفة. يُرجى استخدام 6 أحرف أو أرقام على الأقل.': 'Password is too weak. Please use at least 6 characters.';
    case 'auth/reset-unavailable':
      return isAr ? 'خدمة استعادة كلمة المرور مش متاحة دلوقتي، جرب تاني بعد شوية.': 'Password reset is unavailable right now. Please try again shortly.';
    case 'auth/too-many-requests':
      return isAr ? 'تم حظر المحاولات مؤقتاً لتكرار المحاولات الخاطئة. انتظر دقيقة ثم أعد المحاولة.': 'Too many unsuccessful attempts. Please wait a minute and try again.';
    case 'auth/network-request-failed':
      return isAr ? 'أنت الآن في وضع الأوفلاين (بدون إنترنت). يمكنك الضغط على "متابعة التصفح كزائر"لاستخدام كافة أدوات التطبيق فوراً بدون إنترنت!': 'You are currently offline. Tap "Continue as Guest"to use all platform features offline immediately!';
    case 'auth/requires-recent-login':
      return isAr ? 'يجب إعادة تسجيل الدخول لتنفيذ هذا الإجراء الأمني.': 'Please log in again to confirm this sensitive action.';
    case 'auth/popup-closed-by-user':
      return isAr ? 'تم إغلاق نافذة اختيار الحساب.': 'Account selector was closed.';
    case 'auth/popup-blocked':
      return isAr ? 'المتصفح منع النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة.': 'Popup was blocked by the browser. Please allow popups.';
    case 'auth/needs-one-time-web-bridge':
      return isAr
        ? 'لتشغيل نفس حسابك المسجل على الموقع داخل التطبيق بدون باسورد، اضغط الزر الأخضر بالأسفل لتأكيده بضغطة واحدة فقط.'
        : 'To use your exact website Google account inside the app without a password, tap the green button below once.';
    default:
      return isAr ? 'حدث خطأ في المصادقة. يُرجى إعادة المحاولة.': 'Authentication error occurred. Please try again.';
  }
}

let nativeGoogleIdTokenStash: { email: string; idToken: string } | null = null;

export type NativeGoogleCredentialResult =
  | { ok: true; email: string; idToken: string }
  | { ok: false; code: string; message: string };

/**
 * Official Credential Manager Google sheet (Android app). Shared by the
 * provider below and by sensitive-action reauthentication (account
 * deletion), so the app never needs a WebView popup for Google.
 */
export function requestAndroidGoogleCredential(): Promise<NativeGoogleCredentialResult> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve({ ok: false, code: 'unavailable', message: 'No window.' });
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bridge = (window as any).AndroidAlarmBridge;
    if (!bridge || typeof bridge.signInWithGoogleCredential !== 'function') {
      resolve({ ok: false, code: 'update-required', message: 'Shell has no Credential Manager.' });
      return;
    }
    let settled = false;
    const finish = (r: NativeGoogleCredentialResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(r);
    };
    const timer = window.setTimeout(
      () => finish({ ok: false, code: 'timeout', message: 'No response from Credential Manager' }),
      120000,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__onAndroidGoogleCredential = (raw: string) => {
      try {
        finish(JSON.parse(raw));
      } catch {
        finish({ ok: false, code: 'bad-response', message: String(raw).slice(0, 200) });
      }
    };
    try {
      if (!bridge.signInWithGoogleCredential()) {
        finish({ ok: false, code: 'start-failed', message: 'bridge returned false' });
      }
    } catch (e: any) {
      finish({ ok: false, code: 'start-failed', message: String(e?.message || e) });
    }
  });
}
// Once the player explicitly continues as a guest, a late auth answer must not replace their
// session mid-shift. In memory only, so a reload retries the account normally.
let guestSessionLocked = false;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [pharmacyId, setPharmacyId] = useState<string | null>(null);
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [roleStatus, setRoleStatus] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(
    () =>
      configured &&
      typeof window !== 'undefined' &&
      (hasAuthSessionHint() || routeNeedsAuth(window.location.pathname)),
  );
  const authClientRef = useRef<FirebaseAuthClient | null>(null);
  const authStartRef = useRef<Promise<FirebaseAuthClient | null> | null>(null);
  const authUnsubscribeRef = useRef<(() => void) | null>(null);
  // True when the auth answer is slow enough that the player should be offered a way out.
  const [authSlow, setAuthSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState<boolean>(() => true);
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<AuthMode>('login');
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [needsAppBridgeActivation, setNeedsAppBridgeActivation] = useState(false);

  useEffect(() => {
    try {
      localStorage.removeItem('aa_quick_google_user_v1');
      localStorage.removeItem(SAVED_GOOGLE_ACCOUNTS_KEY);
      localStorage.removeItem('dawaya_trusted_android_user_v1');
    } catch {}
  }, []);


  /**
   * Loads the Auth SDK and starts the session subscription exactly once.
   * Anonymous shell visits never call this; login/account/cart/chat/admin
   * intent, the AuthModal, an auth route, or an immediate session-hint restore do.
   */
  async function ensureAuthClient(): Promise<FirebaseAuthClient | null> {
    if (authClientRef.current) return authClientRef.current;
    if (!configured) {
      setLoading(false);
      setGuestModeActive(true);
      setIsGuest(true);
      return null;
    }
    if (!authStartRef.current) {
      setLoading(true);
      let authResolved = false;
      const slowTimer = window.setTimeout(() => {
        if (!authResolved) setAuthSlow(true);
      }, 4000);
      authStartRef.current = loadFirebaseAuth()
        .then((client) => {
          if (!client) {
            window.clearTimeout(slowTimer);
            setLoading(false);
            setGuestModeActive(true);
            setIsGuest(true);
            return null;
          }
          authClientRef.current = client;
          const { auth, authMod } = client;
          authUnsubscribeRef.current = authMod.onAuthStateChanged(auth, async (currentUser) => {
            authResolved = true;
            setAuthSlow(false);
            window.clearTimeout(slowTimer);
            if (guestSessionLocked) return;
            if (currentUser) {
              setAuthSessionHint(true);
              const providerPhoto =
                currentUser.photoURL ||
                currentUser.providerData?.find((p) => p?.photoURL)?.photoURL;
              const providerName =
                currentUser.displayName ||
                currentUser.providerData?.find((p) => p?.displayName)?.displayName ||
                formatDisplayNameFromEmail(currentUser.email || '');
              const enrichedPhoto = resolveGoogleAvatarUrl(currentUser.email || '', providerPhoto);
              if (!currentUser.photoURL && enrichedPhoto) {
                try {
                  Object.defineProperty(currentUser, 'photoURL', { value: enrichedPhoto, configurable: true });
                } catch {}
              }
              if (!currentUser.displayName && providerName) {
                try {
                  Object.defineProperty(currentUser, 'displayName', { value: providerName, configurable: true });
                } catch {}
              }
              setUser(currentUser);
              // Push: register this device's FCM token for order/chat
              // alerts (locked-phone notifications). Lazy + fire-and-forget;
              // never blocks sign-in and adds no UI.
              void import('./pushRegistration')
                .then((m) => m.registerPushForUser(currentUser as never))
                .catch(() => {});
              setGuestModeActive(false);
              setIsGuest(false);
              setModalOpen(false);
              setLoading(false);
              await syncUserRoleInBackground(currentUser.uid, currentUser);
              if (currentUser.email) {
                saveDeviceGoogleAccount({
                  email: currentUser.email.toLowerCase(),
                  displayName: providerName,
                  uid: currentUser.uid,
                  photoURL: enrichedPhoto,
                  lastUsedAt: Date.now(),
                });
                void syncGoogleBridgeToFirestore(currentUser);
              }
            } else {
              setAuthSessionHint(false);
              try { localStorage.removeItem('dawaya_trusted_android_user_v1'); } catch {}
              setUser(null);
              setRole(null);
              setPharmacyId(null);
              setWarehouseId(null);
              setRoleStatus('');
              setLoading(false);
              setGuestModeActive(true);
              setIsGuest(true);
            }
          });
          return client;
        })
        .catch(() => {
          window.clearTimeout(slowTimer);
          setLoading(false);
          setGuestModeActive(true);
          setIsGuest(true);
          authStartRef.current = null;
          return null;
        });
    }
    return authStartRef.current;
  }

  const syncGoogleBridgeToFirestore = async (
    firebaseUser: User,
    _oauthIdToken?: string | null,
    _oauthAccessToken?: string | null
  ): Promise<boolean> => {
    const email = firebaseUser.email?.trim().toLowerCase();
    if (!email) return false;

    const googlePhoto =
      firebaseUser.photoURL ||
      firebaseUser.providerData?.find((p) => p?.photoURL)?.photoURL ||
      resolveGoogleAvatarUrl(email);
    const googleName =
      firebaseUser.displayName ||
      firebaseUser.providerData?.find((p) => p?.displayName)?.displayName ||
      formatDisplayNameFromEmail(email);

    setNeedsAppBridgeActivation(false);

    // Save non-sensitive display metadata locally on this device only (never derive passwords or store tokens in Firestore)
    saveDeviceGoogleAccount({
      email,
      displayName: googleName,
      uid: firebaseUser.uid,
      photoURL: googlePhoto,
      lastUsedAt: Date.now(),
    });

    const profileWriteKey = `dawaya_profile_write_${firebaseUser.uid}`;
    const lastProfileWrite = Number(localStorage.getItem(profileWriteKey) || 0);
    if (configured && firebaseUser.uid && Date.now() - lastProfileWrite > 24 * 60 * 60 * 1000 && !firebaseUser.uid.startsWith('google_') && !firebaseUser.uid.startsWith('g_')) {
      localStorage.setItem(profileWriteKey, String(Date.now()));
      const firestoreClient = await loadFirebaseFirestore().catch(() => null);
      if (firestoreClient) {
        const { db, firestoreMod } = firestoreClient;
        firestoreMod.setDoc(
          firestoreMod.doc(db, 'customerProfiles', firebaseUser.uid),
        {
          uid: firebaseUser.uid,
          email,
          displayName: googleName,
          photoURL: googlePhoto,
          lastLoginAt: new Date().toISOString(),
        },
          { merge: true },
        ).catch(() => {});
      }

      // Privacy & Security Fix: Removed public verified_accounts_index writes.
    }

    return true;
  };

  const activateAppBridgeNow = async (hintEmail?: string): Promise<boolean> => {
    const client = await ensureAuthClient();
    if (!configured || !client) return false;
    const { auth, authMod } = client;
    const {
      setPersistence,
      browserLocalPersistence,
      signInWithPopup,
      signInWithCredential,
      reauthenticateWithCredential,
      reauthenticateWithPopup,
      GoogleAuthProvider,
      browserPopupRedirectResolver,
    } = authMod;
    try {
      await setPersistence(auth, browserLocalPersistence);

      // Inside the Android app there is no popup path at all: the official
      // Credential Manager sheet returns an ID token, and Firebase signs in
      // (or reauthenticates) with that credential. Old shells without
      // Credential Manager get a clear update message instead of a broken
      // WebView popup.
      if (isAndroidAppShell()) {
        if (!hasNativeCredentialManager()) {
          setError('native/update-required');
          return false;
        }
        const r = await requestNativeGoogleCredential();
        if (!r.ok) {
          if (r.code !== 'cancelled') {
            console.error('Google Credential Manager failed:', r.code, r.message);
            setError('native/google-' + r.code);
          }
          return false;
        }
        const credential = GoogleAuthProvider.credential(r.idToken);
        const sameAccount =
          auth.currentUser &&
          auth.currentUser.email?.trim().toLowerCase() === r.email.trim().toLowerCase() &&
          (!hintEmail || auth.currentUser.email?.toLowerCase() === hintEmail.toLowerCase());
        const cred = sameAccount
          ? await reauthenticateWithCredential(auth.currentUser, credential)
          : await signInWithCredential(auth, credential);
        if (cred.user) {
          setAuthSessionHint(true);
          await syncGoogleBridgeToFirestore(cred.user, r.idToken, undefined);
          setNeedsAppBridgeActivation(false);
          setGuestModeActive(false);
          setIsGuest(false);
          return true;
        }
        return false;
      }

      const provider = new GoogleAuthProvider();
      const targetEmail = hintEmail || auth.currentUser?.email || '';
      if (targetEmail) {
        provider.setCustomParameters({ login_hint: targetEmail.trim().toLowerCase() });
      } else {
        provider.setCustomParameters({ prompt: 'select_account'});
      }

      let cred;
      if (auth.currentUser && (!hintEmail || auth.currentUser.email?.toLowerCase() === hintEmail.toLowerCase())) {
        try {
          cred = await reauthenticateWithPopup(auth.currentUser, provider, browserPopupRedirectResolver);
        } catch {
          cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
        }
      } else {
        cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
      }

      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      if (cred.user) {
        await syncGoogleBridgeToFirestore(cred.user, oauthCred?.idToken, oauthCred?.accessToken);
        setNeedsAppBridgeActivation(false);
        return true;
      }
    } catch (err) {
      console.warn('Could not activate app bridge:', err);
    }
    return false;
  };

  const syncUserRoleInBackground = async (uid: string, currentUser?: User | null) => {
    const cleanUserEmail = currentUser?.email?.trim().toLowerCase() || '';
    try {
      const cachedR = localStorage.getItem(ROLE_CACHE_PREFIX + uid) as Role | null;
      if (cachedR && isStaffOrAdminRole(cachedR)) {
        setRole(cachedR);
        setRoleStatus('ok');
      } else if (cachedR === 'customer'|| cachedR === 'user') {
        localStorage.removeItem(ROLE_CACHE_PREFIX + uid);
        setRole(null);
      }
    } catch {}

    if (!configured) return;
    const firestoreClient = await loadFirebaseFirestore().catch(() => null);
    if (!firestoreClient) return;
    const { db, firestoreMod } = firestoreClient;
    try {
      const snap = await firestoreMod.getDoc(firestoreMod.doc(db, 'roles', uid));
      const roleDocEarly = snap.exists() ? snap.data() : null;
      // A suspended role document revokes stale custom claims too.
      if (roleDocEarly?.active === false) {
        setRole(null);
        setPharmacyId(null);
        setWarehouseId(null);
        setRoleStatus('suspended');
        try { localStorage.removeItem(ROLE_CACHE_PREFIX + uid); } catch {}
        return;
      }
      if (!snap.exists() && currentUser && typeof currentUser.getIdTokenResult === 'function') {
        const tokenResult = await currentUser.getIdTokenResult().catch(() => null);
        const claimRole = tokenResult?.claims?.role;
        if (typeof claimRole === 'string') {
          const r = claimRole.trim().toLowerCase() as Role;
          if (isStaffOrAdminRole(r)) {
            setRole(r);
            setRoleStatus('ok');
            try { localStorage.setItem(ROLE_CACHE_PREFIX + uid, r); } catch {}
            return;
          }
        }
      }

      if (!snap.exists()) {
        setRole(null);
        setPharmacyId(null);
        setRoleStatus('missing');
        try { localStorage.removeItem(ROLE_CACHE_PREFIX + uid); } catch {}
      } else {
        const roleDoc = snap.data();
        const raw = roleDoc.role;
        const boundPh = typeof roleDoc.pharmacyId === 'string'&& roleDoc.pharmacyId.trim() ? roleDoc.pharmacyId.trim() : null;
        const boundWh = typeof roleDoc.warehouseId === 'string'&& roleDoc.warehouseId.trim() ? roleDoc.warehouseId.trim() : null;
        setWarehouseId(boundWh);
        const r = typeof raw === 'string'? (raw.trim().toLowerCase() as Role) : null;
        if (r && isStaffOrAdminRole(r)) {
          setRole(r);
          setPharmacyId(boundPh);
          setRoleStatus('ok');
          try { localStorage.setItem(ROLE_CACHE_PREFIX + uid, r); } catch {}
        } else {
          setRole(null);
          setPharmacyId(null);
          setRoleStatus(r === 'customer'|| r === 'user'? 'missing': `invalid:${String(raw)}`);
          try { localStorage.removeItem(ROLE_CACHE_PREFIX + uid); } catch {}
        }
      }
    } catch (e) {
      setRoleStatus(`error:${(e as { code?: string }).code ?? 'offline'}`);
    }
  };

  useEffect(() => {
    void fetchCloudSyncedGoogleAccounts();
    if (!configured) {
      setLoading(false);
      setGuestModeActive(true);
      setIsGuest(true);
      return;
    }
    const onNeedAuth = () => { void ensureAuthClient(); };
    window.addEventListener('dawaya:need-auth', onNeedAuth);

    if (routeNeedsAuth(window.location.pathname) || hasAuthSessionHint()) {
      // Returning signed-in visitor: start Auth restore immediately (the
      // route-preload script already fetches its chunks in parallel when a
      // session hint exists). Waiting for idle made the header look signed
      // out for seconds even though the persisted session was intact.
      void ensureAuthClient();
    } else {
      // Anonymous shell: no SDK download at all.
      setLoading(false);
      setGuestModeActive(true);
      setIsGuest(true);
    }
    return () => {
      window.removeEventListener('dawaya:need-auth', onNeedAuth);
      // AuthProvider is the root provider: keep the single session
      // subscription for the app lifetime (a StrictMode remount must not
      // leave a started client with no listener).
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearError = () => setError(null);

  // Native biometric lock screen -> "الدخول بحساب جوجل": sign the saved
  // session out and open the normal Google sign-in. The native overlay
  // stays up until this finishes, so the session is never shown first.
  useEffect(() => {
    registerBiometricFallbackHandler(async () => {
      try {
        await logout();
      } catch {
        /* logout already surfaced its error; still show sign-in */
      }
      openAuthModal('login');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openAuthModal = (mode: AuthMode = 'login') => {
    void ensureAuthClient();
    setModalMode(mode);
    setError(null);
    setModalOpen(true);
  };

  const continueAsGuest = () => {
    guestSessionLocked = true;
    setGuestModeActive(true);
    setIsGuest(true);
    setModalOpen(false);
    setError(null);
    setAuthSlow(false);
    // Opens the progress gate for this session. A late auth answer is ignored above, so the
    // guest's work is never replaced mid-shift; a reload starts the normal account check again.
    setLoading(false);
  };

  const exitGuestMode = () => {
    setGuestModeActive(false);
    setIsGuest(false);
    try {
      sessionStorage.removeItem('aa_lamp_seen');
    } catch {}
    openAuthModal('login');
  };

  const closeAuthModal = () => {
    setModalOpen(false);
    setError(null);
    if (!user) {
      setGuestModeActive(true);
      setIsGuest(true);
    }
  };

  const openLogoutModal = () => {
    setError(null);
    setLogoutModalOpen(true);
  };

  const closeLogoutModal = () => {
    setLogoutModalOpen(false);
  };

  // Kept under its old exported name for AuthModal: it now means the shell
  // has the official Credential Manager Google sheet. The legacy
  // picker/token path is gone.
  const hasNativeGoogleAccountPicker = (): boolean => hasNativeCredentialManager();

  // Credential Manager sign-in (Android app, new shell). Resolves with an ID token or a visible failure.
  const requestNativeGoogleCredential = (): Promise<NativeGoogleCredentialResult> =>
    requestAndroidGoogleCredential();

  const hasNativeCredentialManager = (): boolean => {
    if (typeof window === 'undefined') return false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bridge = (window as any).AndroidAlarmBridge;
    return Boolean(bridge && typeof bridge.signInWithGoogleCredential === 'function');
  };

  const triggerNativeGoogleAccountPicker = async (): Promise<string | null> => {
    if (hasNativeCredentialManager()) {
      const r = await requestNativeGoogleCredential();
      if (r.ok) {
        nativeGoogleIdTokenStash = { email: r.email.trim().toLowerCase(), idToken: r.idToken };
        return r.email.trim();
      }
      if (r.code !== 'cancelled') {
        console.error('Google Credential Manager failed:', r.code, r.message);
        setError('native/google-'+ r.code);
      }
      return null;
    }
    setError('native/update-required');
    return null;
  };

  const loginWithNativeGoogleAccount = async (profile: NativePickedGoogleProfile) => {
    setError(null);
    const client = await ensureAuthClient();
    if (!configured || !client) {
      const code = 'auth/unconfigured';
      setError(code);
      throw new Error(code);
    }

    const { auth, authMod } = client;
    const {
      setPersistence,
      browserLocalPersistence,
      signInWithCredential,
      signInWithPopup,
      GoogleAuthProvider,
      browserPopupRedirectResolver,
    } = authMod;
    let rawEmail = (profile.email || '').trim();
    let nativeAccessToken = profile.accessToken;

    if (rawEmail.includes('|')) {
      const parts = rawEmail.split('|');
      rawEmail = parts[0].trim();
      if (parts[1] && !nativeAccessToken) {
        nativeAccessToken = parts[1].trim();
      }
    }

    const cleanEmail = rawEmail.toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('auth/invalid-email');
      throw new Error('auth/invalid-email');
    }

    await setPersistence(auth, browserLocalPersistence);

    // Credential Manager (new Android shell): ID token from the official Google sheet. No silent fallback.
    let credentialManagerToken: string | undefined;
    if (!profile.idToken && hasNativeCredentialManager()) {
      let stash = nativeGoogleIdTokenStash;
      nativeGoogleIdTokenStash = null;
      if (!stash || stash.email !== cleanEmail) {
        const r = await requestNativeGoogleCredential();
        if (!r.ok) {
          if (r.code !== 'cancelled') {
            console.error('Google Credential Manager failed:', r.code, r.message);
            const code = 'native/google-'+ r.code;
            setError(code);
            throw new Error(code);
          }
          return;
        }
        stash = { email: r.email.trim().toLowerCase(), idToken: r.idToken };
      }
      credentialManagerToken = stash.idToken;
      try {
        const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(credentialManagerToken));
        setAuthSessionHint(true);
        await syncGoogleBridgeToFirestore(cred.user, credentialManagerToken, undefined);
        setGuestModeActive(false);
        setIsGuest(false);
        closeAuthModal();
        return;
      } catch (credErr: any) {
        console.error('Firebase signInWithCredential failed:', credErr?.code, credErr?.message);
        const code = credErr?.code || 'auth/unknown';
        setError(code);
        throw credErr;
      }
    }

    if (profile.idToken || nativeAccessToken) {
      try {
        const credential = GoogleAuthProvider.credential(
          profile.idToken || null,
          nativeAccessToken || undefined
        );
        const cred = await signInWithCredential(auth, credential);
        setAuthSessionHint(true);
        await syncGoogleBridgeToFirestore(cred.user, profile.idToken, nativeAccessToken);
        setGuestModeActive(false);
        setIsGuest(false);
        closeAuthModal();
        return;
      } catch (credErr) {
        console.warn('Direct OAuth credential sign-in fallback:', credErr);
      }
    }

    // If already signed into Firebase with this exact email and a real Firebase UID, keep the real session!
    if (
      auth.currentUser &&
      auth.currentUser.email?.trim().toLowerCase() === cleanEmail &&
      !auth.currentUser.uid.startsWith('google_') &&
      !auth.currentUser.uid.startsWith('g_')
    ) {
      await syncGoogleBridgeToFirestore(auth.currentUser);
      await syncUserRoleInBackground(auth.currentUser.uid, auth.currentUser);
      setGuestModeActive(false);
      setIsGuest(false);
      closeAuthModal();
      return;
    }

    // Security Fix: Never fabricate an unverified client-side user session from email or Firestore index.
    // All sign-ins must authenticate through real Firebase OAuth tokens or Google Sign-In.

    // Inside the Android app there is no popup fallback: Credential Manager
    // above is the only Google path, and old shells must update.
    if (isAndroidAppShell()) {
      const code = hasNativeCredentialManager()
        ? 'auth/requires-google-verification'
        : 'native/update-required';
      setError(code);
      throw new Error(code);
    }

    // On Web Browser: standard Firebase Google OAuth popup
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ login_hint: cleanEmail });
      const popCred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
      setAuthSessionHint(true);
      const oauthCred = GoogleAuthProvider.credentialFromResult(popCred);
      await syncGoogleBridgeToFirestore(
        popCred.user,
        oauthCred?.idToken,
        oauthCred?.accessToken
      );
      await syncUserRoleInBackground(popCred.user.uid, popCred.user);
      setGuestModeActive(false);
      setIsGuest(false);
      closeAuthModal();
      return;
    } catch (oauthErr: any) {
      const errCode = oauthErr?.code || 'auth/requires-google-verification';
      setError(errCode);
      throw oauthErr;
    }
  };

  const login = async (email: string, password: string, rememberMe = true) => {
    setError(null);
    const client = await ensureAuthClient();
    if (!configured || !client) {
      const code = 'auth/unconfigured';
      setError(code);
      throw new Error(code);
    }
    const { auth, authMod } = client;
    const { setPersistence, browserLocalPersistence, browserSessionPersistence, signInWithEmailAndPassword } = authMod;
    // Brute-force protection: lock for 30s after 5 consecutive failed password attempts
    const lockUntil = Number(sessionStorage.getItem('dawaya_login_lock_until_v1') || '0');
    if (Date.now() < lockUntil) {
      const code = 'auth/client-rate-locked';
      setError(code);
      throw new Error(code);
    }
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      setAuthSessionHint(true);
      if (cred.user.email) {
        saveDeviceGoogleAccount({
          email: cred.user.email.toLowerCase(),
          displayName: cred.user.displayName || formatDisplayNameFromEmail(cred.user.email),
          uid: cred.user.uid,
          photoURL: resolveGoogleAvatarUrl(cred.user.email, cred.user.photoURL),
          lastUsedAt: Date.now(),
        });
      }
      sessionStorage.removeItem('dawaya_login_fail_count_v1');
      sessionStorage.removeItem('dawaya_login_lock_until_v1');
      setGuestModeActive(false);
      setIsGuest(false);
      closeAuthModal();
    } catch (err: any) {
      const fails = Number(sessionStorage.getItem('dawaya_login_fail_count_v1') || '0') + 1;
      sessionStorage.setItem('dawaya_login_fail_count_v1', String(fails));
      if (fails >= 5) {
        sessionStorage.setItem('dawaya_login_lock_until_v1', String(Date.now() + 30000));
        sessionStorage.setItem('dawaya_login_fail_count_v1', '0');
      }
      const code = err?.code || 'auth/unknown';
      setError(code);
      throw err;
    }
  };

  const register = async (email: string, password: string, displayName = '', rememberMe = true) => {
    setError(null);
    const client = await ensureAuthClient();
    if (!configured || !client) {
      const code = 'auth/unconfigured';
      setError(code);
      throw new Error(code);
    }
    const { auth, authMod } = client;
    const { setPersistence, browserLocalPersistence, browserSessionPersistence, createUserWithEmailAndPassword, updateProfile } = authMod;
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      setAuthSessionHint(true);
      if (displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
        setUser({ ...cred.user, displayName: displayName.trim() } as User);
      }
      if (cred.user.email) {
        saveDeviceGoogleAccount({
          email: cred.user.email.toLowerCase(),
          displayName: displayName.trim() || formatDisplayNameFromEmail(cred.user.email),
          uid: cred.user.uid,
          photoURL: resolveGoogleAvatarUrl(cred.user.email, cred.user.photoURL),
          lastUsedAt: Date.now(),
        });
      }
      setGuestModeActive(false);
      setIsGuest(false);
      closeAuthModal();
    } catch (err: any) {
      const code = err?.code || 'auth/unknown';
      setError(code);
      throw err;
    }
  };

  const loginWithGoogle = async (loginHintEmail?: string) => {
    setError(null);
    const client = await ensureAuthClient();
    if (!configured || !client) {
      const code = 'auth/unconfigured';
      setError(code);
      throw new Error(code);
    }

    if (loginHintEmail && loginHintEmail.includes('@')) {
      await loginWithNativeGoogleAccount({ email: loginHintEmail });
      return;
    }

    if (isAndroidAppShell()) {
      // Credential Manager only inside the app. Cancel is a silent return,
      // a real failure already set a visible native/google-* error, and an
      // old shell gets the update message. Never a WebView popup, and never
      // auto-sign-in from a cloud-synced account list.
      if (!hasNativeCredentialManager()) {
        setError('native/update-required');
        throw new Error('native/update-required');
      }
      const pickedRaw = await triggerNativeGoogleAccountPicker();
      if (pickedRaw) {
        await loginWithNativeGoogleAccount({ email: pickedRaw });
      }
      return;
    }

    const { auth, authMod } = client;
    const { setPersistence, browserLocalPersistence, signInWithPopup, GoogleAuthProvider, browserPopupRedirectResolver } = authMod;
    try {
      await setPersistence(auth, browserLocalPersistence);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        prompt: 'select_account',
      });

      const cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
      setAuthSessionHint(true);
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);

      if (cred.user) {
        await syncGoogleBridgeToFirestore(
          cred.user,
          oauthCred?.idToken,
          oauthCred?.accessToken
        );
        if (cred.user.email) {
          saveDeviceGoogleAccount({
            email: cred.user.email.toLowerCase(),
            displayName: cred.user.displayName || formatDisplayNameFromEmail(cred.user.email),
            uid: cred.user.uid,
            photoURL: resolveGoogleAvatarUrl(cred.user.email, cred.user.photoURL),
            lastUsedAt: Date.now(),
          });
        }
      }
      setGuestModeActive(false);
      setIsGuest(false);
      closeAuthModal();
    } catch (err: any) {
      const code = err?.code || 'auth/unknown';
      setError(code);
      throw err;
    }
  };

  const logout = async () => {
    setError(null);
    // The next account on this phone must not inherit this one's lock.
    clearBiometricLockBinding();
    setGuestModeActive(false);
    setIsGuest(false);
    const client = authClientRef.current || (hasAuthSessionHint() ? await ensureAuthClient() : null);
    setAuthSessionHint(false);
    if (!configured || !client) {
      setUser(null);
      setRole(null);
      setRoleStatus('');
      return;
    }
    try {
      try { localStorage.removeItem('dawaya_trusted_android_user_v1'); } catch {}
      await client.authMod.signOut(client.auth);
      setUser(null);
    } catch (err: any) {
      console.error('Logout error:', err);
      const code = err?.code || 'auth/unknown';
      setError(code);
      throw err;
    }
  };

  const getAuthApiBase = () => {
    if (typeof window !== 'undefined' && window.location.hostname === 'dawaya.online') return '';
    return 'https://dawaya.online';
  };

  // Forgot-password goes through our server, which checks the email is
  // actually registered (with a password) before any reset link is sent.
  // Unregistered -> auth/user-not-found, shown plainly (owner decision).
  const sendResetLinkViaServer = async (cleanEmail: string) => {
    const resp = await fetch(`${getAuthApiBase()}/api/auth/password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail }),
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data?.ok) return;
    const code = data?.error === 'EMAIL_NOT_REGISTERED'
      ? 'auth/user-not-found'
      : data?.error === 'GOOGLE_ONLY_ACCOUNT'
        ? 'auth/google-only-account'
        : resp.status === 429
          ? 'auth/too-many-requests'
          : 'auth/reset-unavailable';
    setError(code);
    throw new Error(code);
  };

  const resetPassword = async (email: string) => {
    setError(null);
    if (!configured) {
      const code = 'auth/unconfigured';
      setError(code);
      throw new Error(code);
    }
    await sendResetLinkViaServer(email.trim().toLowerCase());
  };

  const requestPasswordResetOtp = async (
    email: string
  ): Promise<{ mode: 'otp'; challengeToken: string } | { mode: 'link' }> => {
    setError(null);
    if (!configured) {
      const code = 'auth/unconfigured';
      setError(code);
      throw new Error(code);
    }
    const cleanEmail = email.trim().toLowerCase();
    const resp = await fetch(`${getAuthApiBase()}/api/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail }),
    }).catch(() => null);
    const data = resp ? await resp.json().catch(() => ({})) : {};
    if (resp?.ok && data?.ok && data?.challengeToken) {
      return { mode: 'otp', challengeToken: String(data.challengeToken) };
    }
    if (data?.error === 'EMAIL_NOT_REGISTERED' || data?.error === 'GOOGLE_ONLY_ACCOUNT') {
      const code = data.error === 'EMAIL_NOT_REGISTERED'
        ? 'auth/user-not-found' : 'auth/google-only-account';
      setError(code);
      throw new Error(code);
    }
    if (resp?.status === 429) {
      const errCode = 'auth/too-many-requests';
      setError(errCode);
      throw new Error(errCode);
    }
    // OTP unavailable: server-checked reset link (never a direct client
    // send, so an unregistered email still gets told plainly).
    await sendResetLinkViaServer(cleanEmail);
    return { mode: 'link' };
  };

  const verifyPasswordResetOtp = async (
    email: string,
    otp: string,
    newPassword: string,
    challengeToken: string
  ) => {
    setError(null);
    const resp = await fetch(`${getAuthApiBase()}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json'},
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        otp: otp.trim(),
        newPassword,
        challengeToken,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.ok) {
      const errKey = String(data?.error || 'OTP_VERIFICATION_FAILED');
      setError(errKey);
      throw new Error(errKey);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authSlow,
        role,
        pharmacyId,
        warehouseId,
        roleStatus,
        loading,
        error,
        clearError,
        login,
        register,
        loginWithGoogle,
        loginWithNativeGoogleAccount,
        activateAppBridgeNow,
        needsAppBridgeActivation,
        hasNativeGoogleAccountPicker,
        triggerNativeGoogleAccountPicker,
        logout,
        resetPassword,
        requestPasswordResetOtp,
        verifyPasswordResetOtp,
        modalOpen,
        modalMode,
        openAuthModal,
        closeAuthModal,
        logoutModalOpen,
        openLogoutModal,
        closeLogoutModal,
        isGuest,
        continueAsGuest,
        exitGuestMode,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

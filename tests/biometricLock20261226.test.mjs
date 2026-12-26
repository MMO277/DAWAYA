import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const workflow = read('.github/workflows/build-apk.yml');
const auth = read('authContext.tsx');
const lock = read('biometricLock.ts');
const account = read('AccountPage.tsx');
const profileLock = read('profilePrivacyLock.tsx');
const buildMarker = read('buildMarker.ts');

test('native shell ships a real BiometricPrompt app lock', () => {
  for (const needle of [
    'androidx.biometric:biometric:1.1.0',
    'android.permission.USE_BIOMETRIC',
    'android.permission.USE_FINGERPRINT',
    'android.hardware.fingerprint" android:required="false"',
    'DawayaBiometricLock.java',
    'new BiometricPrompt(activity, executor',
    'BIOMETRIC_STRONG',
    'DEVICE_CREDENTIAL',
    'canAuthenticate',
    'DawayaBiometricBridge',
    'biometricStatus()',
    'setBiometricLockEnabled',
    'authenticateBiometric',
    '__onAndroidBiometricResult',
    '__dawayaBiometricFallbackGoogle',
    'biometricFallbackAcknowledged',
    'فتح بالبصمة',
    'الدخول بحساب جوجل',
    'RELOCK_AFTER_MS = 30000',
    'onCreateLock()',
    'onResumeLock()',
  ]) assert.ok(workflow.includes(needle), needle);
});

test('APK version and native level bumped for the biometric shell', () => {
  assert.match(workflow, /versionCode 30306/);
  assert.match(workflow, /versionName "3\.3\.6"/);
  assert.match(workflow, /gh release (?:view|upload|edit|create) v3\.3\.6/);
  assert.match(workflow, /DawayaAndroid\/3\.3\.6/);
  assert.match(workflow, /public int nativeLevel\(\) \{\s*return 3;/);
  assert.match(buildMarker, /REQUIRED_NATIVE_LEVEL = 3/);
});

test('legacy AccountManager Google path is gone from shell and web', () => {
  for (const banned of ['AccountManager', 'pickGoogleAccount', 'getGoogleTokenForEmail', '9001']) {
    assert.ok(!workflow.includes(banned), `workflow still has ${banned}`);
    assert.ok(!auth.includes(banned), `authContext still has ${banned}`);
  }
  assert.ok(!auth.includes('triggerLegacy'));
  assert.ok(!auth.includes('tryGetNativeTokenForEmail'));
  // The picker name now means Credential Manager.
  assert.match(auth, /hasNativeGoogleAccountPicker = \(\): boolean => hasNativeCredentialManager\(\)/);
});

test('no Google popup is reachable inside the Android app', () => {
  // loginWithGoogle: in-app branch returns before the popup code.
  const loginGoogle = auth.slice(auth.indexOf('const loginWithGoogle'));
  const inApp = loginGoogle.indexOf('if (isAndroidAppShell())');
  const popup = loginGoogle.indexOf('signInWithPopup');
  assert.ok(inApp > -1 && popup > inApp, 'loginWithGoogle in-app guard before popup');
  assert.match(loginGoogle.slice(inApp, popup), /return;\s*\}/);
  assert.match(loginGoogle, /native\/update-required/);

  // loginWithNativeGoogleAccount: popup only after the in-app throw.
  const loginNative = auth.slice(
    auth.indexOf('const loginWithNativeGoogleAccount'),
    auth.indexOf('const login = async'),
  );
  const guard = loginNative.indexOf('if (isAndroidAppShell())');
  const nativePopup = loginNative.indexOf('signInWithPopup(auth, provider');
  assert.ok(guard > -1 && nativePopup > guard, 'loginWithNativeGoogleAccount guard before popup');
  assert.match(loginNative.slice(guard, nativePopup), /throw new Error\(code\)/);

  // activateAppBridgeNow: Credential Manager in-app, popup on web only.
  const activate = auth.slice(
    auth.indexOf('const activateAppBridgeNow'),
    auth.indexOf('const syncUserRoleInBackground'),
  );
  const activateGuard = activate.indexOf('if (isAndroidAppShell())');
  const activatePopup = activate.indexOf('reauthenticateWithPopup(auth.currentUser');
  assert.ok(activateGuard > -1 && activatePopup > activateGuard);
  assert.match(activate, /reauthenticateWithCredential\(auth\.currentUser, credential\)/);
  assert.match(activate, /requestNativeGoogleCredential\(\)/);

  // Account deletion reauthentication: native credential in-app.
  assert.match(account, /requestAndroidGoogleCredential\(\)/);
  assert.match(account, /isAndroidAppShell\(\)/);
});

test('biometric lock never creates a Firebase session', () => {
  assert.ok(!/signInWith|signIn\(|createUser/.test(lock), 'biometricLock.ts must not sign in');
  assert.match(lock, /enableBiometricLock/);
  assert.match(lock, /disableBiometricLock/);
  assert.match(lock, /clearBiometricLockBinding/);
  assert.match(lock, /registerBiometricFallbackHandler/);
  // Confirming prompt before enabling/disabling.
  assert.match(lock, /authenticateBiometric\('تفعيل قفل البصمة'/);
  assert.match(lock, /authenticateBiometric\('إيقاف قفل البصمة'/);
  // Arabic errors, including lockout and removed fingerprint.
  for (const code of ['lockout', 'lockout-permanent', 'no-biometric', 'no-hardware', 'user-cancelled']) {
    assert.ok(lock.includes(`case '${code}'`), code);
  }
});

test('fallback signs out then opens Google sign-in; logout clears binding', () => {
  assert.match(auth, /registerBiometricFallbackHandler\(async \(\) => \{/);
  assert.match(auth, /await logout\(\);/);
  assert.match(auth, /openAuthModal\('login'\)/);
  const logout = auth.slice(auth.indexOf('const logout = async'));
  assert.match(logout.slice(0, 400), /clearBiometricLockBinding\(\)/);
});

test('toggle card hidden unless signed in, in-app, and biometric available', () => {
  assert.match(account, /hasBiometricBridge\(\)/);
  assert.match(account, /status\?\.available/);
  assert.match(account, /\{biometricAvailable && \(/);
  assert.match(account, /role="switch"/);
  assert.match(account, /قفل التطبيق بالبصمة/);
});

test('health profile lock uses native prompt in-app, WebAuthn only on web', () => {
  assert.match(profileLock, /hasBiometricBridge\(\)/);
  assert.match(profileLock, /authenticateBiometric\('فتح ملفك الصحي'/);
  assert.match(profileLock, /showBiometricButtons = !isAndroidAppShell\(\) \|\| nativeBiometricAvailable/);
  assert.match(profileLock, /\{showBiometricButtons && \(/);
  // Web path unchanged.
  assert.match(profileLock, /navigator\.credentials\.get/);
  assert.match(profileLock, /navigator\.credentials\.create/);
});

test('commerce stays closed and untouched by this change', () => {
  const store = read('dawayaCommerceStore.ts');
  assert.match(store, /acceptingOrders: false/);
  assert.ok(!workflow.includes('acceptingOrders'));
  assert.ok(!lock.includes('acceptingOrders'));
});

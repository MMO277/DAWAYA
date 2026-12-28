import { BUILD_MARKER } from './buildMarker';
import React, { useEffect, useState } from 'react';
import {
 EmailAuthProvider,
 GoogleAuthProvider,
 deleteUser,
 reauthenticateWithCredential,
 reauthenticateWithPopup,
 sendPasswordResetEmail,
 updatePassword,
 updateProfile,
} from 'firebase/auth';
import { auth } from './firebase';
import { requestAndroidGoogleCredential, useAuth } from './authContext';
import {
 biometricErrorMessageAr,
 biometricStatus,
 disableBiometricLock,
 enableBiometricLock,
 hasBiometricBridge,
 isAndroidAppShell,
} from './biometricLock';
import { Lang, SUPPORTED_LANGS, useLang } from './i18n';
import { useTheme } from './theme';
import {
 hydrateCustomerDeliveryProfile,
 saveCustomerDeliveryToAccount,
 startCustomerDeliveryProfileSync,
 useDawayaCommerce,
} from './dawayaCommerceStore';
import { UnslopIcon } from './UnslopIcons';
import PushNotificationsSettings from './PushNotificationsSettings';
import {
 AccountRoleSummary,
 SHORT_ID_ROLES_ENABLED,
 fetchOwnAccountCode,
} from './accountRolesClient';

const ROLE_LABELS_AR: Record<string, string> = {
 owner: 'مالك المنصة',
 super_admin: 'المدير العام',
 admin: 'أدمن المنصة',
 pharmacy_owner: 'صاحب صيدلية معتمد',
 pharmacist: 'صيدلي معتمد',
 warehouse_owner: 'صاحب مخزن أدوية',
 pharmacy_manager: 'مدير صيدلية',
 employee: 'موظف صيدلية',
 customer: 'مريض / عميل',
 courier: 'مندوب توصيل',
 user: 'مستخدم موثّق',
};

export default function AccountPage() {
 const { user, role, loading: authLoading, openLogoutModal, openAuthModal } = useAuth();
 const { lang, setLang } = useLang();
 const { preference, setPreference } = useTheme();
 const { state, updateState } = useDawayaCommerce();
 const isAr = lang === 'ar';

 const [displayName, setDisplayName] = useState(user?.displayName || '');
 const [phone, setPhone] = useState(state.customerPhone || '');
 const [address, setAddress] = useState(state.customerAddress || '');
 const [currentPassword, setCurrentPassword] = useState('');
 const [newPassword, setNewPassword] = useState('');
 const [showPass, setShowPass] = useState(false);
 const [savingProfile, setSavingProfile] = useState(false);
 const [savingPass, setSavingPass] = useState(false);
 const [toast, setToast] = useState('');
 const [errorMsg, setErrorMsg] = useState('');
 const [noticeTarget, setNoticeTarget] = useState<'profile' | 'password'>('profile');
 const [exporting, setExporting] = useState(false);
 const [deleting, setDeleting] = useState(false);
 const [deleteConfirm, setDeleteConfirm] = useState('');
 const [deletePassword, setDeletePassword] = useState('');
 const [dataMessage, setDataMessage] = useState('');
 const [accountCode, setAccountCode] = useState<AccountRoleSummary | null>(null);
 const [accountCodeLoading, setAccountCodeLoading] = useState(false);
 const [accountCodeError, setAccountCodeError] = useState('');
 const [accountCodeCopied, setAccountCodeCopied] = useState(false);
 const [biometricAvailable, setBiometricAvailable] = useState(false);
 const [biometricEnabled, setBiometricEnabled] = useState(false);
 const [biometricBusy, setBiometricBusy] = useState(false);
 const [biometricMessage, setBiometricMessage] = useState('');

 const notify = (msg: string, isErr = false, target: 'profile' | 'password' = 'profile') => {
 setNoticeTarget(target);
 if (isErr) {
 setErrorMsg(msg);
 setToast('');
 } else {
 setToast(msg);
 setErrorMsg('');
 }
 window.setTimeout(() => {
 setToast('');
 setErrorMsg('');
 }, 4200);
 };

 const notifyPass = (msg: string, isErr = false) => notify(msg, isErr, 'password');

 const noticeBox = (target: 'profile' | 'password') =>
 (toast || errorMsg) && noticeTarget === target ? (
 <div
 role="status"
 aria-live="polite"
 style={{
 background: errorMsg ? '#991B1B': '#3A2113',
 color: '#FFFFFF',
 padding: '10px 14px',
 borderRadius: '12px',
 fontWeight: 800,
 fontSize: '0.84rem',
 lineHeight: 1.6,
 textAlign: 'center',
 }}
 >
 {errorMsg || toast}
 </div>
 ) : null;

 const isPasswordProvider = Boolean(
 user?.providerData?.some((p) => p?.providerId === 'password')
 );

 // The phone number and the address live on the account, so they come back after
 // signing out, removing the account and adding it back, or on another device.
 useEffect(() => {
 startCustomerDeliveryProfileSync();
 if (user?.uid) void hydrateCustomerDeliveryProfile(user.uid);
 }, [user?.uid]);

 useEffect(() => {
 if (!SHORT_ID_ROLES_ENABLED || !user?.uid) return;
 let cancelled = false;
 setAccountCodeLoading(true);
 setAccountCodeError('');
 void fetchOwnAccountCode()
 .then((account) => { if (!cancelled) setAccountCode(account); })
 .catch((err) => {
 if (!cancelled) setAccountCodeError(err instanceof Error ? err.message : 'تعذر تحميل كود الحساب.');
 })
 .finally(() => { if (!cancelled) setAccountCodeLoading(false); });
 return () => { cancelled = true; };
 }, [user?.uid]);

 useEffect(() => {
 // Biometric app lock: only inside the Android app, only when the phone
 // actually has an enrolled fingerprint/face. Otherwise the card is hidden.
 if (!user?.uid || !hasBiometricBridge()) {
 setBiometricAvailable(false);
 return;
 }
 const status = biometricStatus();
 setBiometricAvailable(Boolean(status?.available));
 setBiometricEnabled(Boolean(status?.enabled && status?.uid === user.uid));
 }, [user?.uid]);

 useEffect(() => {
 if (!phone && state.customerPhone) setPhone(state.customerPhone);
 if (!address && state.customerAddress) setAddress(state.customerAddress);
 }, [state.customerPhone, state.customerAddress]);

 const handleSaveProfile = async () => {
 setSavingProfile(true);
 try {
 if (auth?.currentUser && displayName.trim() && displayName.trim() !== auth.currentUser.displayName) {
 await updateProfile(auth.currentUser, { displayName: displayName.trim() });
 }
 updateState((prev) => ({
 ...prev,
 customerPhone: phone.trim(),
 customerAddress: address.trim(),
 }));
 const uid = user?.uid || auth?.currentUser?.uid || '';
 const savedOnAccount = uid ? await saveCustomerDeliveryToAccount(uid, phone, address) : false;
 if (savedOnAccount) {
 notify(
 isAr
 ? 'تم حفظ بياناتك على حسابك — هتلاقي رقمك وعنوانك في أي جهاز تدخل منه.'
 : 'Saved to your account — your number and address will be there on any device you sign in from.'
 );
 } else {
 notify(
 isAr
 ? 'مقدرتش أحفظ بياناتك على حسابك، فاتحفظت على الجهاز ده بس. جرّب تاني.'
 : 'Could not save to your account, so this is kept on this device only. Try again.',
 true
 );
 }
 } catch (err) {
 console.error('[DAWAYA] profile save failed:', err);
 notify(isAr ? 'تعذر حفظ التعديلات حالياً. جرّب تاني.': 'Failed to save changes. Try again.', true);
 } finally {
 setSavingProfile(false);
 }
 };

 const handleToggleBiometricLock = async () => {
 if (!user?.uid || biometricBusy) return;
 setBiometricBusy(true);
 setBiometricMessage('');
 try {
 const result = biometricEnabled
 ? await disableBiometricLock()
 : await enableBiometricLock(user.uid);
 if (result.ok) {
 setBiometricEnabled(!biometricEnabled);
 setBiometricMessage(
 biometricEnabled
 ? (isAr ? 'اتوقف قفل البصمة. التطبيق هيفتح على طول من غير بصمة.' : 'Biometric lock is off. The app will open without a fingerprint.')
 : (isAr ? 'اتفعّل قفل البصمة. كل مرة تفتح التطبيق أو ترجعله بعد شوية هيطلب بصمتك أو قفل الموبايل، وتقدر دايمًا تدخل بحساب جوجل.' : 'Biometric lock is on. Opening the app will ask for your fingerprint or phone lock, and Google sign-in always remains available.')
 );
 } else if (result.code !== 'user-cancelled' && result.code !== 'negative-button') {
 setBiometricMessage(isAr ? biometricErrorMessageAr(result.code) : 'Could not confirm your fingerprint. Try again.');
 }
 } finally {
 setBiometricBusy(false);
 }
 };

 const handleUpdatePassword = async () => {
 if (!auth?.currentUser || !auth.currentUser.email) {
 notifyPass(isAr ? 'يرجى تسجيل الدخول أولاً.': 'Please sign in first.', true);
 return;
 }
 if (!currentPassword || newPassword.length < 6) {
 notifyPass(
 isAr
 ? 'أدخل كلمة المرور الحالية وكلمة مرور جديدة (6 أحرف على الأقل).'
 : 'Enter your current password and a new password (min 6 characters).',
 true
 );
 return;
 }
 setSavingPass(true);
 try {
 const cred = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
 await reauthenticateWithCredential(auth.currentUser, cred);
 await updatePassword(auth.currentUser, newPassword);
 setCurrentPassword('');
 setNewPassword('');
 notifyPass(isAr ? 'تم تحديث كلمة المرور بنجاح ': 'Password updated successfully ');
 } catch (err: any) {
 const code = String(err?.code || '');
 if (code.includes('wrong-password') || code.includes('invalid-credential')) {
 notifyPass(isAr ? 'كلمة المرور الحالية غير صحيحة.': 'Current password is incorrect.', true);
 } else {
 notifyPass(err?.message || (isAr ? 'تعذر تحديث كلمة المرور — جرب إرسال رابط التعيين على الإيميل.': 'Could not update password.'), true);
 }
 } finally {
 setSavingPass(false);
 }
 };

 const handleSendResetEmail = async () => {
 if (!auth || !user?.email) {
 notifyPass(isAr ? 'لا يوجد بريد إلكتروني مرتبط بهذا الحساب.': 'No email associated with this account.', true);
 return;
 }
 try {
 await sendPasswordResetEmail(auth, user.email);
 notifyPass(isAr ? `تم إرسال رابط تعيين كلمة المرور إلى ${user.email} `: `Password reset link sent to ${user.email} `);
 } catch (err) {
 notifyPass((err as Error)?.message || (isAr ? 'تعذر إرسال رابط التعيين حالياً.': 'Failed to send reset link.'), true);
 }
 };

 const handleExportData = async () => {
 if (!auth?.currentUser) return;
 setExporting(true);
 setDataMessage('');
 try {
 const { buildAccountExport, downloadAccountExport } = await import('./accountData');
 const payload = await buildAccountExport(auth.currentUser);
 downloadAccountExport(payload);
 setDataMessage(isAr
 ? 'نزل ملف بياناتك على جهازك. الملف حساس لو فيه ملف صحي أو روشتات، فاحفظه في مكان آمن.'
 : 'Your data file was downloaded to this device. Keep it somewhere safe if it contains health or prescription data.');
 } catch {
 setDataMessage(isAr ? 'تعذر تجهيز ملف البيانات حاليًا. جرّب تاني.' : 'Could not prepare your data file right now. Try again.');
 } finally {
 setExporting(false);
 }
 };

 const handleDeleteAccount = async () => {
 const current = auth?.currentUser;
 if (!current) return;
 if (role) {
 setDataMessage(isAr
 ? 'حسابات فريق العمل والصيدليات لا تُحذف ذاتيًا حتى لا تتعطل صلاحيات أو سجلات مرتبطة بها. راسل support@dawaya.online.'
 : 'Staff and pharmacy accounts cannot be self-deleted, so linked permissions and records are not broken. Email support@dawaya.online.');
 return;
 }
 const expected = isAr ? 'حذف' : 'DELETE';
 if (deleteConfirm.trim() !== expected) {
 setDataMessage(isAr ? `اكتب «${expected}» للتأكيد.` : `Type ${expected} to confirm.`);
 return;
 }
 setDeleting(true);
 setDataMessage('');
 try {
 // Fresh authentication first: a borrowed unlocked phone must not be
 // enough to erase an account.
 if (isPasswordProvider) {
 if (!current.email || !deletePassword) throw new Error('password-required');
 await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, deletePassword));
 } else if (isAndroidAppShell()) {
 // No WebView popup inside the app: official Google sheet + credential.
 const native = await requestAndroidGoogleCredential();
 if (!native.ok) throw new Error('native/google-' + native.code);
 await reauthenticateWithCredential(current, GoogleAuthProvider.credential(native.idToken));
 } else {
 await reauthenticateWithPopup(current, new GoogleAuthProvider());
 }
 const { deleteAccountData } = await import('./accountData');
 const result = await deleteAccountData(current.uid);
 if (result.status === 'blocked-shared-records') {
 setDataMessage(isAr
 ? 'عندك طلبات أو روشتات أو محادثات مشتركة مع صيدلية، ودي لا تُحذف من المتصفح حتى لا تضيع سجلات الصيدلية. نزّل بياناتك أولًا ثم راسل support@dawaya.online من بريد الحساب لطلب الحذف أو إخفاء الهوية من الخادم. لم يُحذف حسابك.'
 : 'You have orders, prescriptions or chats shared with a pharmacy. Those cannot be deleted from the browser without destroying pharmacy records. Download your data first, then email support@dawaya.online from the account email for server-side erasure or anonymisation. Your account was not deleted.');
 return;
 }
 await deleteUser(current);
 try { localStorage.clear(); sessionStorage.clear(); } catch { /* device cleanup is best-effort after auth deletion */ }
 window.location.assign('/');
 } catch (err: any) {
 const code = String(err?.code || err?.message || '');
 setDataMessage(code.includes('wrong-password') || code.includes('invalid-credential') || code === 'password-required'
 ? (isAr ? 'كلمة المرور غير صحيحة أو ناقصة، ولم يُحذف شيء.' : 'Password is wrong or missing; nothing was deleted.')
 : (isAr ? 'تعذر إكمال الحذف، ولم يُحذف حساب الدخول. جرّب تاني أو راسل support@dawaya.online.' : 'Deletion could not finish and your sign-in account was not deleted. Try again or email support@dawaya.online.'));
 } finally {
 setDeleting(false);
 }
 };

 return (
 <main className="wrap narrow"dir={isAr ? 'rtl': 'ltr'} style={{ paddingBlock: '20px 80px', maxWidth: '640px', marginInline: 'auto', display: 'grid', gap: '16px'}}>

 {/* Top Profile Header Card */}
 <section
 style={{
 background: 'linear-gradient(135deg, #241610 0%, #3A2113 60%, #5C3420 100%)',
 color: '#FFFFFF',
 borderRadius: '20px',
 padding: '22px 18px',
 textAlign: 'center',
 display: 'grid',
 justifyItems: 'center',
 gap: '8px',
 }}
 >
 {user ? (
 <>
 {user.photoURL ? (
 <img
 src={user.photoURL}
 alt={user.displayName || 'User'}
 style={{ width: '74px', height: '74px', borderRadius: '50%', objectFit: 'cover', border: '3px solid #B84A26'}}
 />
 ) : (
 <div
 style={{
 width: '74px',
 height: '74px',
 borderRadius: '50%',
 background: '#84301A',
 color: '#052E16',
 display: 'grid',
 placeItems: 'center',
 fontSize: '1.8rem',
 fontWeight: 900,
 }}
 >
 {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
 </div>
 )}
 <h1 style={{ margin: '2px 0 0', fontSize: '1.25rem', fontWeight: 900, color: '#FFFFFF'}}>
 {user.displayName || (isAr ? 'مستخدم دوايا': 'DAWAYA User')}
 </h1>
 <div style={{ fontSize: '0.82rem', color: '#F3C6A5'}} dir="ltr">
 {user.email}
 </div>
 <span
 style={{
 background: 'rgba(132, 48, 26, 0.22)',
 border: '1px solid #B84A26',
 color: '#D97B4F',
 borderRadius: '999px',
 padding: '4px 12px',
 fontSize: '0.76rem',
 fontWeight: 800,
 }}
 >
 {isAr ? `${ROLE_LABELS_AR[role || 'user'] || 'مستخدم موثّق'} `: `Verified (${role || 'user'}) `}
 </span>
 </>
 ) : authLoading ? (
 <>
 <UnslopIcon name="lock"size={32} color="#D97B4F"/>
 <h1 style={{ margin: '4px 0 0', fontSize: '1.2rem', color: '#FFFFFF'}}>
 {isAr ? 'بنجهّز حسابك': 'Preparing your account'}
 </h1>
 <p style={{ margin: 0, fontSize: '0.82rem', color: '#F3C6A5'}} role="status" aria-live="polite">
 {isAr ? 'لحظة واحدة وبنرجع جلستك المحفوظة.': 'One moment while we restore your saved session.'}
 </p>
 </>
 ) : (
 <>
 <UnslopIcon name="lock"size={32} color="#D97B4F"/>
 <h1 style={{ margin: '4px 0 0', fontSize: '1.2rem', color: '#FFFFFF'}}>
 {isAr ? 'حسابي وإعدادات دوايا': 'My Account & Settings'}
 </h1>
 <p style={{ margin: 0, fontSize: '0.82rem', color: '#F3C6A5'}}>
 {isAr ? 'سجّل دخولك لحفظ عنوانك ومتابعة طلباتك وتغيير كلمة المرور.': 'Sign in to manage your profile, delivery address, and password.'}
 </p>
 <button
 type="button"
 onClick={() => openAuthModal()}
 style={{ background: '#84301A', color: '#052E16', border: 'none', borderRadius: '10px', padding: '10px 22px', fontWeight: 900, fontSize: '0.86rem', cursor: 'pointer', marginTop: '4px'}}
 >
 {isAr ? 'تسجيل الدخول / إنشاء حساب': 'Sign In / Create Account'}
 </button>
 </>
 )}
 </section>


 {/* Card: Dawaya short account code (staging until design approval) */}
 {SHORT_ID_ROLES_ENABLED && user && (
 <section className="card" style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px' }}>
 <strong style={{ fontSize: '0.96rem', color: '#3A2113' }}>
 {isAr ? 'كود حسابك في دوايا' : 'Your Dawaya account code'}
 </strong>
 <p style={{ margin: 0, fontSize: '0.82rem', color: '#5C3420', lineHeight: 1.7 }}>
 {isAr
 ? 'ابعت الكود ده للإدارة أو صاحب الصيدلية لو هتشتغل معاهم، وهم يربطوا حسابك بالدور والمكان. الكود للبحث بس ومش كلمة سر ومش بيدي صلاحية لوحده.'
 : 'Send this code to Dawaya admin or the pharmacy owner so they can link your account to a role and place. It is a lookup code only, not a password or permission.'}
 </p>
 {accountCodeLoading ? (
 <p style={{ margin: 0, color: '#7A5C44', fontWeight: 800 }}>
 {isAr ? 'بنجهز كود حسابك...' : 'Preparing your account code...'}
 </p>
 ) : accountCode ? (
 <>
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
 <code dir="ltr" style={{ fontSize: '1.35rem', fontWeight: 900, letterSpacing: '1px', color: '#5C3420', background: '#FBF3E9', border: '1.5px solid #D97B4F', borderRadius: '12px', padding: '9px 16px' }}>
 {accountCode.code}
 </code>
 <button
 type="button"
 onClick={() => {
 void navigator.clipboard?.writeText(accountCode.code).then(() => {
 setAccountCodeCopied(true);
 window.setTimeout(() => setAccountCodeCopied(false), 2500);
 }).catch(() => setAccountCodeError(isAr ? 'تعذر النسخ، اكتب الكود يدويًا.' : 'Copy failed; type the code manually.'));
 }}
 style={{ background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px 16px', fontWeight: 900, cursor: 'pointer' }}
 >
 {accountCodeCopied ? (isAr ? 'اتنسخ' : 'Copied') : (isAr ? 'نسخ الكود' : 'Copy code')}
 </button>
 </div>
 <p style={{ margin: 0, fontSize: '0.82rem', color: '#5C3420' }}>
 {isAr ? 'دورك الحالي: ' : 'Current role: '}
 <strong>{isAr ? (ROLE_LABELS_AR[accountCode.role] || accountCode.role) : accountCode.role}</strong>
 {accountCode.pharmacyName ? ` — ${accountCode.pharmacyName}` : ''}
 {accountCode.warehouseName ? ` — ${accountCode.warehouseName}` : ''}
 {!accountCode.active ? (isAr ? ' — موقوف مؤقتًا' : ' — suspended') : ''}
 </p>
 </>
 ) : (
 <p role="status" style={{ margin: 0, color: '#991B1B', fontWeight: 800 }}>
 {accountCodeError || (isAr ? 'تعذر تحميل كود الحساب.' : 'Could not load your account code.')}
 </p>
 )}
 </section>
 )}

 {/* Card 1: Personal Info & Delivery Address */}
 {user && (
 <section className="card"style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px'}}>
 <strong style={{ fontSize: '0.96rem', color: '#3A2113'}}>
 {isAr ? 'البيانات الشخصية وعنوان التوصيل': 'Personal Info & Delivery Address'}
 </strong>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#5C3420'}}>
 <span>{isAr ? 'الاسم الكامل': 'Full Name'}</span>
 <input
 type="text"
 value={displayName}
 onChange={(e) => setDisplayName(e.target.value)}
 placeholder={isAr ? 'اكتب اسمك الكامل': 'Your full name'}
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%'}}
 />
 </label>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#5C3420'}}>
 <span>{isAr ? 'رقم الموبايل': 'Mobile Number'}</span>
 <input
 type="tel"
 dir="ltr"
 value={phone}
 onChange={(e) => setPhone(e.target.value)}
 placeholder="أدخل رقم الموبايل"
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%'}}
 />
 </label>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#5C3420'}}>
 <span>{isAr ? 'العنوان المحفوظ للتوصيل': 'Saved Delivery Address'}</span>
 <input
 type="text"
 value={address}
 onChange={(e) => setAddress(e.target.value)}
 placeholder={isAr ? 'أدخل عنوان التوصيل': 'Enter delivery address'}
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%'}}
 />
 </label>
 <p style={{ margin: 0, fontSize: '0.74rem', color: '#7A5C44', lineHeight: 1.6 }}>
 {isAr
 ? 'رقم الموبايل والعنوان محفوظين على حسابك، فبيرجعوا معاك على أي جهاز تدخل منه، وبيتبعتوا للصيدلية بس لما تعمل طلب. تقدر تمسحهم في أي وقت بتفضية الخانة وحفظ التعديلات.'
 : 'Your phone number and address are saved on your account, so they come back on any device you sign in from, and they are only sent to the pharmacy when you place an order. You can clear them any time by emptying the field and saving.'}
 </p>
 {noticeBox('profile')}
 <button
  type="button"
 disabled={savingProfile}
 onClick={() => void handleSaveProfile()}
 style={{ background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px 16px', fontWeight: 900, fontSize: '0.86rem', cursor: 'pointer'}}
 >
 {savingProfile ? (isAr ? 'جاري الحفظ...': 'Saving...') : isAr ? 'حفظ التعديلات ': 'Save Changes '}
 </button>
 </section>
 )}

 {/* Card 2: Security & Password */}
 {user && (
 <section className="card"style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px'}}>
 <strong style={{ fontSize: '0.96rem', color: '#3A2113'}}>
 {isAr ? 'الأمان وكلمة المرور': 'Security & Password'}
 </strong>
 {biometricAvailable && (
 <div style={{ display: 'grid', gap: '8px', background: '#FBF3E9', padding: '12px', borderRadius: '12px', border: '1px solid #F9E4D8'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <strong style={{ fontSize: '0.86rem', color: '#3A2113'}}>
 {isAr ? 'قفل التطبيق بالبصمة': 'Biometric app lock'}
 </strong>
 <button
 type="button"
 role="switch"
 aria-checked={biometricEnabled}
 aria-label={isAr ? 'قفل التطبيق بالبصمة' : 'Biometric app lock'}
 disabled={biometricBusy}
 onClick={() => void handleToggleBiometricLock()}
 style={{ background: biometricEnabled ? '#5C3420' : '#FFFFFF', color: biometricEnabled ? '#FFFFFF' : '#3A2113', border: '1.5px solid #5C3420', borderRadius: '999px', padding: '7px 16px', fontWeight: 900, fontSize: '0.8rem', cursor: 'pointer'}}
 >
 {biometricBusy
 ? (isAr ? 'استنى لحظة...' : 'One moment...')
 : biometricEnabled
 ? (isAr ? 'مفعّل' : 'On')
 : (isAr ? 'تفعيل' : 'Turn on')}
 </button>
 </div>
 <p style={{ margin: 0, fontSize: '0.78rem', color: '#5C3420', lineHeight: 1.7}}>
 {isAr
 ? 'لما تفعّله، التطبيق هيطلب بصمتك أو قفل الموبايل كل مرة تفتحه أو ترجعله بعد ما تبعد عنه شوية. جلستك بتفضل محفوظة، ولو البصمة ما اشتغلتش تقدر دايمًا تدخل بحساب جوجل.'
 : 'When on, the app asks for your fingerprint or phone lock whenever you open it or return after a while. Your session stays saved, and Google sign-in always remains available.'}
 </p>
 {biometricMessage && (
 <p role="status" aria-live="polite" style={{ margin: 0, fontSize: '0.8rem', fontWeight: 800, color: '#5C3420', lineHeight: 1.7}}>
 {biometricMessage}
 </p>
 )}
 </div>
 )}
 {isPasswordProvider ? (
 <>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#5C3420'}}>
 <span>{isAr ? 'كلمة المرور الحالية': 'Current Password'}</span>
 <input
 type={showPass ? 'text': 'password'}
 value={currentPassword}
 onChange={(e) => setCurrentPassword(e.target.value)}
 placeholder="••••••••"
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%'}}
 />
 </label>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#5C3420'}}>
 <span>{isAr ? 'كلمة المرور الجديدة (6 أحرف على الأقل)': 'New Password (min 6 chars)'}</span>
 <input
 type={showPass ? 'text': 'password'}
 value={newPassword}
 onChange={(e) => setNewPassword(e.target.value)}
 placeholder="••••••••"
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%'}}
 />
 </label>
 <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: '#6B4E36', cursor: 'pointer'}}>
 <input type="checkbox"checked={showPass} onChange={(e) => setShowPass(e.target.checked)} />
 <span>{isAr ? 'إظهار كلمات المرور': 'Show passwords'}</span>
 </label>
 {noticeBox('password')}
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 <button
 type="button"
 disabled={savingPass}
 onClick={() => void handleUpdatePassword()}
 style={{ flex: 1, minWidth: '160px', background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px 14px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer'}}
 >
 {savingPass ? (isAr ? 'جاري التحديث...': 'Updating...') : isAr ? 'تحديث كلمة المرور': 'Update Password'}
 </button>
 <button
 type="button"
 onClick={() => void handleSendResetEmail()}
 style={{ flex: 1, minWidth: '160px', background: '#FBF3E9', color: '#3A2113', border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '10px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer'}}
 >
 {isAr ? 'إرسال رابط تعيين للإيميل': 'Send Reset Email'}
 </button>
 </div>
 </>
 ) : (
 <div style={{ display: 'grid', gap: '10px'}}>
 <div style={{ fontSize: '0.82rem', color: '#5C3420', background: '#FBF3E9', padding: '10px 12px', borderRadius: '10px', border: '1px solid #F9E4D8'}}>
 {isAr
 ? 'حسابك مسجّل عبر Google — كلمة المرور تُدار بأمان من إعدادات حساب Google الخاص بك، ويمكنك أيضاً طلب رابط لتعيين كلمة مرور مباشرة على بريدك الإلكتروني.'
 : 'Signed in via Google — your password is managed by Google, or you can request a password setup email below.'}
 </div>
 {noticeBox('password')}
 <button
  type="button"
 onClick={() => void handleSendResetEmail()}
 style={{ background: '#3A2113', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer', width: 'fit-content'}}
 >
 {isAr ? 'إرسال رابط تعيين كلمة مرور للإيميل': 'Send Password Setup Email'}
 </button>
 </div>
 )}
 </section>
 )}

 {/* Card: Your data — export and account deletion */}
 {user && (
 <section className="card"style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px'}}>
 <strong style={{ fontSize: '0.96rem', color: '#3A2113'}}>
 {isAr ? 'بياناتك: تنزيل وحذف الحساب' : 'Your data: download and delete account'}
 </strong>
 <p style={{ margin: 0, fontSize: '0.8rem', color: '#5C3420', lineHeight: 1.7 }}>
 {isAr
 ? 'نزّل نسخة JSON من بيانات حسابك وملفك الصحي وتذكيراتك وبلاغاتك وطلباتك وروشتاتك على جهازك. الحذف يمسح بياناتك وحساب الدخول نهائيًا بعد إعادة تأكيد هويتك، ولا يمكن التراجع عنه.'
 : 'Download a JSON copy of your account, health profile, reminders, reports, orders and prescriptions to this device. Deletion permanently removes your data and sign-in account after you re-confirm your identity, and cannot be undone.'}
 </p>
 <button
 type="button"
 disabled={exporting}
 onClick={() => void handleExportData()}
 style={{ background: '#3A2113', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px 16px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', width: 'fit-content'}}
 >
 {exporting ? (isAr ? 'جارٍ التجهيز...' : 'Preparing...') : (isAr ? 'تنزيل بياناتي' : 'Download my data')}
 </button>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#5C3420'}}>
 <span>{isAr ? 'للحذف النهائي اكتب: حذف' : 'To delete permanently, type: DELETE'}</span>
 <input
 type="text"
 value={deleteConfirm}
 onChange={(e) => setDeleteConfirm(e.target.value)}
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%'}}
 />
 </label>
 {isPasswordProvider && (
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#5C3420'}}>
 <span>{isAr ? 'كلمة المرور الحالية' : 'Current password'}</span>
 <input
 type="password"
 value={deletePassword}
 onChange={(e) => setDeletePassword(e.target.value)}
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%'}}
 />
 </label>
 )}
 {dataMessage && (
 <p role="status" aria-live="polite" style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.7, color: '#5C3420', background: '#FBF3E9', border: '1px solid #F9E4D8', borderRadius: '10px', padding: '10px 12px' }}>
 {dataMessage}
 </p>
 )}
 <button
 type="button"
 disabled={deleting}
 onClick={() => void handleDeleteAccount()}
 style={{ background: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '10px', padding: '10px 16px', fontWeight: 900, fontSize: '0.84rem', cursor: 'pointer', width: 'fit-content'}}
 >
 {deleting ? (isAr ? 'جارٍ الحذف...' : 'Deleting...') : (isAr ? 'حذف حسابي نهائيًا' : 'Delete my account permanently')}
 </button>
 </section>
 )}

 {/* Card 3: Quick Settings (Language, Theme, Logout) */}
 <section className="card"style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '14px'}}>
 <strong style={{ fontSize: '0.96rem', color: '#3A2113'}}>
 {isAr ? 'الإعدادات السريعة': 'Quick Settings'}
 </strong>

 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#5C3420'}}>
 {isAr ? 'اللغة': 'Language'}
 </span>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 {SUPPORTED_LANGS.map((item) => (
 <button
 key={item.code}
 type="button"
 onClick={() => setLang(item.code as Lang)}
 style={{
 padding: '6px 12px',
 borderRadius: '10px',
 border: lang === item.code ? 'none': '1px solid #F3C6A5',
 background: lang === item.code ? '#5C3420': '#FBF3E9',
 color: lang === item.code ? '#FFFFFF': '#5C3420',
 fontSize: '0.78rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 {item.nativeLabel}
 </button>
 ))}
 </div>
 </div>

 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#5C3420'}}>
 {isAr ? 'المظهر': 'Appearance'}
 </span>
 <div style={{ display: 'flex', gap: '6px'}} role="group" aria-label={isAr ? 'المظهر' : 'Appearance'}>
 {([
 { value: 'light', ar: 'فاتح', en: 'Light' },
 { value: 'dark', ar: 'داكن', en: 'Dark' },
 { value: 'system', ar: 'حسب الجهاز', en: 'System' },
 ] as const).map((option) => (
 <button
 key={option.value}
 type="button"
 aria-pressed={preference === option.value}
 onClick={() => setPreference(option.value)}
 style={{
 padding: '6px 12px',
 borderRadius: '10px',
 border: preference === option.value ? 'none': '1px solid #F3C6A5',
 background: preference === option.value ? '#5C3420': '#FBF3E9',
 color: preference === option.value ? '#FFFFFF': '#5C3420',
 fontSize: '0.78rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 {isAr ? option.ar : option.en}
 </button>
 ))}
 </div>
 </div>

 {/* Always available, even before any order/alert exists: this is
 where iPhone patients enable home-screen Web Push. */}
 <PushNotificationsSettings user={user} isAr={isAr} onSignIn={() => openAuthModal()} />

 {user && (
 <button
 type="button"
 onClick={() => openLogoutModal()}
 style={{
 background: '#FEF2F2',
 color: '#B91C1C',
 border: '1.5px solid #FCA5A5',
 borderRadius: '10px',
 padding: '10px 16px',
 fontWeight: 900,
 fontSize: '0.84rem',
 cursor: 'pointer',
 marginTop: '4px',
 }}
 >
 {isAr ? 'تسجيل الخروج': 'Log Out'}
 </button>
 )}
 </section>
 <div style={{ textAlign: 'center', fontSize: '0.62rem', color: '#7A5C44', padding: '14px 0'}}>{BUILD_MARKER}</div>
 </main>
 );
}


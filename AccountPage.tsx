import { BUILD_MARKER } from './buildMarker';
import React, { useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import { auth } from './firebase';
import { useAuth } from './authContext';
import { Lang, SUPPORTED_LANGS, useLang } from './i18n';
import { useTheme } from './theme';
import { useDawayaCommerce } from './dawayaCommerceStore';
import { UnslopIcon } from './UnslopIcons';

const ROLE_LABELS_AR: Record<string, string> = {
  owner: 'مالك المنصة',
  super_admin: 'المدير العام',
  admin: 'أدمن المنصة',
  pharmacy_owner: 'صاحب صيدلية معتمد',
  pharmacist: 'صيدلي معتمد',
  warehouse_owner: 'صاحب مخزن أدوية',
  courier: 'مندوب توصيل',
  user: 'مستخدم موثّق',
};

export default function AccountPage() {
  const { user, role, openLogoutModal, openAuthModal } = useAuth();
  const { lang, setLang } = useLang();
  const { dark, toggle } = useTheme();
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

  const notify = (msg: string, isErr = false) => {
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

  const isPasswordProvider = Boolean(
    user?.providerData?.some((p) => p?.providerId === 'password')
  );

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
      notify(isAr ? 'تم حفظ بياناتك الشخصية وعنوان التوصيل بنجاح ✓' : 'Profile & delivery details saved ✓');
    } catch (err) {
      console.error('[DAWAYA] profile save failed:', err);
      notify(isAr ? 'تعذر حفظ التعديلات حالياً. جرّب تاني.' : 'Failed to save changes. Try again.', true);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (!auth?.currentUser || !auth.currentUser.email) {
      notify(isAr ? 'يرجى تسجيل الدخول أولاً.' : 'Please sign in first.', true);
      return;
    }
    if (!currentPassword || newPassword.length < 6) {
      notify(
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
      notify(isAr ? 'تم تحديث كلمة المرور بنجاح ✓' : 'Password updated successfully ✓');
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code.includes('wrong-password') || code.includes('invalid-credential')) {
        notify(isAr ? 'كلمة المرور الحالية غير صحيحة.' : 'Current password is incorrect.', true);
      } else {
        notify(err?.message || (isAr ? 'تعذر تحديث كلمة المرور — جرب إرسال رابط التعيين على الإيميل.' : 'Could not update password.'), true);
      }
    } finally {
      setSavingPass(false);
    }
  };

  const handleSendResetEmail = async () => {
    if (!auth || !user?.email) {
      notify(isAr ? 'لا يوجد بريد إلكتروني مرتبط بهذا الحساب.' : 'No email associated with this account.', true);
      return;
    }
    try {
      await sendPasswordResetEmail(auth, user.email);
      notify(isAr ? `تم إرسال رابط تعيين كلمة المرور إلى ${user.email} ✓` : `Password reset link sent to ${user.email} ✓`);
    } catch (err) {
      notify((err as Error)?.message || (isAr ? 'تعذر إرسال رابط التعيين حالياً.' : 'Failed to send reset link.'), true);
    }
  };

  return (
    <main className="wrap narrow" dir={isAr ? 'rtl' : 'ltr'} style={{ paddingBlock: '20px 80px', maxWidth: '640px', marginInline: 'auto', display: 'grid', gap: '16px' }}>
      {(toast || errorMsg) && (
        <div
          style={{
            position: 'fixed',
            bottom: '84px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            background: errorMsg ? '#991B1B' : '#065F46',
            color: '#FFFFFF',
            padding: '10px 18px',
            borderRadius: '12px',
            fontWeight: 800,
            fontSize: '0.84rem',
            boxShadow: '0 10px 28px rgba(0,0,0,0.28)',
          }}
        >
          {errorMsg || toast}
        </div>
      )}

      {/* Top Profile Header Card */}
      <section
        style={{
          background: 'linear-gradient(135deg, #071E2E 0%, #0E3746 60%, #0F5E56 100%)',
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
                style={{ width: '74px', height: '74px', borderRadius: '50%', objectFit: 'cover', border: '3px solid #34D399' }}
              />
            ) : (
              <div
                style={{
                  width: '74px',
                  height: '74px',
                  borderRadius: '50%',
                  background: '#10B981',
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
            <h1 style={{ margin: '2px 0 0', fontSize: '1.25rem', fontWeight: 900, color: '#FFFFFF' }}>
              {user.displayName || (isAr ? 'مستخدم دوايا' : 'DAWAYA User')}
            </h1>
            <div style={{ fontSize: '0.82rem', color: '#CBD5E1' }} dir="ltr">
              {user.email}
            </div>
            <span
              style={{
                background: 'rgba(16, 185, 129, 0.22)',
                border: '1px solid #34D399',
                color: '#6EE7B7',
                borderRadius: '999px',
                padding: '4px 12px',
                fontSize: '0.76rem',
                fontWeight: 800,
              }}
            >
              {isAr ? `${ROLE_LABELS_AR[role || 'user'] || 'مستخدم موثّق'} ✓` : `Verified (${role || 'user'}) ✓`}
            </span>
          </>
        ) : (
          <>
            <UnslopIcon name="lock" size={32} color="#6EE7B7" />
            <h1 style={{ margin: '4px 0 0', fontSize: '1.2rem', color: '#FFFFFF' }}>
              {isAr ? 'حسابي وإعدادات دوايا' : 'My Account & Settings'}
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#CBD5E1' }}>
              {isAr ? 'سجّل دخولك لحفظ عنوانك ومتابعة طلباتك وتغيير كلمة المرور.' : 'Sign in to manage your profile, delivery address, and password.'}
            </p>
            <button
              type="button"
              onClick={() => openAuthModal()}
              style={{ background: '#10B981', color: '#052E16', border: 'none', borderRadius: '10px', padding: '10px 22px', fontWeight: 900, fontSize: '0.86rem', cursor: 'pointer', marginTop: '4px' }}
            >
              {isAr ? 'تسجيل الدخول / إنشاء حساب' : 'Sign In / Create Account'}
            </button>
          </>
        )}
      </section>

      {/* Card 1: Personal Info & Delivery Address */}
      {user && (
        <section className="card" style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px' }}>
          <strong style={{ fontSize: '0.96rem', color: '#0D1F38' }}>
            {isAr ? 'البيانات الشخصية وعنوان التوصيل' : 'Personal Info & Delivery Address'}
          </strong>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
            <span>{isAr ? 'الاسم الكامل' : 'Full Name'}</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={isAr ? 'اكتب اسمك الكامل' : 'Your full name'}
              style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%' }}
            />
          </label>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
            <span>{isAr ? 'رقم الموبايل' : 'Mobile Number'}</span>
            <input
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="أدخل رقم الموبايل"
              style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%' }}
            />
          </label>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
            <span>{isAr ? 'العنوان المحفوظ للتوصيل' : 'Saved Delivery Address'}</span>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={isAr ? 'أدخل عنوان التوصيل' : 'Enter delivery address'}
              style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%' }}
            />
          </label>
          <p style={{ margin: 0, fontSize: '0.74rem', color: '#64748B', lineHeight: 1.6 }}>
            🔒 {isAr
              ? 'رقم الموبايل والعنوان بيتحفظوا على جهازك، وبيتبعتوا للصيدلية بس لما تعمل طلب. تقدر تمسحهم في أي وقت بتفضية الخانة وحفظ التعديلات.'
              : 'Your phone number and address are stored on this device and are only sent to the pharmacy when you place an order. You can clear them any time by emptying the field and saving.'}
          </p>
          <button
            type="button"
            disabled={savingProfile}
            onClick={() => void handleSaveProfile()}
            style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px 16px', fontWeight: 900, fontSize: '0.86rem', cursor: 'pointer' }}
          >
            {savingProfile ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ التعديلات ✓' : 'Save Changes ✓'}
          </button>
        </section>
      )}

      {/* Card 2: Security & Password */}
      {user && (
        <section className="card" style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px' }}>
          <strong style={{ fontSize: '0.96rem', color: '#0D1F38' }}>
            🔒 {isAr ? 'الأمان وكلمة المرور' : 'Security & Password'}
          </strong>
          {isPasswordProvider ? (
            <>
              <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
                <span>{isAr ? 'كلمة المرور الحالية' : 'Current Password'}</span>
                <input
                  type={showPass ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%' }}
                />
              </label>
              <label style={{ display: 'grid', gap: '4px', fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
                <span>{isAr ? 'كلمة المرور الجديدة (6 أحرف على الأقل)' : 'New Password (min 6 chars)'}</span>
                <input
                  type={showPass ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', width: '100%' }}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: '#475569', cursor: 'pointer' }}>
                <input type="checkbox" checked={showPass} onChange={(e) => setShowPass(e.target.checked)} />
                <span>{isAr ? 'إظهار كلمات المرور' : 'Show passwords'}</span>
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  disabled={savingPass}
                  onClick={() => void handleUpdatePassword()}
                  style={{ flex: 1, minWidth: '160px', background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px 14px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                >
                  {savingPass ? (isAr ? 'جاري التحديث...' : 'Updating...') : isAr ? 'تحديث كلمة المرور' : 'Update Password'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSendResetEmail()}
                  style={{ flex: 1, minWidth: '160px', background: '#F8FAFC', color: '#0D1F38', border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '10px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
                >
                  {isAr ? 'إرسال رابط تعيين للإيميل' : 'Send Reset Email'}
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: 'grid', gap: '10px' }}>
              <div style={{ fontSize: '0.82rem', color: '#334155', background: '#F8FAFC', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                {isAr
                  ? 'حسابك مسجّل عبر Google — كلمة المرور تُدار بأمان من إعدادات حساب Google الخاص بك، ويمكنك أيضاً طلب رابط لتعيين كلمة مرور مباشرة على بريدك الإلكتروني.'
                  : 'Signed in via Google — your password is managed by Google, or you can request a password setup email below.'}
              </div>
              <button
                type="button"
                onClick={() => void handleSendResetEmail()}
                style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer', width: 'fit-content' }}
              >
                {isAr ? 'إرسال رابط تعيين كلمة مرور للإيميل' : 'Send Password Setup Email'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Card 3: Quick Settings (Language, Theme, Logout) */}
      <section className="card" style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '14px' }}>
        <strong style={{ fontSize: '0.96rem', color: '#0D1F38' }}>
          ⚙️ {isAr ? 'الإعدادات السريعة' : 'Quick Settings'}
        </strong>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#334155' }}>
            {isAr ? 'اللغة' : 'Language'}
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {SUPPORTED_LANGS.map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => setLang(item.code as Lang)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '10px',
                  border: lang === item.code ? 'none' : '1px solid #CBD5E1',
                  background: lang === item.code ? '#138866' : '#F8FAFC',
                  color: lang === item.code ? '#FFFFFF' : '#334155',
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

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#334155' }}>
            {isAr ? 'المظهر' : 'Appearance'}
          </span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => {
                if (!dark) toggle();
              }}
              style={{
                padding: '6px 14px',
                borderRadius: '10px',
                border: dark ? 'none' : '1px solid #CBD5E1',
                background: dark ? '#138866' : '#F8FAFC',
                color: dark ? '#FFFFFF' : '#334155',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              🌙 {isAr ? 'داكن' : 'Dark'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (dark) toggle();
              }}
              style={{
                padding: '6px 14px',
                borderRadius: '10px',
                border: !dark ? 'none' : '1px solid #CBD5E1',
                background: !dark ? '#138866' : '#F8FAFC',
                color: !dark ? '#FFFFFF' : '#334155',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              ☀️ {isAr ? 'فاتح' : 'Light'}
            </button>
          </div>
        </div>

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
            {isAr ? 'تسجيل الخروج' : 'Log Out'}
          </button>
        )}
      </section>
    <div style={{ textAlign: 'center', fontSize: '0.62rem', color: '#94A3B8', padding: '14px 0' }}>{BUILD_MARKER}</div>
      </main>
  );
}


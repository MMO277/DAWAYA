import React, { useEffect, useState } from 'react';
import {
  WebPushState,
  disableWebPushNotifications,
  enableWebPushNotifications,
  getBroadcastOptIn,
  getWebPushState,
  setBroadcastOptIn,
} from './pushRegistration';

/**
 * Always-available notifications entry in account settings — the place a
 * patient enables push before any order exists (the order alert bell only
 * appears once there are alerts). On iPhone/iPad, Web Push works only
 * from the home-screen app (iOS 16.4+), so a Safari tab gets the
 * Add-to-Home-Screen steps instead of a permission button that cannot work.
 */
export default function PushNotificationsSettings({
  user,
  isAr,
  onSignIn,
}: {
  user: { uid: string; getIdToken?: () => Promise<string> } | null | undefined;
  isAr: boolean;
  onSignIn: () => void;
}) {
  const [state, setState] = useState<WebPushState>('default');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  // General DAWAYA notifications: separate opt-in, off by default.
  const [greetings, setGreetings] = useState(false);
  const [greetingsBusy, setGreetingsBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getWebPushState(user).then((next) => {
      if (!cancelled) setState(next);
    });
    void getBroadcastOptIn(user).then((next) => {
      if (!cancelled) setGreetings(next);
    });
    return () => { cancelled = true; };
  }, [user?.uid]);

  const toggleGreetings = async () => {
    if (greetingsBusy) return;
    if (!user?.uid) {
      onSignIn();
      return;
    }
    const next = !greetings;
    setGreetingsBusy(true);
    try {
      if (await setBroadcastOptIn(user, next)) {
        setGreetings(next);
        setMessage(next
          ? (isAr
            ? 'اتفعّلت إشعارات دوايا العامة — أخبار وتحديثات وتهاني من دوايا، وتقدر توقفها أي وقت من هنا.'
            : 'General DAWAYA notifications are on — news, updates and greetings; turn them off here anytime.')
          : (isAr
            ? 'اتوقفت إشعارات دوايا العامة.'
            : 'General notifications are off.'));
      }
    } finally {
      setGreetingsBusy(false);
    }
  };

  const enable = async () => {
    if (busy) return;
    if (!user?.uid) {
      onSignIn();
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const result = await enableWebPushNotifications(user);
      if (result === 'enabled') {
        setState('enabled');
        setMessage(isAr
          ? 'اتفعّلت التنبيهات على الجهاز ده — هتوصلك تنبيهات الطلبات والرسائل وميعاد الجرعة حتى والموبايل مقفول.'
          : 'Notifications are on for this device — order, message and dose-time alerts will arrive even when the phone is locked.');
      } else if (result === 'denied') {
        setState('denied');
      } else if (result === 'needs-install') {
        setState('needs-install');
      } else if (result === 'unsupported' || result === 'android-app') {
        setState(result);
      } else {
        setMessage(isAr
          ? 'مقدرتش أفعّل التنبيهات دلوقتي، جرّب تاني وانت أونلاين.'
          : 'Could not enable notifications right now; try again while online.');
      }
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (busy || !user?.uid) return;
    setBusy(true);
    setMessage('');
    try {
      const ok = await disableWebPushNotifications(user);
      if (ok) {
        setState('default');
        setMessage(isAr
          ? 'اتوقفت تنبيهات الجهاز ده. التنبيهات جوه الموقع لسه شغالة.'
          : 'Notifications are off for this device. In-site alerts still work.');
      }
    } finally {
      setBusy(false);
    }
  };

  const note: React.CSSProperties = {
    margin: 0, fontSize: '0.8rem', color: '#5C3420', lineHeight: 1.7,
  };
  const button: React.CSSProperties = {
    background: state === 'enabled' ? '#FFFFFF' : '#5C3420',
    color: state === 'enabled' ? '#3A2113' : '#FFFFFF',
    border: '1.5px solid #5C3420',
    borderRadius: '999px',
    padding: '7px 16px',
    fontWeight: 900,
    fontSize: '0.8rem',
    cursor: busy ? 'wait' : 'pointer',
    whiteSpace: 'nowrap',
  };

  return (
    <div style={{ display: 'grid', gap: '8px', background: '#FBF3E9', padding: '12px', borderRadius: '12px', border: '1px solid #F9E4D8' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <strong style={{ fontSize: '0.86rem', color: '#3A2113' }}>
          {isAr ? 'تنبيهات الموبايل' : 'Phone notifications'}
        </strong>
        {(state === 'default' || state === 'needs-sign-in') && (
          <button type="button" disabled={busy} onClick={() => void enable()} style={button}>
            {busy
              ? (isAr ? 'استنى لحظة...' : 'One moment...')
              : (isAr ? 'فعّل التنبيهات' : 'Enable notifications')}
          </button>
        )}
        {state === 'enabled' && (
          <button type="button" disabled={busy} onClick={() => void disable()} style={button}>
            {busy
              ? (isAr ? 'استنى لحظة...' : 'One moment...')
              : (isAr ? 'مفعّلة — إيقاف' : 'On — turn off')}
          </button>
        )}
      </div>

      {state === 'needs-install' ? (
        <>
          <p style={note}>
            {isAr
              ? 'على الآيفون والآيباد التنبيهات بتشتغل من تطبيق دوايا اللي على الشاشة الرئيسية (iOS 16.4 أو أحدث)، مش من تبويب سفاري:'
              : 'On iPhone/iPad, notifications work from the DAWAYA home-screen app (iOS 16.4+), not from a Safari tab:'}
          </p>
          <ol style={{ ...note, paddingInlineStart: '20px', display: 'grid', gap: '2px' }}>
            <li>{isAr ? 'افتح dawaya.online في سفاري واضغط زر المشاركة.' : 'Open dawaya.online in Safari and tap Share.'}</li>
            <li>{isAr ? 'اختار «إضافة إلى الشاشة الرئيسية» وبعدين «إضافة».' : 'Choose “Add to Home Screen”, then “Add”.'}</li>
            <li>{isAr ? 'افتح دوايا من الأيقونة الجديدة وسجّل دخولك.' : 'Open DAWAYA from the new icon and sign in.'}</li>
            <li>{isAr ? 'ارجع هنا واضغط «فعّل التنبيهات» ووافق على الإذن.' : 'Come back here, tap “Enable notifications” and allow permission.'}</li>
          </ol>
        </>
      ) : state === 'denied' ? (
        <p style={note}>
          {isAr
            ? 'التنبيهات مرفوضة من إعدادات الجهاز. فعّلها من إعدادات الموبايل ← الإشعارات ← دوايا، وبعدين ارجع هنا. التنبيهات جوه الموقع شغالة في كل الأحوال.'
            : 'Notifications are blocked in device settings. Allow them in Settings → Notifications → DAWAYA, then come back here. In-site alerts work either way.'}
        </p>
      ) : state === 'android-app' ? (
        <p style={note}>
          {isAr
            ? 'انت فاتح من تطبيق الأندرويد، وتنبيهاته بتتفعّل من إعدادات إشعارات الموبايل نفسه.'
            : 'You are in the Android app; its notifications are controlled from the phone’s notification settings.'}
        </p>
      ) : state === 'unsupported' ? (
        <p style={note}>
          {isAr
            ? 'المتصفح ده مش بيدعم تنبيهات الويب. على الآيفون حدّث iOS لـ16.4 أو أحدث وضيف دوايا للشاشة الرئيسية، وهتشوف التنبيهات جوه الموقع في كل الأحوال.'
            : 'This browser does not support web notifications. On iPhone, update to iOS 16.4+ and add DAWAYA to the Home Screen; in-site alerts work either way.'}
        </p>
      ) : (
        <p style={note}>
          {isAr
            ? 'لما تفعّلها هتوصلك تنبيهات قبول الطلب وتجهيزه والرسائل الجديدة وميعاد جرعة الدواء، حتى والموبايل مقفول. التنبيهات عامة ومش بيظهر فيها محتوى رسائل ولا أسماء أدوية.'
            : 'When on, you get order accepted/ready, new-message and dose-time alerts even when the phone is locked. Alerts are generic — no message content or medicine names.'}
        </p>
      )}

      <div style={{
        display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between',
        alignItems: 'center', gap: '8px',
        borderTop: '1px solid #F9E4D8', paddingTop: '8px',
      }}>
        <div style={{ display: 'grid', gap: '2px' }}>
          <strong style={{ fontSize: '0.84rem', color: '#3A2113' }}>
            {isAr ? 'إشعارات دوايا العامة' : 'General DAWAYA notifications'}
          </strong>
          <span style={note}>
            {isAr
              ? 'أخبار وتحديثات وتهاني من دوايا لو فعّلتها بنفسك — وتقدر توقفها أي وقت.'
              : 'News, updates and greetings from DAWAYA if you turn this on.'}
          </span>
        </div>
        <button
          type="button"
          disabled={greetingsBusy}
          onClick={() => void toggleGreetings()}
          aria-pressed={greetings}
          style={{
            ...button,
            background: greetings ? '#5C3420' : '#FFFFFF',
            color: greetings ? '#FFFFFF' : '#3A2113',
            cursor: greetingsBusy ? 'wait' : 'pointer',
          }}
        >
          {greetings
            ? (isAr ? 'مفعّلة — إيقاف' : 'On — turn off')
             : (isAr ? 'فعّلها' : 'Turn on')}
        </button>
      </div>

      {message && (
        <p role="status" aria-live="polite" style={{ ...note, fontWeight: 800 }}>
          {message}
        </p>
      )}
    </div>
  );
}

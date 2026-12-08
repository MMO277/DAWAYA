import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from './i18n';
import {
  MAX_TIMES,
  askNotificationPermission,
  loadSaved,
  notificationsAllowed,
  openNotificationSettings,
  rearmAll,
  remindersSupported,
  removeMedicine,
  setTimes,
  subscribeSaved,
} from './savedMedicines';

export default function SavedMedicines() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const [list, setList] = useState(loadSaved);
  const [notifOk, setNotifOk] = useState(notificationsAllowed);
  const supported = remindersSupported();

  useEffect(() => subscribeSaved(() => setList(loadSaved())), []);

  // He may come back from the system settings screen with notifications turned on.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const ok = notificationsAllowed();
      setNotifOk((prev) => {
        if (!prev && ok) rearmAll(isAr);
        return ok;
      });
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [isAr]);

  const addTime = (id: string, times: string[]) => {
    if (supported && !notificationsAllowed()) {
      askNotificationPermission();
      setNotifOk(false);
    }
    setTimes(id, times, isAr);
  };

  return (
    <main className="wrap stack" style={{ gap: '16px' }} dir={isAr ? 'rtl' : 'ltr'}>
      <h1 style={{ margin: 0 }}>{isAr ? '💊 أدويتي المحفوظة' : '💊 My saved medicines'}</h1>

      {!supported && (
        <div className="notice">
          {isAr
            ? 'تذكير الجرعات اليومي بيشتغل في تطبيق الأندرويد. القائمة هنا محفوظة على جهازك.'
            : 'Daily reminders work in the Android app. Your list is saved on this device.'}
        </div>
      )}

      {supported && !notifOk && (
        <div className="notice" role="alert" style={{ borderColor: '#d97706' }}>
          {isAr
            ? 'الإشعارات مقفولة للتطبيق، فالتذكير مش هيظهر. افتح الإعدادات وشغّلها.'
            : 'Notifications are off for the app, so reminders will not show. Turn them on in settings.'}{' '}
          <button type="button" className="btn small" onClick={openNotificationSettings}>
            {isAr ? 'فتح الإعدادات' : 'Open settings'}
          </button>
        </div>
      )}

      {list.length === 0 && (
        <p>
          {isAr ? 'لسه مفيش أدوية محفوظة. افتح صفحة أي دواء واضغط ' : 'Nothing saved yet. Open a medicine and tap '}
          <b>{isAr ? '⭐ احفظ دوائي' : '⭐ Save to my medicines'}</b>.{' '}
          <Link to="/medicines">{isAr ? 'موسوعة الأدوية' : 'Browse medicines'}</Link>
        </p>
      )}

      {list.map((m) => (
        <section key={m.id} className="card stack" style={{ gap: '10px', padding: '14px' }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
            <Link to={`/medicine/${m.id}`} style={{ fontWeight: 800 }}>
              {m.name}
            </Link>
            <button type="button" className="btn small ghost" onClick={() => removeMedicine(m.id)}>
              {isAr ? 'إزالة' : 'Remove'}
            </button>
          </div>

          {supported && (
            <div className="row wrapRow" style={{ gap: '8px', alignItems: 'center' }}>
              <span>{isAr ? '⏰ التذكير اليومي:' : '⏰ Daily reminder:'}</span>
              {m.times.map((t, i) => (
                <span key={`${t}-${i}`} className="row" style={{ gap: '4px', alignItems: 'center' }}>
                  <input
                    type="time"
                    value={t}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const next = [...m.times];
                      next[i] = e.target.value;
                      addTime(m.id, next);
                    }}
                  />
                  <button
                    type="button"
                    className="btn small ghost"
                    aria-label={isAr ? 'حذف الميعاد' : 'Remove time'}
                    onClick={() => addTime(m.id, m.times.filter((_, k) => k !== i))}
                  >
                    ✕
                  </button>
                </span>
              ))}
              {m.times.length < MAX_TIMES && (
                <button type="button" className="btn small" onClick={() => addTime(m.id, [...m.times, m.times.length ? '20:00' : '09:00'])}>
                  {isAr ? '+ ضيف ميعاد' : '+ Add a time'}
                </button>
              )}
            </div>
          )}
        </section>
      ))}
    </main>
  );
}

import Icon from './Icon';
import React, { useEffect, useState } from 'react';
import {
  clearCommerceAlerts,
  CommerceAlert,
  getCommerceAlerts,
  markCommerceAlertsRead,
  notificationPermission,
  subscribeCommerceAlerts,
} from './dawayaNotifications';
import { useAuth } from './authContext';
import {
  WebPushState,
  enableWebPushNotifications,
  getWebPushState,
} from './pushRegistration';

/**
 * The customer's alert bell. Lives in the app shell so an order update raises a visible
 * alert on any screen, and offers the browser-notification permission only when the
 * customer asks for it (the order screen asks at the moment it becomes useful).
 */
export default function DawayaCommerceAlerts() {
  const { user } = useAuth();
  const [alerts, setAlerts] = useState<CommerceAlert[]>(() => getCommerceAlerts());
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState(notificationPermission());
  const [pushState, setPushState] = useState<WebPushState>('default');
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getWebPushState(user).then((next) => {
      if (!cancelled) setPushState(next);
    });
    return () => { cancelled = true; };
  }, [user?.uid]);

  useEffect(() => {
    const sync = () => {
      const next = getCommerceAlerts();
      setAlerts(next);
      // An alert that needs the customer's answer opens itself: that is the in-site
      // notification, and it is the whole point of not using a message provider.
      const actionNeeded = next.find((a) => !a.read && a.status === 'awaiting_customer');
      if (actionNeeded) setOpen(true);
    };
    sync();
    return subscribeCommerceAlerts(sync);
  }, []);

  const unread = alerts.filter((a) => !a.read).length;
  if (alerts.length === 0) return null;

  const enableNotifications = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const result = await enableWebPushNotifications(user);
      setPermission(notificationPermission());
      if (result === 'enabled') setPushState('enabled');
      else if (result === 'denied') setPushState('denied');
      else if (result === 'needs-install') setPushState('needs-install');
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div dir="rtl"style={{ position: 'fixed', bottom: '16px', left: '16px', zIndex: 260, maxWidth: '340px'}}>
      {open && (
        <div
          style={{
            background: '#3A2113',
            color: '#FBF3E9',
            border: '1px solid #3A2113',
            borderRadius: '14px',
            padding: '12px',
            marginBottom: '8px',
            boxShadow: '0 12px 30px rgba(36, 22, 16, 0.35)',
            display: 'grid',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
            <strong style={{ fontSize: '0.84rem'}}>تنبيهات طلباتك</strong>
            <button
              type="button"
              onClick={() => {
                clearCommerceAlerts();
                setOpen(false);
              }}
              style={{ background: 'rgba(251, 243, 233, 0.12)', color: '#FBF3E9', border: 'none', borderRadius: '8px', padding: '4px 8px', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer'}}
            >
              مسح
            </button>
          </div>
          <div style={{ display: 'grid', gap: '6px', maxHeight: '260px', overflowY: 'auto'}}>
            {alerts.map((a) => (
              <div key={a.id} style={{ background: a.read ? 'rgba(169, 138, 109, 0.12)': 'rgba(132, 48, 26, 0.16)', borderRadius: '10px', padding: '8px 10px'}}>
                <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#B84A26'}}>{a.title}</div>
                <div style={{ fontSize: '0.74rem', color: '#F3C6A5', marginTop: '2px'}}>{a.body}</div>
              </div>
            ))}
          </div>
          {(pushState === 'default' || permission === 'default') && pushState !== 'enabled' && (
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void enableNotifications()}
              style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px', fontSize: '0.76rem', fontWeight: 900, cursor: 'pointer'}}
            >
              {pushBusy ? 'استنى لحظة...' : 'فعّل تنبيهات الموبايل كمان'}
            </button>
          )}
          {pushState === 'needs-install' && (
            <div style={{ fontSize: '0.7rem', color: '#F3C6A5', fontWeight: 700, lineHeight: 1.7 }}>
              على الآيفون: ضيف دوايا للشاشة الرئيسية من زر المشاركة في سفاري، وافتحه من الأيقونة، وبعدين فعّل التنبيهات من حسابي ← الإعدادات.
            </div>
          )}
          {(permission === 'denied' || pushState === 'denied') && (
            <div style={{ fontSize: '0.7rem', color: '#A98A6D', fontWeight: 700 }}>
              الجهاز رافض التنبيهات — هتشوف التنبيهات جوه الموقع بس.
            </div>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) markCommerceAlertsRead();
        }}
        aria-label="تنبيهات الطلبات"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          background: '#3A2113',
          color: '#FFFFFF',
          border: '1px solid #3A2113',
          borderRadius: '999px',
          padding: '10px 14px',
          fontWeight: 900,
          fontSize: '0.8rem',
          cursor: 'pointer',
          boxShadow: '0 10px 24px rgba(36, 22, 16, 0.28)',
        }}
      >
        <span style={{ fontSize: '1rem'}}><Icon name="bell"size={18} /></span>
        <span>طلباتي</span>
        {unread > 0 && (
          <span style={{ background: '#EF4444', color: '#FFFFFF', borderRadius: '999px', minWidth: '20px', height: '20px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem', fontWeight: 900, padding: '0 5px'}}>
            {unread}
          </span>
        )}
      </button>
    </div>
  );
}

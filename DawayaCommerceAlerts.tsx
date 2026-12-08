import Icon from './Icon';
import React, { useEffect, useState } from 'react';
import {
  clearCommerceAlerts,
  CommerceAlert,
  getCommerceAlerts,
  markCommerceAlertsRead,
  notificationPermission,
  requestNotificationPermission,
  subscribeCommerceAlerts,
} from './dawayaNotifications';

/**
 * The customer's alert bell. Lives in the app shell so an order update raises a visible
 * alert on any screen, and offers the browser-notification permission only when the
 * customer asks for it (the order screen asks at the moment it becomes useful).
 */
export default function DawayaCommerceAlerts() {
  const [alerts, setAlerts] = useState<CommerceAlert[]>(() => getCommerceAlerts());
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState(notificationPermission());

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
    const next = await requestNotificationPermission();
    setPermission(next);
  };

  return (
    <div dir="rtl"style={{ position: 'fixed', bottom: '16px', left: '16px', zIndex: 260, maxWidth: '340px'}}>
      {open && (
        <div
          style={{
            background: '#0D1F38',
            color: '#F8FAFC',
            border: '1px solid #1E293B',
            borderRadius: '14px',
            padding: '12px',
            marginBottom: '8px',
            boxShadow: '0 12px 30px rgba(15, 23, 42, 0.35)',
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
              style={{ background: 'rgba(248,250,252,0.12)', color: '#F8FAFC', border: 'none', borderRadius: '8px', padding: '4px 8px', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer'}}
            >
              مسح
            </button>
          </div>
          <div style={{ display: 'grid', gap: '6px', maxHeight: '260px', overflowY: 'auto'}}>
            {alerts.map((a) => (
              <div key={a.id} style={{ background: a.read ? 'rgba(148,163,184,0.12)': 'rgba(16,185,129,0.16)', borderRadius: '10px', padding: '8px 10px'}}>
                <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#34D399'}}>{a.title}</div>
                <div style={{ fontSize: '0.74rem', color: '#CBD5E1', marginTop: '2px'}}>{a.body}</div>
              </div>
            ))}
          </div>
          {permission === 'default'&& (
            <button
              type="button"
              onClick={() => void enableNotifications()}
              style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px', fontSize: '0.76rem', fontWeight: 900, cursor: 'pointer'}}
            >
              فعّل تنبيهات المتصفح كمان
            </button>
          )}
          {permission === 'denied'&& (
            <div style={{ fontSize: '0.7rem', color: '#94A3B8', fontWeight: 700 }}>
              المتصفح رافض التنبيهات — هتشوف التنبيهات جوه الموقع بس.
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
          background: '#0D1F38',
          color: '#FFFFFF',
          border: '1px solid #1E293B',
          borderRadius: '999px',
          padding: '10px 14px',
          fontWeight: 900,
          fontSize: '0.8rem',
          cursor: 'pointer',
          boxShadow: '0 10px 24px rgba(15, 23, 42, 0.28)',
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

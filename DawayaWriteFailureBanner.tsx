import React, { useEffect, useState } from 'react';
import {
  clearCommerceWriteFailures,
  CommerceWriteFailure,
  getCommerceWriteFailures,
  subscribeCommerceWriteFailures,
} from './dawayaCommerceStore';

const SCOPE_LABELS: Record<string, string> = {
  order: 'الطلب',
  config: 'إعدادات البيع',
  pharmacy: 'بيانات الصيدلية',
  rx: 'الروشتة',
  promo: 'كود الخصم',
  warehouse: 'المخزن',
  'warehouse-order': 'طلبية المخزن',
  inbox: 'رسالة العميل',
};

/**
 * Shows every rejected write. The store used to swallow these, so a status change,
 * a pharmacy handover or a stock restore could look successful while the server had
 * refused it. This banner is the visible half of that fix.
 */
export default function DawayaWriteFailureBanner() {
  const [failures, setFailures] = useState<CommerceWriteFailure[]>(() => getCommerceWriteFailures());

  useEffect(() => {
    const sync = () => setFailures(getCommerceWriteFailures());
    sync();
    return subscribeCommerceWriteFailures(sync);
  }, []);

  if (failures.length === 0) return null;

  return (
    <div
      dir="rtl"
      role="alert"
      style={{
        position: 'fixed',
        bottom: '16px',
        right: '16px',
        left: '16px',
        zIndex: 300,
        maxWidth: '540px',
        marginInline: 'auto',
        background: '#7F1D1D',
        color: '#FEE2E2',
        border: '1px solid #FCA5A5',
        borderRadius: '14px',
        padding: '12px 14px',
        boxShadow: '0 12px 34px rgba(15, 23, 42, 0.35)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
        <div style={{ fontWeight: 900, fontSize: '0.86rem' }}>
          تغيير ما اتحفظش على السيرفر — العملية اترفضت
        </div>
        <button
          type="button"
          onClick={() => clearCommerceWriteFailures()}
          style={{
            background: 'rgba(254, 226, 226, 0.16)',
            color: '#FEE2E2',
            border: '1px solid rgba(254, 226, 226, 0.45)',
            borderRadius: '8px',
            padding: '4px 10px',
            fontSize: '0.74rem',
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          إخفاء
        </button>
      </div>
      <ul style={{ margin: '8px 0 0', paddingInlineStart: '18px', display: 'grid', gap: '6px', fontSize: '0.78rem', fontWeight: 700 }}>
        {failures.slice(0, 3).map((f) => (
          <li key={f.id}>
            {f.message}{' '}
            <span style={{ opacity: 0.8, fontWeight: 700 }}>
              ({SCOPE_LABELS[f.scope] || f.scope}
              {f.target ? `: ${f.target}` : ''})
            </span>
          </li>
        ))}
      </ul>
      {failures.length > 3 && (
        <div style={{ marginTop: '6px', fontSize: '0.72rem', opacity: 0.85, fontWeight: 700 }}>
          و{failures.length - 3} عملية أخرى مرفوضة
        </div>
      )}
    </div>
  );
}

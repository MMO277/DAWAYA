import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './authContext';
import { trustedAcceptBaseUrl } from './trustedOrderAcceptClient';
import SmartChoiceSelect from './SmartChoiceSelect';

type Decision = 'suspend' | 'reactivate' | 'archive' | 'remove_trial';

interface PharmacyMetrics {
  orders: number;
  activeOrders: number;
  deliveredOrders: number;
  partialReturnOrders: number;
  cancelledOrders: number;
  rejectedOrders: number;
  returnedOrders: number;
  failedDeliveryOrders: number;
  activeRxThreads: number;
  revenueEgp: number;
  averageDeliveredEgp: number;
  lastOrderAt: number;
  lastDeliveredAt: number;
}

interface PharmacyRow {
  pharmacyId: string;
  name: string;
  city: string;
  partnershipStatus: string;
  verificationStatus: string;
  publicationStatus: string;
  visibilityStatus: string;
  operatingStatus: string;
  hasPartnerRecord: boolean;
  hasCommerceRecord: boolean;
  hasPharmacyRecord?: boolean;
  updatedAt: number;
  metrics: PharmacyMetrics;
}

interface Summary {
  ok: true;
  days: number;
  generatedAt: number;
  pharmacies: PharmacyRow[];
  totals: {
    pharmacies: number;
    activePharmacies: number;
    suspendedPharmacies: number;
    activeOrders: number;
    revenueEgp: number;
  };
  privacy: string;
  revenueBasis?: string;
  orphanOrderPharmacyCount?: number;
  truncated: boolean;
}

const STATUS_LABELS: Record<string, string> = {
  active: 'نشطة',
  suspended: 'موقوفة',
  archived: 'مؤرشفة / منتهية',
  inactive: 'غير نشطة',
  pending: 'قيد المراجعة',
  draft: 'مسودة',
  rejected: 'مرفوضة',
  expired: 'منتهية',
  trial: 'تجريبية',
  trial_ended: 'انتهت التجربة',
  approved: 'معتمدة',
  '': 'غير مسجلة',
};

const money = (value: number) => `${Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;
const dateLabel = (value: number) => value
  ? new Date(value).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
  : 'لا يوجد طلب بعد';

function statusTone(status: string): { bg: string; color: string } {
  if (status === 'active' || status === 'approved') return { bg: '#dff5ea', color: '#07583f' };
  if (status === 'suspended' || status === 'rejected') return { bg: '#ffe3e0', color: '#9b241b' };
  if (status === 'archived' || status === 'trial_ended' || status === 'expired') return { bg: '#eceff1', color: '#52616b' };
  return { bg: '#fff0c2', color: '#6b4e00' };
}

export default function AdminPharmacyFollowup() {
  const { user } = useAuth();
  const [days, setDays] = useState(30);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [decision, setDecision] = useState<Decision | ''>('');
  const [reason, setReason] = useState('');
  const [confirmName, setConfirmName] = useState('');

  const callControl = useCallback(async (body: Record<string, unknown>) => {
    if (!user || typeof user.getIdToken !== 'function') {
      throw new Error('سجل دخول بحساب صاحب المنصة الأول.');
    }
    const idToken = await user.getIdToken();
    const base = trustedAcceptBaseUrl().replace(/\/+$/, '');
    let response: Response;
    try {
      response = await fetch(`${base}/api/admin/pharmacy-control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error('مفيش اتصال بخدمة إدارة الصيدليات، ومفيش حاجة اتغيرت.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok !== true) {
      throw new Error(String(data?.message || 'إجراء إدارة الصيدليات ما كملش، ومفيش حاجة اتغيرت.'));
    }
    return data;
  }, [user]);

  const load = useCallback(async (windowDays = days, refresh = false) => {
    setLoading(true);
    setError('');
    try {
      const data = await callControl({ action: 'summary', days: windowDays, ...(refresh ? { refresh: true } : {}) }) as Summary;
      setSummary(data);
      setSelectedId((current) => current && data.pharmacies.some((p) => p.pharmacyId === current)
        ? current
        : data.pharmacies[0]?.pharmacyId || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل متابعة الصيدليات.');
    } finally {
      setLoading(false);
    }
  }, [callControl, days]);

  useEffect(() => { void load(days); }, [days, load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (summary?.pharmacies || []).filter((p) => {
      if (statusFilter !== 'all' && p.partnershipStatus !== statusFilter) return false;
      if (!q) return true;
      return `${p.name} ${p.city} ${p.pharmacyId}`.toLowerCase().includes(q);
    });
  }, [search, statusFilter, summary]);

  const selected = summary?.pharmacies.find((p) => p.pharmacyId === selectedId) || filtered[0] || null;
  const needsConfirmName = decision === 'archive' || decision === 'remove_trial';
  const removalBlocked = Boolean(selected && needsConfirmName && (selected.metrics.activeOrders > 0 || selected.metrics.activeRxThreads > 0));

  const runDecision = async () => {
    if (!selected || !decision) return;
    if (reason.trim().length < 3) {
      setError('اكتب سبب واضح للإجراء عشان يتسجل في سجل الإدارة.');
      return;
    }
    if (needsConfirmName && confirmName.trim() !== selected.name) {
      setError('اكتب اسم الصيدلية بالظبط للتأكيد قبل الإزالة أو الأرشفة.');
      return;
    }
    setBusy(true);
    setError('');
    setToast('');
    try {
      const data = await callControl({
        action: 'set_status',
        pharmacyId: selected.pharmacyId,
        decision,
        reason: reason.trim(),
        ...(needsConfirmName ? { confirmName: confirmName.trim() } : {}),
      });
      setToast(String(data.message || 'تم تنفيذ الإجراء.'));
      setDecision('');
      setReason('');
      setConfirmName('');
      await load(days, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'الإجراء ما كملش، ومفيش حاجة اتغيرت.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section dir="rtl" className="stack" style={{ gap: '16px' }}>
      <div className="card" style={{ padding: '20px', borderTop: '4px solid #0a7a55' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: '0 0 6px' }}>إدارة ومتابعة الصيدليات</h2>
            <p className="small muted" style={{ margin: 0 }}>
              صاحب المنصة بس · أرقام تشغيل مجمعة · من غير شات أو روشتات أو بيانات مرضى.
            </p>
          </div>
          <button type="button" className="btn small ghost" onClick={() => void load(days, true)} disabled={loading || busy}>
            تحديث الأرقام
          </button>
        </div>
      </div>

      {toast && <div className="notice" style={{ background: '#dcfce7', color: '#166534', border: '1px solid #16a34a', fontWeight: 800 }}>{toast}</div>}
      {error && <div className="notice" style={{ background: '#fee2e2', color: '#991b1b', border: '1px solid #dc2626', fontWeight: 800 }}>{error}</div>}
      {summary?.truncated && (
        <div className="notice" style={{ background: '#fff7db', color: '#6b4e00', border: '1px solid #ecd27a', fontWeight: 700 }}>
          الأرقام وصلت لحد المسح الآمن؛ قلّل الفترة أو راجع السجل، لأن جزءًا من الصيدليات أو الطلبات أو الروشتات المفتوحة قد لا يكون داخل الرقم.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
        {[
          ['صيدلية مسجلة', summary?.totals.pharmacies ?? '—'],
          ['نشطة', summary?.totals.activePharmacies ?? '—'],
          ['طلبات شغالة دلوقتي', summary?.totals.activeOrders ?? '—'],
          [`إيراد مؤكد لطلبات آخر ${days} يوم واتسلمت`, summary ? money(summary.totals.revenueEgp) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="card" style={{ padding: '16px' }}>
            <strong style={{ display: 'block', fontSize: '1.45rem', color: '#07583f' }}>{value}</strong>
            <span className="small muted">{label}</span>
          </div>
        ))}
      </div>

      <div className="card" style={{ padding: '14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
        <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث باسم الصيدلية أو المدينة" />
        <SmartChoiceSelect value={statusFilter} onChange={setStatusFilter}
          modalTitle="حالة الصيدلية"
          options={[
            { value: 'all', label: 'كل الحالات' },
            ...Object.entries(STATUS_LABELS).filter(([key]) => key).map(([key, label]) => ({ value: key, label })),
          ]} />
        <SmartChoiceSelect value={String(days)} onChange={(v) => setDays(Number(v))}
          modalTitle="فترة المتابعة"
          options={[
            { value: '1', label: 'النهاردة' },
            { value: '7', label: 'آخر 7 أيام' },
            { value: '30', label: 'آخر 30 يوم' },
            { value: '90', label: 'آخر 90 يوم' },
          ]} />
      </div>

      {loading ? (
        <div className="card center" style={{ padding: '28px' }}>بنحمّل متابعة الصيدليات…</div>
      ) : filtered.length === 0 ? (
        <div className="card center" style={{ padding: '28px' }}>
          <h3 style={{ marginTop: 0 }}>لا توجد صيدليات مطابقة</h3>
          <p className="small muted">لو الصيدلية التجريبية مش ظاهرة هنا، فهي لسه مش مربوطة بسجل صيدلية في دوايا ولازم تتراجع من طلب الانضمام.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: '16px', alignItems: 'start' }}>
          <div className="stack" style={{ gap: '10px' }}>
            {filtered.map((p) => {
              const tone = statusTone(p.partnershipStatus);
              const isSelected = selected?.pharmacyId === p.pharmacyId;
              return (
                <article key={p.pharmacyId} className="card" style={{ padding: '16px', border: isSelected ? '2px solid #0a7a55' : undefined }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'flex-start' }}>
                    <div>
                      <h3 style={{ margin: '0 0 4px' }}>{p.name || 'صيدلية بدون اسم'}</h3>
                      <div className="small muted">{p.city || 'المدينة غير مسجلة'} · {p.verificationStatus === 'verified' ? 'موثقة' : 'غير موثقة'}</div>
                    </div>
                    <span style={{ ...tone, padding: '5px 10px', borderRadius: '999px', fontWeight: 800, fontSize: '.8rem', whiteSpace: 'nowrap' }}>
                      {STATUS_LABELS[p.partnershipStatus] || p.partnershipStatus || 'غير مسجلة'}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', margin: '14px 0', textAlign: 'center' }}>
                    <div><strong>{p.metrics.activeOrders}</strong><div className="small muted">طلب شغال</div></div>
                    <div><strong>{p.metrics.deliveredOrders + p.metrics.partialReturnOrders}</strong><div className="small muted">طلب مُسلّم</div></div>
                    <div><strong>{money(p.metrics.revenueEgp)}</strong><div className="small muted">إيراد مُسلّم</div></div>
                  </div>
                  <div className="small muted">آخر طلب: {dateLabel(p.metrics.lastOrderAt)}</div>
                  <button type="button" className="btn small ghost" style={{ marginTop: '12px' }} onClick={() => { setSelectedId(p.pharmacyId); setDecision(''); }}>
                    متابعة وإدارة
                  </button>
                </article>
              );
            })}
          </div>

          {selected && (
            <aside className="card stack" style={{ padding: '18px', gap: '14px', position: 'sticky', top: '12px' }}>
              <div>
                <h3 style={{ margin: '0 0 4px' }}>{selected.name || 'صيدلية بدون اسم'}</h3>
                <div className="small muted">
                  {selected.city || 'المدينة غير مسجلة'} · {selected.verificationStatus === 'verified' ? 'موثقة' : 'غير موثقة'} · {STATUS_LABELS[selected.partnershipStatus] || selected.partnershipStatus}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '10px' }}>
                {[
                  ['إيراد مُسلّم', money(selected.metrics.revenueEgp)],
                  ['طلب مُسلّم', selected.metrics.deliveredOrders + selected.metrics.partialReturnOrders],
                  ['متوسط الطلب', money(selected.metrics.averageDeliveredEgp)],
                  ['طلبات شغالة', selected.metrics.activeOrders],
                  ['روشتات مفتوحة', selected.metrics.activeRxThreads],
                  ['ملغي / مرفوض', selected.metrics.cancelledOrders + selected.metrics.rejectedOrders],
                  ['مرتجع / فشل توصيل', selected.metrics.returnedOrders + selected.metrics.failedDeliveryOrders],
                ].map(([label, value]) => (
                  <div key={label} style={{ background: 'var(--tint)', borderRadius: '12px', padding: '12px' }}>
                    <strong style={{ display: 'block', color: '#07583f' }}>{value}</strong>
                    <span className="small muted">{label}</span>
                  </div>
                ))}
              </div>
              <p className="small muted" style={{ margin: 0 }}>دي أعداد وحالات وإيراد مجمع بس، من غير فتح أي طلب أو معرفة المريض أو الدواء.</p>

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '14px' }} className="stack">
                <h4 style={{ margin: 0 }}>تحكم صاحب المنصة</h4>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button type="button" className="btn small ghost" onClick={() => setDecision('suspend')} disabled={['suspended', 'archived', 'trial_ended'].includes(selected.partnershipStatus)}>إيقاف مؤقت</button>
                  <button type="button" className="btn small" onClick={() => setDecision('reactivate')} disabled={selected.verificationStatus !== 'verified' || !['suspended', 'inactive'].includes(selected.partnershipStatus)}>إعادة تفعيل</button>
                  <button type="button" className="btn small ghost" onClick={() => setDecision('archive')} disabled={!['suspended', 'inactive'].includes(selected.partnershipStatus)}>أرشفة</button>
                  <button type="button" className="btn small" style={{ background: '#b3261e', color: '#fff' }} onClick={() => setDecision('remove_trial')} disabled={!['suspended', 'inactive'].includes(selected.partnershipStatus)}>إنهاء التجربة وإزالة</button>
                </div>
                {selected.verificationStatus !== 'verified' && <p className="small muted" style={{ margin: 0 }}>إعادة التفعيل مقفولة لحد ما الصيدلية تبقى موثقة.</p>}
                {!['suspended', 'inactive'].includes(selected.partnershipStatus) && <p className="small muted" style={{ margin: 0 }}>الأرشفة وإنهاء التجربة بيفتحوا بعد الإيقاف المؤقت وخلاص الطلبات والروشتات المفتوحة، عشان ما يدخلش شغل جديد أثناء الإزالة.</p>}

                {decision && (
                  <div className="stack" style={{ gap: '10px', background: 'var(--tint)', borderRadius: '14px', padding: '14px' }}>
                    <strong>
                      {decision === 'suspend' && 'تأكيد الإيقاف المؤقت'}
                      {decision === 'reactivate' && 'تأكيد إعادة التفعيل'}
                      {decision === 'archive' && 'تأكيد أرشفة الصيدلية'}
                      {decision === 'remove_trial' && 'تأكيد إنهاء التجربة وإزالة الصيدلية'}
                    </strong>
                    <p className="small muted" style={{ margin: 0 }}>
                      {decision === 'suspend' && 'هيخفي الصيدلية وفروعها ويوقف الشغل الجديد، والطلبات والروشتات الشغالة تكمل للنهاية. طلب بدأ قبل الإيقاف قد يصل خلال ثوانٍ قليلة (حتى 30 ثانية)، فاستنى وراجع الشغل المفتوح قبل الأرشفة.'}
                      {decision === 'reactivate' && 'هترجع الصيدلية الموثقة من الإيقاف من غير ما نغيّر توثيقها أو ننشر مسودة. حالة التشغيل والفروع هتفضل مغلقة لحد ما صاحب الصيدلية يراجعها ويفتحها بنفسه، وصلاحيات الموظفين الملغية ما بترجعش لوحدها.'}
                      {needsConfirmName && 'هتختفي الصيدلية وتتلغي صلاحيات فريقها، مع حفظ الطلبات والإيرادات وسجل الإدارة. مفيش حذف نهائي للتاريخ.'}
                    </p>
                    {removalBlocked && (
                      <p style={{ margin: 0, color: '#991b1b', fontWeight: 800 }}>
                        لسه فيه {selected.metrics.activeOrders} طلب شغال و{selected.metrics.activeRxThreads} روشتة مفتوحة. الإزالة والأرشفة مقفولين لحد ما الشغل ده يخلص أو يتلغي ويتسوى.
                      </p>
                    )}
                    <label className="small" style={{ fontWeight: 800 }}>
                      سبب الإجراء
                      <textarea className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: الصيدلية اختارت تنهي التجربة" style={{ width: '100%', marginTop: '6px' }} />
                    </label>
                    {needsConfirmName && (
                      <label className="small" style={{ fontWeight: 800 }}>
                        اكتب اسم الصيدلية للتأكيد
                        <input className="input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={selected.name} style={{ width: '100%', marginTop: '6px' }} />
                      </label>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn small"
                        style={needsConfirmName ? { background: '#b3261e', color: '#fff' } : undefined}
                        onClick={() => void runDecision()}
                        disabled={busy || removalBlocked || reason.trim().length < 3 || (needsConfirmName && confirmName.trim() !== selected.name)}
                      >
                        {busy ? 'بننفذ…' : 'تنفيذ الإجراء'}
                      </button>
                      <button type="button" className="btn small ghost" onClick={() => { setDecision(''); setReason(''); setConfirmName(''); }} disabled={busy}>رجوع</button>
                    </div>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      <p className="small" style={{ background: '#eaf4ef', borderRight: '5px solid #0a7a55', padding: '14px', borderRadius: '12px', margin: 0 }}>
        <strong>حد الخصوصية:</strong> {summary?.revenueBasis ? `${summary.revenueBasis} ` : ''}{summary?.privacy || 'هنا تشوف عدد الطلبات وحالتها والإيراد المجمع بس. الشات والروشتة واسم المريض ورقمه وعنوانه وأصناف الطلب مش ظاهرة للإدارة.'}
      </p>
    </section>
  );
}

import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from './authContext';
import { useLang } from './i18n';
import {
  listMedicineErrorReviewQueue,
  listMyMedicineErrorReports,
  reviewMedicineErrorReport,
  submitMedicineErrorReport,
  type MedicineErrorReport,
} from './medicineErrorReports';

const REVIEWER_ROLES = ['reviewer', 'regional_manager', 'admin', 'super_admin', 'owner'];

const CATEGORIES: Array<[string, string, string]> = [
  ['price', 'سعر', 'Price'],
  ['identity', 'اسم أو هوية الدواء', 'Medicine identity'],
  ['composition', 'المادة الفعالة أو التركيز', 'Composition or strength'],
  ['safety', 'تحذير أو تداخل أو جرعة', 'Warning, interaction or dose'],
  ['barcode', 'باركود', 'Barcode'],
  ['availability', 'توفر', 'Availability'],
  ['other', 'أخرى', 'Other'],
];

const STATUS_LABELS: Record<string, [string, string]> = {
  new: ['جديد', 'New'],
  in_review: ['قيد المراجعة', 'In review'],
  corrected: ['تم التصحيح', 'Corrected'],
  rejected: ['لم يثبت الخطأ', 'Not confirmed'],
  needs_egyptian_label: ['يحتاج نشرة مصرية أو تحقق صيدلي', 'Needs Egyptian label / pharmacist check'],
};

const card: CSSProperties = { padding: '18px', borderRadius: 'var(--ds-r-md)', display: 'grid', gap: '12px' };
const label: CSSProperties = { display: 'grid', gap: '4px', fontSize: '0.82rem', fontWeight: 700, color: 'var(--ds-ink)' };
const input: CSSProperties = {
  border: '1px solid var(--line, #cbd5e1)',
  borderRadius: '10px',
  padding: '10px 12px',
  fontSize: '0.9rem',
  width: '100%',
  background: 'var(--ds-surface, #fff)',
  color: 'var(--ds-ink)',
};

export default function TrustReportPage() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const L = (ar: string, en: string) => (isAr ? ar : en);
  const { user, role, openAuthModal } = useAuth();
  const [params] = useSearchParams();

  const [medicineName, setMedicineName] = useState(params.get('name') || '');
  const medicineId = params.get('medicine') || '';
  const [category, setCategory] = useState('price');
  const [description, setDescription] = useState('');
  const [suggestedCorrection, setSuggestedCorrection] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [mine, setMine] = useState<MedicineErrorReport[]>([]);
  const [queue, setQueue] = useState<MedicineErrorReport[]>([]);
  const [decisions, setDecisions] = useState<Record<string, { status: string; note: string }>>({});

  const isReviewer = Boolean(role && REVIEWER_ROLES.includes(role));

  const refresh = useCallback(async () => {
    if (!user?.uid) return;
    try {
      setMine(await listMyMedicineErrorReports(user.uid));
    } catch {
      /* the form still works; the list is best-effort */
    }
    if (isReviewer) {
      try {
        setQueue(await listMedicineErrorReviewQueue());
      } catch {
        setQueue([]);
      }
    }
  }, [user?.uid, isReviewer]);

  useEffect(() => {
    window.scrollTo(0, 0);
    void refresh();
  }, [refresh]);

  const submit = async () => {
    if (!user?.uid) {
      openAuthModal();
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await submitMedicineErrorReport(user.uid, {
        medicineId,
        medicineName,
        category,
        description,
        suggestedCorrection,
        sourceUrl,
      });
      setDescription('');
      setSuggestedCorrection('');
      setSourceUrl('');
      setMessage(L('وصل بلاغك. هتلاقي حالته تحت، والمراجعة بتتم قبل أي تصحيح منشور.', 'Your report was received. Its status appears below; review happens before any published correction.'));
      await refresh();
    } catch (err) {
      const text = String((err as Error)?.message || '');
      setMessage(
        text.startsWith('invalid-report')
          ? L('راجع الحقول: اسم الدواء، ووصف الخطأ في 10 حروف على الأقل، ورابط المصدر لو كتبته لازم يبدأ بـ https.', 'Check the fields: medicine name, an error description of at least 10 characters, and an https source link if you add one.')
          : L('تعذر إرسال البلاغ حاليًا. تقدر تبعته على support@dawaya.online.', 'Could not send the report right now. You can email support@dawaya.online.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const decide = async (report: MedicineErrorReport) => {
    if (!user?.uid) return;
    const decision = decisions[report.id] || { status: 'in_review', note: '' };
    setBusy(true);
    setMessage('');
    try {
      await reviewMedicineErrorReport(report, user.uid, {
        status: decision.status,
        reviewNote: decision.note,
      });
      setMessage(L('اتسجل قرار المراجعة.', 'Review decision recorded.'));
      await refresh();
    } catch {
      setMessage(L('تعذر تسجيل القرار. القرار يحتاج سببًا مكتوبًا، والحالات المصححة أو المرفوضة لا تُفتح من جديد.', 'Could not record the decision. A written reason is required, and corrected/rejected reports cannot be reopened.'));
    } finally {
      setBusy(false);
    }
  };

  const statusText = (status: string) => {
    const pair = STATUS_LABELS[status];
    return pair ? (isAr ? pair[0] : pair[1]) : status;
  };

  const reportRow = (report: MedicineErrorReport, withDecision: boolean) => (
    <li key={report.id} style={{ borderTop: '1px solid var(--line, #e2e8f0)', paddingTop: '10px', display: 'grid', gap: '6px' }}>
      <div style={{ fontSize: '0.9rem', color: 'var(--ds-ink)' }}>
        <strong>{report.medicineName}</strong>
        {report.medicineId ? (
          <>
            {' · '}
            <Link to={`/medicine/${report.medicineId}`}>{L('صفحة الدواء', 'Medicine page')}</Link>
          </>
        ) : null}
        {' · '}
        <span>{statusText(report.status)}</span>
      </div>
      <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: 1.7, color: 'var(--ds-ink)' }}>{report.description}</p>
      {report.reviewNote ? (
        <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.7, color: 'var(--ds-muted)' }}>
          {L('قرار المراجعة:', 'Review decision:')} {report.reviewNote}
        </p>
      ) : null}
      {withDecision && report.status !== 'corrected' && report.status !== 'rejected' ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <select
            aria-label={L('قرار المراجعة', 'Review decision')}
            value={(decisions[report.id] || { status: 'in_review' }).status}
            onChange={(e) =>
              setDecisions((prev) => ({ ...prev, [report.id]: { status: e.target.value, note: prev[report.id]?.note || '' } }))
            }
            style={{ ...input, width: 'auto' }}
          >
            {['in_review', 'corrected', 'rejected', 'needs_egyptian_label'].map((s) => (
              <option key={s} value={s}>{statusText(s)}</option>
            ))}
          </select>
          <input
            aria-label={L('سبب القرار', 'Decision reason')}
            value={decisions[report.id]?.note || ''}
            onChange={(e) =>
              setDecisions((prev) => ({ ...prev, [report.id]: { status: prev[report.id]?.status || 'in_review', note: e.target.value } }))
            }
            placeholder={L('سبب القرار والمصدر', 'Decision reason and source')}
            style={{ ...input, flex: 1, minWidth: '200px' }}
          />
          <button type="button" className="btn small" disabled={busy} onClick={() => void decide(report)}>
            {L('تسجيل القرار', 'Record decision')}
          </button>
        </div>
      ) : null}
    </li>
  );

  return (
    <main className="wrap" style={{ maxWidth: '760px', margin: '0 auto', padding: '20px 16px 60px', display: 'grid', gap: '14px' }}>
      <div>
        <h1 style={{ fontSize: '1.35rem', fontWeight: 600, color: 'var(--ds-ink)', margin: '14px 0 6px' }}>
          {L('بلّغ عن خطأ في بيانات دواء', 'Report an error in medicine data')}
        </h1>
        <p style={{ margin: 0, color: 'var(--ds-muted)', fontSize: '0.9rem', lineHeight: 1.8 }}>
          {L(
            'البلاغ يدخل قائمة مراجعة، ولا يغيّر صفحة الدواء تلقائيًا. التصحيح يُنشر فقط بعد التحقق من مصدر رسمي أو نشرة مصرية، وتظل حالة تحقق المستحضر ظاهرة كما هي حتى اعتماد صيدلي. لا تكتب بيانات طبية شخصية في البلاغ.',
            'A report enters a review queue and never changes a medicine page automatically. A correction is published only after checking an official source or Egyptian leaflet, and the product verification status stays visible until pharmacist approval. Do not include personal medical details.',
          )}
        </p>
        <p style={{ margin: '8px 0 0', fontSize: '0.86rem' }}>
          <Link to="/methodology">{L('منهجية البيانات', 'Data methodology')}</Link>
          {' · '}
          <Link to="/sources">{L('المصادر وحالة التحقق', 'Sources and verification status')}</Link>
          {' · '}
          <Link to="/about">{L('عن دوايا', 'About DAWAYA')}</Link>
        </p>
      </div>

      <section className="card" style={card}>
        <label style={label}>
          <span>{L('اسم الدواء', 'Medicine name')}</span>
          <input style={input} value={medicineName} onChange={(e) => setMedicineName(e.target.value)} maxLength={160} />
        </label>
        <label style={label}>
          <span>{L('نوع الخطأ', 'Error type')}</span>
          <select style={input} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map(([value, ar, en]) => (
              <option key={value} value={value}>{isAr ? ar : en}</option>
            ))}
          </select>
        </label>
        <label style={label}>
          <span>{L('الخطأ الذي رأيته', 'What is wrong')}</span>
          <textarea style={input} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </label>
        <label style={label}>
          <span>{L('التصحيح المقترح (اختياري)', 'Suggested correction (optional)')}</span>
          <textarea style={input} rows={2} value={suggestedCorrection} onChange={(e) => setSuggestedCorrection(e.target.value)} maxLength={1000} />
        </label>
        <label style={label}>
          <span>{L('رابط مصدر رسمي (اختياري)', 'Official source link (optional)')}</span>
          <input style={input} dir="ltr" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://" maxLength={500} />
        </label>
        {message ? (
          <p role="status" aria-live="polite" style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.7, color: 'var(--ds-ink)' }}>{message}</p>
        ) : null}
        <button type="button" className="btn" disabled={busy} onClick={() => void submit()}>
          {user
            ? busy
              ? L('جارٍ الإرسال…', 'Sending…')
              : L('إرسال البلاغ للمراجعة', 'Send report for review')
            : L('سجّل الدخول لإرسال البلاغ', 'Sign in to send a report')}
        </button>
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ds-muted)', lineHeight: 1.7 }}>
          {L('من غير حساب؟ راسلنا على ', 'No account? Email ')}
          <a href="mailto:support@dawaya.online">support@dawaya.online</a>
          {L(' واذكر اسم الدواء ورابط صفحته.', ' with the medicine name and page link.')}
        </p>
      </section>

      {user && mine.length > 0 ? (
        <section className="card" style={card}>
          <h2 style={{ margin: 0, fontSize: '1rem', color: 'var(--ds-ink)' }}>{L('بلاغاتك', 'Your reports')}</h2>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '10px' }}>
            {mine.map((r) => reportRow(r, false))}
          </ul>
        </section>
      ) : null}

      {isReviewer ? (
        <section className="card" style={card}>
          <h2 style={{ margin: 0, fontSize: '1rem', color: 'var(--ds-ink)' }}>{L('قائمة المراجعة', 'Review queue')}</h2>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ds-muted)', lineHeight: 1.7 }}>
            {L(
              'القرار هنا يسجّل نتيجة المراجعة فقط؛ تصحيح بيانات الدواء يتم في مسار التحرير المعتاد بمصدر موثق، ولا يرفع حالة التحقق وحده.',
              'A decision here records the review outcome only; medicine data is corrected through the usual editing path with a documented source, and this alone does not raise verification status.',
            )}
          </p>
          {queue.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ds-muted)' }}>{L('لا توجد بلاغات في القائمة.', 'No reports in the queue.')}</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '10px' }}>
              {queue.map((r) => reportRow(r, true))}
            </ul>
          )}
        </section>
      ) : null}
    </main>
  );
}

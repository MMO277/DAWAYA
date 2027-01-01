import React, { useState } from 'react';
import { adminPushBroadcast } from './pushRegistration';

/**
 * Owner/admin general broadcast: any title/body/internal page.
 * Flow is preview-first: see how many opted-in users/devices would get
 * it, send a test to your own phone, then confirm the real send.
 * Server enforces: general-opt-in users only, one send per message id,
 * at most one every 24 hours and three every 7 days.
 */
const TEMPLATES = [
  {
    id: 'ramadan',
    label: 'رمضان',
    title: 'رمضان كريم من دوايا 🌙',
    body: 'كل سنة وانت طيب. دوايا تتمنى لك شهرًا مباركًا وصحة دايمة.',
  },
  {
    id: 'eid-fitr',
    label: 'عيد الفطر',
    title: 'عيد فطر مبارك من دوايا 🌙',
    body: 'كل سنة وانت طيب. دوايا تتمنى لك عيدًا سعيدًا وصحة دايمة.',
  },
  {
    id: 'eid-adha',
    label: 'عيد الأضحى',
    title: 'عيد أضحى مبارك من دوايا 🌙',
    body: 'كل سنة وانت طيب. دوايا تتمنى لك عيدًا سعيدًا وصحة دايمة.',
  },
  {
    id: 'update',
    label: 'تحديث',
    title: 'جديد في دوايا',
    body: 'فيه تحديث جديد في دوايا، افتح التطبيق وشوفه.',
  },
  { id: 'custom', label: 'رسالة حرة', title: '', body: '' },
] as const;
const PATHS = [
  { value: '/', label: 'الرئيسية' },
  { value: '/medicines', label: 'الأدوية' },
  { value: '/tracker', label: 'مواعيدي' },
  { value: '/account', label: 'حسابي' },
  { value: '/games', label: 'الألعاب' },
] as const;
const newMessageId = () =>
  `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default function AdminPushBroadcast({
  user,
  isAr,
}: {
  user: { uid: string; getIdToken?: () => Promise<string> } | null | undefined;
  isAr: boolean;
}) {
  const [templateId, setTemplateId] = useState<string>('custom');
  const [title, setTitle] = useState<string>('');
  const [body, setBody] = useState<string>('');
  const [occasion, setOccasion] = useState<string>(newMessageId);
  const [path, setPath] = useState<string>('/');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);

  const pick = (id: string) => {
    const t = TEMPLATES.find((item) => item.id === id);
    if (!t) return;
    setTemplateId(id);
    setTitle(t.title);
    setBody(t.body);
    setOccasion(newMessageId());
    setPreview(null);
    setStatus('');
  };

  const run = async (action: 'preview' | 'test' | 'send') => {
    if (busy || !user?.uid) return;
    if (action === 'send' && !window.confirm(isAr
      ? `هيتبعت الإشعار ده للي فعّلوا «إشعارات دوايا العامة» بس (${String(preview?.reachableUsers ?? '؟')} مستخدم). متأكد؟`
      : 'Send to opted-in users only?')) return;
    setBusy(action);
    setStatus('');
    try {
      const data = await adminPushBroadcast(user, {
        action, title, body, path, occasion,
        ...(action === 'send' ? { confirm: 'SEND' } : {}),
      });
      if (!data) {
        setStatus(isAr ? 'مقدرتش أوصل للسيرفر، جرّب تاني.' : 'Could not reach the server.');
        return;
      }
      if (data.ok !== true) {
        const messages: Record<string, string> = {
          FORBIDDEN: 'الإرسال للمالك والإدارة بس.',
          INVALID_INPUT: 'راجع العنوان والنص (من غير روابط خارجية أو أرقام تليفون).',
          ALREADY_SENT: 'الرسالة دي اتبعتت قبل كده، ومش هتتبعت تاني.',
          TOO_SOON: `لسه بدري — آخر إشعار كان قريب، وأقرب إرسال مسموح: ${new Date(Number(data.nextAllowedAt || 0)).toLocaleString('ar-EG')}.`,
        };
        setStatus(messages[String(data.error || '')]
          || (isAr ? 'حصلت مشكلة، جرّب تاني.' : 'Something went wrong.'));
        return;
      }
      if (action === 'preview') {
        setPreview(data);
        setStatus(isAr
          ? `اللي فعّلوا الإشعارات العامة: ${String(data.optedInUsers)} مستخدم، يوصلهم فعليًا: ${String(data.reachableUsers)} مستخدم على ${String(data.reachableDevices)} جهاز. اتبعت الأسبوع ده: ${String(data.sentThisWeek ?? 0)} من ٣.`
          : `Opted in: ${String(data.optedInUsers)}, reachable: ${String(data.reachableUsers)} users / ${String(data.reachableDevices)} devices.`);
      } else if (action === 'test') {
        setStatus(Number(data.sent || 0) > 0
          ? (isAr ? 'اتبعتت التجربة لجهازك، شوف موبايلك.' : 'Test sent to your device.')
          : (isAr
            ? 'مفيش جهاز مسجل لحسابك يستقبل التجربة — فعّل التنبيهات من حسابك الأول.'
            : 'No registered device on your account to receive the test.'));
      } else {
        setPreview(null);
        setOccasion(newMessageId());
        setStatus(isAr
          ? `اتبعت الإشعار ✅ وصل ${String(data.sentUsers)} مستخدم على ${String(data.sentDevices)} جهاز.`
          : `Sent to ${String(data.sentUsers)} users / ${String(data.sentDevices)} devices.`);
      }
    } finally {
      setBusy('');
    }
  };

  const input: React.CSSProperties = {
    width: '100%', padding: '9px 12px', borderRadius: '10px',
    border: '1px solid var(--line)', background: 'var(--card-bg)',
    color: 'var(--ink)', fontSize: '0.9rem',
  };

  return (
    <div className="card" style={{ padding: '18px', display: 'grid', gap: '12px' }}>
      <div>
        <h3 style={{ margin: '0 0 4px' }}>
          {isAr ? 'إشعارات دوايا العامة' : 'General DAWAYA notifications'}
        </h3>
        <p className="small muted" style={{ margin: 0, lineHeight: 1.8 }}>
          {isAr
            ? 'اكتب أي عنوان ونص واختار الصفحة اللي يفتحها الإشعار. هيوصل للي فعّلوا «إشعارات دوايا العامة» بنفسهم بس — مش لكل الناس. عاين العدد الأول، جرّب على موبايلك، وبعدين ابعت. بحد أقصى رسالة كل ٢٤ ساعة و٣ كل ٧ أيام.'
            : 'Write any title/body and pick the page it opens. Only general-opt-in users receive it. Preview, test, then send. Max one per 24 hours, three per week.'}
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => pick(t.id)}
            className="btn small"
            style={templateId === t.id
              ? { background: '#5C3420', color: '#FFFFFF' }
              : undefined}
          >
            {t.label}
          </button>
        ))}
      </div>

      <label style={{ display: 'grid', gap: '4px' }}>
        <span className="small">{isAr ? 'عنوان الإشعار' : 'Title'}</span>
        <input style={input} value={title} maxLength={60}
          onChange={(e) => { setTitle(e.target.value); setPreview(null); }} />
      </label>
      <label style={{ display: 'grid', gap: '4px' }}>
        <span className="small">{isAr ? 'نص الإشعار' : 'Body'}</span>
        <textarea style={input} value={body} maxLength={180} rows={2}
          onChange={(e) => { setBody(e.target.value); setPreview(null); }} />
      </label>
      <div style={{ display: 'grid', gap: '4px' }}>
        <span className="small">{isAr ? 'يفتح صفحة' : 'Opens page'}</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {PATHS.map((item) => (
            <button key={item.value} type="button" className="btn small"
              aria-pressed={path === item.value}
              onClick={() => { setPath(item.value); setPreview(null); }}
              style={path === item.value
                ? { background: '#5C3420', color: '#FFFFFF' } : undefined}>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Phone preview */}
      <div style={{
        background: '#1D120C', borderRadius: '16px', padding: '14px',
        color: '#F7EAD9', display: 'grid', gap: '2px', maxWidth: '420px',
      }}>
        <span style={{ fontSize: '0.72rem', opacity: 0.75 }}>دوايا · الآن</span>
        <strong style={{ fontSize: '0.95rem' }}>{title || '—'}</strong>
        <span style={{ fontSize: '0.86rem', lineHeight: 1.7 }}>{body || '—'}</span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <button type="button" className="btn small" disabled={Boolean(busy)}
          onClick={() => void run('preview')}>
          {busy === 'preview' ? '...' : (isAr ? 'معاينة العدد' : 'Preview audience')}
        </button>
        <button type="button" className="btn small ghost" disabled={Boolean(busy)}
          onClick={() => void run('test')}>
          {busy === 'test' ? '...' : (isAr ? 'جرّب على موبايلي' : 'Test on my phone')}
        </button>
        <button type="button" className="btn small" disabled={Boolean(busy) || !preview}
          onClick={() => void run('send')}
          style={{ background: preview ? '#A63D21' : undefined, color: preview ? '#FFFFFF' : undefined }}>
          {busy === 'send' ? '...' : (isAr ? 'ابعت للموافقين' : 'Send to opted-in')}
        </button>
      </div>
      {!preview && (
        <p className="small muted" style={{ margin: 0 }}>
          {isAr ? 'زرار الإرسال بيفتح بعد «معاينة العدد» عشان تبقى عارف هيوصل لمين.' : 'Send unlocks after preview.'}
        </p>
      )}
      {status && (
        <p role="status" aria-live="polite" style={{ margin: 0, fontWeight: 800, lineHeight: 1.8 }}>
          {status}
        </p>
      )}
    </div>
  );
}

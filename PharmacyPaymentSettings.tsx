import React, { useEffect, useState } from 'react';
import { db, doc, getDoc, writeBatch } from './firestoreLazy';
import {
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  normalizeEgyptianMobile,
  normalizeInstapayId,
  normalizePaymentMethods,
} from './paymentMethods';

/*
 * Pharmacy payment settings (manual transfer, no gateway).
 * Flags -> commercePharmacies/{id}.paymentMethods (signed-in readable).
 * Identifiers -> commercePharmacyPaymentPrivate/{id} (strict pharmacy
 * members only in firestore.rules; never public/admin/courier/patient).
 * Identifiers are kept in component state only — never localStorage and
 * never in the commerce store (which persists to the device cache).
 * Both documents are saved in ONE writeBatch and firestore.rules
 * proves with getAfter that flags and identifiers agree after the
 * commit, so a method can never appear enabled to patients before its
 * account exists and a partial publish is impossible (the order-create
 * rule also re-checks the identifier server-side).
 */
export default function PharmacyPaymentSettings({
  pharmacyId,
  notify,
}: {
  pharmacyId: string;
  notify: (msg: string, isError?: boolean) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [methods, setMethods] = useState(() => normalizePaymentMethods(null));
  const [vodafone, setVodafone] = useState('');
  const [instapay, setInstapay] = useState('');
  const [accountName, setAccountName] = useState('');

  useEffect(() => {
    let alive = true;
    if (!pharmacyId || !db) {
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([
      getDoc(doc(db, 'commercePharmacies', pharmacyId)).catch(() => null),
      getDoc(doc(db, 'commercePharmacyPaymentPrivate', pharmacyId)).catch(() => null),
    ]).then(([pub, priv]) => {
      if (!alive) return;
      setRegistered(Boolean(pub?.exists?.()));
      if (pub?.exists?.()) setMethods(normalizePaymentMethods(pub.data()?.paymentMethods));
      if (priv?.exists?.()) {
        const d = priv.data() || {};
        setVodafone(String(d.vodafoneCashNumber || ''));
        setInstapay(String(d.instapayId || ''));
        setAccountName(String(d.accountName || ''));
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [pharmacyId]);

  const toggle = (m: PaymentMethod) =>
    setMethods((prev) => ({ ...prev, [m]: !prev[m] }));

  const save = async () => {
    if (saving || !pharmacyId) return;
    const vodafoneNorm = vodafone.trim() ? normalizeEgyptianMobile(vodafone) : '';
    const instapayNorm = instapay.trim() ? normalizeInstapayId(instapay) : '';
    if (!methods.cash && !methods.vodafone_cash && !methods.instapay) {
      notify('لازم تفعّل وسيلة دفع واحدة على الأقل، وإلا العميل مش هيقدر يطلب.', true);
      return;
    }
    if (methods.vodafone_cash && !vodafoneNorm) {
      notify('اكتب رقم فودافون كاش صحيح (11 رقم يبدأ بـ 01) قبل تفعيله.', true);
      return;
    }
    if (vodafone.trim() && !vodafoneNorm) {
      notify('رقم فودافون كاش مش صحيح — راجعه قبل الحفظ.', true);
      return;
    }
    if (methods.instapay && !instapayNorm) {
      notify('اكتب معرّف إنستاباي صحيح (اسم المستخدم@instapay أو رقم الموبايل المسجل) قبل تفعيله.', true);
      return;
    }
    if (instapay.trim() && !instapayNorm) {
      notify('معرّف إنستاباي مش صحيح — راجعه قبل الحفظ.', true);
      return;
    }
    setSaving(true);
    try {
      // Atomic: identifiers + flags in one batch (rules getAfter check).
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'commercePharmacyPaymentPrivate', pharmacyId),
        {
          pharmacyId,
          vodafoneCashNumber: vodafoneNorm,
          instapayId: instapayNorm,
          accountName: accountName.trim().slice(0, 80),
          updatedAt: Date.now(),
        },
        { merge: true }
      );
      batch.set(
        doc(db, 'commercePharmacies', pharmacyId),
        { paymentMethods: methods, updatedAt: Date.now() },
        { mergeFields: ['paymentMethods', 'updatedAt'] }
      );
      await batch.commit();
      setVodafone(vodafoneNorm);
      setInstapay(instapayNorm);
      notify('اتحفظت وسائل الدفع. العميل هيشوف المفعّل منها بس، وبيانات الحساب مش هتظهر غير لعميل عنده طلب مقبول عندك.');
    } catch (e: any) {
      notify(
        'تعذر حفظ وسائل الدفع، والحفظ كله اتلغى ومفيش حاجة اتنشرت للعميل. ' + String(e?.code || e?.message || ''),
        true
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
        بنحمّل إعدادات الدفع…
      </div>
    );
  }
  if (!registered) {
    return (
      <div style={{ background: '#FFFBEB', padding: '16px', borderRadius: '14px', border: '1px solid #FDE68A', color: '#92400E', fontWeight: 700, fontSize: '0.84rem', lineHeight: 1.8 }}>
        الصيدلية دي لسه مش مربوطة بسجل التجارة، فإعدادات الدفع مش هتتحفظ هنا. كمّل ربط الصيدلية الأول.
      </div>
    );
  }

  const inputStyle: React.CSSProperties = {
    border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px',
    fontWeight: 700, fontSize: '0.86rem', width: '100%', boxSizing: 'border-box',
  };

  return (
    <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '14px', border: '1px solid #E2E8F0', display: 'grid', gap: '12px' }}>
      <strong style={{ fontSize: '0.92rem', color: '#0D1F38' }}>وسائل الدفع اللي العميل يختار منها</strong>
      <div style={{ fontSize: '0.78rem', color: '#475569', fontWeight: 700, lineHeight: 1.8 }}>
        التحويل بيتم مباشرة لحساب صيدليتك، ودوايا ما بتستلمش الفلوس ولا بتخصم من العميل.
        إعدادات الحساب دي للمالك/المدير بس. ورقم الحساب مش بيظهر للعامة ولا للإدارة ولا للمندوب — بيظهر بس للعميل اللي عنده طلب مقبول عندك، بعد تأكيد الإجمالي النهائي.
      </div>
      {(['cash', 'vodafone_cash', 'instapay'] as PaymentMethod[]).map((m) => (
        <label
          key={m}
          style={{
            display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer',
            border: methods[m] ? '2px solid #0a6b4e' : '1px solid #CBD5E1',
            background: methods[m] ? '#ECFDF5' : '#FFFFFF',
            borderRadius: '12px', padding: '11px 12px', fontWeight: 800, fontSize: '0.86rem', color: '#0D1F38',
          }}
        >
          <input type="checkbox" checked={methods[m]} onChange={() => toggle(m)} />
          {PAYMENT_METHOD_LABELS[m]}
          <span style={{ marginInlineStart: 'auto', fontSize: '0.74rem', color: methods[m] ? '#065F46' : '#64748B' }}>
            {methods[m] ? 'مفعّلة للعميل' : 'موقوفة'}
          </span>
        </label>
      ))}
      <label style={{ display: 'grid', gap: '4px', fontSize: '0.8rem', fontWeight: 800, color: '#0D1F38' }}>
        رقم فودافون كاش بتاع الصيدلية
        <input
          type="tel" dir="ltr" inputMode="tel" autoComplete="off"
          placeholder="01xxxxxxxxx" value={vodafone}
          onChange={(e) => setVodafone(e.target.value)} style={inputStyle}
        />
      </label>
      <label style={{ display: 'grid', gap: '4px', fontSize: '0.8rem', fontWeight: 800, color: '#0D1F38' }}>
        معرّف إنستاباي (InstaPay)
        <input
          type="text" dir="ltr" autoComplete="off"
          placeholder="name@instapay أو رقم الموبايل المسجل" value={instapay}
          onChange={(e) => setInstapay(e.target.value)} style={inputStyle}
        />
      </label>
      <label style={{ display: 'grid', gap: '4px', fontSize: '0.8rem', fontWeight: 800, color: '#0D1F38' }}>
        اسم صاحب الحساب (بيظهر للعميل قبل التحويل عشان يتأكد)
        <input
          type="text" autoComplete="off" maxLength={80}
          placeholder="مثال: صيدلية النور" value={accountName}
          onChange={(e) => setAccountName(e.target.value)} style={inputStyle}
        />
      </label>
      <button
        type="button" disabled={saving} onClick={() => void save()}
        style={{
          background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px',
          padding: '11px', fontWeight: 800, fontSize: '0.86rem',
          cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.65 : 1,
        }}
      >
        {saving ? 'بيتحفظ…' : 'حفظ وسائل الدفع'}
      </button>
    </div>
  );
}

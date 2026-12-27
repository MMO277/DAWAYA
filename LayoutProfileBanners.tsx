/**
 * Profile/schedule banners, split out of Layout so the anonymous shell
 * does not statically pull allergyData/trackerData (Firestore + the drug
 * catalogue) into first paint. Layout lazy-loads this at idle / for a
 * returning session; the banners themselves are unchanged.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { useLang } from './i18n';
import { useAuth } from './authContext';
import { useWhoCampaignAndVisibility } from './whoHealthCampaigns';
import { useSyncedHealthProfile } from './allergyData';
import { useSyncedSchedules } from './trackerData';



export function SmartWelcomeOnboardingBanner() {
  const { lang } = useLang();
  const { config: siteVisibility, activeCampaign } = useWhoCampaignAndVisibility();
  const isAr = lang === 'ar';
  const { user } = useAuth();
  const { profile } = useSyncedHealthProfile();
  const [dismissed, setDismissed] = useState(false);

  // Only show if user is signed in, has not set an occupation yet (or it is 'general'), and hasn't dismissed
  if (!user || (profile?.occupation && profile.occupation !== 'general') || dismissed) {
    return null;
  }

  const patientFirstName = user.displayName ? user.displayName.split(' ')[0] : (isAr ? 'يا فندم': 'there');

  return (
    <div
      className="wrap"
      style={{
        marginTop: '10px',
        marginBottom: '4px',
        animation: 'fadeIn 0.25s ease',
      }}
    >
      <div
        style={{
          background: 'linear-gradient(135deg, #3A2113 0%, #3A2113 50%, #5C3420 100%)',
          color: '#ffffff',
          padding: '12px 18px',
          borderRadius: '16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          boxShadow: '0 8px 24px rgba(58, 33, 19, 0.35)',
          border: '1.5px solid #B84A26',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px'}}>
          <span
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.14)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="20"height="20"viewBox="0 0 24 24"fill="none"stroke="#B84A26"strokeWidth="2.2"strokeLinecap="round"strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
          </span>
          <div>
            <strong style={{ fontSize: '0.95rem', display: 'block', color: '#ffffff', marginBottom: '2px'}}>
              {isAr
                ? `مرحباً ${patientFirstName} — استكمل إعداد ملف الأمان الدوائي`
                : `Welcome ${patientFirstName} — Complete your medication safety profile`}
            </strong>
            <span style={{ fontSize: '0.82rem', color: '#d1fae5', lineHeight: 1.4, display: 'block'}}>
              {isAr
                ? 'حدد طبيعة عملك لتفعيل الفحص التلقائي للأدوية المؤثرة على اليقظة والقيادة والجهاز التنفسي.'
                : 'Set your occupation to enable automated screening for alertness and workplace safety.'}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center'}}>
          <Link
            to="/health-profile"
            style={{
              background: '#84301A',
              color: '#ffffff',
              border: '1px solid rgba(255, 255, 255, 0.4)',
              fontWeight: 800,
              fontSize: '0.85rem',
              borderRadius: '999px',
              padding: '7px 16px',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>{isAr ? 'تحديد المهنة': 'Set Occupation'}</span>
          </Link>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            style={{
              background: 'rgba(255, 255, 255, 0.15)',
              border: 'none',
              color: '#ffffff',
              cursor: 'pointer',
              fontSize: '1rem',
              width: '44px',
              height: '44px',
              minWidth: '44px',
              minHeight: '44px',
              borderRadius: '50%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title={isAr ? 'إغلاق': 'Dismiss'}
          ><span aria-hidden="true" style={{ fontSize: '1.25rem', lineHeight: 1, fontWeight: 900 }}>×</span></button>
        </div>
      </div>
    </div>
  );
}

export function SmartCrossClinicSafetyBanner() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const { profile } = useSyncedHealthProfile();
  const { schedules } = useSyncedSchedules();

  // The safety engine pulls the whole drug catalog behind it, so it is imported only
  // when this banner can actually appear (two or more medicines), never on first paint.
  const [safetyResult, setSafetyResult] = useState<any>(null);
  useEffect(() => {
    let alive = true;
    const rawMeds = [
      ...(profile?.medications || []).map((m: any) => ({ id: m.id, rawName: m.drugName })),
      ...(schedules || []).map((s: any) => ({ id: s.antibioticId || undefined, rawName: s.medicineName })),
    ];
    if (rawMeds.length < 2) {
      setSafetyResult(null);
      return () => {
        alive = false;
      };
    }
    void import('./medicationSafetyEngine')
      .then((m) => {
        if (!alive) return;
        try {
          void m.evaluateMedicationSafetyAsync({ medications: rawMeds, healthProfile: profile }).then((r) => { if (alive) setSafetyResult(r); }).catch(() => { if (alive) setSafetyResult(null); });
        } catch (err) {
          console.warn('Cross-clinic safety check silent fallback:', err);
          setSafetyResult(null);
        }
      })
      .catch(() => {
        if (alive) setSafetyResult(null);
      });
    return () => {
      alive = false;
    };
  }, [profile, schedules]);

  if (!safetyResult || !Array.isArray(safetyResult.findings) || safetyResult.findings.length === 0) {
    return null;
  }

  const topFinding = safetyResult.findings[0];
  return (
    <div
      className="no-print"
      style={{
        background: 'linear-gradient(135deg, #7f1d1d 0%, #b91c1c 100%)',
        color: '#ffffff',
        padding: '10px 16px',
        margin: '0 auto 12px',
        maxWidth: '1200px',
        borderRadius: '14px',
        boxShadow: '0 6px 18px rgba(185, 28, 28, 0.25)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '8px',
        zIndex: 8900,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px'}}>
        <Icon name="circleAlert"size={22} />
        <div style={{ fontSize: '0.88rem', fontWeight: 800 }}>
          {isAr
            ? `تنبيه تعارض دوائي ذكي بين أدويتك الحالية: ${topFinding?.title?.ar || topFinding?.title?.en || 'يرجى مراجعة الصيدلي'}`
            : `Cross-Medication Interaction Alert: ${topFinding?.title?.en || 'Consult Pharmacist'}`}
        </div>
      </div>
      <Link
        to="/interactions"
        style={{
          background: '#ffffff',
          color: '#991b1b',
          fontWeight: 900,
          padding: '5px 12px',
          borderRadius: '10px',
          textDecoration: 'none',
          fontSize: '0.82rem',
        }}
      >
        {isAr ? 'افحص التعارض فوراً ←': 'Review Interaction ←'}
      </Link>
    </div>
  );
}


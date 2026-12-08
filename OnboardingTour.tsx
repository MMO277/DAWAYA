import { glyphName } from './medicalGlyph';
import Icon from './Icon';
import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLang } from './i18n';
import { useAuth } from './authContext';

export const ONBOARDING_COMPLETED_KEY = 'aa_onboarding_tour_completed_v1';
export const OPEN_ONBOARDING_EVENT = 'aa-open-onboarding-tour';

export function triggerOnboardingTourManually(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_ONBOARDING_EVENT));
}

interface SpotlightStep {
  selector: string;
  icon: string;
  badgeAr: string;
  badgeEn: string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  tipAr: string;
  tipEn: string;
  targetPath?: string;
  targetLabelAr?: string;
  targetLabelEn?: string;
  accentColor: string;
}

const SPOTLIGHT_STEPS: SpotlightStep[] = [
  {
    selector: '[data-tour="hero-search"]',
    icon: '',
    badgeAr: 'ابدأ من هنا',
    badgeEn: 'Start Here',
    titleAr: 'ابحث عن أي دواء أو امسح الباركود فوراً',
    titleEn: 'Search Any Medicine or Scan Barcode Instantly',
    descAr:
      'اكتب اسم الدواء أو المادة الفعالة أو استخدم المايك أو الكاميرا للبحث في أكثر من 26,572 دواء مصري ومعرفة السعر والبدائل الأرخص.',
    descEn:
      'Type a drug name, active ingredient, use voice, or scan the box barcode across 26,572+ Egyptian medicines with prices and cheaper generics.',
    tipAr: 'شغال معاك كمان أوفلاين حتى لو مفيش إنترنت.',
    tipEn: 'Works offline too even without internet.',
    targetPath: '/medicines',
    targetLabelAr: 'افتح موسوعة الأدوية',
    targetLabelEn: 'Open Medicines',
    accentColor: '#14b8a6',
  },
  {
    selector: '[data-tour="hero-quick-tags"]',
    icon: '',
    badgeAr: 'أدوات سريعة بضغطة واحدة',
    badgeEn: '1-Tap Clinical Tools',
    titleAr: 'فحص الروشتة، خريطة الألم، وحاسبة الأطفال',
    titleEn: 'Rx Checkup, Body Pain Map & Pediatric Doses',
    descAr:
      'من هنا توصل بسرعة لأهم الأدوات اليومية: فحص تعارضات الروشتة، تحديد مكان الألم على الجسم، الكارت الطبي، والبديل الأرخص.',
    descEn:
      'Jump straight to daily essentials: prescription interaction checkup, interactive body pain map, Smart Medical ID, and pediatric syrup calculator.',
    tipAr: 'تقدر تفحص روشتتك بالكاميرا وتكتشف أي تعارض في ثواني.',
    tipEn: 'Snap a prescription photo to catch interactions in seconds.',
    targetPath: '/complete-checkup',
    targetLabelAr: 'جرّب فحص الروشتة',
    targetLabelEn: 'Try Rx Checkup',
    accentColor: '#0ea5e9',
  },
  {
    selector: '[data-tour="nav-ribbon"]',
    icon: '',
    badgeAr: 'التنقل السريع',
    badgeEn: 'Quick Navigation',
    titleAr: 'أقسام دوايا والعيادات والمنبهات',
    titleEn: 'DAWAYA Sections, Clinics & Alarms',
    descAr:
      'تنقّل بسهولة بين موسوعة الأدوية، منبه الجرعات الذكي، التفاعلات الدوائية، العيادات التخصصية، والمساعد الطبي الذكي.',
    descEn:
      'Switch effortlessly between the medicines encyclopedia, smart dose alarms, drug interactions, specialty clinics, and the AI pharmacist.',
    tipAr: 'منبه الجرعات بيرن بصوت عالي في ميعاد الدواء حتى لو التطبيق مقفول.',
    tipEn: 'Dose alarms ring on time even when the app is closed.',
    targetPath: '/tracker',
    targetLabelAr: 'افتح منبه الجرعات',
    targetLabelEn: 'Open Dose Alarm',
    accentColor: '#8b5cf6',
  },
  {
    selector: '[data-tour="header-account"]',
    icon: '',
    badgeAr: 'ملفك الصحي وحسابك',
    badgeEn: 'Your Health Profile',
    titleAr: 'سجّل دخولك واحفظ حساسيتك وأدويتك',
    titleEn: 'Sign In to Save Allergies & Medications',
    descAr:
      'لما تسجّل دخولك وتحدد حساسيتك أو أدويتك المزمنة ومنطقتك، كل فحص في الموقع بيتخصص لحالتك الشخصية تلقائياً وبخصوصية كاملة.',
    descEn:
      'Sign in to save your allergies, chronic conditions, and region so every checkup is tailored privately to you.',
    tipAr: 'تقدر تستخدم الموقع كزائر أو تسجّل بحسابك في أي وقت.',
    tipEn: 'Browse as a guest or sign in anytime to sync across devices.',
    targetPath: '/health-profile',
    targetLabelAr: 'افتح ملف صحتي',
    targetLabelEn: 'Open Health Profile',
    accentColor: '#f59e0b',
  },
  {
    selector: '[data-tour="header-menu"]',
    icon: '',
    badgeAr: 'القائمة الشاملة',
    badgeEn: 'Full Menu',
    titleAr: 'كل الأقسام والعيادات وإعادة الجولة',
    titleEn: 'All Sections, Clinics & Replay Tour',
    descAr:
      'اضغط هنا لفتح القائمة الجانبية الكاملة لكل الأدوات والعيادات والمحاكيات، وكمان تقدر تعيد تشغيل الإرشاد السريع ده في أي وقت.',
    descEn:
      'Tap here for the full side drawer with all tools, clinics, and simulators—and you can replay this spotlight guide anytime.',
    tipAr: 'جاهز تبدأ رحلتك الآمنة مع دوايا!',
    tipEn: 'You are all set to explore DAWAYA safely!',
    accentColor: '#10b981',
  },
];

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export default function OnboardingTour() {
  const { lang } = useLang();
  const { modalOpen } = useAuth();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const isAr = lang === 'ar';

  const [isOpen, setIsOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined'? window.innerWidth : 1024,
    h: typeof window !== 'undefined'? window.innerHeight : 768,
  }));

  // Auto-start Spotlight Guide once for first-time visitors on the Home page
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pathname !== '/'|| modalOpen) return;
    try {
      if (localStorage.getItem(ONBOARDING_COMPLETED_KEY) === '1') return;
    } catch {
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        if (localStorage.getItem(ONBOARDING_COMPLETED_KEY) === '1') return;
      } catch {
        return;
      }
      setStepIdx(0);
      setIsOpen(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [pathname, modalOpen]);

  // Hide tour if AuthModal opens on top
  useEffect(() => {
    if (modalOpen && isOpen) setIsOpen(false);
  }, [modalOpen, isOpen]);

  // Listen for manual replay trigger from Side Drawer
  useEffect(() => {
    const onManualOpen = () => {
      setStepIdx(0);
      setIsOpen(true);
    };
    window.addEventListener(OPEN_ONBOARDING_EVENT, onManualOpen);
    return () => window.removeEventListener(OPEN_ONBOARDING_EVENT, onManualOpen);
  }, []);

  const currentStep = SPOTLIGHT_STEPS[stepIdx] || SPOTLIGHT_STEPS[0];
  const isLastStep = stepIdx === SPOTLIGHT_STEPS.length - 1;

  const measureTarget = useCallback(() => {
    if (typeof window === 'undefined'|| !isOpen) return;
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    const el = document.querySelector(currentStep.selector) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) {
      setRect(null);
      return;
    }
    setRect({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    });
  }, [isOpen, currentStep.selector]);

  // Scroll highlighted element smoothly into view & track its live rect
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const el = document.querySelector(currentStep.selector) as HTMLElement | null;
    if (el) {
      const r = el.getBoundingClientRect();
      const outOfView = r.top < 72 || r.bottom > window.innerHeight - 160;
      if (outOfView) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest'});
      }
    }
    measureTarget();
    const t1 = window.setTimeout(measureTarget, 220);
    const t2 = window.setTimeout(measureTarget, 480);

    const onUpdate = () => window.requestAnimationFrame(measureTarget);
    window.addEventListener('resize', onUpdate);
    window.addEventListener('scroll', onUpdate, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', onUpdate);
      window.removeEventListener('scroll', onUpdate, true);
    };
  }, [isOpen, stepIdx, currentStep.selector, measureTarget]);

  const completeAndClose = useCallback(() => {
    try {
      localStorage.setItem(ONBOARDING_COMPLETED_KEY, '1');
    } catch {
      /* ignore */
    }
    setIsOpen(false);
  }, []);

  const handleNext = useCallback(() => {
    if (isLastStep) {
      completeAndClose();
    } else {
      setStepIdx((prev) => Math.min(SPOTLIGHT_STEPS.length - 1, prev + 1));
    }
  }, [isLastStep, completeAndClose]);

  const handlePrev = useCallback(() => {
    setStepIdx((prev) => Math.max(0, prev - 1));
  }, []);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        completeAndClose();
      } else if (e.key === (isAr ? 'ArrowLeft': 'ArrowRight')) {
        e.preventDefault();
        handleNext();
      } else if (e.key === (isAr ? 'ArrowRight': 'ArrowLeft')) {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isAr, completeAndClose, handleNext, handlePrev]);

  if (!isOpen) return null;

  const pad = 8;
  const spotTop = rect ? Math.max(4, rect.top - pad) : 0;
  const spotLeft = rect ? Math.max(4, rect.left - pad) : 0;
  const spotWidth = rect ? Math.min(viewport.w - 8, rect.width + pad * 2) : 0;
  const spotHeight = rect ? Math.min(viewport.h - 8, rect.height + pad * 2) : 0;

  // Compute responsive tooltip position (clamped cleanly for both 390px mobile and desktop)
  const cardWidth = Math.min(370, viewport.w - 24);
  const approxCardHeight = 285;
  let cardStyle: React.CSSProperties;
  let arrowSide: 'top'| 'bottom'| null = null;
  let arrowOffsetX = cardWidth / 2;

  if (rect) {
    const spaceBelow = viewport.h - (spotTop + spotHeight);
    const spaceAbove = spotTop;
    const placeBelow = spaceBelow >= approxCardHeight + 18 || spaceBelow >= spaceAbove;
    const rawTop = placeBelow
      ? Math.min(viewport.h - approxCardHeight - 12, spotTop + spotHeight + 14)
      : Math.max(12, spotTop - approxCardHeight - 14);

    const targetCenterX = spotLeft + spotWidth / 2;
    const clampedLeft = Math.max(12, Math.min(viewport.w - cardWidth - 12, targetCenterX - cardWidth / 2));
    arrowOffsetX = Math.max(24, Math.min(cardWidth - 24, targetCenterX - clampedLeft));
    arrowSide = placeBelow ? 'top': 'bottom';

    cardStyle = {
      position: 'fixed',
      top: `${Math.max(12, rawTop)}px`,
      left: `${clampedLeft}px`,
      width: `${cardWidth}px`,
      zIndex: 10062,
    };
  } else {
    cardStyle = {
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: `${cardWidth}px`,
      zIndex: 10062,
    };
  }

  const handleTryToolNow = () => {
    completeAndClose();
    if (currentStep.targetPath) {
      nav(currentStep.targetPath);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'إرشاد سريع بالسبوتلايت في دوايا': 'DAWAYA Interactive Spotlight Guide'}
      dir={isAr ? 'rtl': 'ltr'}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10055,
        pointerEvents: 'auto',
      }}
    >
      <style>{`
        @keyframes dawayaSpotPulse {
          0%, 100% { box-shadow: 0 0 0 9999px rgba(6, 15, 28, 0.78), 0 0 0 3px ${currentStep.accentColor}, 0 0 22px ${currentStep.accentColor}88; }
          50% { box-shadow: 0 0 0 9999px rgba(6, 15, 28, 0.78), 0 0 0 6px ${currentStep.accentColor}cc, 0 0 34px ${currentStep.accentColor}bb; }
        }
        @keyframes dawayaCardPop {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>

      {/* Click-outside scrim */}
      <div
        onClick={completeAndClose}
        style={{
          position: 'fixed',
          inset: 0,
          background: rect ? 'transparent': 'rgba(6, 15, 28, 0.78)',
          backdropFilter: rect ? undefined : 'blur(5px)',
          zIndex: 10056,
        }}
      />

      {/* Real Spotlight Cutout Highlight Ring around the target UI element */}
      {rect && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            top: `${spotTop}px`,
            left: `${spotLeft}px`,
            width: `${spotWidth}px`,
            height: `${spotHeight}px`,
            borderRadius: '16px',
            background: 'transparent',
            pointerEvents: 'none',
            zIndex: 10058,
            transition: 'top 0.32s cubic-bezier(0.22, 1, 0.36, 1), left 0.32s cubic-bezier(0.22, 1, 0.36, 1), width 0.32s cubic-bezier(0.22, 1, 0.36, 1), height 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
            animation: 'dawayaSpotPulse 2s ease-in-out infinite',
          }}
        />
      )}

      {/* Floating Coachmark Tooltip Card */}
      <div
        key={stepIdx}
        style={{
          ...cardStyle,
          background: 'linear-gradient(155deg, #0f172a 0%, #1e293b 100%)',
          color: '#f8fafc',
          borderRadius: '20px',
          border: `1.5px solid ${currentStep.accentColor}88`,
          boxShadow: '0 22px 50px rgba(0, 0, 0, 0.55)',
          padding: '18px 18px 16px',
          animation: rect ? 'dawayaCardPop 0.24s ease': undefined,
        }}
      >
        {/* Directional pointer arrow */}
        {arrowSide && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              [arrowSide === 'top'? 'top': 'bottom']: '-8px',
              left: `${arrowOffsetX - 7}px`,
              width: '14px',
              height: '14px',
              background: arrowSide === 'top'? '#0f172a': '#1e293b',
              borderTop: arrowSide === 'top'? `1.5px solid ${currentStep.accentColor}88`: 'none',
              borderLeft: arrowSide === 'top'? `1.5px solid ${currentStep.accentColor}88`: 'none',
              borderBottom: arrowSide === 'bottom'? `1.5px solid ${currentStep.accentColor}88`: 'none',
              borderRight: arrowSide === 'bottom'? `1.5px solid ${currentStep.accentColor}88`: 'none',
              transform: 'rotate(45deg)',
            }}
          />
        )}

        {/* Top row: Badge + Step Counter + Skip */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px'}}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '999px',
              background: `${currentStep.accentColor}22`,
              border: `1px solid ${currentStep.accentColor}66`,
              color: currentStep.accentColor,
              fontSize: '0.75rem',
              fontWeight: 800,
            }}
          >
            <span><Icon name={glyphName(currentStep.icon)} size={18} style={{ verticalAlign: '-0.15em', marginInlineEnd: 4 }} /></span>
            <span>{isAr ? currentStep.badgeAr : currentStep.badgeEn}</span>
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px'}}>
            <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 800 }}>
              {stepIdx + 1} / {SPOTLIGHT_STEPS.length}
            </span>
            <button
              type="button"
              onClick={completeAndClose}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.16)',
                color: '#cbd5e1',
                borderRadius: '999px',
                padding: '3px 10px',
                fontSize: '0.74rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {isAr ? 'تخطي': 'Skip'}
            </button>
          </div>
        </div>

        {/* Title & Description */}
        <h3 style={{ margin: '0 0 6px', fontSize: '1.03rem', fontWeight: 900, color: '#ffffff', lineHeight: 1.4 }}>
          {isAr ? currentStep.titleAr : currentStep.titleEn}
        </h3>
        <p style={{ margin: '0 0 10px', fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.6 }}>
          {isAr ? currentStep.descAr : currentStep.descEn}
        </p>

        {/* Highlight Tip */}
        <div
          style={{
            background: 'rgba(255, 255, 255, 0.06)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '12px',
            padding: '8px 10px',
            fontSize: '0.78rem',
            color: '#e2e8f0',
            lineHeight: 1.5,
            marginBottom: '12px',
          }}
        >
          {isAr ? currentStep.tipAr : currentStep.tipEn}
        </div>

        {/* Progress Dots */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '12px'}}>
          {SPOTLIGHT_STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Step ${idx + 1}`}
              onClick={() => setStepIdx(idx)}
              style={{
                width: idx === stepIdx ? '22px': '7px',
                height: '7px',
                borderRadius: '999px',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                background: idx === stepIdx ? currentStep.accentColor : 'rgba(148, 163, 184, 0.4)',
                transition: 'width 0.2s ease, background 0.2s ease',
              }}
            />
          ))}
        </div>

        {/* Footer Controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap'}}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px'}}>
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={handlePrev}
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  color: '#f8fafc',
                  border: '1px solid rgba(255,255,255,0.18)',
                  borderRadius: '10px',
                  padding: '8px 12px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isAr ? 'السابق': 'Back'}
              </button>
            )}
            {currentStep.targetPath && (
              <button
                type="button"
                onClick={handleTryToolNow}
                style={{
                  background: 'transparent',
                  color: currentStep.accentColor,
                  border: `1px solid ${currentStep.accentColor}66`,
                  borderRadius: '10px',
                  padding: '8px 11px',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isAr ? currentStep.targetLabelAr : currentStep.targetLabelEn}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleNext}
            style={{
              background: currentStep.accentColor,
              color: '#061522',
              border: 'none',
              borderRadius: '10px',
              padding: '8px 18px',
              fontSize: '0.84rem',
              fontWeight: 900,
              cursor: 'pointer',
              marginInlineStart: 'auto',
            }}
          >
            {isLastStep
 ? isAr ? 'ابدأ الآن ✓': 'Get Started ✓'
              : isAr ? 'التالي ←': 'Next →'}
          </button>
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lang } from './types';
import './RotateDevicePrompt.css';

/**
 * Explains the landscape requirement before a 3D game starts.
 *
 * The 3D games rotate their whole interface 90° on a portrait phone so the game fills the screen
 * once the phone is turned. Without this prompt the first thing a new player sees is a sideways
 * screen with no explanation, which reads as a broken page.
 */
export default function RotateDevicePrompt({ lang }: { lang: Lang }) {
  const isAr = lang === 'ar';
  const [needsRotate, setNeedsRotate] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem('dawaya_rotate_prompt_seen_v1') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(
      '(orientation: portrait) and (max-width: 900px) and (pointer: coarse)',
    );
    const sync = () => setNeedsRotate(mq.matches);
    sync();
    if (mq.addEventListener) {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    return undefined;
  }, []);

  if (!needsRotate || dismissed) return null;

  const dismiss = () => {
    try {
      window.sessionStorage.setItem('dawaya_rotate_prompt_seen_v1', '1');
    } catch {
      /* storage unavailable */
    }
    setDismissed(true);
  };

  const card = (
    <div className="rotate-prompt" role="dialog" aria-modal="true" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="rotate-prompt-card">
        <div className="rotate-prompt-icon" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="72" height="72">
            <rect
              x="24"
              y="8"
              width="16"
              height="30"
              rx="3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            />
            <path
              d="M20 50c8 6 20 6 28 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M46 44l4 6-7 1"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <h2>{isAr ? 'أدر هاتفك أفقياً' : 'Turn your phone sideways'}</h2>
        <p>
          {isAr
            ? 'الألعاب ثلاثية الأبعاد مصممة للوضع الأفقي. الشاشة الآن مقلوبة 90 درجة لأن الهاتف في الوضع الرأسي.'
            : 'The 3D games are built for landscape. The screen is rotated 90° right now because the phone is upright.'}
        </p>
        <p className="rotate-prompt-hint">
          {isAr
            ? 'لو الهاتف مقفول على الوضع الرأسي، افتح قفل الدوران من شريط الإعدادات السريع.'
            : 'If rotation is locked, unlock it from the quick settings panel.'}
        </p>
        <button type="button" className="rotate-prompt-btn" onClick={dismiss}>
          {isAr ? 'فهمت — ابدأ' : 'Got it — start'}
        </button>
      </div>
    </div>
  );

  // Rendered into <body> so the prompt stays upright even when the game page itself is rotated 90°.
  if (typeof document === 'undefined') return card;
  return createPortal(card, document.body);
}

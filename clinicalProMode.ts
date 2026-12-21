/**
 * Clinical pro-mode toggle (localStorage only), split from
 * clinicalProData so the home shell does not carry the profile dataset.
 */
import { useEffect, useState } from 'react';

const PRO_STORAGE_KEY = 'aa_clinical_pro_mode';
const PRO_EVENT_NAME = 'aa-clinical-pro-mode-change';

export function useClinicalProMode(): {
  isProMode: boolean;
  setProMode: (val: boolean) => void;
  toggleProMode: () => void;
} {
  const [isProMode, setIsProModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PRO_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const onCustomChange = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') {
        setIsProModeState(detail);
      }
    };
    window.addEventListener(PRO_EVENT_NAME, onCustomChange);
    return () => window.removeEventListener(PRO_EVENT_NAME, onCustomChange);
  }, []);

  const setProMode = (val: boolean) => {
    setIsProModeState(val);
    try {
      localStorage.setItem(PRO_STORAGE_KEY, val ? 'true': 'false');
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent<boolean>(PRO_EVENT_NAME, { detail: val }));
  };

  return {
    isProMode,
    setProMode,
    toggleProMode: () => setProMode(!isProMode),
  };
}


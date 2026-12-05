import { useEffect, useState } from 'react';

const THEME_EVENT = 'dawaya-theme-change';

function readDarkState(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const explicit = localStorage.getItem('theme_user_set');
    if (explicit) {
      return localStorage.getItem('theme') === 'dark';
    }
    return document.documentElement.getAttribute('data-theme') === 'dark';
  } catch {
    return false;
  }
}

export function applyThemeMode(isDark: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('theme_user_set', '1');
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
  } catch {
    /* ignore */
  }
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { dark: isDark } }));
}

export function useTheme() {
  const [dark, setDark] = useState<boolean>(readDarkState);

  useEffect(() => {
    const onSync = () => setDark(readDarkState());
    window.addEventListener(THEME_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(THEME_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  const toggle = () => {
    const next = !readDarkState();
    applyThemeMode(next);
    setDark(next);
  };

  return { dark, toggle, setDark: applyThemeMode };
}

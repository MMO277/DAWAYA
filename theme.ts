import { useEffect, useState } from 'react';

const THEME_EVENT = 'dawaya-theme-change';
export type ThemePreference = 'light' | 'dark' | 'system';

export function readThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = localStorage.getItem('theme_preference');
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    // Preserve an explicit choice made before the system option existed.
    if (localStorage.getItem('theme_user_set')) {
      return localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
    }
  } catch { /* ignore */ }
  // Default is light until the user explicitly chooses otherwise.
  return 'light';
}

export function resolveDark(preference: ThemePreference): boolean {
  if (preference === 'dark') return true;
  if (preference === 'light') return false;
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

function paint(dark: boolean, preference: ThemePreference): void {
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#1D120C' : '#FBF3E9');
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { dark, preference } }));
}

export function applyThemePreference(preference: ThemePreference): boolean {
  const dark = resolveDark(preference);
  if (typeof window === 'undefined') return dark;
  try {
    localStorage.setItem('theme_preference', preference);
    localStorage.setItem('theme_user_set', '1');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  } catch { /* ignore */ }
  paint(dark, preference);
  return dark;
}

export function applyThemeMode(isDark: boolean): void {
  applyThemePreference(isDark ? 'dark' : 'light');
}

function readDarkState(): boolean {
  return resolveDark(readThemePreference());
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(readThemePreference);
  const [dark, setDark] = useState<boolean>(readDarkState);

  useEffect(() => {
    const sync = () => {
      const pref = readThemePreference();
      const isDark = resolveDark(pref);
      setPreferenceState(pref);
      setDark(isDark);
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', isDark ? '#1D120C' : '#FBF3E9');
    };
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMedia = () => { if (readThemePreference() === 'system') sync(); };
    sync();
    window.addEventListener(THEME_EVENT, sync);
    window.addEventListener('storage', sync);
    media?.addEventListener?.('change', onMedia);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      window.removeEventListener('storage', sync);
      media?.removeEventListener?.('change', onMedia);
    };
  }, []);

  const setPreference = (pref: ThemePreference) => {
    const isDark = applyThemePreference(pref);
    setPreferenceState(pref);
    setDark(isDark);
  };
  const toggle = () => setPreference(readDarkState() ? 'light' : 'dark');

  return { dark, preference, setPreference, toggle, setDark: applyThemeMode };
}

import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { LangProvider } from './i18n';
import InstallPrompt from './InstallPrompt';
import './styles.css';

// Nested routes (e.g. /medicine/eg-2) used to resolve relative asset and data-chunk
// URLs against the page path, so every fetch 404'd under /medicine/. Pin a <base>
// element to the site root (or the repo path on GitHub Pages) before anything loads.
if (typeof document !== 'undefined' && !document.querySelector('base')) {
  try {
    const baseEl = document.createElement('base');
    const seg = window.location.pathname.split('/').filter(Boolean)[0];
    baseEl.href = window.location.hostname.endsWith('.github.io') && seg ? `/${seg}/` : '/';
    document.head.prepend(baseEl);
  } catch {
    /* ignore base injection errors */
  }
}

// Detect native Android/Capacitor, file://, or GitHub Pages (*.github.io) where HashRouter guarantees zero 404s on sub-routes & refreshes
const isCapacitorNative =
  typeof window !== 'undefined' &&
  (Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
    Boolean((window as any).AndroidAlarmBridge) ||
    (window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent || '')));

const isGitHubPages =
  typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io');

// Any deployed host gets hash routing: a static host 404s a nested path before the
// app can load, and the 404 page bounces to /#/path. With BrowserRouter the app then
// rewrote the hash back into a real path and the next reload 404'd again (ERR_FAILED).
// Hash routing keeps deep links and refreshes working on Pages, GitHub Pages and Capacitor.
const isDeployedHost =
  typeof window !== 'undefined' &&
  !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);

const useHashRouting =
  typeof window !== 'undefined' &&
  (isCapacitorNative ||
    isGitHubPages ||
    isDeployedHost ||
    window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:');

// Normalize /index.html and legacy #/route URLs on Web BrowserRouter (Cloudflare Pages / custom domains)
if (!useHashRouting && typeof window !== 'undefined') {
  try {
    if (window.location.hash && window.location.hash.startsWith('#/')) {
      const cleanHashPath = window.location.hash.slice(1);
      window.history.replaceState(null, '', cleanHashPath);
    } else if (/\/index\.html$/i.test(window.location.pathname)) {
      const stripped = window.location.pathname.replace(/\/index\.html$/i, '') || '/';
      window.history.replaceState(null, '', `${stripped}${window.location.search}`);
    }
  } catch {
    /* ignore history replace errors */
  }
}

const RouterTree = useHashRouting ? (
  <HashRouter>
    <LangProvider>
      <App />
      <InstallPrompt />
    </LangProvider>
  </HashRouter>
) : (
  <BrowserRouter>
    <LangProvider>
      <App />
      <InstallPrompt />
    </LangProvider>
  </BrowserRouter>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{RouterTree}</React.StrictMode>,
);

// Register Service Worker at the right scope (supports both Cloudflare root & GitHub Pages subpath)
if ('serviceWorker' in navigator && !isCapacitorNative && window.location.protocol !== 'file:') {
  const registerSw = () => {
    const firstSeg = isGitHubPages ? window.location.pathname.split('/').filter(Boolean)[0] : '';
    const basePrefix = firstSeg ? `/${firstSeg}` : '';
    const swUrl = `${basePrefix}/sw.js`;
    const swScope = `${basePrefix}/`;
    navigator.serviceWorker.register(swUrl, { scope: swScope }).catch(() => {
      /* PWA is optional; ignore failures */
    });
  };
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    registerSw();
  } else {
    window.addEventListener('DOMContentLoaded', registerSw);
  }
}

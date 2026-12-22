import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { LangProvider } from './i18n';
import InstallPrompt from './InstallPrompt';
import UpdateBanner from './UpdateBanner';
import './styles.css';
import './design-system.css';

// Nested routes (e.g. /medicine/eg-2) used to resolve relative asset and data-chunk
// URLs against the page path, so every fetch 404'd under /medicine/. Pin a <base>
// element to the site root (or the repo path on GitHub Pages) before anything loads.
if (typeof document !== 'undefined'&& !document.querySelector('base')) {
  try {
    const baseEl = document.createElement('base');
    const seg = window.location.pathname.split('/').filter(Boolean)[0];
    baseEl.href = window.location.hostname.endsWith('.github.io') && seg ? `/${seg}/`: '/';
    document.head.prepend(baseEl);
  } catch {
    /* ignore base injection errors */
  }
}

// Detect native Android/Capacitor, file://, or GitHub Pages (*.github.io) where HashRouter guarantees zero 404s on sub-routes & refreshes
const isCapacitorNative =
  typeof window !== 'undefined'&&
  (Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
    Boolean((window as any).AndroidAlarmBridge) ||
    (window.location.hostname === 'localhost'&& /Android/i.test(navigator.userAgent || '')));

const isGitHubPages =
  typeof window !== 'undefined'&& window.location.hostname.endsWith('.github.io');

// Any deployed host gets hash routing: a static host 404s a nested path before the
// app can load, and the 404 page bounces to /#/path. With BrowserRouter the app then
// rewrote the hash back into a real path and the next reload 404'd again (ERR_FAILED).
// Hash routing keeps deep links and refreshes working on Pages, GitHub Pages and Capacitor.
// Real URLs everywhere the host can answer a deep link with the app shell (Cloudflare
// Pages does, once _routes.json keeps the Functions router out of static paths and
// _redirects serves index.html with a 200). Hash routing stays only where a static host
// cannot do that: Capacitor native, file://, and GitHub Pages.
const useHashRouting =
  typeof window !== 'undefined'&&
  (isCapacitorNative ||
    isGitHubPages ||
    window.location.protocol === 'file:'||
    window.location.protocol === 'capacitor:'||
    window.location.protocol === 'ionic:');

// Normalize /index.html and legacy #/route URLs on Web BrowserRouter (Cloudflare Pages / custom domains)
if (!useHashRouting && typeof window !== 'undefined') {
  try {
    if (window.location.hash && window.location.hash.startsWith('#/')) {
      // Legacy #/route link: move to the real path once per tab. The guard stops a host
      // without a 200 fallback from bouncing between its 404 page and the app forever.
      const cleanHashPath = window.location.hash.slice(1);
      if (!sessionStorage.getItem('dw_hash_to_path')) {
        sessionStorage.setItem('dw_hash_to_path', '1');
        window.location.replace(`${cleanHashPath}${window.location.search}`);
      }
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
      <UpdateBanner />
    </LangProvider>
  </HashRouter>
) : (
  <BrowserRouter>
    <LangProvider>
      <App />
      <InstallPrompt />
      <UpdateBanner />
    </LangProvider>
  </BrowserRouter>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{RouterTree}</React.StrictMode>,
);

// Register Service Worker at the right scope (supports both Cloudflare root & GitHub Pages subpath)
if ('serviceWorker'in navigator && !isCapacitorNative && window.location.protocol !== 'file:') {
  const registerSw = () => {
    const firstSeg = isGitHubPages ? window.location.pathname.split('/').filter(Boolean)[0] : '';
    const basePrefix = firstSeg ? `/${firstSeg}`: '';
    const swUrl = `${basePrefix}/sw.js`;
    const swScope = `${basePrefix}/`;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadingForNewWorker = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloadingForNewWorker) return;
      reloadingForNewWorker = true;
      window.location.reload();
    });
    navigator.serviceWorker.register(swUrl, { scope: swScope, updateViaCache: 'none' })
      .then((reg) => {
        const update = () => { void reg.update().catch(() => {}); };
        update();
        // Installed and web visits stay light: shell/core precache only,
        // route chunks runtime-cached on first use.
        const isInstalled =
          window.matchMedia?.('(display-mode: standalone)').matches ||
          Boolean((navigator as any).standalone);
        if (isInstalled) {
          const askFullPrecache = () => {
            // Idle + visible + decent connection only; the SW additionally
            // gates on the manifest version, so repeats download nothing.
            const conn = (navigator as any).connection;
            if (document.hidden || conn?.saveData || ['slow-2g', '2g', '3g'].includes(conn?.effectiveType)) return;
            const target = reg.active || reg.waiting || reg.installing || navigator.serviceWorker.controller;
            target?.postMessage({ type: 'PRECACHE_SHELL_ASSETS' });
          };
          if ('requestIdleCallback' in window) (window as any).requestIdleCallback(askFullPrecache, { timeout: 30000 });
          else globalThis.setTimeout(askFullPrecache, 10000);
        }
        const cacheRuntimeAssets = () => {
          const target = reg.active || reg.waiting || reg.installing || navigator.serviceWorker.controller;
          if (!target || !('performance' in window)) return;
          const urls = performance.getEntriesByType('resource')
            .map((entry) => entry.name)
            .filter((name) => name.includes('/assets/') && /\.(js|css)(\?|$)/i.test(name));
          if (urls.length) target.postMessage({ type: 'CACHE_RUNTIME_ASSETS', urls });
        };
        if (document.readyState === 'complete') cacheRuntimeAssets();
        else window.addEventListener('load', cacheRuntimeAssets, { once: true });
        globalThis.setTimeout(cacheRuntimeAssets, 4000);
        window.addEventListener('online', update);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
      })
      .catch(() => {
        /* PWA is optional; ignore failures */
      });
  };
  if (document.readyState === 'complete'|| document.readyState === 'interactive') {
    registerSw();
  } else {
    window.addEventListener('DOMContentLoaded', registerSw);
  }
  // Keep the running page on the current build (quiet moments only, never mid-scan).
  void import('./webBuildUpdater').then((m) => m.startWebBuildUpdater()).catch(() => {});
}

import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { LangProvider } from './i18n';
// Install/update prompts are conditional UI; neither belongs in the
// entry chunk every first visit downloads.
const InstallPrompt = React.lazy(() => import('./InstallPrompt'));
const UpdateBanner = React.lazy(() => import('./UpdateBanner'));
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

/**
 * Install/update prompts render only once the page itself has loaded and
 * the main thread is idle: mounting them with the app made their chunks
 * compete with the route chunk for bandwidth and CPU on first paint
 * (the install prompt was even an LCP candidate on medicine pages).
 */
function DeferredPrompts() {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    let idleId: number | undefined;
    const arm = () => {
      if ('requestIdleCallback' in window) {
        idleId = (window as any).requestIdleCallback(() => setReady(true), { timeout: 15000 });
      } else {
        idleId = window.setTimeout(() => setReady(true), 8000);
      }
    };
    if (document.readyState === 'complete') arm();
    else window.addEventListener('load', arm, { once: true });
    return () => {
      window.removeEventListener('load', arm);
      if (idleId !== undefined) {
        if ('cancelIdleCallback' in window) (window as any).cancelIdleCallback(idleId);
        window.clearTimeout(idleId);
      }
    };
  }, []);
  if (!ready) return null;
  return (
    <>
      <React.Suspense fallback={null}><InstallPrompt /></React.Suspense>
      <React.Suspense fallback={null}><UpdateBanner /></React.Suspense>
    </>
  );
}

const RouterTree = useHashRouting ? (
  <HashRouter>
    <LangProvider>
      <App />
      <DeferredPrompts />
    </LangProvider>
  </HashRouter>
) : (
  <BrowserRouter>
    <LangProvider>
      <App />
      <DeferredPrompts />
    </LangProvider>
  </BrowserRouter>
);

const mountApp = () => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>{RouterTree}</React.StrictMode>,
  );
};

/**
 * SSR medicine documents already show the drug name, price and alternatives
 * (functions/_seo). Mounting React into #root replaced that with the page
 * skeleton, then a loading card, then the same name again — the content
 * visibly blanked and repainted late. On those documents only, lift the
 * SSR article out of #root and keep it on screen as a plain overlay while
 * React mounts underneath at full speed; the moment the app's own heading
 * is in the DOM, the overlay is removed and the rendered page (its record
 * is inline in the document) is already there. Delaying the mount instead
 * serialised chunk download and React's render work and made LCP worse,
 * so the mount itself is never delayed. A hard cap removes the overlay
 * even if the chunk never arrives; every other route is untouched.
 */
const ssrMedicineArticle =
  typeof document !== 'undefined' && !useHashRouting && /^\/medicine\//.test(window.location.pathname)
    ? document.querySelector<HTMLElement>('#root .dw-ssr')
    : null;

if (ssrMedicineArticle) {
  const overlay = ssrMedicineArticle;
  overlay.id = 'dw-ssr-hold';
  overlay.style.cssText +=
    ';position:fixed;inset:0;z-index:99998;overflow-y:auto;background:#F8FAFC;margin:0;max-width:none';
  document.body.appendChild(overlay);
  const release = () => {
    observer.disconnect();
    window.clearTimeout(cap);
    overlay.remove();
  };
  const cssLink = document.querySelector<HTMLLinkElement>('link[data-dw-async-css]');
  const observer = new MutationObserver(() => {
    // The app heading (not the overlay's) means the medicine page itself
    // rendered; skeleton/loading states have no <h1> in #root. The app
    // stylesheet loads async on these documents, so also wait until it
    // has been promoted — the overlay must not lift onto unstyled UI.
    const cssApplied = !cssLink || cssLink.rel === 'stylesheet';
    if (cssApplied && document.querySelector('#root h1')) release();
  });
  cssLink?.addEventListener('load', () => {
    if (document.querySelector('#root h1')) release();
  });
  const cap = window.setTimeout(release, 15000);
  observer.observe(document.getElementById('root')!, { childList: true, subtree: true });
}

/**
 * Splash hide-when-ready: the splash lives inside #root, so React's first
 * commit replaced it with Layout + the page skeleton, and the real page
 * then replaced the skeleton — two visible swaps (CLS, and the hero only
 * painted after the second). Lift the splash out of #root unchanged (same
 * fixed overlay, same look) and remove it the moment the route itself is
 * rendered: Layout present (.app) and the skeleton gone. The hero paints
 * at exactly the time it would have anyway, so LCP is not delayed; the
 * skeleton swap simply happens underneath. A hard cap reveals whatever is
 * there (skeleton or error page) if the route chunk never arrives, and
 * SSR medicine documents keep their own article hold above instead.
 */
if (!ssrMedicineArticle && typeof document !== 'undefined') {
  const splash = document.querySelector<HTMLElement>('#root .dw-init-splash');
  if (splash) {
    document.body.appendChild(splash);
    const rootEl = document.getElementById('root')!;
    const releaseSplash = () => {
      splashObserver.disconnect();
      window.clearTimeout(splashCap);
      splash.remove();
    };
    const splashReady = () =>
      Boolean(rootEl.querySelector('.app')) && !rootEl.querySelector('.dw-page-skel');
    const splashObserver = new MutationObserver(() => {
      if (splashReady()) releaseSplash();
    });
    const splashCap = window.setTimeout(releaseSplash, isCapacitorNative ? 12000 : 3000);
    splashObserver.observe(rootEl, { childList: true, subtree: true });
    if (splashReady()) releaseSplash();
  }
}

mountApp();

// Offline = last version opened online, same login: the Android app opens
// https://dawaya.online as its single origin (capacitor server.url), so the
// service worker MUST run inside the app too — it is what serves the last
// saved shell + medicine data offline, on the same origin as the Firebase
// session. Never unregister it or purge its caches in native. The only
// native case without a worker is the bundled first-install emergency
// shell on https://localhost (device never opened online yet); that origin
// must not build its own cache/session split.
const swAllowedHere =
  !isCapacitorNative ||
  window.location.hostname === 'dawaya.online' ||
  window.location.hostname === 'www.dawaya.online';

// Register Service Worker at the right scope (supports both Cloudflare root & GitHub Pages subpath)
if ('serviceWorker'in navigator && swAllowedHere && window.location.protocol !== 'file:') {
  const registerSw = () => {
    const firstSeg = isGitHubPages ? window.location.pathname.split('/').filter(Boolean)[0] : '';
    const basePrefix = firstSeg ? `/${firstSeg}`: '';
    const swUrl = `${basePrefix}/sw.js`;
    const swScope = `${basePrefix}/`;
    // No forced reload when a new worker takes control: with frequent
    // publishes that made the first open after every update open twice
    // (and flash the account as logged out). The new shell applies on the
    // next natural navigation; hashed chunks stay valid meanwhile.
    navigator.serviceWorker.register(swUrl, { scope: swScope, updateViaCache: 'none' })
      .then((reg) => {
        // Update checks download the small no-store sw.js. A 5-minute gate
        // (was hourly) means a published worker reaches an open app quickly
        // without checking on every load/visibility/online event.
        const UPDATE_KEY = 'dw_sw_update_checked_at';
        const update = () => {
          try {
            const last = Number(localStorage.getItem(UPDATE_KEY) || 0);
            if (Date.now() - last < 5 * 60 * 1000) return;
            localStorage.setItem(UPDATE_KEY, String(Date.now()));
          } catch { /* private mode: still check */ }
          void reg.update().catch(() => {});
        };
        update();
        // Installed and web visits stay light: shell/core precache only,
        // route chunks runtime-cached on first use.
        const isInstalled =
          isCapacitorNative ||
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
        const cacheWhenIdle = () => {
          if ('requestIdleCallback' in window) (window as any).requestIdleCallback(cacheRuntimeAssets, { timeout: 20000 });
          else globalThis.setTimeout(cacheRuntimeAssets, 10000);
        };
        if (document.readyState === 'complete') cacheWhenIdle();
        else window.addEventListener('load', cacheWhenIdle, { once: true });
        // Net returned (e.g. airplane mode off while the app stayed open on
        // the saved shell): switch back to live immediately — force a worker
        // update check (not the hourly gate), refresh the saved shell/core
        // assets and runtime-cache the chunks now in use. No forced reload
        // and no re-login: same origin, live data listeners reconnect alone.
        window.addEventListener('online', () => {
          try { localStorage.removeItem(UPDATE_KEY); } catch { /* ignore */ }
          update();
          const target = reg.active || reg.waiting || reg.installing || navigator.serviceWorker.controller;
          target?.postMessage({ type: 'PRECACHE_SHELL_ASSETS' });
          cacheWhenIdle();
        });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
      })
      .catch(() => {
        /* PWA is optional; ignore failures */
      });
  };
  // Registration after load: the worker is for repeat visits/offline, it
  // must not compete with the first page's own downloads.
  if (document.readyState === 'complete') registerSw();
  else window.addEventListener('load', registerSw, { once: true });
  // Keep the running page on the current build (quiet moments only, never mid-scan).
  // Deferred to idle like the prompts: it must not compete with first paint.
  const startUpdater = () => {
    void import('./webBuildUpdater').then((m) => m.startWebBuildUpdater()).catch(() => {});
  };
  if ('requestIdleCallback' in window) (window as any).requestIdleCallback(startUpdater, { timeout: 30000 });
  else globalThis.setTimeout(startUpdater, 15000);
}

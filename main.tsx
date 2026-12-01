import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { LangProvider } from './i18n';
import InstallPrompt from './InstallPrompt';
import './styles.css';

// Detect native Android/Capacitor or file:// environments (including Capacitor androidScheme: 'https' on localhost)
const isCapacitorNative =
  typeof window !== 'undefined' &&
  (Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
    Boolean((window as any).AndroidAlarmBridge) ||
    (window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent || '')));

const isNativeOrFileProtocol =
  typeof window !== 'undefined' &&
  (isCapacitorNative ||
    window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:');

// Detect GitHub Pages project subpath (e.g. https://user.github.io/repo/) so root "/" always matches Home
const detectedBasename = (() => {
  if (isNativeOrFileProtocol || typeof window === 'undefined') return undefined;
  if (window.location.hostname.endsWith('.github.io')) {
    const firstSeg = window.location.pathname.split('/').filter(Boolean)[0];
    if (firstSeg && !firstSeg.includes('.')) {
      return `/${firstSeg}`;
    }
  }
  return undefined;
})();

// Normalize /index.html and legacy #/route URLs on Web BrowserRouter before mounting
if (!isNativeOrFileProtocol && typeof window !== 'undefined') {
  try {
    if (window.location.hash && window.location.hash.startsWith('#/')) {
      const cleanHashPath = window.location.hash.slice(1);
      const target = detectedBasename ? `${detectedBasename}${cleanHashPath}` : cleanHashPath;
      window.history.replaceState(null, '', target);
    } else if (/\/index\.html$/i.test(window.location.pathname)) {
      const stripped = window.location.pathname.replace(/\/index\.html$/i, '') || '/';
      window.history.replaceState(null, '', `${stripped}${window.location.search}`);
    }
  } catch {
    /* ignore history replace errors */
  }
}

const RouterTree = isNativeOrFileProtocol ? (
  <HashRouter>
    <LangProvider>
      <App />
      <InstallPrompt />
    </LangProvider>
  </HashRouter>
) : (
  <BrowserRouter basename={detectedBasename}>
    <LangProvider>
      <App />
      <InstallPrompt />
    </LangProvider>
  </BrowserRouter>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{RouterTree}</React.StrictMode>,
);

// Register Service Worker at root scope so nested clean URLs stay PWA-enabled.
if ('serviceWorker' in navigator && !isNativeOrFileProtocol) {
  const registerSw = () => {
    const swUrl = detectedBasename ? `${detectedBasename}/sw.js` : '/sw.js';
    const swScope = detectedBasename ? `${detectedBasename}/` : '/';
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

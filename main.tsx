import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { LangProvider } from './i18n';
import InstallPrompt from './InstallPrompt';
import './styles.css';

// Use BrowserRouter on web origins for clean Google-indexable URLs,
// and keep HashRouter automatically inside native Android/Capacitor or file:// environments.
const isNativeOrFileProtocol =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:');

// Seamless backward-compatibility for legacy #/route bookmarks when running on Web BrowserRouter
if (
  !isNativeOrFileProtocol &&
  typeof window !== 'undefined' &&
  window.location.hash &&
  window.location.hash.startsWith('#/')
) {
  const cleanPath = window.location.hash.slice(1);
  try {
    window.history.replaceState(null, '', cleanPath);
  } catch {
    /* ignore history replace errors */
  }
}

const RouterComponent = isNativeOrFileProtocol ? HashRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterComponent>
      <LangProvider>
        <App />
        <InstallPrompt />
      </LangProvider>
    </RouterComponent>
  </React.StrictMode>,
);

// Register Service Worker at root scope so nested clean URLs stay PWA-enabled.
if ('serviceWorker' in navigator && !isNativeOrFileProtocol) {
  const registerSw = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      /* PWA is optional; ignore failures */
    });
  };
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    registerSw();
  } else {
    window.addEventListener('DOMContentLoaded', registerSw);
  }
}

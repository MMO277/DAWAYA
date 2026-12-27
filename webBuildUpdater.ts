/**
 * DAWAYA | دوايا — keeps a running page on the current build.
 *
 * The service worker serves the cached shell when a navigation is slow, and the
 * hashed chunks it points at are immutable, so a user can keep running an old
 * build for as long as their connection stays slow. This module notices a new
 * build and moves the page onto it, but only at a quiet moment: never while a
 * scan is in progress and never while the tab is in the background.
 */

const RECHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const IDLE_BEFORE_RELOAD_MS = 20000; // never reload while the user is interacting
const MIN_PAGE_AGE_MS = 60000; // a page just opened is never reloaded under the user
const pageOpenedAt = Date.now();
const RELOAD_GUARD_KEY = 'dawaya-build-reload-for';

let scanBusy = 0;
let started = false;
let checkInFlight = false;
let lastInteractionAt = Date.now();
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** A blocked check retries itself once the quiet window opens. */
function scheduleRetry(delayMs: number): void {
  if (typeof window === 'undefined' || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void checkForNewBuild();
  }, Math.max(1000, delayMs));
}

/** The entry chunk this page is actually running. Its hash is the build id. */
export function runningEntryChunk(): string {
  // The DOM is the reliable source: the performance buffer is capped (250 entries
  // by default) and a busy page can drop the entry chunk out of it.
  if (typeof document !== 'undefined') {
    const script = document.querySelector<HTMLScriptElement>(
      'script[type="module"][src*="/assets/index-"]'
    );
    if (script?.src) return script.src;
  }
  if (typeof performance === 'undefined') return '';
  const names = performance
    .getEntriesByType('resource')
    .map((entry) => entry.name)
    .filter((name) => /\/assets\/index-[^/]+\.js$/.test(name));
  return names.length > 0 ? names[names.length - 1] : '';
}

/** The entry chunk the server would give a visitor right now. */
async function servedEntryChunk(): Promise<string> {
  try {
    const res = await fetch(`./index.html?dawaya-build-check=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) return '';
    const html = await res.text();
    const match = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/);
    return match ? match[0] : '';
  } catch {
    return '';
  }
}

export type BuildCheckResult = 'current' | 'updated' | 'blocked' | 'unknown';

/**
 * Checks once whether a newer build is deployed and, if the page is idle and
 * visible, moves onto it with a single reload.
 */
export async function checkForNewBuild(force = false): Promise<BuildCheckResult> {
  if (checkInFlight) return 'blocked';
  if (typeof navigator === 'undefined') return 'unknown';
  if (scanBusy > 0) { scheduleRetry(IDLE_BEFORE_RELOAD_MS); return 'blocked'; }
  if (!force && Date.now() - pageOpenedAt < MIN_PAGE_AGE_MS) {
    scheduleRetry(MIN_PAGE_AGE_MS - (Date.now() - pageOpenedAt) + 500);
    return 'blocked';
  }
  if (!force && Date.now() - lastInteractionAt < IDLE_BEFORE_RELOAD_MS) {
    scheduleRetry(IDLE_BEFORE_RELOAD_MS - (Date.now() - lastInteractionAt) + 500);
    return 'blocked';
  }
  if (typeof document !== 'undefined' && document.hidden) return 'blocked';

  const running = runningEntryChunk();
  if (!running) return 'unknown';

  checkInFlight = true;
  try {
    const served = await servedEntryChunk();
    if (!served) return 'unknown';
    if (running.endsWith(served)) return 'current';

    // A new build is deployed. Activate the waiting worker so the next load uses
    // it, then reload once. The guard stops a reload loop if the server and the
    // page ever disagree persistently.
    const guardKey = `${RELOAD_GUARD_KEY}:${served}`;
    try {
      if (sessionStorage.getItem(guardKey) === '1') return 'unknown';
      sessionStorage.setItem(guardKey, '1');
    } catch {
      /* private mode: reload anyway, the check is not frequent */
    }

    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      /* no worker: the reload below is enough */
    }

    window.location.reload();
    return 'updated';
  } finally {
    checkInFlight = false;
  }
}

/** True while something must not be interrupted (an open scan). */
export function isScanBusy(): boolean {
  return scanBusy > 0;
}

/**
 * Marks the page as busy. Accepts a boolean (set/clear) or a delta, so a caller
 * that starts and stops several things does not have to count exactly.
 */
export function setScanBusy(busy: boolean): void {
  scanBusy = busy ? Math.max(1, scanBusy) : 0;
  if (!busy) void checkForNewBuild();
}

export function startWebBuildUpdater(): void {
  if (started || typeof window === 'undefined') return;
  // Crawlers rendering the app must not burn requests on build checks.
  if (/bot|crawler|spider|headless|gptbot|oai-searchbot|applebot|ahrefs|semrush|ccbot|claudebot|perplexity|meta-external|googlebot|bingbot|early hints/i.test(navigator.userAgent || '')) return;
  started = true;

  const schedule = () => {
    void checkForNewBuild();
  };
  const scheduleManual = () => {
    void checkForNewBuild(true);
  };

  for (const ev of ['pointerdown','keydown','touchstart','scroll']) window.addEventListener(ev, () => { lastInteractionAt = Date.now(); }, { passive: true });
  window.addEventListener('load', () => setTimeout(schedule, MIN_PAGE_AGE_MS));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { schedule(); scheduleRetry(3000); } });
  window.addEventListener('online', schedule);
  // The scanner reports its own busy state; a scan is never interrupted.
  window.addEventListener('dawaya:scan-busy', (event) => {
    const detail = (event as CustomEvent<{ busy?: boolean }>).detail;
    setScanBusy(Boolean(detail?.busy));
  });
  // Manual trigger, used by the update banner and by tests.
  window.addEventListener('dawaya:check-updates', scheduleManual);

  setInterval(schedule, RECHECK_INTERVAL_MS);
}

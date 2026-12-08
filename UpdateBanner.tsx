import { useEffect, useState } from 'react';
import { useLang } from './i18n';
import { isNativePlatform } from './nativeAlarmService';
import { BUILD_MARKER, REQUIRED_NATIVE_LEVEL } from './buildMarker';

/**
 * In-app update banner for the installed Android app.
 *
 * The shell runs a bundled copy of the site, so nothing inside it can tell that a newer build
 * exists. This asks the live site which build it is serving and shows the banner when that build
 * differs from the one baked into this copy. Only the shell shows it: on the web the page you are
 * reading is already the newest build, so a banner there would be noise.
 */
const MANIFEST_URL = 'https://dawaya.pages.dev/app-version.json';
// Our own domain, not GitHub: this is the link a pharmacy owner can be given as-is.
const APK_URL = 'https://dawaya.pages.dev/apk';
const DISMISS_KEY = 'aa_update_dismissed_marker_v1';
const CHECK_DELAY_MS = 3000;

export default function UpdateBanner() {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [latest, setLatest] = useState<{ marker: string } | null>(null);
  const [phase, setPhase] = useState('');

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      // Not the installed app: nothing to say, and nothing is fetched.
      if (!isNativePlatform()) return;
      // The installed APK reports its own native level. The web code arrives over the air, so the
      // marker below cannot tell that the APK is behind; this can. No method at all counts as level 0.
      try {
        const nb = (window as any)?.AndroidAlarmBridge;
        if (nb) {
          const lvl = typeof nb.nativeLevel === 'function' ? Number(nb.nativeLevel()) || 0 : 0;
          if (lvl < REQUIRED_NATIVE_LEVEL) {
            const key = `native-level-${REQUIRED_NATIVE_LEVEL}`;
            let dismissed = false;
            try {
              dismissed = localStorage.getItem(DISMISS_KEY) === key;
            } catch {
              /* storage blocked: still worth telling them once */
            }
            if (!dismissed && !cancelled) setLatest({ marker: key });
            return;
          }
        }
      } catch {
        /* ignore and fall through to the marker check */
      }
      try {
        const res = await fetch(`${MANIFEST_URL}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { marker?: string };
        const marker = typeof data?.marker === 'string' ? data.marker : '';
        if (!marker || marker === BUILD_MARKER) return;
        try {
          if (localStorage.getItem(DISMISS_KEY) === marker) return;
        } catch {
          /* storage blocked: still worth telling them once */
        }
        if (!cancelled) setLatest({ marker });
      } catch {
        /* offline or blocked: say nothing at all */
      }
    };
    const timer = window.setTimeout(check, CHECK_DELAY_MS);
    // The app can sit open for days; look again each time it comes back to the front.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // The app reports back while it downloads and while the installer opens.
  useEffect(() => {
    (window as any).__onAndroidUpdate = (state: string) => setPhase(state);
    return () => {
      delete (window as any).__onAndroidUpdate;
    };
  }, []);

  // The app can also sit on "installing" if the person cancels the Android installer: offer the button again.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible') setPhase((p) => (p === 'installing' ? '' : p));
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  const pct = phase.startsWith('progress:') ? Math.max(0, Math.min(100, Number(phase.slice(9)) || 0)) : -1;
  const busy = pct >= 0 || phase === 'downloading' || phase === 'installing';

  if (!latest) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, latest.marker);
    } catch {
      /* ignore */
    }
    setLatest(null);
  };

  const download = () => {
    // Inside the app the download and the installer are handed to Android, so one tap is enough.
    // Anywhere else the file opens in the browser and the phone installs it from there.
    const bridge = (window as any)?.AndroidAlarmBridge;
    if (busy) return;
    if (bridge && typeof bridge.installUpdate === 'function') {
      try {
        setPhase('');
        bridge.installUpdate(APK_URL);
        return;
      } catch {
        /* fall through to the browser */
      }
    }
    try {
      const opened = window.open(APK_URL, '_blank');
      if (!opened) window.location.href = APK_URL;
    } catch {
      /* ignore */
    }
  };

  return (
    <div
      role="status"
      aria-label={ar ? 'تحديث تطبيق دوايا متاح' : 'DAWAYA app update available'}
      style={{
        position: 'fixed',
        insetInline: 12,
        bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))',
        zIndex: 9999,
        background: 'linear-gradient(135deg, #0D1F38 0%, #162B4D 100%)',
        color: '#fff',
        borderRadius: 16,
        padding: '12px 14px',
        border: '1.5px solid rgba(0, 191, 208, 0.5)',
        boxShadow: '0 10px 30px rgba(0,0,0,.45)',
        display: 'flex',
        gap: 10,
        alignItems: 'center',
        flexWrap: 'wrap',
        maxWidth: 560,
        marginInline: 'auto',
        fontSize: '.88rem',
        lineHeight: 1.5,
      }}
    >
      <div style={{ flex: '1 1 200px', fontWeight: 700 }}>
        {ar
          ? '🔄 فيه نسخة أحدث من تطبيق دوايا جاهزة.'
          : '🔄 A newer version of the DAWAYA app is ready.'}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button
          type="button"
          onClick={download}
          style={{
            background: '#138866',
            color: '#FFFFFF',
            border: '1px solid #CFD29D',
            borderRadius: 10,
            padding: '8px 13px',
            fontWeight: 900,
            fontSize: '.84rem',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {pct >= 0
            ? ar ? `⏳ بيتحمّل ${pct}%` : `⏳ Downloading ${pct}%`
            : phase === 'failed'
              ? ar ? '⚠️ فشل التحميل، حاول تاني' : '⚠️ Download failed, tap to retry'
            : phase === 'downloading'
            ? ar ? '⏳ بيتحمّل...' : '⏳ Downloading...'
            : phase === 'permission'
              ? ar ? '⚙️ اسمح بالتثبيت' : '⚙️ Allow installs'
              : phase === 'installing'
                ? ar ? '📦 جاري التثبيت' : '📦 Installing'
                : ar ? '⬇️ تحديث الآن' : '⬇️ Update now'}
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label={ar ? 'إخفاء' : 'Dismiss'}
          style={{
            background: 'rgba(255,255,255,0.14)',
            color: '#CFD29D',
            border: '1px solid rgba(154,232,232,0.4)',
            borderRadius: 10,
            padding: '7px 11px',
            fontWeight: 800,
            fontSize: '.82rem',
            cursor: 'pointer',
          }}
        >
          ✕
        </button>
      </div>
      {pct >= 0 && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          style={{ flex: '1 1 100%', height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}
        >
          <div style={{ width: `${pct}%`, height: '100%', background: '#00BFD0', transition: 'width .2s linear' }} />
        </div>
      )}
    </div>
  );
}

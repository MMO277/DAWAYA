import { useEffect, useState } from 'react';
import { useLang } from './i18n';
import { DOWNLOAD_PAGE_URL } from './forcedUpdate';

/**
 * Official app download page: dawaya.online/download
 * One link to send anyone. The patient app downloads from our own domain;
 * the pharmacy app is the official signed release (0.3.1) beside it.
 * iPhone/iPad have no APK: both apps install from Safari to the Home
 * Screen (iOS 16.4+ for Web Push notifications), explained below.
 */
const APK_URL = 'https://dawaya.online/apk';
const PHARMACY_APK_URL = 'https://github.com/MMO277/dawaya-pharmacy/releases/download/apk-latest/app-release.apk';
const PHARMACY_APK_VERSION = '0.3.1';
const PHARMACY_SIZE_MB = 3.6;
/**
 * Official latest APK release on GitHub. Deliberately NOT read from
 * /app-version.json: that is the web build version, which can be ahead
 * of the released APK (3.3.8 web vs 3.3.7 APK) and would mislabel the
 * download. Bump this only when a new APK release is published.
 */
const APK_VERSION = '3.3.7';
const FALLBACK_SIZE_MB = 29;

export default function DownloadPage() {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const version = APK_VERSION;
  const [sizeMb, setSizeMb] = useState(FALLBACK_SIZE_MB);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const head = await fetch(APK_URL, { method: 'HEAD' });
        const len = Number(head.headers.get('content-length') || 0);
        if (!cancelled && len > 0) setSizeMb(Math.round(len / (1024 * 1024)));
      } catch { /* keep fallback */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const card: React.CSSProperties = {
    background: 'var(--bg-subtle, #F6E8D8)',
    border: '1.5px solid color-mix(in srgb, var(--accent-color, #A63D21) 35%, transparent)',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
  };
  const btn: React.CSSProperties = {
    display: 'block',
    textAlign: 'center',
    background: '#A63D21',
    color: '#fff',
    fontWeight: 800,
    fontSize: 18,
    padding: '14px 18px',
    borderRadius: 14,
    textDecoration: 'none',
    marginTop: 14,
  };

  return (
    <main dir={ar ? 'rtl' : 'ltr'} style={{ maxWidth: 640, marginInline: 'auto', padding: '24px 16px 48px', color: 'var(--text, #2C1B11)' }}>
      <h1 style={{ fontSize: 28, margin: '0 0 8px' }}>
        {ar ? 'تحميل تطبيق دوايا' : 'Download the DAWAYA app'}
      </h1>
      <p style={{ color: 'var(--text-muted, #6B4E36)', margin: '0 0 20px', lineHeight: 1.8 }}>
        {ar
          ? 'حمّل التطبيق من الموقع الرسمي مباشرة، من غير متجر. التحديثات العادية بتوصلك جوه التطبيق وهو أونلاين من غير ما تنزّل حاجة تاني.'
          : 'Download the app directly from the official site, no store needed. Regular updates reach the app online without reinstalling.'}
      </p>

      <section style={card} aria-label={ar ? 'تطبيق دوايا' : 'DAWAYA app'}>
        <h2 style={{ margin: '0 0 6px', fontSize: 22 }}>{ar ? 'تطبيق دوايا | DAWAYA' : 'DAWAYA app'}</h2>
        <p style={{ margin: 0, color: 'var(--text-muted, #6B4E36)', lineHeight: 1.8 }}>
          {ar
            ? `أندرويد — الإصدار ${version} — حوالي ${sizeMb} ميجا`
            : `Android — version ${version} — about ${sizeMb} MB`}
        </p>
        <a style={btn} href={APK_URL} download="DAWAYA.apk">
          {ar ? 'تحميل التطبيق الآن' : 'Download the app now'}
        </a>
      </section>

      <section style={card} aria-label={ar ? 'تطبيق دوايا صيدليات' : 'DAWAYA Pharmacies app'}>
        <h2 style={{ margin: '0 0 6px', fontSize: 22 }}>{ar ? 'دوايا صيدليات' : 'DAWAYA Pharmacies'}</h2>
        <p style={{ margin: 0, color: 'var(--text-muted, #6B4E36)', lineHeight: 1.8 }}>
          {ar
            ? `تطبيق الصيدليات المتعاقدة — أندرويد — الإصدار ${PHARMACY_APK_VERSION} — حوالي ${PHARMACY_SIZE_MB} ميجا`
            : `The contracted-pharmacies app — Android — version ${PHARMACY_APK_VERSION} — about ${PHARMACY_SIZE_MB} MB`}
        </p>
        <a style={btn} href={PHARMACY_APK_URL} download="DAWAYA-Pharmacies.apk">
          {ar ? 'تحميل تطبيق الصيدليات الآن' : 'Download the pharmacies app now'}
        </a>
      </section>

      <section style={card} aria-label={ar ? 'دوايا على الآيفون والآيباد' : 'DAWAYA on iPhone and iPad'}>
        <h2 style={{ margin: '0 0 6px', fontSize: 22 }}>
          {ar ? 'عندك آيفون أو آيباد؟' : 'Using an iPhone or iPad?'}
        </h2>
        <p style={{ margin: 0, color: 'var(--text-muted, #6B4E36)', lineHeight: 1.8 }}>
          {ar
            ? 'مفيش ملف تحميل للآيفون — التطبيقين بيتركّبوا من سفاري على الشاشة الرئيسية، وبيشتغلوا زي أي تطبيق، والتنبيهات بتوصلك حتى والموبايل مقفول (محتاج iOS 16.4 أو أحدث).'
            : 'There is no file to download for iPhone — both apps install from Safari to the Home Screen, work like any app, and notifications arrive even when the phone is locked (iOS 16.4 or newer).'}
        </p>
        <ol style={{ lineHeight: 2, paddingInlineStart: 22, margin: '10px 0 0' }}>
          <li>{ar ? 'افتح في سفاري: dawaya.online لتطبيق دوايا، أو dawaya-pharmacy.pages.dev لتطبيق دوايا صيدليات.' : 'Open in Safari: dawaya.online for the DAWAYA app, or dawaya-pharmacy.pages.dev for DAWAYA Pharmacies.'}</li>
          <li>{ar ? 'اضغط زر المشاركة (المربع اللي طالع منه سهم لفوق).' : 'Tap the Share button (the square with an arrow pointing up).'}</li>
          <li>{ar ? 'اختار «إضافة إلى الشاشة الرئيسية» وبعدين «إضافة».' : 'Choose “Add to Home Screen”, then “Add”.'}</li>
          <li>{ar ? 'افتح التطبيق من الأيقونة الجديدة على الشاشة الرئيسية وسجّل دخولك — التنبيهات مش بتشتغل من تبويب سفاري.' : 'Open the app from its new Home Screen icon and sign in — notifications do not work from a Safari tab.'}</li>
          <li>{ar ? 'فعّل التنبيهات من جوه التطبيق: في دوايا من «حسابي» ← الإعدادات السريعة ← «فعّل التنبيهات»، وفي دوايا صيدليات من إعدادات التنبيهات، ووافق على إذن الإشعارات.' : 'Enable notifications inside the app: in DAWAYA from Account → Quick Settings → “Enable notifications”, and in DAWAYA Pharmacies from its notification settings, then allow permission.'}</li>
        </ol>
        <p style={{ color: 'var(--text-muted, #6B4E36)', lineHeight: 1.8, margin: '10px 0 0' }}>
          {ar
            ? 'لو حدّثت iOS أو مسحت الأيقونة ورجّعتها، افتح التطبيق من الشاشة الرئيسية وفعّل التنبيهات مرة تانية.'
            : 'If you update iOS or remove and re-add the icon, open the app from the Home Screen and enable notifications again.'}
        </p>
      </section>

      <section aria-label={ar ? 'خطوات التثبيت' : 'Install steps'}>
        <h2 style={{ fontSize: 20, margin: '24px 0 10px' }}>{ar ? 'خطوات التثبيت' : 'Install steps'}</h2>
        <ol style={{ lineHeight: 2, paddingInlineStart: 22, margin: 0 }}>
          <li>{ar ? 'اضغط زر تحميل التطبيق اللي عايزه (دوايا أو دوايا صيدليات) واستنى الملف ينزل.' : 'Tap the download button for the app you want (DAWAYA or DAWAYA Pharmacies) and wait for the file.'}</li>
          <li>{ar ? 'افتح الملف اللي نزل واضغط «تثبيت».' : 'Open the downloaded file and tap “Install”.'}</li>
          <li>{ar ? 'لو الموبايل سألك عن التثبيت من المتصفح، اختار «السماح» مرة واحدة — ده طبيعي لأي تطبيق من بره المتجر.' : 'If the phone asks about installing from the browser, allow it once — normal for apps outside the store.'}</li>
          <li>{ar ? 'افتح دوايا وسجّل دخولك، وسيبه يفتح مرة أونلاين عشان البحث يشتغل أوفلاين بعد كده.' : 'Open DAWAYA, sign in, and let it open once online so search works offline later.'}</li>
        </ol>
        <p style={{ color: 'var(--text-muted, #6B4E36)', lineHeight: 1.8, marginTop: 16 }}>
          {ar
            ? `للأمان: نزّل التطبيق من الرابط ده بس (${DOWNLOAD_PAGE_URL.replace('https://', '')})، وما تنزّلوش من أي موقع تاني.`
            : `For safety: download only from this page (${DOWNLOAD_PAGE_URL.replace('https://', '')}), never from another site.`}
        </p>
      </section>
    </main>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n';

export default function QRBlock({ id, name }: { id: string; name: string }) {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [nearViewport, setNearViewport] = useState(false);

  const fullUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}#/medicine/${id}`
      : `https://dawaya.online/#/medicine/${id}`;

  // The QR library (~118KB wire) loads only when this block nears the
  // viewport; the medicine content above it never pays for it.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!nearViewport) return;
    let active = true;
    void import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(fullUrl, {
      width: 150,
      margin: 1,
          color: { dark: '#101E36', light: '#FFFFFF'},
        }),
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) {
          setQrDataUrl('');
        }
      });
    return () => {
      active = false;
    };
  }, [fullUrl, nearViewport]);

  return (
    <div
      ref={rootRef}
      className="card stack center"
      style={{
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        borderRadius: '12px',
        padding: '14px',
        maxWidth: '240px',
      }}
    >
      <h4 style={{ margin: '0 0 8px', fontSize: '0.9rem', color: '#101E36'}}>
 {isAr ? 'امسح لفتح النشرة على الموبايل': 'Scan to open on mobile'}
      </h4>
      {qrDataUrl && (
        <img
          src={qrDataUrl}
          alt={`QR code for ${name}`}
          style={{
            width: '130px',
            height: '130px',
            borderRadius: '8px',
            border: '1px solid #cbd5e1',
            background: '#fff',
            margin: '0 auto',
          }}
          width={130}
          height={130}
          loading="lazy"
          decoding="async"
        />
      )}
      <span className="small muted"style={{ fontSize: '0.78rem', marginTop: '6px', wordBreak: 'break-all'}}>
        #{id}
      </span>
    </div>
  );
}

/**
 * Medicine package thumbnail, split out of DawayaVectorIcons so the shell
 * icon module does not statically pull the drug database service (and
 * behind it Firebase + the catalogue). The image itself loads from a
 * per-medicine shard (~10KB) only when the thumb nears the viewport.
 */
import { useEffect, useRef, useState } from 'react';

/**
 * 3D High-Detail Realistic Medicine Packaging & Dosage Form Illustration
 * Matches the realistic 3D product box + pills/bottle mockup aesthetic.
 */
function getRealDosageFormPhotoUrl(form?: string): string {
  const f = (form || 'tablet').toLowerCase();
  if (/cream|oint|gel|lotion|wash|shampoo|topical|soap|toner|كريم|مرهم|جل|غسول|شامبو/.test(f)) {
    return 'https://www.cosmapay.com/storage/bepanthen-cream-800x800.webp';
  }
  if (/vial|amp|inj|infusion|حقن|أمبول|فيال/.test(f)) {
    return 'https://dkud4u09qff41.cloudfront.net/Products/8f940eb8-81d0-4e08-8730-18efc94f06f6.jpeg';
  }
  if (/drop|spray|eye|ear|nasal|نقط|قطرة|بخاخ/.test(f)) {
    return 'https://dkud4u09qff41.cloudfront.net/Products/42462444-f6f2-401b-9c40-8b358158e632.jpeg';
  }
  if (/syrup|susp|sol|شراب|معلق/.test(f)) {
    // No remote image: the vector fallback below draws the form itself, so nothing 404s.
    return '';
  }
  if (/cap|softgel|كبسول/.test(f)) {
    return '';
  }
  return '';
}


/**
 * Small-variant URL for a package photo. List thumbs render at <=68px, so
 * a full-size remote original (often 300KB+) must never be downloaded for
 * them. Known CDNs get their own small variant; every other remote image
 * goes through the free weserv resizing proxy at 2x the rendered size,
 * WebP, quality 70. Data/blob/same-origin URLs pass through untouched.
 */
export function smallMedicineImageUrl(url: string, renderedSize: number): string {
  if (!url || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('/')) return url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return url;
  const target = Math.min(272, Math.max(80, renderedSize * 2));
  const host = parsed.hostname;
  // Odoo (sydalyaty/abdin): image_1920 -> image_128 / image_256
  if (/\/image_(1920|1024|512)(\?|$)/.test(parsed.pathname + parsed.search)) {
    parsed.pathname = parsed.pathname.replace(/\/image_(1920|1024|512)$/, `/image_${target > 128 ? 256 : 128}`);
    return parsed.toString();
  }
  // Jumia thumbor: fit-in/500x500 -> fit-in/<target>x<target>
  if (host.endsWith('jumia.is') && /\/fit-in\/\d+x\d+\//.test(parsed.pathname)) {
    parsed.pathname = parsed.pathname.replace(/\/fit-in\/\d+x\d+\//, `/fit-in/${target}x${target}/`);
    return parsed.toString();
  }
  // Shopify CDN: width parameter
  if (host === 'cdn.shopify.com' || parsed.pathname.includes('/cdn/shop/')) {
    parsed.searchParams.set('width', String(target));
    return parsed.toString();
  }
  // OpenCart cache (egyptiandrugstore): only 100x100 / 300x300 exist
  if (host === 'egyptiandrugstore.com' && /-(500|800|1000)x\1\.(png|jpe?g|webp)$/i.test(parsed.pathname)) {
    parsed.pathname = parsed.pathname.replace(/-(500|800|1000)x\1\./i, `-${target > 200 ? 300 : 100}x${target > 200 ? 300 : 100}.`);
    return parsed.toString();
  }
  const source = `${parsed.hostname}${parsed.pathname}${parsed.search}`;
  return `https://images.weserv.nl/?url=${encodeURIComponent(source)}&w=${target}&h=${target}&fit=contain&output=webp&q=70`;
}

function OfflineMedicineVectorFallback({ form, size }: { form?: string; size: number }) {
  const f = (form || 'tablet').toLowerCase();
  const iconSize = Math.max(28, Math.round(size * 0.56));
  const isSyrup = /syrup|susp|sol|شراب|معلق/.test(f);
  const isCream = /cream|oint|gel|lotion|wash|shampoo|topical|soap|toner|كريم|مرهم|جل|غسول|شامبو/.test(f);
  const isVial = /vial|amp|inj|infusion|حقن|أمبول|فيال/.test(f);
  const isDrop = /drop|spray|eye|ear|nasal|نقط|قطرة|بخاخ/.test(f);

  return (
    <div
      aria-hidden="true"
      style={{
        width: '100%',
        height: '100%',
        borderRadius: 10,
        background: 'linear-gradient(135deg, #f0fdf9 0%, #e0f2fe 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
      }}
    >
      {isSyrup ? (
        <svg width={iconSize} height={iconSize} viewBox="0 0 48 48"fill="none">
          <rect x="18"y="6"width="12"height="6"rx="2"fill="#0f766e"/>
          <path d="M16 14h16l3 6v19a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V20l3-6Z"fill="#14b8a6"fillOpacity="0.18"stroke="#0f766e"strokeWidth="2.4"/>
          <rect x="16"y="23"width="16"height="12"rx="2"fill="#ffffff"stroke="#0f766e"strokeWidth="1.6"/>
          <path d="M24 26v6M21 29h6"stroke="#0d9488"strokeWidth="2.2"strokeLinecap="round"/>
        </svg>
      ) : isCream ? (
        <svg width={iconSize} height={iconSize} viewBox="0 0 48 48"fill="none">
          <path d="M14 10h20l-2 24H16l-2-24Z"fill="#0ea5e9"fillOpacity="0.16"stroke="#0369a1"strokeWidth="2.4"strokeLinejoin="round"/>
          <rect x="19"y="34"width="10"height="6"rx="2"fill="#0369a1"/>
          <path d="M20 21h8M24 17v8"stroke="#0284c7"strokeWidth="2.2"strokeLinecap="round"/>
        </svg>
      ) : isVial ? (
        <svg width={iconSize} height={iconSize} viewBox="0 0 48 48"fill="none">
          <rect x="17"y="7"width="14"height="5"rx="2"fill="#0f766e"/>
          <rect x="15"y="14"width="18"height="26"rx="4"fill="#10b981"fillOpacity="0.16"stroke="#0f766e"strokeWidth="2.4"/>
          <path d="M15 27h18"stroke="#0f766e"strokeWidth="1.8"strokeDasharray="3 2"/>
          <path d="M24 18v6M21 21h6"stroke="#0d9488"strokeWidth="2.1"strokeLinecap="round"/>
        </svg>
      ) : isDrop ? (
        <svg width={iconSize} height={iconSize} viewBox="0 0 48 48"fill="none">
          <path d="M24 8c5 7 11 14 11 21a11 11 0 1 1-22 0c0-7 6-14 11-21Z"fill="#0ea5e9"fillOpacity="0.18"stroke="#0284c7"strokeWidth="2.4"/>
          <path d="M20 31a4 4 0 0 0 4 4"stroke="#0284c7"strokeWidth="2.2"strokeLinecap="round"/>
        </svg>
      ) : (
        <svg width={iconSize} height={iconSize} viewBox="0 0 48 48"fill="none">
          <rect x="8"y="12"width="32"height="24"rx="6"fill="#14b8a6"fillOpacity="0.16"stroke="#0f766e"strokeWidth="2.4"/>
          <path d="M24 12v24"stroke="#0f766e"strokeWidth="2.2"/>
          <rect x="12"y="17"width="8"height="4"rx="2"fill="#0f766e"/>
          <circle cx="32"cy="24"r="5"fill="#ffffff"stroke="#0d9488"strokeWidth="2"/>
          <path d="M30 24h4M32 22v4"stroke="#0d9488"strokeWidth="1.8"strokeLinecap="round"/>
        </svg>
      )}
    </div>
  );
}

export function Realistic3DMedicineThumb({
  form,
  size = 64,
  medId,
  brandNameEn,
  brandNameAr,
  barcode,
  genericName,
}: {
  form?: string;
  size?: number;
  medId?: string;
  brandNameEn?: string;
  brandNameAr?: string;
  barcode?: string;
  genericName?: string;
}) {
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [nearViewport, setNearViewport] = useState<boolean>(() => size >= 100);
  const [imgFailed, setImgFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  // Load the image shard only when the thumb is near the viewport (list
  // rows below the fold pay nothing), via a dynamic service import so the
  // shell's icon module never pulls the drug database / Firebase.
  useEffect(() => {
    if (nearViewport) return;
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
  }, [nearViewport]);

  useEffect(() => {
    if (!nearViewport) return;
    let alive = true;
    setImgFailed(false);
    setFallbackFailed(false);
    setImgUrl(null);
    void import('./dawayaDrugDatabaseService').then(async (service) => {
      if (!alive) return;
      const cached = service.getCachedDrugImageUrl(medId, brandNameEn, barcode, genericName);
      if (cached) {
        setImgUrl(cached);
        return;
      }
      const afterShard = await service.loadDawayaImageForMedicine(medId, brandNameEn);
      if (!alive) return;
      if (afterShard) {
        setImgUrl(afterShard);
        return;
      }
      if (barcode && barcode.replace(/\D/g, '').length >= 8) {
        const fetchedBc = await service.fetchDrugImageByBarcode(barcode);
        if (alive && fetchedBc) {
          setImgUrl(fetchedBc);
          return;
        }
      }
      const fetchedWiki = await service.fetchDrugImageFromWikipedia(brandNameEn, genericName);
      if (alive && fetchedWiki) {
        setImgUrl(fetchedWiki);
      }
    }).catch(() => { /* vector fallback stays */ });
    return () => {
      alive = false;
    };
  }, [nearViewport, medId, brandNameEn, barcode, genericName]);

  useEffect(() => {
    const onDbUpdate = () => {
      // The service module is already loaded if an update is firing; a
      // dynamic import here resolves from cache without a network fetch.
      void import('./dawayaDrugDatabaseService').then((service) => {
      const updated = service.getCachedDrugImageUrl(medId, brandNameEn, barcode, genericName);
      if (updated) {
        setImgFailed(false);
        setFallbackFailed(false);
        setImgUrl(updated);
      }
      }).catch(() => {});
    };
    window.addEventListener('dawaya_db_updated', onDbUpdate);
    window.addEventListener('dawaya-full-db-updated', onDbUpdate);
    return () => {
      window.removeEventListener('dawaya_db_updated', onDbUpdate);
      window.removeEventListener('dawaya-full-db-updated', onDbUpdate);
    };
  }, [medId, brandNameEn, barcode, genericName]);

  const fallbackRealPhoto = getRealDosageFormPhotoUrl(form);
  const usingPrimary = !imgFailed && Boolean(imgUrl);
  const displaySrc = smallMedicineImageUrl(usingPrimary ? imgUrl! : fallbackRealPhoto, size);
  const showVectorFallback = fallbackFailed || (!usingPrimary && !fallbackRealPhoto);

  return (
    <div
      ref={rootRef}
      style={{
        width: size,
        height: size,
        borderRadius: 14,
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        padding: 4,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      {showVectorFallback ? (
        <OfflineMedicineVectorFallback form={form} size={size} />
      ) : (
        <img
          src={displaySrc}
          width={size}
          height={size}
          alt={
            usingPrimary
              ? brandNameAr
                ? `صورة عبوة ${brandNameAr}`
                : brandNameEn
                  ? `صورة عبوة ${brandNameEn}`
                  : 'صورة عبوة دواء'
              : // Generic dosage-form photo, not this medicine's own pack:
                // say so instead of labelling another product as this brand.
                'صورة توضيحية لشكل دوائي، وليست عبوة هذا الدواء'
          }
          loading={size >= 100 ? "eager" : "lazy"}
          {...({ fetchPriority: size >= 100 ? "high" : "auto" } as any)}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth === 0) {
              if (usingPrimary) {
                setImgFailed(true);
              } else {
                setFallbackFailed(true);
              }
            }
          }}
          onError={() => {
            if (usingPrimary) {
              setImgFailed(true);
            } else {
              setFallbackFailed(true);
            }
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            borderRadius: 10,
            display: 'block',
          }}
        />
      )}
    </div>
  );
}



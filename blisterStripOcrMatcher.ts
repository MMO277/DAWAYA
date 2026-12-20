import { analyzeMedicineImageWithVision } from './geminiApi';
import { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';
import { Lang } from './types';
import {
  buildOcrFuzzyIndex,
  findOcrFuzzyMedicineCandidates,
  OcrFuzzyIndex,
} from './arabicOcrFuzzyMatch';

export interface BlisterStripMatchCandidate {
  item: DawayaCompactIndexItem;
  score: number;
  matchedFragment: string;
  /** 'strict' = exact / prefix / substring hit; 'fuzzy' = near-miss recovered by letter-shape matching. */
  via?: 'strict' | 'fuzzy';
  /** How much the near-miss evidence supports this candidate. Only 'high' may be accepted without asking. */
  confidence?: 'high' | 'medium' | 'low';
}

let fuzzyIndexCache: { key: unknown; index: OcrFuzzyIndex<DawayaCompactIndexItem> } | null = null;

function getFuzzyIndex(indexItems: DawayaCompactIndexItem[]): OcrFuzzyIndex<DawayaCompactIndexItem> {
  if (fuzzyIndexCache && fuzzyIndexCache.key === indexItems) return fuzzyIndexCache.index;
  const index = buildOcrFuzzyIndex(indexItems);
  fuzzyIndexCache = { key: indexItems, index };
  return index;
}

/**
 * Confidence floor for a scan result: how well does the read text actually support
 * the medicine that was picked? Anything below 'medium' should be shown as a
 * candidate list, never as a read result.
 */
export function confirmScanMatchEvidence(
  itemId: string,
  rawText: string,
  indexItems: DawayaCompactIndexItem[]
): 'high' | 'medium' | 'low' {
  if (!itemId || !rawText || !indexItems || indexItems.length === 0) return 'low';
  const cands = findFuzzyArabicMedicineCandidates(rawText, indexItems, 8);
  const hit = cands.find((c) => c.item.i === itemId);
  return hit && hit.confidence ? hit.confidence : 'low';
}

/**
 * Recovers medicines from a read that is one or two letters off (lost dots, hamza
 * forms, ta marbuta, split words, Arabic-Indic digits). Returns ranked candidates;
 * only a 'high' confidence candidate should ever be accepted without asking.
 */
export function findFuzzyArabicMedicineCandidates(
  rawText: string,
  indexItems: DawayaCompactIndexItem[],
  maxResults = 6
): BlisterStripMatchCandidate[] {
  if (!rawText || !indexItems || indexItems.length === 0) return [];
  const fuzzy = findOcrFuzzyMedicineCandidates(rawText, getFuzzyIndex(indexItems), maxResults);
  return fuzzy.map((c) => ({
    item: c.item as DawayaCompactIndexItem,
    // Kept below the strict exact-match band (150+) so a real exact hit always wins.
    score: Math.min(140, 40 + Math.round(c.similarity * 100)),
    matchedFragment: c.matchedToken,
    via: 'fuzzy' as const,
    confidence: c.confidence,
  }));
}

const STOP_TOKENS = new Set([
  'tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules', 'cap', 'caps',
  'syrup', 'suspension', 'ampoule', 'amp', 'vial', 'cream', 'ointment', 'gel',
  'drops', 'spray', 'oral', 'film', 'coated', 'f.c.t', 'fct', 's.r', 'mg', 'gm',
  'ml', 'mcg', 'iu', 'pharma', 'pharmaceutical', 'pharmaceuticals', 'egypt', 'cairo', 'price',
  'batch', 'exp', 'mfg', 'lot', 'for', 'use', 'only', 'keep', 'store',
  'img', 'image', 'images', 'jpeg', 'jpg', 'png', 'webp', 'photo', 'camera', 'whatsapp',
  'unreadable', 'unknown', 'none', 'null', 'the', 'and', 'with', 'from', 'this', 'that',
  'each', 'contains', 'manufactured', 'company', 'medical', 'medicine', 'medicines', 'products',
  'treatment', 'children', 'reach', 'below', 'degrees', 'dry', 'place', 'protect', 'light',
  'internal', 'external', 'pack', 'strip', 'box', 'bottle', 'tube', 'dose', 'daily',
  'اقراص', 'قرص', 'كبسول', 'كبسولات', 'شراب', 'معلق', 'امبول', 'فيال',
  'كريم', 'مرهم', 'جل', 'نقط', 'بخاخ', 'مجم', 'جم', 'مل', 'شركة', 'ادوية',
  'القاهرة', 'مصر', 'يحفظ', 'بعيدا', 'متناول', 'الاطفال', 'درجة', 'حرارة', 'عبوة', 'شريط',
]);

function normalizeStripToken(str: string): string {
  return (str || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches even partial/cut-off 3+ letter fragments printed on a cut blister strip
 * (e.g., "AUGM", "CONC 5", "CATAF", "PANAD", "GLUCOP", "كونكو", "أوجمن")
 * against all 26,572 Egyptian medicines.
 */
const FORM_WORDS: Array<{ re: RegExp; forms: string[] }> = [
  { re: /(اقراص|قرص|tab|tablet|f\.c|fct)/i, forms: ['tablet'] },
  { re: /(كبسول|cap|capsule)/i, forms: ['capsule'] },
  { re: /(شراب|معلق|syr|syrup|susp|suspension)/i, forms: ['suspension', 'syrup'] },
  { re: /(امبول|فيال|حقن|vial|amp|ampoule|injection)/i, forms: ['vial', 'ampoule', 'infusion', 'vial_iv_im'] },
  { re: /(كريم|مرهم|جل|cream|ointment|gel|lotion)/i, forms: ['topical_cream_ointment', 'cream'] },
  { re: /(نقط|قطره|drops)/i, forms: ['eye_ear_drops', 'drops'] },
  { re: /(بخاخ|سبراي|spray)/i, forms: ['spray'] },
  { re: /(لبوس|اقماع|supp|suppository)/i, forms: ['suppository'] },
  { re: /(اكياس|كيس|فوار|sachet|effervescent)/i, forms: ['sachet'] },
];

function printedFormsIn(text: string): string[] {
  for (const entry of FORM_WORDS) {
    if (entry.re.test(text)) return entry.forms;
  }
  return [];
}

export function findCutBlisterStripCandidates(
  rawText: string,
  indexItems: DawayaCompactIndexItem[],
  maxResults = 6
): BlisterStripMatchCandidate[] {
  const clean = normalizeStripToken(rawText);
  if (!clean || clean.length < 3 || !indexItems || indexItems.length === 0) {
    return [];
  }

  const rawTokens = clean.split(' ').filter(Boolean);
  const wordFragments = rawTokens.filter(
    (w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP_TOKENS.has(w)
  );
  const numberTokens = (clean.match(/\b\d+(?:\.\d+)?\b/g) || []).filter(
    (n) => n.length <= 4
  );
  const wantedForms = printedFormsIn(clean);

  if (wordFragments.length === 0) return [];

  const scored: BlisterStripMatchCandidate[] = [];

  for (let i = 0; i < indexItems.length; i++) {
    const it = indexItems[i];
    const enNorm = normalizeStripToken(it.n);
    const arNorm = normalizeStripToken(it.a);
    const genNorm = normalizeStripToken(it.g);
    const strNorm = normalizeStripToken(it.s);

    const enFirstWord = enNorm.split(' ')[0] || '';
    const arFirstWord = arNorm.split(' ')[0] || '';

    let score = 0;
    let bestFrag = '';

    for (const frag of wordFragments) {
      // 1. Exact first-word match on brand name
      if (enFirstWord === frag || arFirstWord === frag) {
        if (150 + frag.length * 4 > score) {
          score = 150 + frag.length * 4;
          bestFrag = frag;
        }
      }
      // 2. Prefix or suffix match on brand first word (cut blister strip edge!)
      else if (
        frag.length >= 4 &&
        ((enFirstWord.length >= 4 && (enFirstWord.startsWith(frag) || enFirstWord.endsWith(frag))) ||
          (arFirstWord.length >= 4 && (arFirstWord.startsWith(frag) || arFirstWord.endsWith(frag))))
      ) {
        const candScore = 115 + frag.length * 4;
        if (candScore > score) {
          score = candScore;
          bestFrag = frag;
        }
      }
      // 3. Substring match on distinct brand words (5+ chars)
      else if (
        frag.length >= 5 &&
        (enNorm.split(' ').some((w) => w.startsWith(frag)) || arNorm.split(' ').some((w) => w.startsWith(frag)))
      ) {
        const candScore = 105 + frag.length * 3;
        if (candScore > score) {
          score = candScore;
          bestFrag = frag;
        }
      }
      // 4. 3-letter prefix match when accompanied by a strength number (e.g. "CON 5"-> Concor 5mg)
      else if (
        frag.length === 3 &&
        numberTokens.length > 0 &&
        (enFirstWord.startsWith(frag) || arFirstWord.startsWith(frag))
      ) {
        const candScore = 82;
        if (candScore > score) {
          score = candScore;
          bestFrag = frag;
        }
      }
    }

    if (score > 0) {
      // Strength printed on the box/strip (e.g. 500, 1000, 5, 10, 20)
      let strengthHits = 0;
      for (const num of numberTokens) {
        if (
          strNorm.split(' ').includes(num) ||
          enNorm.split(' ').includes(num) ||
          arNorm.split(' ').includes(num)
        ) {
          strengthHits++;
        }
      }
      score += Math.min(strengthHits, 2) * 18;

      // Dosage form printed on the box decides between packings of the same brand
      // (children's syrup vs adult tablets). A blanket tablet bonus used to decide
      // this wrongly; only the printed form may.
      if (wantedForms.length > 0 && it.f) {
        score += wantedForms.includes(it.f) ? 22 : -20;
      } else if (it.f === 'tablet' || it.f === 'capsule') {
        score += 2;
      }
      scored.push({ item: it, score, matchedFragment: bestFrag });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate by brand first word + strength so the user sees distinct candidates
  const unique: BlisterStripMatchCandidate[] = [];
  const seenKeys = new Set<string>();
  for (const cand of scored) {
    const key = `${cand.item.n.toLowerCase().slice(0, 12)}_${cand.item.s}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      unique.push(cand);
      if (unique.length >= maxResults) break;
    }
  }

  // Same brand, different packings, nothing printed to tell them apart: the caller
  // must offer a choice instead of naming one. Marked 'medium' so it is never
  // accepted as a read result.
  if (unique.length >= 2) {
    const brandKeyOf = (cand: BlisterStripMatchCandidate) => {
      const ar = normalizeStripToken(cand.item.a).split(' ')[0] || '';
      const en = normalizeStripToken(cand.item.n).split(' ')[0] || '';
      return ar.length >= 3 ? ar : en;
    };
    const topKey = brandKeyOf(unique[0]);
    const sameBrandRivals = unique.filter((c) => brandKeyOf(c) === topKey);
    const closeRival =
      unique[1] && brandKeyOf(unique[1]) === topKey && unique[0].score - unique[1].score < 15;
    if (closeRival && sameBrandRivals.length >= 2) {
      unique[0] = { ...unique[0], confidence: 'medium' };
    }
  }

  // Second pass: near-miss recovery. Only when the strict pass did not find a
  // convincing exact/prefix hit, so a real match is never displaced by a guess.
  const strictIsConvincing = unique.length > 0 && unique[0].score >= 125;
  if (!strictIsConvincing) {
    const seenIds = new Set(unique.map((c) => c.item.i));
    for (const fuzzyCand of findFuzzyArabicMedicineCandidates(rawText, indexItems, maxResults)) {
      if (fuzzyCand.confidence === 'low') continue;
      if (seenIds.has(fuzzyCand.item.i)) continue;
      seenIds.add(fuzzyCand.item.i);
      unique.push(fuzzyCand);
      if (unique.length >= maxResults) break;
    }
  }

  return unique;
}

/**
 * Enhances a blister strip photo by boosting contrast to suppress metallic aluminum foil glare
 * and extracts text using Native TextDetector, AI Vision, or Local Tesseract OCR.
 */
export async function extractTextFromBlisterOrBoxImage(
  file: File,
  lang: Lang = 'ar'
): Promise<{
  extractedText: string;
  detectedBarcode: string | null;
  dataUrl: string;
  aiDetectedDrugName?: string;
  aiMatchedId?: string | null;
  aiSummary?: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const img = new Image();
  img.src = dataUrl;
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = rej;
  });

  const maxDim = 950;
  let w = img.width || 640;
  let h = img.height || 640;
  if (w > maxDim || h > maxDim) {
    if (w > h) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { extractedText: '', detectedBarcode: null, dataUrl };
  }
  ctx.drawImage(img, 0, 0, w, h);

  // 1. Check Native BarcodeDetector first
  let detectedBarcode: string | null = null;
  if (typeof window !== 'undefined'&& 'BarcodeDetector'in window) {
    try {
      const bcDet = new (window as any).BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'code_128', 'qr_code', 'data_matrix', 'upc_a'],
      });
      const codes = await bcDet.detect(canvas);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        detectedBarcode = String(codes[0].rawValue).trim();
      }
    } catch {
      /* ignore */
    }
  }

  const collectedTexts: string[] = [];

  // 2. Check Native Chromium/Android WebView TextDetector (instant on-device OCR)
  if (typeof window !== 'undefined'&& 'TextDetector'in window) {
    try {
      const txtDet = new (window as any).TextDetector();
      const blocks = await txtDet.detect(canvas);
      if (Array.isArray(blocks) && blocks.length > 0) {
        const joined = blocks.map((b: { rawValue?: string }) => b.rawValue || '').join(' ');
        if (joined.trim()) collectedTexts.push(joined.trim());
      }
    } catch {
      /* ignore */
    }
  }

  // 3. Create a high-contrast foil-glare-suppressed canvas for blister strips
  const contrastCanvas = document.createElement('canvas');
  contrastCanvas.width = w;
  contrastCanvas.height = h;
  const cCtx = contrastCanvas.getContext('2d');
  if (cCtx) {
    cCtx.filter = 'contrast(175%) grayscale(100%) brightness(105%)';
    cCtx.drawImage(img, 0, 0, w, h);
  }
  const normalizedDataUrl = canvas.toDataURL('image/jpeg', 0.85);
  const contrastDataUrl = cCtx ? contrastCanvas.toDataURL('image/jpeg', 0.88) : normalizedDataUrl;

  // 4. Try AI Vision Proxy if online
  let aiDetectedDrugName = '';
  let aiMatchedId: string | null = null;
  let aiSummary = '';
  const base64Data = normalizedDataUrl.split(',')[1] || '';
  if (base64Data) {
    try {
      const aiRes = await analyzeMedicineImageWithVision(base64Data, 'image/jpeg', lang);
      if (aiRes.detectedDrugName) {
        aiDetectedDrugName = aiRes.detectedDrugName;
        collectedTexts.unshift(aiRes.detectedDrugName);
      }
      if (aiRes.matchedIngredientId) {
        aiMatchedId = aiRes.matchedIngredientId;
      }
      if (aiRes.summary) {
        aiSummary = aiRes.summary;
      }
      if (aiRes.rawExtractedText) collectedTexts.push(aiRes.rawExtractedText);
    } catch {
      /* offline or proxy unavailable */
    }
  }

  // 5. If still empty, run local Tesseract.js on the foil-contrast-enhanced image
  if (collectedTexts.join(' ').trim().length < 3) {
    try {
      const win = window as any;
      if (!win.Tesseract) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
          script.integrity = 'sha256-qOKZGNCYsrBuEBK9rv+0rsBEXF1WVHCQI+C9H0QqgOg=';
          script.crossOrigin = 'anonymous';
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('OCR_LOAD_FAILED'));
          document.head.appendChild(script);
        });
      }
      if (win.Tesseract) {
        // Arabic and Latin are read in separate passes: one mixed eng+ara pass makes
        // Tesseract guess the script per line and mangles the Arabic it does find.
        for (const langCode of ['ara', 'eng']) {
          try {
            const res = await win.Tesseract.recognize(contrastDataUrl, langCode, {
              logger: () => {},
            });
            const text = res?.data?.text;
            if (text && text.trim()) collectedTexts.push(text.trim());
          } catch {
            /* one language failing must not lose the other */
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  return {
    extractedText: collectedTexts.join(' ').trim(),
    detectedBarcode,
    dataUrl: normalizedDataUrl,
    aiDetectedDrugName,
    aiMatchedId,
    aiSummary,
  };
}

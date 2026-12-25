import { SmartPharmacyBillOptimizerCard } from './egyptianClinicalInnovations';
import { SmartNativeSelect } from './SmartChoiceSelect';
import SmartMedDoseReminderBadge from './SmartMedDoseReminderBadge';
import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import { extractTextFromBlisterOrBoxImage } from './blisterStripOcrMatcher';
import { Link, useSearchParams } from 'react-router-dom';
import { useLang } from './i18n';
import { pick, tr } from './types';
import {
 ACTIVE_INGREDIENTS,
 EGYPTIAN_COMMERCIAL_PRODUCTS,
 EgyptianCommercialProduct,
 getClassifiedAlternatives,
} from './egyptianDrugDatabase';
import { norm } from './search';
import Disclaimer from './Disclaimer';
import { useAuth } from './authContext';
import { useLiveDrugCatalog } from './liveCatalogSync';
import { QuickProductEditorModal } from './CommercialCatalogEditor';
import {
 dawayaIndexItemToCommercialProduct,
 findDawayaIndexItemSync,
 getDawayaClassifiedAlternatives,
 searchDawayaIndex,
 useDawayaDrugDatabase,
} from './dawayaDrugDatabaseService';
import { DosageFormVectorBadge } from './DawayaVectorIcons';
import { byUnitPrice, compareUnitPrices, formatUnitPrice, unitPriceOf } from './alternativePricing';

/** Pack text for unit-price parsing: names + stated pack details. */
function pricedPackOf(product: EgyptianCommercialProduct) {
 return {
 priceEgp: product.priceEgp,
 packText: `${product.tradeNameEn} ${product.tradeNameAr} ${product.packDetails?.en || ''} ${product.packDetails?.ar || ''}`,
 };
}

/**
 * The cheapest exact equivalent per unit, with the saving normalised to
 * the target pack's size. Pack sticker prices are never compared
 * directly, and an equivalent whose pack size is not stated cannot be
 * claimed cheaper at all.
 */
function cheapestPerUnit(
 target: EgyptianCommercialProduct,
 exactEquivalents: EgyptianCommercialProduct[]
) {
 let best: {
 product: EgyptianCommercialProduct;
 comparison: NonNullable<ReturnType<typeof compareUnitPrices>>;
 } | null = null;
 for (const candidate of exactEquivalents) {
 const comparison = compareUnitPrices(pricedPackOf(target), pricedPackOf(candidate));
 if (!comparison || comparison.savedPerUnit <= 0) continue;
 if (!best || comparison.savedPct > best.comparison.savedPct) {
 best = { product: candidate, comparison };
 }
 }
 return best;
}

const POPULAR_BRAND_IDS = [
 'EG-ABX-001', // Augmentin 1g
 'EG-ABX-083', // Zithromax 500mg
 'EG-ABX-055', // Rocephin 1g
 'EG-ABX-113', // Tavanic 500mg
 'EG-ABX-093', // Klacid 500mg
 'EG-ABX-039', // Zinnat 500mg
 'EG-ABX-193', // Zyvox 600mg
 'EG-ABX-103', // Ciprobay 500mg
 'EG-ABX-135', // Dalacin C 300mg
];

export default function CostSaver() {
 const { lang } = useLang();
 const isAr = lang === 'ar';
 const [sp] = useSearchParams();
 const ingParam = sp.get('ing') || '';
 const prodParam = sp.get('prod') || '';

 const [searchQuery, setSearchQuery] = useState('');
 const [packCount, setPackCount] = useState<number>(1);
 const { user, role } = useAuth();
 const canEditLive = role === 'owner'|| role === 'admin'|| role === 'reviewer'|| role === 'editor';
 const { products: liveCatalogProducts } = useLiveDrugCatalog();
 const { indexItems, totalCount } = useDawayaDrugDatabase();
 const [editingProd, setEditingProd] = useState<EgyptianCommercialProduct | null>(null);

 const [viewMode, setViewMode] = useState<'single'| 'basket'>('single');
 const [basketSearchQ, setBasketSearchQ] = useState('');
 const [rxUploadBusy, setRxUploadBusy] = useState(false);
 const [rxUploadMsg, setRxUploadMsg] = useState('');

 // Initial prescription basket with popular Egyptian prescribed medicines
 const [basket, setBasket] = useState<EgyptianCommercialProduct[]>(() => {
 const aug = liveCatalogProducts.find((p) => p.productId === 'EG-ABX-001') || EGYPTIAN_COMMERCIAL_PRODUCTS[0];
 const conc = EGYPTIAN_COMMERCIAL_PRODUCTS.find((p) => p.productId === 'EG-MED-233');
 const cont = EGYPTIAN_COMMERCIAL_PRODUCTS.find((p) => p.productId === 'EG-MED-229');
 return [aug, conc, cont].filter((p): p is EgyptianCommercialProduct => Boolean(p));
 });

 const basketResults = useMemo(() => {
 return basket.map((item) => {
 const dawayaItem = findDawayaIndexItemSync(item.productId.toLowerCase());
 const exact = dawayaItem
 ? getDawayaClassifiedAlternatives(dawayaItem, 16).exactEquivalents.map((x) =>
 dawayaIndexItemToCommercialProduct(x)
 )
 : getClassifiedAlternatives(item, liveCatalogProducts).exactEquivalents;
 const best = cheapestPerUnit(item, exact);
 const itemPrice = item.priceEgp || 0;
 // Equivalent cost for the same number of units as the prescribed pack,
 // so basket totals compare like with like across pack sizes.
 const genericPrice = best ? best.comparison.equivalentAlternativePrice : itemPrice;
 const saved = best ? Math.max(0, best.comparison.savedForTargetPack) : 0;
 return {
 item,
 cheapest: best?.product ?? null,
 comparison: best?.comparison ?? null,
 itemPrice,
 genericPrice,
 saved,
 };
 });
 }, [basket, liveCatalogProducts, indexItems]);

 const basketTotalOriginal = useMemo(() => basketResults.reduce((acc, r) => acc + r.itemPrice, 0), [basketResults]);
 const basketTotalGeneric = useMemo(() => basketResults.reduce((acc, r) => acc + r.genericPrice, 0), [basketResults]);
 const basketTotalSaved = Math.max(0, basketTotalOriginal - basketTotalGeneric);
 const basketSavedPercent = basketTotalOriginal > 0 ? Math.round((basketTotalSaved / basketTotalOriginal) * 100) : 0;

 const handleAddToBasket = (prod: EgyptianCommercialProduct) => {
 if (basket.some((b) => b.productId === prod.productId)) return;
 setBasket((prev) => [...prev, prod]);
 setBasketSearchQ('');
 };

 const handleAiCostSaverImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
 const file = e.target.files?.[0];
 e.target.value = '';
 if (!file || rxUploadBusy) return;
 setRxUploadBusy(true);
 setRxUploadMsg(isAr ? 'جاري قراءة صورة الدواء/الروشتة بالذكاء الاصطناعي وحساب البدائل الأرخص...': 'Analyzing image with AI...');
 try {
 const res = await extractTextFromBlisterOrBoxImage(file, lang);
 const rawCandidates = [res.detectedBarcode, res.aiMatchedId, res.aiDetectedDrugName, res.extractedText]
 .filter(Boolean)
 .join('\n');
 const parts = (res.aiDetectedDrugName || rawCandidates)
 .split(/\s*\+\s*|\r?\n/)
 .map((s) => s.trim())
 .filter((s) => s.length >= 3);
 const matchedProds: EgyptianCommercialProduct[] = [];
 for (const pStr of parts) {
 const hit = findDawayaIndexItemSync(pStr);
 if (hit) {
 const prod = dawayaIndexItemToCommercialProduct(hit);
 if (!matchedProds.some((x) => x.productId === prod.productId)) {
 matchedProds.push(prod);
 }
 }
 }
 if (matchedProds.length === 0) {
 const fallbackHit = findDawayaIndexItemSync(rawCandidates);
 if (fallbackHit) matchedProds.push(dawayaIndexItemToCommercialProduct(fallbackHit));
 }
 if (matchedProds.length > 0) {
 if (viewMode === 'single'&& matchedProds.length === 1) {
 setSelectedProduct(matchedProds[0]);
 } else {
 setViewMode('basket');
 setBasket((prev) => {
 const next = [...prev];
 for (const mp of matchedProds) {
 if (!next.some((b) => b.productId === mp.productId)) next.unshift(mp);
 }
 return next;
 });
 }
 setRxUploadMsg(
 isAr
 ? `تم التعرف على (${matchedProds.map((m) => m.tradeNameAr).join('+ ')}) وحساب البدائل المصرية الأرخص!`
 : `Identified (${matchedProds.map((m) => m.tradeNameEn).join('+ ')}) and calculated cheaper equivalents!`
 );
 } else {
 setRxUploadMsg(isAr ? 'لم نتمكن من قراءة اسم دواء واضح من الصورة — جرب صورة أوضح أو ابحث بالاسم.': 'Could not identify a clear medicine name from image.');
 }
 } catch {
 setRxUploadMsg(isAr ? 'تعذر تحليل الصورة، يرجى المحاولة مرة أخرى.': 'Image analysis failed.');
 } finally {
 setRxUploadBusy(false);
 }
 };

 const handleRemoveFromBasket = (productId: string) => {
 setBasket((prev) => prev.filter((b) => b.productId !== productId));
 };

 const basketSearchResults = useMemo(() => {
 const clean = norm(basketSearchQ);
 if (!clean || clean.length < 2) return [];
 const abxMatches = liveCatalogProducts.filter((p) => {
 const hay = norm(`${p.tradeNameAr} ${p.tradeNameEn} ${p.scientificComposition}`);
 return hay.includes(clean);
 }).slice(0, 4);
 const dawayaMatches = searchDawayaIndex(indexItems, { query: basketSearchQ.trim() }, isAr)
 .slice(0, 8 - abxMatches.length)
 .map((item) => dawayaIndexItemToCommercialProduct(item));
 return [...abxMatches, ...dawayaMatches].filter(
 (cand, idx, arr) => arr.findIndex((x) => x.productId === cand.productId) === idx
 );
 }, [basketSearchQ, liveCatalogProducts, indexItems, isAr]);

 const initialProduct = useMemo(() => {
 if (prodParam) {
 const found = liveCatalogProducts.find((p) => p.productId === prodParam);
 if (found) return found;
 }
 if (ingParam) {
 const byIng = liveCatalogProducts.filter(
 (p) => p.activeIngredientId === ingParam && p.priceEgp !== null
 ).sort((a, b) => (b.priceEgp || 0) - (a.priceEgp || 0));
 if (byIng.length > 0) return byIng[0];
 }
 return liveCatalogProducts[0] || EGYPTIAN_COMMERCIAL_PRODUCTS[0];
 }, [ingParam, prodParam, liveCatalogProducts]);

 const [selectedProduct, setSelectedProduct] = useState<EgyptianCommercialProduct>(initialProduct);

 useEffect(() => {
 setSelectedProduct(initialProduct);
 }, [initialProduct]);

 const searchResults = useMemo(() => {
 const clean = norm(searchQuery);
 if (!clean) return [];
 const abxMatches = liveCatalogProducts.filter((p) => {
 const ing = ACTIVE_INGREDIENTS.find((a) => a.id === p.activeIngredientId);
 const hay = norm(
 `${p.tradeNameAr} ${p.tradeNameEn} ${p.scientificComposition} ${p.strength} ${p.manufacturer} ${p.barcode || ''} ${ing?.nameAr || ''} ${ing?.nameEn || ''}`
 );
 return hay.includes(clean);
 }).slice(0, 6);
 const dawayaMatches = searchDawayaIndex(indexItems, { query: searchQuery.trim() }, isAr)
 .slice(0, 12 - abxMatches.length)
 .map((item) => dawayaIndexItemToCommercialProduct(item));
 return [...abxMatches, ...dawayaMatches];
 }, [searchQuery, liveCatalogProducts, indexItems, isAr]);

 const popularShortcuts = useMemo(() => {
 return POPULAR_BRAND_IDS.map((id) => liveCatalogProducts.find((p) => p.productId === id)).filter(
 (p): p is EgyptianCommercialProduct => Boolean(p)
 );
 }, [liveCatalogProducts]);

 const alternatives = useMemo(() => {
 const dawayaItem = findDawayaIndexItemSync(selectedProduct.productId.toLowerCase());
 if (dawayaItem) {
 const classified = getDawayaClassifiedAlternatives(dawayaItem, 18);
 return {
 exactEquivalents: classified.exactEquivalents.map((x) =>
 dawayaIndexItemToCommercialProduct(x)
 ),
 sameIngredientDifferentFormOrStrength:
 classified.sameIngredientDifferentFormOrStrength.map((x) =>
 dawayaIndexItemToCommercialProduct(x)
 ),
 therapeuticClassAlternatives: [],
 };
 }
 return getClassifiedAlternatives(selectedProduct, liveCatalogProducts);
 }, [selectedProduct, liveCatalogProducts, indexItems]);

 const currentIng = useMemo(
 () => ACTIVE_INGREDIENTS.find((a) => a.id === selectedProduct.activeIngredientId),
 [selectedProduct]
 );

 const equivalenceGroupAll = useMemo(() => {
 const list = [selectedProduct, ...alternatives.exactEquivalents].filter((p) => p.priceEgp !== null);
 // Ranked by unit price: pack sizes differ, so sticker price misleads.
 return list.sort(byUnitPrice(pricedPackOf));
 }, [selectedProduct, alternatives.exactEquivalents]);

 const cheapestPerUnitResult = useMemo(
 () => cheapestPerUnit(selectedProduct, alternatives.exactEquivalents),
 [selectedProduct, alternatives.exactEquivalents]
 );
 const cheapestIdentical = cheapestPerUnitResult?.product ?? null;
 const cheapestComparison = cheapestPerUnitResult?.comparison ?? null;

 const selectedPrice = selectedProduct.priceEgp || 0;
 const cheapestPrice = cheapestIdentical?.priceEgp || selectedPrice;
 // Saving for one selected-sized pack's worth of units, and per unit %.
 const savingPerPack = cheapestComparison ? Math.max(0, cheapestComparison.savedForTargetPack) : 0;
 const totalSavings = savingPerPack * packCount;
 const savingPercent = cheapestComparison ? Math.max(0, cheapestComparison.savedPct) : 0;

 return (
 <main className="wrap stack cost-saver-main">
 <SmartPharmacyBillOptimizerCard isAr={isAr} />
 {/* Hero Banner with Mode Switcher */}
 <section className="card cost-saver-hero"style={{ borderTop: '4px solid #0a6b4e'}}>
 <div className="row wrapRow"style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: '14px'}}>
 <div>
 <span className="badge"style={{ background: '#dcfce7', color: '#166534', fontWeight: 700, marginBottom: '8px'}}>
 {tr(lang, 'مقارنة أسعار ومثائل من بيانات كتالوج دوايا — دوايا مش جهة مرخصة من هيئة الدواء ولا بديل عن الصيدلي', 'Price and generic comparison from DAWAYA catalogue data — DAWAYA is not licensed by the Egyptian Drug Authority and is not a substitute for a pharmacist')}
 </span>
 <h1 style={{ margin: '4px 0 8px'}}>
 {tr(
 lang,
 'حاسبة «المثيل الأرخص بنفس المادة والتركيز» ووفر الروشتة',
 'Generic Cost Saver & Rx Savings Calculator'
 )}
 </h1>
 <p className="muted"style={{ maxWidth: '72ch', margin: 0 }}>
 {tr(
 lang,
 'ابحث عن الدواء الموصوف لك لعرض المثائل اللي بيانات الكتالوج بتقول إنها بنفس المادة الفعالة والتركيز والشكل الصيدلاني، واحسب فرق السعر بالجنيه. التبديل الفعلي يقرره الصيدلي بعد التأكد من تسجيل المستحضر وملاءمته لحالتك.',
 'Find generics that catalogue data lists with the same active ingredient, strength and dosage form, and compare prices in EGP. Actual substitution is decided by the pharmacist after verifying the product registration and suitability for you.'
 )}
 </p>
 </div>

 <div className="row wrapRow"style={{ gap: '8px'}}>
 <button
 type="button"
 className={`btn small ${viewMode === 'single'? '': 'ghost'}`}
 onClick={() => setViewMode('single')}
 >
 {tr(lang, 'مقارنة بديل دواء واحد', 'Single Drug Finder')}
 </button>
 <button
 type="button"
 className={`btn small ${viewMode === 'basket'? '': 'ghost'}`}
 onClick={() => setViewMode('basket')}
 style={viewMode === 'basket'? { background: '#0a6b4e', color: '#fff'} : { borderColor: '#0a6b4e', color: '#0a6b4e'}}
 >
 {tr(lang, `حاسبة وفر روشتة كاملة (${basket.length})`, `Rx Basket Optimizer (${basket.length})`)}
 </button>
 <label
 className="btn small"
 style={{
 background: 'linear-gradient(135deg, #0D1F38 0%, #0a6b4e 100%)',
 color: '#fff',
 fontWeight: 800,
 cursor: rxUploadBusy ? 'wait': 'pointer',
 }}
 >
 {rxUploadBusy ? tr(lang, 'جاري القراءة...', 'Scanning...') : tr(lang, 'ارفع صورة علبة / روشتة بالـ AI', 'Upload Box / Rx Photo (AI)')}
 <input
 type="file"
 accept="image/*"
 style={{ display: 'none'}}
 disabled={rxUploadBusy}
 onChange={handleAiCostSaverImageUpload}
 />
 </label>
 <Link to="/medicines"className="btn ghost small">
 {tr(lang, 'السجل الدوائي الكامل', 'Full Drug Registry')}
 </Link>
 </div>
 </div>
 {rxUploadMsg && (
 <div
 style={{
 marginTop: '10px',
 padding: '8px 12px',
 borderRadius: '10px',
 background: (rxUploadMsg.startsWith('تم التعرف') || rxUploadMsg.startsWith('Identified')) ? '#ecfdf5': '#eff6ff',
 border: '1px solid #0a6b4e',
 color: '#0D1F38',
 fontSize: '0.84rem',
 fontWeight: 800,
 }}
 >
 {rxUploadMsg}
 </div>
 )}

 {/* View Mode 2: Prescription Basket Optimizer Controls */}
 {viewMode === 'basket'&& (
 <div style={{ marginTop: '16px'}}>
 <div style={{ position: 'relative'}}>
 <label htmlFor="basket-add-input"className="small"style={{ fontWeight: 800, display: 'block', marginBottom: '6px'}}>
 {tr(lang, 'أضف دواء آخر إلى روشتتك لحساب توفيره (ابحث في 26,572 دواء):', 'Add another medicine to prescription basket:')}
 </label>
 <input
 id="basket-add-input"
 type="search"
 className="input"
 value={basketSearchQ}
 onChange={(e) => setBasketSearchQ(e.target.value)}
 placeholder={tr(lang, 'اكتب اسم أي دواء في روشتتك لإضافته وسحب بديله تلقائياً...', 'Type any prescribed drug to add to basket...')}
 />
 {basketSearchResults.length > 0 && (
 <div className="cost-search-dropdown"style={{ zIndex: 1100 }}>
 {basketSearchResults.map((cand) => (
 <button
 key={cand.productId}
 type="button"
 className="cost-search-option"
 onClick={() => handleAddToBasket(cand)}
 >
 <div>
 <b>{isAr ? cand.tradeNameAr : cand.tradeNameEn}</b>
 <span className="small muted"style={{ marginInlineStart: '8px'}}>
 ({cand.scientificComposition} — {cand.strength})
 </span>
 </div>
 <span className="cost-search-price">
 {cand.priceEgp ? `+ أضف (${cand.priceEgp.toFixed(2)} ج.م)`: '+ أضف'}
 </span>
 </button>
 ))}
 </div>
 )}
 </div>
 </div>
 )}

 {/* View Mode 1: Single Drug Search Input & Pack Count Selector */}
 {viewMode === 'single'&& (
 <>
 <div className="cost-saver-controls"style={{ marginTop: '14px'}}>
 <div className="cost-search-col"style={{ position: 'relative'}}>
 <label htmlFor="cost-saver-search-input"className="small"style={{ fontWeight: 700, display: 'block', marginBottom: '6px'}}>
 {tr(lang, 'ابحث بالاسم التجاري أو المادة الفعالة أو الباركود:', 'Search by trade name, active ingredient, or barcode:')}
 </label>
 <input
 id="cost-saver-search-input"
 type="search"
 className="input"
 value={searchQuery}
 onChange={(e) => setSearchQuery(e.target.value)}
 placeholder={tr(
 lang,
 'مثال: أوجمنتين، زيثروماكس، روسيفين، تافانيك، كلاسيد، زينات...',
 'e.g., Augmentin, Zithromax, Rocephin, Tavanic, Klacid, Zinnat...'
 )}
 />

 {searchResults.length > 0 && (
 <div className="cost-search-dropdown">
 {searchResults.map((item) => (
 <button
 key={item.productId}
 type="button"
 className="cost-search-option"
 onClick={() => {
 setSelectedProduct(item);
 setSearchQuery('');
 }}
 >
 <div>
 <b>{isAr ? item.tradeNameAr : item.tradeNameEn}</b>
 <span className="small muted"style={{ marginInlineStart: '8px'}}>
 ({item.scientificComposition})
 </span>
 </div>
 <span className="cost-search-price">
 {item.priceEgp ? `${item.priceEgp.toFixed(2)} ${isAr ? 'ج.م': 'EGP'}`: '—'}
 </span>
 </button>
 ))}
 </div>
 )}
 </div>

 <div className="cost-pack-col">
 <label htmlFor="cost-pack-select"className="small"style={{ fontWeight: 700, display: 'block', marginBottom: '6px'}}>
 {tr(lang, 'عدد العبوات المطلوبة للكورس:', 'Number of packs needed:')}
 </label>
 <SmartNativeSelect
 id="cost-pack-select"
 className="input"
 value={packCount}
 onChange={(e) => setPackCount(Number(e.target.value) || 1)}
 >
 <option value={1}>{tr(lang, 'عبوة واحدة (1 Pack)', '1 Pack')}</option>
 <option value={2}>{tr(lang, 'عبوتان (2 Packs)', '2 Packs')}</option>
 <option value={3}>{tr(lang, '3 عبوات (3 Packs)', '3 Packs')}</option>
 <option value={4}>{tr(lang, '4 عبوات (4 Packs)', '4 Packs')}</option>
 </SmartNativeSelect>
 </div>
 </div>

 {/* Quick Picks Bar */}
 <div style={{ marginTop: '12px'}}>
 <span className="small muted"style={{ fontWeight: 700, display: 'block', marginBottom: '6px'}}>
 {tr(lang, 'اختر سريعاً من أشهر الأدوية المرتفعة السعر لمقارنة بدائلها:', 'Quick-pick popular high-cost brand medications:')}
 </span>
 <div className="row wrapRow"style={{ gap: '6px'}}>
 {popularShortcuts.map((item) => {
 const active = item.productId === selectedProduct.productId;
 return (
 <button
 key={item.productId}
 type="button"
 onClick={() => setSelectedProduct(item)}
 className={`chip cost-quick-chip${active ? 'active': ''}`}
 >
 <span> {isAr ? item.tradeNameAr : item.tradeNameEn}</span>
 {item.priceEgp && (
 <small style={{ opacity: 0.85 }}>({item.priceEgp} {isAr ? 'ج.م': 'EGP'})</small>
 )}
 </button>
 );
 })}
 </div>
 </div>
 </>
 )}
 </section>

 {/* VIEW MODE 2: PRESCRIPTION BASKET OPTIMIZER BODY */}
 {viewMode === 'basket'&& (
 <div className="stack">
 {/* Grand Total Savings Banner */}
 <section
 className="card"
 style={{
 background: 'linear-gradient(135deg, rgba(13, 31, 56, 0.96) 0%, rgba(19, 136, 102, 0.88) 100%)',
 color: '#fff',
 borderRadius: '20px',
 padding: '24px 20px',
 border: '1.5px solid #CFD29D',
 boxShadow: '0 12px 32px rgba(13, 31, 56, 0.35)',
 }}
 >
 <div className="head"style={{ marginBottom: '14px', flexWrap: 'wrap', gap: '10px'}}>
 <div>
 <span
 className="badge"
 style={{ background: '#CFD29D', color: '#0D1F38', fontWeight: 800, marginBottom: '6px'}}
 >
 {tr(lang, 'حاسبة وفر الروشتة الذكية من دوايا (DAWAYA)', 'DAWAYA Smart Prescription Basket Optimizer')}
 </span>
 <h2 style={{ color: '#fff', margin: 0, fontSize: '1.35rem'}}>
 {tr(lang, 'إجمالي فرق سعر روشتتك بالمثائل بنفس المادة والتركيز', 'Total Prescription Price Difference with Same-Ingredient Generics')}
 </h2>
 </div>
 {basketResults.length > 0 && (
 <a
 href={`https://wa.me/?text=${encodeURIComponent(
 isAr
 ? `روشتة التوفير الذكية من منصة دوايا (DAWAYA):\n`+
 basketResults
 .map(
 (r, i) =>
 `${i + 1}. ${r.item.tradeNameAr} (${r.itemPrice.toFixed(2)} ج.م) ← البديل: ${
 r.cheapest ? `${r.cheapest.tradeNameAr} (${r.genericPrice.toFixed(2)} ج.م — وفر: ${r.saved.toFixed(2)} ج.م)`: 'نفس الصنف متوفر'
 }`
 )
 .join('\n') +
 `\n--------------------------\n`+
 `سعر الروشتة الأصلي: ${basketTotalOriginal.toFixed(2)} ج.م\n`+
 `سعر المثائل بنفس المادة والتركيز حسب الكتالوج: ${basketTotalGeneric.toFixed(2)} ج.م\n`+
 `إجمالي التوفير: ${basketTotalSaved.toFixed(2)} ج.م (${basketSavedPercent}%)\n`+
 `فحص بدائل الأدوية: https://dawaya.online/#/cost-saver`
 : `Smart Prescription Savings via DAWAYA:\n`+
 basketResults
 .map(
 (r, i) =>
 `${i + 1}. ${r.item.tradeNameEn} (${r.itemPrice.toFixed(2)} EGP) -> Generic: ${
 r.cheapest ? `${r.cheapest.tradeNameEn} (${r.genericPrice.toFixed(2)} EGP — Save: ${r.saved.toFixed(2)} EGP)`: 'Standard'
 }`
 )
 .join('\n') +
 `\n--------------------------\n`+
 `Original Rx Total: ${basketTotalOriginal.toFixed(2)} EGP\n`+
 `Same-ingredient generics total (per catalogue): ${basketTotalGeneric.toFixed(2)} EGP\n`+
 `Total Savings: ${basketTotalSaved.toFixed(2)} EGP (${basketSavedPercent}%)\n`+
 `Compare drugs on DAWAYA: https://dawaya.online/#/cost-saver`
 )}`}
 target="_blank"
 rel="noopener noreferrer"
 className="btn"
 style={{ background: '#CFD29D', color: '#0D1F38', fontWeight: 800, whiteSpace: 'nowrap'}}
 >
 {tr(lang, 'إرسال روشتة التوفير للصيدلي على واتساب', 'Send Savings Rx to WhatsApp')}
 </a>
 )}
 </div>

 <div
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
 gap: '12px',
 paddingTop: '12px',
 borderTop: '1px solid rgba(255, 255, 255, 0.16)',
 }}
 >
 <div style={{ padding: '12px', borderRadius: '14px', background: 'rgba(255, 255, 255, 0.08)'}}>
 <div className="small"style={{ opacity: 0.85 }}>{tr(lang, 'سعر الروشتة بالأدوية الموصوفة:', 'Original Prescribed Total:')}</div>
 <b style={{ fontSize: '1.4rem'}}>{basketTotalOriginal.toFixed(2)} {isAr ? 'ج.م': 'EGP'}</b>
 </div>
 <div style={{ padding: '12px', borderRadius: '14px', background: 'rgba(255, 255, 255, 0.08)'}}>
 <div className="small"style={{ opacity: 0.85 }}>{tr(lang, 'سعر الروشتة بالمثائل بنفس المادة والتركيز:', 'With same-ingredient generics:')}</div>
 <b style={{ fontSize: '1.4rem', color: '#CFD29D'}}>{basketTotalGeneric.toFixed(2)} {isAr ? 'ج.م': 'EGP'}</b>
 </div>
 <div style={{ padding: '12px', borderRadius: '14px', background: 'rgba(19, 136, 102, 0.55)', border: '1px solid #CFD29D'}}>
 <div className="small"style={{ color: '#CFD29D'}}>{tr(lang, 'صافي التوفير في الروشتة:', 'Net Prescription Savings:')}</div>
 <b style={{ fontSize: '1.5rem', color: '#fff'}}>
 وفّر {basketTotalSaved.toFixed(2)} {isAr ? 'ج.م': 'EGP'} ({basketSavedPercent}%)
 </b>
 </div>
 </div>
 </section>

 {/* Basket Items Table */}
 <section className="card">
 <div className="tablewrap">
 <table className="tbl">
 <thead>
 <tr>
 <th>#</th>
 <th>{tr(lang, 'الدواء الموصوف', 'Prescribed Drug')}</th>
 <th>{tr(lang, 'السعر الأصلي', 'Original Price')}</th>
 <th>{tr(lang, 'أرخص مثيل بنفس المادة والتركيز حسب الكتالوج', 'Cheapest Same-Ingredient Generic in Catalogue')}</th>
 <th>{tr(lang, 'تكلفة البديل لعدد الوحدات نفسه', 'Generic Cost for the Same Units')}</th>
 <th>{tr(lang, 'قيمة التوفير', 'Savings')}</th>
 <th>{tr(lang, 'حذف', 'Remove')}</th>
 </tr>
 </thead>
 <tbody>
 {basketResults.map((r, idx) => (
 <tr key={r.item.productId}>
 <td>{idx + 1}</td>
 <td>
 <div style={{ display: 'flex', alignItems: 'center', gap: '6px'}}>
 <DosageFormVectorBadge form={r.item.dosageForm} size={18} />
 <b>{isAr ? r.item.tradeNameAr : r.item.tradeNameEn}</b>
 </div>
 <div className="small muted"dir="ltr">{r.item.scientificComposition} — {r.item.strength}</div>
 </td>
 <td>
 <b>{r.itemPrice > 0 ? `${r.itemPrice.toFixed(2)} ج.م`: '—'}</b>
 </td>
 <td>
 {r.cheapest ? (
 <div>
 <b style={{ color: '#0a6b4e'}}>{isAr ? r.cheapest.tradeNameAr : r.cheapest.tradeNameEn}</b>
 <div className="small muted">{r.cheapest.manufacturer}</div>
 {r.comparison && (
 <div className="small muted">
 {isAr
 ? `عبوة ${r.comparison.alternativeCount}${r.comparison.kind === 'ml' ? ' مل' : ' وحدة'} بـ ${r.cheapest.priceEgp?.toFixed(2)} ج.م — ${formatUnitPrice(r.comparison.alternativeUnitPrice, r.comparison.kind, true)} بدلاً من ${formatUnitPrice(r.comparison.targetUnitPrice, r.comparison.kind, true)}`
 : `Pack of ${r.comparison.alternativeCount}${r.comparison.kind === 'ml' ? ' ml' : ''} at ${r.cheapest.priceEgp?.toFixed(2)} EGP — ${formatUnitPrice(r.comparison.alternativeUnitPrice, r.comparison.kind, false)} vs ${formatUnitPrice(r.comparison.targetUnitPrice, r.comparison.kind, false)}`}
 </div>
 )}
 </div>
 ) : (
 <span className="small muted">{tr(lang, 'لا بديل أوفر بسعر الوحدة، أو حجم عبوة البديل غير مذكور فلا يمكن المقارنة', 'No cheaper-per-unit generic, or pack size not stated so no comparison is possible')}</span>
 )}
 </td>
 <td>
 <b style={{ color: '#0a6b4e'}}>{r.genericPrice > 0 ? `${r.genericPrice.toFixed(2)} ج.م`: '—'}</b>
 </td>
 <td>
 {r.saved > 0 ? (
 <span className="badge"style={{ background: '#dcfce7', color: '#15803d', fontWeight: 800 }}>
 ↓ وفّر {r.saved.toFixed(2)} ج.م
 </span>
 ) : (
 <span className="small muted">—</span>
 )}
 </td>
 <td>
 <button
 type="button"
 className="btn small ghost"
 onClick={() => handleRemoveFromBasket(r.item.productId)}
 title={tr(lang, 'حذف من الروشتة', 'Remove')}
 >{isAr ? 'حذف' : 'Delete'}</button>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 </section>
 </div>
 )}

 {/* VIEW MODE 1: SINGLE DRUG COMPARISON BODY */}
 {viewMode === 'single'&& (
 <>
 {/* Side-by-Side Comparison: Selected Brand vs Cheapest Exact Generic */}
 <div className="cost-comparison-grid">
 {/* Card A: Selected Prescribed Product */}
 <section className="card cost-card-prescribed">
 <div className="row"style={{ justifyContent: 'space-between', alignItems: 'center'}}>
 <span className="badge"style={{ background: '#e0f2fe', color: '#0369a1', fontWeight: 700 }}>
 {tr(lang, 'الدواء المختار / الموصوف', 'Selected / Prescribed Brand')}
 </span>
 <span className="small muted">{selectedProduct.manufacturer} ({selectedProduct.countryOfOrigin})</span>
 </div>
 <h2 style={{ margin: '8px 0 4px', display: 'flex', alignItems: 'center', gap: '8px'}}>
 <DosageFormVectorBadge form={selectedProduct.dosageForm} size={22} />
 <span>{isAr ? selectedProduct.tradeNameAr : selectedProduct.tradeNameEn}</span>
 </h2>
 <p className="small muted"style={{ margin: '0 0 10px'}}>
 {selectedProduct.scientificComposition} · {pick(selectedProduct.dosageFormLabel, lang)}
 </p>

 <div className="cost-price-display">
 <div>
 <span className="small muted">{tr(lang, 'سعر العبوة الواحدة:', 'Single Pack Price:')}</span>
 <strong className="cost-big-num">
 {selectedPrice > 0 ? `${selectedPrice.toFixed(2)} ${isAr ? 'ج.م': 'EGP'}`: '—'}
 </strong>
 </div>
 {packCount > 1 && (
 <div>
 <span className="small muted">{tr(lang, `إجمالي ${packCount} عبوات:`, `Total (${packCount} packs):`)}</span>
 <strong className="cost-sub-num">
 {(selectedPrice * packCount).toFixed(2)} {isAr ? 'ج.م': 'EGP'}
 </strong>
 </div>
 )}
 </div>
 <div className="small muted"style={{ marginTop: '8px'}}>
 {pick(selectedProduct.packDetails, lang)} · {pick(selectedProduct.unitPriceNote, lang)}
 </div>
 </section>

 {/* Card B: Best Value / Cheapest Identical Equivalent */}
 <section className="card cost-card-cheapest">
 {cheapestIdentical && cheapestIdentical.productId !== selectedProduct.productId && savingPerPack > 0 ? (
 <>
 <div className="row"style={{ justifyContent: 'space-between', alignItems: 'center'}}>
 <span className="badge"style={{ background: '#dcfce7', color: '#15803d', fontWeight: 800 }}>
 {tr(lang, `أرخص مثيل بنفس المادة والتركيز حسب الكتالوج (فرق سعر ${savingPercent}%)`, `Cheapest same-ingredient generic per catalogue (${savingPercent}% price difference)`)}
 </span>
 <span className="small muted">{cheapestIdentical.manufacturer} ({cheapestIdentical.countryOfOrigin})</span>
 </div>
 <h2 style={{ margin: '8px 0 4px', color: '#15803d', display: 'flex', alignItems: 'center', gap: '8px'}}>
 <DosageFormVectorBadge form={cheapestIdentical.dosageForm} size={22} />
 <span>{isAr ? cheapestIdentical.tradeNameAr : cheapestIdentical.tradeNameEn}</span>
 </h2>
 <p className="small muted"style={{ margin: '0 0 10px'}}>
 {cheapestIdentical.scientificComposition} · {pick(cheapestIdentical.dosageFormLabel, lang)}
 </p>

 <div className="cost-price-display savings">
 <div>
 <span className="small muted">{tr(lang, 'سعر عبوة البديل:', 'Generic Pack Price:')}</span>
 <strong className="cost-big-num green">
 {cheapestPrice.toFixed(2)} {isAr ? 'ج.م': 'EGP'}
 </strong>
 </div>
 <div className="cost-saving-pill">
 <span> {tr(lang, 'التوفير لعدد وحدات عبوتك نفسه:', 'Saving for the Same Number of Units:')}</span>
 <strong>
 {totalSavings.toFixed(2)} {isAr ? 'ج.م': 'EGP'} ({savingPercent}%)
 </strong>
 </div>
 </div>
 <div className="small muted"style={{ marginTop: '8px'}}>
 {pick(cheapestIdentical.packDetails, lang)} · {pick(cheapestIdentical.unitPriceNote, lang)}
 </div>
 </>
 ) : (
 <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', height: '100%', gap: '8px'}}>
 <span className="badge"style={{ background: '#dcfce7', color: '#15803d', fontWeight: 800, alignSelf: 'flex-start'}}>
 {tr(lang, 'لا بديل أوفر بسعر الوحدة في السجل', 'No Cheaper-per-Unit Alternative in the Record')}
 </span>
 <h3 style={{ margin: '4px 0', color: '#15803d'}}>
 {tr(
 lang,
 'هذا المستحضر هو بالفعل الأقل سعراً ضمن مجموعته بنفس التركيز والشكل الدوائي حسب بيانات الكتالوج.',
 'This package is already the lowest-priced option within its exact strength and dosage form group.'
 )}
 </h3>
 <p className="small muted"style={{ margin: 0 }}>
 {tr(
 lang,
 'يمكنك استعراض باقي المثائل بنفس المادة والتركيز بالأسفل لمعرفة البدائل المحتملة في حال نقص هذا الصنف — والصيدلي يؤكد الملاءمة قبل الصرف.',
 'Browse the table below to view all other exact generic equivalents in case this brand is out of stock.'
 )}
 </p>
 </div>
 )}
 </section>
 </div>

 {/* Table 1: same ingredient/strength/form equivalents, ranked per unit */}
 <section className="card highlight-card">
 <div className="row wrapRow"style={{ justifyContent: 'space-between', alignItems: 'center', gap: '10px'}}>
 <div>
 <h2 style={{ margin: 0 }}>
 {''}
 {tr(
 lang,
 `المثائل بنفس المادة الفعالة والتركيز والشكل حسب بيانات الكتالوج (${equivalenceGroupAll.length} مستحضرات)`,
 `Same-Ingredient, Same-Strength Generics per Catalogue Data (${equivalenceGroupAll.length} Packages)`
 )}
 </h2>
 <p className="small muted"style={{ margin: '4px 0 0'}}>
 {tr(
 lang,
 'مستحضرات بيانات الكتالوج بتطابقها في المادة الفعالة والتركيز والشكل الصيدلاني وطريق الإعطاء — ده مش إثبات تكافؤ حيوي أو تسجيل؛ تأكد من الصيدلي قبل التبديل:',
 'Products catalogue data matches on active ingredient, strength, dosage form & route — this is not proof of bioequivalence or registration; verify with the pharmacist before substituting:'
 )}
 </p>
 </div>
 </div>

 <div className="tablewrap"style={{ marginTop: '12px'}}>
 <table className="tbl">
 <thead>
 <tr>
 <th>{tr(lang, 'المستحضر التجاري', 'Brand Name')}</th>
 <th>{tr(lang, 'التركيز والعبوة', 'Strength & Pack')}</th>
 <th>{tr(lang, 'الشركة المنتجة', 'Manufacturer')}</th>
 <th>{tr(lang, 'السعر الاسترشادي المسجل', 'Price')}</th>
 <th>{tr(lang, 'الوفر بسعر الوحدة', 'Per-Unit Saving')}</th>
 </tr>
 </thead>
 <tbody>
 {equivalenceGroupAll.map((pkg) => {
 const price = pkg.priceEgp || 0;
 const rowComparison = compareUnitPrices(pricedPackOf(selectedProduct), pricedPackOf(pkg));
 const pkgUnit = unitPriceOf(pricedPackOf(pkg));
 const diffTotal = rowComparison ? rowComparison.savedForTargetPack * packCount : 0;
 const isSelected = pkg.productId === selectedProduct.productId;
 return (
 <tr key={pkg.productId} style={isSelected ? { background: 'rgba(19, 136, 102, 0.08)'} : undefined}>
 <td>
 <div style={{ display: 'flex', alignItems: 'center', gap: '6px'}}>
 <DosageFormVectorBadge form={pkg.dosageForm} size={18} />
 <b>{isAr ? pkg.tradeNameAr : pkg.tradeNameEn}</b>
 </div>
 <div className="small muted">{isAr ? pkg.tradeNameEn : pkg.tradeNameAr}</div>
 </td>
 <td>
 <b dir="ltr">{pkg.strength}</b>
 <div className="small muted">{pick(pkg.packDetails, lang)}</div>
 </td>
 <td>
 <div>{pkg.manufacturer}</div>
 <div className="small muted">{pkg.countryOfOrigin}</div>
 </td>
 <td>
 <b style={{ color: '#15803d', fontSize: '1rem'}}>
 {price > 0 ? `${price.toFixed(2)} ${isAr ? 'ج.م': 'EGP'}`: '—'}
 </b>
 <div className="small muted">
 {pkgUnit
 ? isAr
 ? `عبوة ${pkgUnit.size.count}${pkgUnit.size.kind === 'ml' ? ' مل' : ' وحدة'} — ${formatUnitPrice(pkgUnit.unitPrice, pkgUnit.size.kind, true)}`
 : `Pack of ${pkgUnit.size.count}${pkgUnit.size.kind === 'ml' ? ' ml' : ''} — ${formatUnitPrice(pkgUnit.unitPrice, pkgUnit.size.kind, false)}`
 : isAr
 ? 'حجم العبوة غير مذكور — لا سعر وحدة'
 : 'Pack size not stated — no unit price'}
 </div>
 </td>
 <td>
 {isSelected ? (
 <span className="small muted">{tr(lang, 'الدواء الأساسي للمقارنة', 'Baseline selected drug')}</span>
 ) : diffTotal > 0 ? (
 <div className="row wrapRow"style={{ gap: '6px'}}>
 <span className="badge"style={{ background: '#dcfce7', color: '#15803d', fontWeight: 700 }}>
 ↓ {tr(lang, `وفّر ${diffTotal.toFixed(2)} ج.م لعدد الوحدات نفسه (${rowComparison?.savedPct}%)`, `Save ${diffTotal.toFixed(2)} EGP for the same units (${rowComparison?.savedPct}%)`)}
 </span>
 <a
 href={`https://wa.me/?text=${encodeURIComponent(
 isAr
 ? `مثيل بنفس المادة الفعالة والتركيز حسب كتالوج دوايا (تأكد من التسجيل والملاءمة مع الصيدلي قبل التبديل):\n• الدواء البديل: ${pkg.tradeNameAr} (${pkg.tradeNameEn}) — السعر: ${price.toFixed(2)} ج.م (توفير ${diffTotal.toFixed(2)} ج.م)\n• المادة الفعالة: ${pkg.scientificComposition}`
 : `Same-ingredient generic listed on DAWAYA (verify registration/suitability with a pharmacist before substituting):\n• Generic: ${pkg.tradeNameEn} (${pkg.tradeNameAr}) — Price: ${price.toFixed(2)} EGP (Save ${diffTotal.toFixed(2)} EGP)\n• Active Ingredient: ${pkg.scientificComposition}`
 )}`}
 target="_blank"
 rel="noopener noreferrer"
 className="badge"
 style={{ background: 'rgba(19, 136, 102, 0.14)', color: '#0a6b4e', textDecoration: 'none', fontWeight: 700 }}
 title={isAr ? 'إرسال هذا البديل عبر واتساب': 'Share this generic on WhatsApp'}
 >
 {isAr ? 'واتساب': 'Share'}
 </a>
 </div>
 ) : !rowComparison ? (
 <span className="small muted">
 {tr(lang, 'حجم عبوة غير مذكور — لا يمكن حساب الوفر', 'Pack size not stated — saving cannot be calculated')}
 </span>
 ) : diffTotal < 0 ? (
 <span className="small" style={{ color: '#b45309' }}>
 +{Math.abs(diffTotal).toFixed(2)} {isAr ? 'ج.م أعلى لعدد الوحدات نفسه' : 'EGP more for the same units'}
 </span>
 ) : (
 <span className="small muted">{tr(lang, 'نفس سعر الوحدة', 'Same unit price')}</span>
 )}
 </td>
 </tr>
 );
 })}
 </tbody>
 </table>
 </div>
 </section>

 {/* Table 2: Same Active Ingredient in Other Strengths / Dosage Forms (Shortage Solver) */}
 {alternatives.sameIngredientDifferentFormOrStrength.length > 0 && (
 <section className="card">
 <h2 style={{ margin: '0 0 6px'}}>
 {''}
 {tr(
 lang,
 `نفس المادة الفعالة بتركيزات أو أشكال صيدلانية أخرى (${alternatives.sameIngredientDifferentFormOrStrength.length} عبوة - لحل مشكلة النواقص)`,
 `Same Active Ingredient in Other Strengths or Forms (${alternatives.sameIngredientDifferentFormOrStrength.length} Packages)`
 )}
 </h2>
 <p className="small muted"style={{ margin: '0 0 10px'}}>
 {tr(
 lang,
 'تنبيه صيدلاني: هذه العبوات تحتوي على نفس المادة الفعالة ولكن بتركيز أو شكل دوائي مختلف؛ استشر الطبيب أو الصيدلي لضبط الجرعة قبل الاستبدال:',
 'Pharmacist Note: These packages contain the exact same active ingredient but differ in strength or dosage form; verify dose conversion with your pharmacist:'
 )}
 </p>
 <div className="tablewrap">
 <table className="tbl">
 <thead>
 <tr>
 <th>{tr(lang, 'الاسم التجاري', 'Trade Name')}</th>
 <th>{tr(lang, 'التركيز والشكل الصيدلاني', 'Strength & Form')}</th>
 <th>{tr(lang, 'الشركة المصنعة', 'Manufacturer')}</th>
 <th>{tr(lang, 'السعر الاسترشادي المسجل', 'Price (EGP)')}</th>
 <th>{tr(lang, 'مقارنة كبديل أساسي', 'Action')}</th>
 </tr>
 </thead>
 <tbody>
 {alternatives.sameIngredientDifferentFormOrStrength.map((pkg) => (
 <tr key={pkg.productId}>
 <td>
 <b>{isAr ? pkg.tradeNameAr : pkg.tradeNameEn}</b>
 <div className="small muted">{isAr ? pkg.tradeNameEn : pkg.tradeNameAr}</div>
 </td>
 <td>
 <b dir="ltr">{pkg.strength}</b>
 <div className="small muted">{pick(pkg.dosageFormLabel, lang)} · {pick(pkg.packDetails, lang)}</div>
 </td>
 <td>{pkg.manufacturer}</td>
 <td>
 <b style={{ color: '#15803d'}}>
 {pkg.priceEgp ? `${pkg.priceEgp.toFixed(2)} ${isAr ? 'ج.م': 'EGP'}`: '—'}
 </b>
 </td>
 <td>
 <button
 type="button"
 className="btn ghost small"
 onClick={() => {
 setSelectedProduct(pkg);
 window.scrollTo({ top: 0, behavior: 'smooth'});
 }}
 >
 {tr(lang, 'اختر للمقارنة ↑', 'Select & Compare ↑')}
 </button>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 </section>
 )}
 </>
 )}

 {/* Educational Card: Difference between Exact Generic vs Therapeutic Alternative */}
 <section className="card"style={{ borderInlineStart: '4px solid #0a6b4e'}}>
 <h3 style={{ margin: '0 0 8px'}}>
 {tr(lang, 'كيف تفرق بين «المثيل بنفس المادة» و«البديل العلاجي» في الصيدلية المصرية؟', 'Understanding Same-Ingredient Generics vs. Therapeutic Alternatives')}
 </h3>
 <div className="grid"style={{ gap: '12px'}}>
 <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--tint)'}}>
 <b> {tr(lang, '1. المثيل بنفس المادة الفعالة (Generic Equivalent):', '1. Same-Ingredient Generic:')}</b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {tr(
 lang,
 'يحتوي على نفس المادة الفعالة وبنفس التركيز ونفس الشكل الدوائي (مثل أوجمنتين 1 جم وهاي بيوتك 1 جم وكورام 1 جم وإيموكسكلاف 1 جم). المثائل المسجلة في مصر بتخضع عموماً لمتطلبات التسجيل والتكافؤ الحيوي عند هيئة الدواء، لكن دوايا مش بيتحقق من تسجيل كل مستحضر معروض هنا — الصيدلي هو اللي يؤكد التسجيل والملاءمة قبل الصرف.',
 'Contains the same active ingredient, strength, and dosage form (e.g., Augmentin 1g, Hibiotic 1g, Curam 1g). Generics registered in Egypt are generally subject to EDA registration and bioequivalence requirements, but DAWAYA does not verify each product shown here — the pharmacist confirms registration and suitability before dispensing.'
 )}
 </p>
 </div>
 <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--tint)'}}>
 <b> {tr(lang, '2. البديل العلاجي (Therapeutic Alternative):', '2. Therapeutic Alternative:')}</b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {tr(
 lang,
 'يحتوي على مادة فعالة مختلفة تنتمي لنفس العائلة أو تعالج نفس العدوى، ولا يجوز صرفه إلا بعد الرجوع للطبيب المعالج لاختلاف الجرعات والحساسية والتداخلات.',
 'Contains a different active ingredient from a related class and requires physician authorization before substitution.'
 )}
 </p>
 </div>
 </div>
 </section>

 {canEditLive && (
 <div className="card"style={{ border: '2px dashed #0284c7', background: 'var(--tint)'}}>
 <div className="head"style={{ flexWrap: 'wrap', gap: '8px'}}>
 <b> {tr(lang, 'وضع المحرر/الأدمن: تعديل بيانات وسعر الدواء المختار حالياً', 'Editor Mode: Edit Selected Commercial Product')}</b>
 <button type="button"className="btn small"onClick={() => setEditingProd(selectedProduct)}>
 {tr(lang, `تعديل ${selectedProduct.tradeNameAr}`, `Edit ${selectedProduct.tradeNameEn}`)}
 </button>
 </div>
 </div>
 )}
 {editingProd && (
 <QuickProductEditorModal
 product={editingProd}
 uid={user?.uid}
 onClose={() => setEditingProd(null)}
 />
 )}
 <Disclaimer />
 </main>
 );
}

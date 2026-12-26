import { glyphName } from './medicalGlyph';
import { coalesceGetJson } from './requestCoalescing';
import Icon from './Icon';
import { Realistic3DMedicineThumb } from './MedicineThumb';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
// Route-only panels: partner ordering (partnerService), 3D mechanism, brand
// family and the staff editor never belong in the medicine-page chunk.
const FindMedicationPanel = lazy(() => import('./FindMedicationPanel'));
const Mechanism3DViewer = lazy(() => import('./Mechanism3DViewer'));
const BrandFamilyPanel = lazy(() => import('./BrandFamilyPanel'));
const QuickProductEditorModal = lazy(() =>
 import('./CommercialCatalogEditor').then((m) => ({ default: m.QuickProductEditorModal }))
);
// Below-the-fold / tab-only panels: none of these belong in the medicine
// page's initial JS. They stream in after the name/price/alternatives.
const SmartDoseTimeCalibrator = lazy(() => import('./SmartDoseTimeCalibrator'));
const MedicineDriverAndInjectionBanner = lazy(() =>
 import('./egyptianClinicalInnovations').then((m) => ({ default: m.MedicineDriverAndInjectionBanner }))
);
const EdaCounterfeitRadarCard = lazy(() =>
 import('./edaCounterfeitRadar').then((m) => ({ default: m.EdaCounterfeitRadarCard }))
);
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BRAND_PAGES, BRAND_REDIRECTS } from './brandPages';
import { useLang } from './i18n';
import { FIELD_LABELS, Medicine, pick, TextField, tr } from './types';
import StatusBadge from './StatusBadge';
import QRBlock from './QRBlock';
import Disclaimer from './Disclaimer';
import { ACTIVE_INGREDIENTS, EgyptianCommercialProduct } from './egyptianDrugDatabase';
import { useAuth, isStaffOrAdminRole } from './authContext';
import { compareUnitPrices, formatUnitPrice, unitPriceOf } from './alternativePricing';
import { useDeferredLiveCatalogProducts } from './liveCatalogHook';
import { hasAssessableHealthProfile, useSyncedHealthProfile } from './allergyData';
import { useSyncedSchedules } from './trackerData';
import { useClinicalProMode } from './clinicalProMode';
import {
 DAWAYA_CATEGORY_LABELS,
 DawayaMedicineRecord,
 dawayaRecordToMedicineMonograph,
 fetchFullDawayaMedicineById,
 fetchFastDawayaMedicineById,
 getInlineDawayaMedicineById,
 prefetchFastDawayaMedicine,
 findDawayaIndexItemSync,
 getApproximateBatchPriceInfo,
 compressDrugPhotoToDataUrl,
 saveCustomDrugImage,
 getDawayaClassifiedAlternatives,
 getSmartClinicalRegimenForMedicine,
 recordRecentlyViewedMedicine,
 getDawayaLivePriceSyncStatus,
} from './dawayaDrugDatabaseService';

function PriceSourceNote({ isAr }: { isAr: boolean }) {
 const [syncedAt, setSyncedAt] = useState<string | null>(null);
 useEffect(() => {
 const read = () => {
 const status = getDawayaLivePriceSyncStatus();
 if (status.lastSyncedAt) setSyncedAt(status.lastSyncedAt);
 };
 read();
 const onSync = () => read();
 window.addEventListener('dawaya-live-price-synced', onSync);
 window.addEventListener('dawaya-full-db-updated', onSync);
 return () => {
 window.removeEventListener('dawaya-live-price-synced', onSync);
 window.removeEventListener('dawaya-full-db-updated', onSync);
 };
 }, []);
 const when = syncedAt ? new Date(syncedAt) : null;
 const known = Boolean(when && !Number.isNaN(when.getTime()));
 const dateText = known
 ? when!.toLocaleDateString(isAr ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
 : '';
 return (
 <>
 <div style={{ fontSize: '0.63rem', color: 'rgba(255,255,255,0.7)', marginTop: '3px', lineHeight: 1.35 }}>
 {isAr
 ? known
 ? `آخر مطابقة مع مصدر الأسعار: ${dateText}`
 : 'السعر من قاعدة بيانات عامة، ولم يُطابق بعد مع مصدر الأسعار'
 : known
 ? `Last matched to the price source: ${dateText}`
 : 'Price from a public dataset, not yet matched to the price source'}
 </div>
 <div style={{ fontSize: '0.63rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.35 }}>
 {isAr ? 'المصدر: ' : 'Source: '}
 <a
 href="https://github.com/mahmoudfalous/eg-drugs"
 target="_blank"
 rel="noopener noreferrer"
 style={{ color: 'rgba(255,255,255,0.82)', textDecoration: 'underline' }}
 >
 eg-drugs
 </a>
 {' · CC BY 4.0'}
 </div>
 </>
 );
}

const PATIENT_ORDER: TextField[] = [
 'approvedUses',
 'patientEducation',
 'priceEgypt',
 'substitutes',
 'sideEffects',
 'contraindications',
 'interactions',
 'pregnancyBreastfeeding',
 'ageRestrictions',
 'dosingReference',
 'renalHepatic',
 'mechanism',
 'strengths',
 'activeIngredients',
];

const PRO_ORDER: TextField[] = [
 'mechanism',
 'approvedUses',
 'dosingReference',
 'renalHepatic',
 'contraindications',
 'interactions',
 'pregnancyBreastfeeding',
 'sideEffects',
 'ageRestrictions',
 'strengths',
 'activeIngredients',
 'priceEgypt',
 'substitutes',
 'patientEducation',
];

function MedicinePackageStudioCard({
 brandEn,
 brandAr,
 strength,
 dosageForm,
 manufacturer,
 accentColor = '#0a6b4e',
}: {
 brandEn: string;
 brandAr: string;
 strength?: string;
 dosageForm?: string;
 manufacturer?: string;
 accentColor?: string;
}) {
 const formLow = (dosageForm || 'tablet').toLowerCase();
 const shortBrand = (brandEn || brandAr || 'DAWAYA')
 .replace(/\([^)]*\)/g, '')
 .trim()
 .split(/\s+/)
 .slice(0, 2)
 .join('')
 .slice(0, 16)
 .toUpperCase();
 const shortStr = (strength || '').slice(0, 12);
 const isDevice = /device|strip|first aid|جهاز|شرائط|إسعاف/.test(formLow);
 const isPumpOrWash = /wash|cleanser|shampoo|foam|spray|غسول|شامبو|سبراي/.test(formLow) || /wash|shampoo|غسول|شامبو/i.test(brandEn + ''+ brandAr);
 const isSyrup = /syrup|susp|sol|oral drop|شراب|معلق|نقط/.test(formLow);
 const isCream = /cream|oint|gel|lotion|topical|sunscreen|كريم|مرهم|جل|دهان|صن/.test(formLow);
 const isInj = /vial|amp|inj|infusion|حقن|أمبول|فيال/.test(formLow);

 return (
 <div
 style={{
 width: '158px',
 minHeight: '142px',
 borderRadius: '18px',
 background: '#f8fafc',
 border: '1.5px solid #cbd5e1',
 padding: '12px 10px',
 display: 'flex',
 flexDirection: 'column',
 alignItems: 'center',
 justifyContent: 'center',
 position: 'relative',
 flexShrink: 0,
 boxShadow: '0 8px 20px rgba(13, 31, 56, 0.08)',
 }}
 >
 <svg width="132"height="104"viewBox="0 0 132 104"fill="none"aria-hidden="true">
 {isDevice ? (
 <>
 <rect x="24"y="14"width="84"height="78"rx="14"fill="#ffffff"stroke="#0284c7"strokeWidth="2.2"/>
 <rect x="34"y="24"width="64"height="34"rx="6"fill="#e0f2fe"stroke="#38bdf8"strokeWidth="1.5"/>
 <text x="66"y="42"textAnchor="middle"fill="#0D1F38"fontSize="8.5"fontWeight="900"fontFamily="system-ui, sans-serif">
 {shortBrand.slice(0, 12)}
 </text>
 <text x="66"y="53"textAnchor="middle"fill="#0369a1"fontSize="7.2"fontWeight="800"fontFamily="system-ui, sans-serif">
 {shortStr || 'DIGITAL'}
 </text>
 <circle cx="66"cy="74"r="9"fill={accentColor} />
 <circle cx="66"cy="74"r="4"fill="#ffffff"/>
 </>
 ) : isPumpOrWash ? (
 <>
 <path d="M58 10H74V22H58V10Z"fill="#0D1F38"/>
 <path d="M66 6H86L92 12"stroke="#0D1F38"strokeWidth="3.5"strokeLinecap="round"/>
 <rect x="38"y="22"width="56"height="72"rx="12"fill="#e0f2fe"stroke="#0284c7"strokeWidth="2"/>
 <rect x="44"y="36"width="44"height="42"rx="6"fill="#ffffff"/>
 <text x="66"y="55"textAnchor="middle"fill="#0D1F38"fontSize="8.2"fontWeight="900"fontFamily="system-ui, sans-serif">
 {shortBrand.slice(0, 11)}
 </text>
 {shortStr && (
 <text x="66"y="67"textAnchor="middle"fill="#0f766e"fontSize="7.2"fontWeight="800"fontFamily="system-ui, sans-serif">
 {shortStr}
 </text>
 )}
 </>
 ) : isSyrup ? (
 <>
 {/* Bottle Cap & Amber Glass Syrup Bottle */}
 <rect x="48"y="8"width="36"height="12"rx="4"fill="#0D1F38"/>
 <path
 d="M42 28C42 22.5 46.5 20 52 20H80C85.5 20 90 22.5 90 28V88C90 92.4 86.4 96 82 96H50C45.6 96 42 92.4 42 88V28Z"
 fill="#b45309"
 stroke="#78350f"
 strokeWidth="2"
 />
 <rect x="44"y="38"width="44"height="42"rx="4"fill="#ffffff"/>
 <rect x="44"y="38"width="44"height="8"rx="2"fill={accentColor} />
 <text x="66"y="57"textAnchor="middle"fill="#0D1F38"fontSize="8.2"fontWeight="900"fontFamily="system-ui, sans-serif">
 {shortBrand.slice(0, 11)}
 </text>
 {shortStr && (
 <text x="66"y="68"textAnchor="middle"fill="#0f766e"fontSize="7.2"fontWeight="800"fontFamily="system-ui, sans-serif">
 {shortStr}
 </text>
 )}
 </>
 ) : isCream ? (
 <>
 {/* Topical Cream Tube */}
 <path d="M24 28H92L84 84H32L24 28Z"fill="#ffffff"stroke="#94a3b8"strokeWidth="2"/>
 <rect x="24"y="22"width="68"height="8"rx="2"fill={accentColor} />
 <rect x="46"y="84"width="24"height="12"rx="3"fill="#0D1F38"/>
 <rect x="30"y="38"width="56"height="10"rx="3"fill={accentColor} fillOpacity="0.16"/>
 <text x="58"y="46"textAnchor="middle"fill="#0D1F38"fontSize="8.5"fontWeight="900"fontFamily="system-ui, sans-serif">
 {shortBrand.slice(0, 12)}
 </text>
 {shortStr && (
 <text x="58"y="60"textAnchor="middle"fill="#0f766e"fontSize="7.5"fontWeight="800"fontFamily="system-ui, sans-serif">
 {shortStr}
 </text>
 )}
 </>
 ) : isInj ? (
 <>
 {/* Carton + Glass Vial */}
 <rect x="14"y="18"width="68"height="72"rx="8"fill="#ffffff"stroke="#94a3b8"strokeWidth="2"/>
 <rect x="14"y="18"width="14"height="72"rx="6"fill={accentColor} />
 <text x="53"y="44"textAnchor="middle"fill="#0D1F38"fontSize="8"fontWeight="900"fontFamily="system-ui, sans-serif">
 {shortBrand.slice(0, 10)}
 </text>
 {shortStr && (
 <text x="53"y="56"textAnchor="middle"fill="#0f766e"fontSize="7.2"fontWeight="800"fontFamily="system-ui, sans-serif">
 {shortStr}
 </text>
 )}
 <rect x="92"y="28"width="24"height="10"rx="3"fill="#0284c7"/>
 <rect x="88"y="38"width="32"height="52"rx="6"fill="#e0f2fe"stroke="#0284c7"strokeWidth="1.8"/>
 <rect x="90"y="52"width="28"height="24"rx="2"fill="#ffffff"/>
 </>
 ) : (
 <>
 {/* 3D Medicine Carton Box + Silver Blister Pack + Capsules */}
 <rect x="10"y="16"width="84"height="62"rx="8"fill="#ffffff"stroke="#94a3b8"strokeWidth="1.8"/>
 <path d="M10 24C10 19.58 13.58 16 18 16H26V78H18C13.58 78 10 74.42 10 70V24Z"fill={accentColor} />
 <rect x="30"y="24"width="56"height="13"rx="3.5"fill="#f1f5f9"/>
 <text x="58"y="33.5"textAnchor="middle"fill="#0D1F38"fontSize="8.2"fontWeight="900"fontFamily="system-ui, sans-serif">
 {shortBrand.slice(0, 12)}
 </text>
 {shortStr && (
 <rect x="32"y="42"width="42"height="12"rx="6"fill={accentColor} fillOpacity="0.15"/>
 )}
 {shortStr && (
 <text x="53"y="50.5"textAnchor="middle"fill="#065f46"fontSize="7.2"fontWeight="900"fontFamily="system-ui, sans-serif">
 {shortStr}
 </text>
 )}
 <rect x="32"y="60"width="34"height="4"rx="2"fill="#cbd5e1"/>
 <rect x="32"y="67"width="24"height="3.5"rx="1.75"fill="#e2e8f0"/>

 {/* Blister Strip on Right */}
 <g transform="rotate(6 86 24)">
 <rect x="82"y="22"width="38"height="58"rx="6"fill="#e2e8f0"stroke="#94a3b8"strokeWidth="1.5"/>
 <circle cx="93"cy="34"r="4.5"fill="#ffffff"stroke="#64748b"strokeWidth="1.2"/>
 <circle cx="109"cy="34"r="4.5"fill="#ffffff"stroke="#64748b"strokeWidth="1.2"/>
 <circle cx="93"cy="50"r="4.5"fill="#ffffff"stroke="#64748b"strokeWidth="1.2"/>
 <circle cx="109"cy="50"r="4.5"fill="#ffffff"stroke="#64748b"strokeWidth="1.2"/>
 <circle cx="93"cy="66"r="4.5"fill="#ffffff"stroke="#64748b"strokeWidth="1.2"/>
 <circle cx="109"cy="66"r="4.5"fill="#ffffff"stroke="#64748b"strokeWidth="1.2"/>
 </g>

 {/* Foreground Capsule */}
 <g transform="rotate(-12 36 86)">
 <rect x="20"y="80"width="34"height="13"rx="6.5"fill="#ffffff"stroke="#94a3b8"strokeWidth="1.4"/>
 <path d="M20 86.5C20 82.9 22.9 80 26.5 80H37V93H26.5C22.9 93 20 90.1 20 86.5Z"fill={accentColor} />
 </g>
 </>
 )}
 </svg>
 {manufacturer && (
 <span
 style={{
 fontSize: '0.66rem',
 fontWeight: 800,
 color: '#475569',
 textAlign: 'center',
 maxWidth: '140px',
 overflow: 'hidden',
 textOverflow: 'ellipsis',
 whiteSpace: 'nowrap',
 marginTop: '2px',
 }}
 >
 {manufacturer}
 </span>
 )}
 </div>
 );
}

type SafetyState = 'safe' | 'not_safe' | 'undeclared';

const SAFETY_CONDITIONS: { key: 'pregnancy' | 'breastfeeding' | 'diabetes' | 'blood_pressure' | 'kidneys' | 'heart' | 'liver'; ar: string; en: string; icon: string }[] = [
  { key: 'pregnancy', ar: 'الحمل', en: 'Pregnancy', icon: '' },
  { key: 'breastfeeding', ar: 'الرضاعة', en: 'Lactation', icon: '' },
  { key: 'blood_pressure', ar: 'ضغط الدم', en: 'Blood Pressure', icon: '' },
  { key: 'diabetes', ar: 'السكري', en: 'Diabetes', icon: '' },
  { key: 'heart', ar: 'القلب', en: 'Heart', icon: '' },
  { key: 'kidneys', ar: 'الكلى', en: 'Kidney', icon: '' },
  { key: 'liver', ar: 'الكبد', en: 'Liver', icon: '' },
];

/** Three states per condition. Falls back to the legacy booleans for records
 *  that predate the judged cells, so an unset flag can never read as safety. */
function resolveSafetyStates(rec: DawayaMedicineRecord): Record<string, SafetyState> {
  const judged = (rec as unknown as { safetyStates?: Record<string, SafetyState> }).safetyStates;
  if (judged && judged.pregnancy) return judged;
  const f = rec.warningsFlags;
  const from = (b: boolean): SafetyState => (b ? 'not_safe' : 'undeclared');
  return {
    pregnancy: from(f.pregnancy),
    breastfeeding: from(f.lactation),
    diabetes: from(f.diabetes),
    blood_pressure: from(f.highBloodPressure),
    kidneys: from(f.kidney),
    heart: from(f.heart),
    liver: from(f.liver),
  };
}

function safetyShardKey(substance: string): string {
  const c = (substance.trim()[0] || '').toLowerCase();
  return /[a-z0-9]/.test(c) ? c : 'other';
}

export default function MedicinePage() {
 const { id = ''} = useParams();
 const [searchParams] = useSearchParams();
 const requestedSection = searchParams.get('section');
 const navigate = useNavigate();
 const medId = id;
 const brandConfig = BRAND_PAGES[medId] || null;
 const brandRedirectTarget = BRAND_REDIRECTS[medId] || null;

 // A pack-size URL that was folded into the brand page moves the same way the
 // server moves a crawler: 301 on the wire, replace() in the router here.
 useEffect(() => {
  if (brandRedirectTarget) navigate(`/medicine/${brandRedirectTarget}`, { replace: true });
 }, [brandRedirectTarget, navigate]);
 const { t, lang } = useLang();
 const isAr = lang === 'ar';
 const { profile, setProfile } = useSyncedHealthProfile();
 const { schedules, addSchedule } = useSyncedSchedules();
 const { isProMode, setProMode } = useClinicalProMode();
 const { user, role } = useAuth();
 const liveCatalogProducts = useDeferredLiveCatalogProducts();
 const [editingPkg, setEditingPkg] = useState<EgyptianCommercialProduct | null>(null);
 const [addingPkg, setAddingPkg] = useState(false);
 // Inline SSR entry (same record the shard fetch would return): seed the
 // first render with it so the drug name paints once, with no loading
 // card in between. Client-side navigation to another id has no matching
 // inline entry and keeps the shard path below.
 const [initialInlineRecord] = useState<DawayaMedicineRecord | null>(() => getInlineDawayaMedicineById(id));
 const [dawayaRecord, setDawayaRecord] = useState<DawayaMedicineRecord | null>(initialInlineRecord);
 const [safetyEvidenceOpen, setSafetyEvidenceOpen] = useState(false);
 const [safetyEvidence, setSafetyEvidence] = useState<Record<string, Record<string, [string, string, string]>> | null>(null);
 const [safetyEvidenceLoading, setSafetyEvidenceLoading] = useState(false);

 useEffect(() => {
 if (!safetyEvidenceOpen || safetyEvidence || !dawayaRecord) return;
 const subs = ((dawayaRecord as unknown as { safetySubstances?: string[] }).safetySubstances || []).filter(Boolean);
 if (!subs.length) return;
 const keys = Array.from(new Set(subs.map(safetyShardKey)));
 const baseUrl = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || './';
 setSafetyEvidenceLoading(true);
 Promise.all(
 keys.map((k) =>
 coalesceGetJson<Record<string, Record<string, [string, string, string]>>>(
 'catalogue-json:safety-evidence',
 `${baseUrl}data/safety-evidence/${k}.json`,
 ).then((part) => part || {})
 )
 )
 .then((parts) => setSafetyEvidence(Object.assign({}, ...parts)))
 .catch(() => setSafetyEvidence({}))
 .finally(() => setSafetyEvidenceLoading(false));
 }, [safetyEvidenceOpen, safetyEvidence, dawayaRecord]);
 const [actionToast, setActionToast] = useState<string>('');
 const [calFrequency, setCalFrequency] = useState<string>('');
 const [calDoseTimes, setCalDoseTimes] = useState<string[]>([]);
 const [calDoseText, setCalDoseText] = useState<string>('');
 const [calDurationDays, setCalDurationDays] = useState<number>(7);
 const [activeBottomTab, setActiveBottomTab] = useState<'order_pharmacy'| 'scientific_monograph'| 'authenticity_qr'>('order_pharmacy');

 const [inWatchlist, setInWatchlist] = useState<boolean>(() => {
 if (typeof window === 'undefined') return false;
 try {
 const raw = localStorage.getItem('dawaya_shortage_watchlist_v1');
 const list = raw ? JSON.parse(raw) : [];
 return Array.isArray(list) && list.some((x: { id: string }) => x.id === id);
 } catch {
 return false;
 }
 });

 useEffect(() => {
 if (isProMode) {
 setActiveBottomTab('scientific_monograph');
 }
 }, [isProMode]);

 const [m, setM] = useState<Medicine | null | undefined>(() => (initialInlineRecord ? dawayaRecordToMedicineMonograph(initialInlineRecord) : undefined));

 useEffect(() => {
 let active = true;
 // Keep the inline-seeded record on the first mount: resetting here would
 // blank the name/price the SSR document already carried. A later id
 // change has no inline entry and resets as before.
 if (!dawayaRecord || dawayaRecord.id !== id) {
 setDawayaRecord(null);
 setM(undefined);
 }
 setCalFrequency('');
 setCalDoseTimes([]);
 // seedData (via medicinesApi) is not in this page's initial bundle:
 // eg-* catalogue pages render from the SSR shard below, and the seed
 // monographs load on demand only for non-catalogue ids / as a fallback.
 const isCatalogueId = /^eg-/i.test(id) || /^\d+$/.test(id);
 let localMed: Medicine | null = null;
 if (!isCatalogueId) {
 void import('./medicinesApi').then((api) => {
 if (!active) return;
 localMed = api.findLocalMedicine(id);
 if (localMed) setM((prev) => prev || localMed);
 }).catch(() => {});
 }

 // SSR shard first (~250KB): it carries price, indications, warnings and
 // classified alternatives, so the full search index (8.2MB) and the detail
 // chunk (multi-MB) are NOT downloaded for a plain medicine-page visit.
 // They load only as a fallback (no shard entry) or on demand below
 // (scientific monograph / authenticity / safety evidence / staff edit).
 void (async () => {
 const fast = await fetchFastDawayaMedicineById(id).catch(() => null);
 if (!active) return;
 if (fast) {
 setDawayaRecord((prev) => prev || fast);
 setM((prev) => prev || dawayaRecordToMedicineMonograph(fast));
 return;
 }
 const dRec = await fetchFullDawayaMedicineById(id).catch(() => null);
 if (!active) return;
 if (dRec) {
 setDawayaRecord(dRec);
 setM((prev) => prev || dawayaRecordToMedicineMonograph(dRec));
 return;
 }
 try {
 const api = await import('./medicinesApi');
 const res = await api.fetchOne(id);
 if (!active) return;
 if (res) setM(res);
 else if (!localMed) setM(null);
 } catch {
 if (active && !localMed) setM(null);
 }
 })();
 return () => {
 active = false;
 };
 }, [id]);

 const fullRecordRequestedRef = useRef(false);
 useEffect(() => {
 const needsFull =
 activeBottomTab !== 'order_pharmacy' || safetyEvidenceOpen || isStaffOrAdminRole(role);
 if (!needsFull || fullRecordRequestedRef.current) return;
 fullRecordRequestedRef.current = true;
 let active = true;
 void fetchFullDawayaMedicineById(id)
 .then((dRec) => {
 if (active && dRec) setDawayaRecord(dRec);
 })
 .catch(() => {});
 return () => { active = false; };
 }, [activeBottomTab, safetyEvidenceOpen, role, id]);

 const commercialPackages = useMemo(
 () => (m ? liveCatalogProducts.filter((p) => p.activeIngredientId === m.id) : []),
 [m, liveCatalogProducts]
 );

 // Exact matches (same ingredient, strength, form and route in the record)
 // are kept apart from same-ingredient products in another strength or
 // form: the second group is not an automatic substitute and must never
 // be presented, priced or counted as if it were.
 const classifiedAlternatives = useMemo(() => {
 const idxItem = findDawayaIndexItemSync(id);
 if (idxItem) return getDawayaClassifiedAlternatives(idxItem, 12);
 // Search index not loaded (plain medicine visit): use the SSR shard's
 // pre-classified alternatives instead of downloading the index for them.
 const ssr = (dawayaRecord as any)?.ssrAlternatives;
 if (ssr) return ssr as ReturnType<typeof getDawayaClassifiedAlternatives>;
 return { exactEquivalents: [], sameIngredientDifferentFormOrStrength: [] };
 }, [id, dawayaRecord]);
 const dawayaEquivalents = classifiedAlternatives.exactEquivalents;
 const differentFormAlternatives = classifiedAlternatives.sameIngredientDifferentFormOrStrength;

 const cheapestBioequivalent = useMemo(() => {
 const idxItem = findDawayaIndexItemSync(id);
 const currentP = idxItem?.p || dawayaRecord?.priceEgp || 0;
 if (!currentP || currentP <= 0) return null;
 const target = { priceEgp: currentP, packText: `${dawayaRecord?.brandNameEn || idxItem?.n || ''} ${dawayaRecord?.brandNameAr || idxItem?.a || ''}` };
 // Saving is per unit, normalised to this pack's size. A smaller pack
 // with a lower sticker price is not a saving, and when either pack
 // size is not stated no saving is claimed at all.
 let best: { item: (typeof dawayaEquivalents)[number]; comparison: NonNullable<ReturnType<typeof compareUnitPrices>> } | null = null;
 for (const eq of dawayaEquivalents) {
 const comparison = compareUnitPrices(target, { priceEgp: eq.p, packText: `${eq.n} ${eq.a}` });
 if (!comparison || comparison.savedPerUnit <= 0) continue;
 if (!best || comparison.savedPct > best.comparison.savedPct) best = { item: eq, comparison };
 }
 if (!best) return null;
 return { item: best.item, currentPrice: currentP, comparison: best.comparison };
 }, [id, dawayaRecord, dawayaEquivalents]);

 useEffect(() => {
 if (!m) return;
 const idxItem = findDawayaIndexItemSync(id);
 recordRecentlyViewedMedicine({
 id: m.id,
 nameAr: dawayaRecord?.brandNameAr || idxItem?.a || m.genericName.ar || m.id,
 nameEn: dawayaRecord?.brandNameEn || idxItem?.n || m.genericName.en || m.id,
 priceEgp: dawayaRecord?.priceEgp ?? idxItem?.p ?? null,
 activeIngredient: dawayaRecord?.genericName || idxItem?.g || m.activeIngredients.en || '',
 viewedAt: new Date().toISOString(),
 });
 }, [id, m, dawayaRecord]);

 // Long-press shortcut on the medicines grid deep-links straight to
 // the alternatives box instead of landing at the top of the page.
 useEffect(() => {
 if (requestedSection !== 'alternatives' || !m) return;
 let tries = 0;
 const timer = window.setInterval(() => {
 tries += 1;
 const el = document.getElementById('dawaya-alternatives-box');
 if (el) {
 el.scrollIntoView({ behavior: 'smooth', block: 'start' });
 window.clearInterval(timer);
 } else if (tries >= 20) {
 window.clearInterval(timer);
 }
 }, 250);
 return () => window.clearInterval(timer);
 }, [requestedSection, m, id]);

 const ingMeta = useMemo(
 () => (m ? ACTIVE_INGREDIENTS.find((a) => a.id === m.id) : undefined),
 [m]
 );

 // The clinical-pro profile table loads only for monograph medicines
 // that actually have one; the mode toggle itself is a tiny module.
 const [clinicalPro, setClinicalPro] = useState<any>(null);
 useEffect(() => {
 if (!m || !ingMeta) {
 setClinicalPro(null);
 return;
 }
 let active = true;
 void import('./clinicalProData')
 .then((mod) => {
 if (active) {
 setClinicalPro(
 mod.getClinicalProProfile(
 m.id,
 ingMeta.whoAccessGroup || 'Access',
 m.drugClass.ar,
 m.drugClass.en
 )
 );
 }
 })
 .catch(() => {});
 return () => {
 active = false;
 };
 }, [m, ingMeta]);

 // Guidance evaluators (hydration / splitting / rebound / occupational)
 // render below the price and alternatives; load them on first scroll
 // or after a short delay instead of in the initial medicine JS. The
 // record's own warnings above are unaffected.
 const [guidance, setGuidance] = useState<typeof import('./medicationGuidance') | null>(null);
 useEffect(() => {
 let active = true;
 let started = false;
 const start = () => {
 if (started) return;
 started = true;
 void import('./medicationGuidance')
 .then((mod) => {
 if (active) setGuidance(mod);
 })
 .catch(() => {});
 };
 window.addEventListener('scroll', start, { passive: true, once: true });
 const timer = window.setTimeout(start, 4000);
 return () => {
 active = false;
 window.removeEventListener('scroll', start);
 window.clearTimeout(timer);
 };
 }, []);
 // Below-the-fold lazy panels (order-from-pharmacy, dose calibrator,
 // driver banner) mount on first scroll/interaction or after a delay,
 // like the guidance evaluators above: mounting them with the page made
 // their chunks (partner service, live catalog, clinical innovations)
 // compete with the drug-name heading for bandwidth and CPU.
 const [belowFoldReady, setBelowFoldReady] = useState(false);
 useEffect(() => {
 let started = false;
 const start = () => {
 if (started) return;
 started = true;
 setBelowFoldReady(true);
 };
 window.addEventListener('scroll', start, { passive: true, once: true });
 window.addEventListener('pointerdown', start, { once: true });
 const timer = window.setTimeout(start, 4000);
 return () => {
 window.removeEventListener('scroll', start);
 window.removeEventListener('pointerdown', start);
 window.clearTimeout(timer);
 };
 }, []);
 const [safetyAssessment, setSafetyAssessment] = useState<any>(null);
 useEffect(() => {
 // The full safety engine + interaction shards load only when there is a
 // personal profile/schedule to check this medicine against. Anonymous
 // visitors get the record's own warnings (incomplete-check wording),
 // without downloading the engine.
 const hasPersonalContext =
 hasAssessableHealthProfile(profile) ||
 (schedules || []).length > 0 ||
 ((profile as any)?.medications || []).some((x: any) => x?.status === 'active') ||
 ((profile as any)?.activeMedications || []).length > 0;
 if (!m || !hasPersonalContext) {
 setSafetyAssessment(null);
 return;
 }
 let active = true;
 const input = {
 medications: [
 {
 id: m.id,
 rawName: [
 dawayaRecord?.brandNameEn,
 dawayaRecord?.genericName,
 m.genericName.en,
 m.activeIngredients.en,
 m.id,
 ]
 .filter(Boolean)
 .join(''),
 name: dawayaRecord?.brandNameAr || m.genericName.ar || m.id,
 strength: dawayaRecord?.strength,
 },
 ...(schedules || []).map((s) => ({
 id: s.antibioticId || undefined,
 rawName: s.medicineName,
 name: s.medicineName,
 strength: s.prescribedDose,
 sourceType: 'prescription' as const,
 })),
 ],
 healthProfile: profile,
 includeProfileActiveMedications: true,
 };
 void import('./medicationSafetyEngine')
 .then((engine) => engine.evaluateMedicationSafetyAsync(input as any))
 .then((result) => { if (active) setSafetyAssessment(result); })
 .catch(() => { if (active) setSafetyAssessment(null); });
 return () => { active = false; };
 }, [m, dawayaRecord, profile, schedules]);

 const personalProfileFlagMatches = useMemo(() => {
 if (!dawayaRecord?.warningsFlags || !profile) return [];
 const alerts: string[] = [];
 const conds = (profile.chronicConditions || []).map((c) => (typeof c === 'string'? c : c?.conditionName || '').toLowerCase());
 if (dawayaRecord.warningsFlags.pregnancy && profile.pregnancyStatus === 'pregnant') {
 alerts.push(isAr ? 'تحذير خاص أثناء الحمل مسجل لهذا الدواء': 'Pregnancy caution registered for this medication');
 }
 if (dawayaRecord.warningsFlags.lactation && profile.pregnancyStatus === 'breastfeeding') {
 alerts.push(isAr ? 'تحذير خاص أثناء الرضاعة الطبيعية مسجل لهذا الدواء': 'Breastfeeding caution registered for this medication');
 }
 if (dawayaRecord.warningsFlags.highBloodPressure && conds.some((c) => c.includes('hypertension') || c.includes('ضغط') || c.includes('blood_pressure'))) {
 alerts.push(isAr ? 'قد يؤثر على ضغط الدم المرتفع المسجل في ملفك الصحي': 'May affect High Blood Pressure in your profile');
 }
 if (dawayaRecord.warningsFlags.diabetes && conds.some((c) => c.includes('diabetes') || c.includes('سكر'))) {
 alerts.push(isAr ? 'يتطلب متابعة خاصة مع مرض السكري المسجل في ملفك الصحي': 'Requires caution with Diabetes in your profile');
 }
 if (dawayaRecord.warningsFlags.kidney && (profile.renalStatus !== 'normal'|| conds.some((c) => c.includes('kidney') || c.includes('renal') || c.includes('كلى')))) {
 alerts.push(isAr ? 'يتطلب ضبط الجرعة أو الحذر مع وظائف الكلى المسجلة بملفك': 'Requires renal caution based on your profile');
 }
 if (dawayaRecord.warningsFlags.liver && (profile.hepaticStatus !== 'normal'|| conds.some((c) => c.includes('liver') || c.includes('hepatic') || c.includes('كبد')))) {
 alerts.push(isAr ? 'يتطلب الحذر مع حالة الكبد المسجلة بملفك الصحي': 'Requires hepatic caution based on your profile');
 }
 return alerts;
 }, [dawayaRecord, profile, isAr]);

 if (m === undefined && !dawayaRecord) {
 return (
 <main className="wrap narrow"dir={isAr ? 'rtl': 'ltr'}>
 <div className="card center"style={{ padding: '32px 20px'}}>
 <b style={{ display: 'block', marginBottom: '6px'}}>
 {isAr ? 'جارٍ تحميل بيانات الدواء والنشرة العلمية...': 'Loading medicine details...'}
 </b>
 <p className="small muted"style={{ margin: 0 }}>{t('loading')}</p>
 </div>
 </main>
 );
 }

 if (m === null && !dawayaRecord) {
 return (
 <main className="wrap narrow"dir={isAr ? 'rtl': 'ltr'}>
 <div className="card stack"style={{ padding: '24px'}}>
 <p>{t('notFound')}</p>
 <Link to="/medicines"className="btn"style={{ alignSelf: 'flex-start'}}>
 {t('navMedicines')}
 </Link>
 </div>
 </main>
 );
 }

 if (!m) return null;

 const approved = m.status === 'approved';
 const brands = approved ? m.brands.filter((b) => b.verified) : m.brands;
 const name = pick(m.genericName, lang);
 const uses = pick(m.approvedUses, lang).split('\n')[0];
 const displayOrder = isProMode ? PRO_ORDER : PATIENT_ORDER;
 const idxItemSync = findDawayaIndexItemSync(id);
 const currentPriceEgp = dawayaRecord?.priceEgp ?? idxItemSync?.p ?? (commercialPackages[0]?.priceEgp || null);

 const handleToggleWatchlist = () => {
 const medTitle = dawayaRecord
 ? (isAr ? dawayaRecord.brandNameAr : dawayaRecord.brandNameEn)
 : name;
 try {
 const raw = localStorage.getItem('dawaya_shortage_watchlist_v1');
 const prev = raw ? JSON.parse(raw) : [];
 let next: Array<{ id: string; name: string; price: number | null; date: string }>;
 if (inWatchlist) {
 next = prev.filter((x: { id: string }) => x.id !== id);
 setInWatchlist(false);
 setActionToast(
 isAr
 ? `ℹ تم إلغاء تتبع (${medTitle}) من قائمة النواقص.`
 : `ℹ Removed (${medTitle}) from shortage watchlist.`
 );
 } else {
 next = [
 {
 id,
 name: medTitle,
 price: currentPriceEgp,
 date: new Date().toISOString().slice(0, 10),
 },
 ...prev.filter((x: { id: string }) => x.id !== id),
 ].slice(0, 30);
 setInWatchlist(true);
 setActionToast(
 isAr
 ? `تم تفعيل التنبيه! ستتلقى إشعاراً فور رصد توفر (${medTitle}) أو تحديث سعره.`
 : `Watchlist active! You will be notified when (${medTitle}) is in stock.`
 );
 }
 localStorage.setItem('dawaya_shortage_watchlist_v1', JSON.stringify(next));
 } catch {
 /* ignore */
 }
 window.setTimeout(() => setActionToast(''), 4500);
 };

 const handleAddCurrentMedication = () => {
 const medTitle = dawayaRecord
 ? isAr
 ? dawayaRecord.brandNameAr
 : dawayaRecord.brandNameEn
 : name;
 const reg = getSmartClinicalRegimenForMedicine(dawayaRecord?.brandNameEn || m.genericName.en || medTitle);
 const todayStr = new Date().toISOString().slice(0, 10);
 const doseStr = calDoseText || dawayaRecord?.strength || (isAr ? reg.defaultDoseTextAr : reg.defaultDoseTextEn);
 const freqKey = calFrequency || reg.frequencyKey || 'twice_daily';

 setProfile((prev) => {
 const existingMeds = prev.medications || [];
 const alreadyInMeds = existingMeds.some((x) => x.drugName === medTitle);
 const nextMeds = alreadyInMeds
 ? existingMeds.map((x) => (x.drugName === medTitle ? { ...x, status: 'active'as const } : x))
 : [
 {
 id: `med-${Date.now()}`,
 drugName: medTitle,
 activeIngredients: dawayaRecord?.genericName || m.activeIngredients.en || '',
 prescribedDose: doseStr,
 dosageAndFrequency: doseStr,
 route: reg.route || 'oral',
 frequency: freqKey,
 startDate: todayStr,
 status: 'active'as const,
 indicationOrReason: '',
 isOngoing: true,
 source: 'manual_entry'as const,
 createdAt: new Date().toISOString(),
 },
 ...existingMeds,
 ];

 const existingActive = prev.activeMedications || [];
 const alreadyInActive = existingActive.some((x) => x.resolvedDrugId === m.id || x.drugName === medTitle);
 const nextActive = alreadyInActive
 ? existingActive
 : [
 {
 id: `act-${Date.now()}`,
 drugName: medTitle,
 resolvedDrugId: m.id,
 doseOrStrength: doseStr,
 evidenceStatus: 'patient_reported'as const,
 source: 'manual_entry'as const,
 addedAt: new Date().toISOString(),
 },
 ...existingActive,
 ];

 return {
 ...prev,
 medications: nextMeds,
 activeMedications: nextActive,
 };
 });
 setActionToast(
 isAr
 ? `تمت إضافة (${medTitle}) إلى قائمة أدويتك الحالية في ملفك الصحي ولوحة المريض.`
 : `Added (${medTitle}) to your active medications in Health Profile.`
 );
 window.setTimeout(() => setActionToast(''), 4000);
 };

 const handleActivateCalibratedSchedule = () => {
 const medTitle = dawayaRecord
 ? isAr
 ? dawayaRecord.brandNameAr
 : dawayaRecord.brandNameEn
 : name;
 const reg = getSmartClinicalRegimenForMedicine(dawayaRecord?.brandNameEn || m.genericName.en || medTitle);
 const freqKey = calFrequency || reg.frequencyKey || 'twice_daily';
 const times = calDoseTimes.length > 0 ? calDoseTimes : reg.defaultDoseTimes;
 const doseStr = calDoseText || dawayaRecord?.strength || (isAr ? reg.defaultDoseTextAr : reg.defaultDoseTextEn);
 const dur = calDurationDays || reg.defaultDurationDays || 7;
 const todayStr = new Date().toISOString().slice(0, 10);

 addSchedule(
 {
 antibioticId: m.id,
 medicineName: medTitle,
 prescribedDose: doseStr,
 route: reg.route || 'oral',
 frequency: freqKey,
 durationDays: dur,
 startDate: todayStr,
 firstDoseTime: times[0] || '08:00',
 doseTimes: times,
 verificationStatus: 'verified_by_patient',
 captureMethod: 'manual_entry',
 notes: isAr ? reg.aiReasonAr.replace(/\s*اقتراح الذكاء الدوائي:\s*/g, '') : reg.aiReasonEn,
 },
 'schedule_created_from_prescription'
 );

 void import('./nativeAlarmService')
 .then((mod) => mod.scheduleMultipleNativeDoseAlarms(medTitle, doseStr, times, isAr))
 .catch(() => {});
 handleAddCurrentMedication();

 setActionToast(
 isAr
 ? `تم تفعيل مواعيد (${medTitle}) في جدولك اليومي ومنبه الموبايل (${times.join('• ')})!`
 : `Activated daily schedule & alarms for (${medTitle}) at (${times.join('• ')})!`
 );
 window.setTimeout(() => setActionToast(''), 5000);
 };

 const drugTokens = [
 name || '',
 dawayaRecord?.brandNameAr || '',
 dawayaRecord?.brandNameEn || '',
 dawayaRecord?.genericName || '',
 m.id || '',
 ];
 const hydrationReq = guidance ? guidance.evaluateDrugHydrationRequirement(drugTokens) : null;
 const splitMeal = guidance
 ? guidance.evaluatePillSplittingAndMealProtocol(drugTokens, dawayaRecord?.dosageForm)
 : null;
 const reboundAlert = guidance
 ? guidance.evaluateSuddenStopReboundRisk(drugTokens, dawayaRecord?.therapeuticClass)
 : null;
 const occAlerts = guidance
 ? guidance.evaluateOccupationalDrugSafety(
 [
 pick(m.genericName, 'ar') || '',
 pick(m.activeIngredients, 'ar') || '',
 dawayaRecord?.brandNameAr || '',
 dawayaRecord?.genericName || '',
 m.id || '',
 ],
 profile.occupation,
 profile.factoryEnvironmentHazards,
 profile.workEnvironmentNotes
 )
 : [];

 const findingsList = Array.isArray(safetyAssessment?.findings) ? safetyAssessment!.findings : [];
 const hasSafetyIssues = findingsList.length > 0 || personalProfileFlagMatches.length > 0 || occAlerts.length > 0;
 const profileAssessable = hasAssessableHealthProfile(profile);
 const combinedSafetyLines: string[] = [
 ...findingsList.map((f: any) => `${pick(f.title, lang)} — ${pick(f.reason, lang)}`),
 ...personalProfileFlagMatches,
 ...occAlerts.map((oa) => (isAr ? oa.warningAr : oa.warningAr)),
 ];

 const whatsappOrderUrl = `https://wa.me/?text=${encodeURIComponent(
 (() => {
 const arTitle = dawayaRecord?.brandNameAr || idxItemSync?.a || name;
 const enTitle = dawayaRecord?.brandNameEn || idxItemSync?.n || '';
 const str = dawayaRecord?.strength || idxItemSync?.s || '';
 const formRaw = (dawayaRecord?.dosageForm || idxItemSync?.f || '').toLowerCase();
 const formAr =
 formRaw.includes('tab') ? 'أقراص':
 formRaw.includes('cap') ? 'كبسولات':
 formRaw.includes('susp') || formRaw.includes('syr') ? 'شراب':
 formRaw.includes('inj') || formRaw.includes('vial') || formRaw.includes('amp') ? 'حقن / أمبول':
 formRaw.includes('cream') || formRaw.includes('oint') || formRaw.includes('topical') ? 'دهان موضعي / كريم':
 formRaw.includes('drop') ? 'نقط / قطرة': 'عبوة دوائية';
 const area = [profile.districtVillage, profile.cityCenter].filter(Boolean).join('- ');
 return isAr
 ? `السلام عليكم، أستفسر عن توفر هذا الدواء عبر منصة دوايا:\n الدواء: ${arTitle}${enTitle ? `(${enTitle})`: ''}\n الشكل والتركيز: ${formAr}${str ? `(${str})`: ''}${area ? `\n المنطقة / القرية: ${area}`: ''}\nبرجاء إفادتي بتوفره، شكراً لحضرتك.`
 : `Hello, inquiring about availability via DAWAYA:\n Medication: ${enTitle || arTitle}\n Form & Strength: ${str || formRaw}${area ? `\n Area: ${area}`: ''}`;
 })()
 )}`;

 return (
 <main className="wrap stack"style={{ gap: '18px'}}>
 {dawayaRecord?.verificationStatus === 'requires_verification' && (
 <div
 style={{
 padding: '10px 14px',
 borderRadius: '14px',
 background: '#fffbeb',
 border: '1px solid #fde68a',
 }}
 >
 <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#92400e'}}>
 {isAr ? 'بيانات هذا الدواء غير مراجعة': 'This medicine data has not been reviewed'}
 </div>
 <div style={{ fontSize: '0.74rem', color: '#92400e', lineHeight: 1.5, marginTop: '2px'}}>
 {isAr
 ? 'التحذيرات والتداخلات في هذه الصفحة غير مكتملة. راجع النشرة أو اسأل الصيدلي قبل الاستخدام.'
 : 'The warnings and interactions on this page are incomplete. Check the leaflet or ask a pharmacist before use.'}
 </div>
 </div>
 )}
 {actionToast && (
 <div
 className="notice"
 style={{
 background: '#101E36',
 color: '#9AE8E8',
 borderColor: '#0a6b4e',
 fontWeight: 800,
 borderRadius: '14px',
 }}
 >
 {actionToast}{''}
 <Link to="/health-profile"style={{ color: '#34d399', marginInlineStart: '8px'}}>
 {isAr ? 'عرض ملفي الصحي ': 'Open Health Profile '}
 </Link>
 </div>
 )}

 {/* Compact Top Bar: Back Link + Patient/Clinician Mode Switch */}
 <div
 className="row wrapRow"
 style={{
 justifyContent: 'space-between',
 alignItems: 'center',
 gap: '10px',
 }}
 >
 <Link
 to="/medicines"
 onClick={(e) => {
 // Return to the list the user actually came from (query, filters, scroll),
 // not to a fresh one. A direct or shared link has nothing behind it, so the
 // href still takes them to the list.
 const idx = typeof window !== 'undefined'? window.history.state?.idx ?? 0 : 0;
 if (idx > 0) {
 e.preventDefault();
 navigate(-1);
 }
 }}
 className="btn small ghost"
 style={{ fontWeight: 800, borderRadius: '999px'}}
 >
 {isAr ? 'العودة لموسوعة الأدوية': 'Back to Medicines'}
 </Link>

 <div style={{ display: 'inline-flex', background: 'var(--tint, #f1f5f9)', padding: '4px', borderRadius: '999px', border: '1px solid var(--line, #cbd5e1)'}}>
 <button
 type="button"
 onClick={() => setProMode(false)}
 style={{
 padding: '6px 14px',
 borderRadius: '999px',
 border: 'none',
 background: !isProMode ? '#0d1f38': 'transparent',
 color: !isProMode ? '#ffffff': 'var(--ink, #0D1F38)',
 fontWeight: 800,
 fontSize: '0.8rem',
 cursor: 'pointer',
 }}
 >
 {tr(lang, 'وضع المريض المبسّط', 'Patient View')}
 </button>
 <button
 type="button"
 onClick={() => setProMode(true)}
 style={{
 padding: '6px 14px',
 borderRadius: '999px',
 border: 'none',
 background: isProMode ? '#0D1F38': 'transparent',
 color: isProMode ? '#CFD29D': 'var(--ink, #0D1F38)',
 fontWeight: 800,
 fontSize: '0.8rem',
 cursor: 'pointer',
 }}
 >
 {tr(lang, 'وضع الطبيب والصيدلي', 'Clinical Pro View')}
 </button>
 </div>
 </div>

 {/* ══════════════════════════════════════════════════════════════════════════
 BLOCK 1: UNIFIED MEDICINE HERO CARD (First Thing the Patient Sees!)
 ══════════════════════════════════════════════════════════════════════════ */}
 <header
 className="card"
 style={{
 borderRadius: '24px',
 border: '1px solid #e3e8ef',
 background: 'var(--card-bg, #ffffff)',
 padding: '22px',
 boxShadow: '0 12px 32px rgba(13, 31, 56, 0.08)',
 }}
 >
 <div
 style={{
 display: 'flex',
 alignItems: 'flex-start',
 justifyContent: 'space-between',
 flexWrap: 'wrap',
 gap: '18px',
 }}
 >
 {/* Left/Start: 3D Package Visual + Title & Metadata */}
 <div style={{ display: 'flex', alignItems: 'flex-start', gap: '18px', flex: '1 1 420px', flexWrap: 'wrap'}}>
 <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
 <Realistic3DMedicineThumb
 form={dawayaRecord?.dosageForm || idxItemSync?.f}
 size={136}
 medId={medId}
 brandNameEn={dawayaRecord?.brandNameEn || idxItemSync?.n || m.genericName.en || name}
 brandNameAr={dawayaRecord?.brandNameAr || idxItemSync?.a || ''}
 barcode={idxItemSync?.b || ''}
 genericName={dawayaRecord?.genericName || idxItemSync?.g || m.genericName.en || ''}
 />
 {isStaffOrAdminRole(role) && (
 <label
 style={{
 display: 'inline-flex',
 alignItems: 'center',
 gap: '5px',
 padding: '5px 11px',
 borderRadius: '999px',
 background: '#eefaf6',
 border: '1px solid #99f6e4',
 color: '#0a6b4e',
 fontSize: '0.74rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 title={isAr ? 'رفع أو تصوير صورة العلبة الحقيقية': 'Upload real package photo'}
 >
 {isAr ? 'أضف صورة العلبة': 'Add Pack Photo'}
 <input
 type="file"
 accept="image/*"
 style={{ display: 'none'}}
 onChange={async (e) => {
 const file = e.target.files?.[0];
 e.target.value = '';
 if (!file || !medId) return;
 const dataUrl = await compressDrugPhotoToDataUrl(file, 420);
 if (dataUrl) {
 saveCustomDrugImage(medId, dataUrl, true);
 setActionToast(isAr ? 'تم حفظ وضغط صورة العلبة بنجاح!': 'Package photo saved!');
 window.setTimeout(() => setActionToast(''), 3500);
 }
 }}
 />
 </label>
 )}
 </div>

 <div style={{ flex: '1 1 240px', minWidth: 0 }}>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px'}}>
 {dawayaRecord && (
 <span className="badge"style={{ background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0', fontWeight: 800 }}>
 {DAWAYA_CATEGORY_LABELS[dawayaRecord.therapeuticClass]?.icon}{''}
 {isAr
 ? DAWAYA_CATEGORY_LABELS[dawayaRecord.therapeuticClass]?.ar
 : DAWAYA_CATEGORY_LABELS[dawayaRecord.therapeuticClass]?.en}
 </span>
 )}
 {ingMeta && (
 <span
 className="badge"
 style={{
 background: ingMeta.whoAccessGroup === 'Access'? '#dcfce7': ingMeta.whoAccessGroup === 'Reserve'? '#fee2e2': '#fef3c7',
 color: ingMeta.whoAccessGroup === 'Access'? '#166534': ingMeta.whoAccessGroup === 'Reserve'? '#991b1b': '#92400e',
 fontWeight: 800,
 }}
 >
 WHO AWaRe: {ingMeta.whoAccessGroup}
 </span>
 )}
 </div>

 <h1 style={{ margin: '0 0 4px', fontSize: 'clamp(1.35rem, 3vw, 1.85rem)', lineHeight: 1.3, color: 'var(--ink, #0D1F38)'}}>
 {brandConfig ? brandConfig.h1 : name}
 </h1>
 {dawayaRecord?.brandNameEn && isAr && (
 <div dir="ltr"style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0a6b4e', textAlign: 'right', marginBottom: '6px'}}>
 {dawayaRecord.brandNameEn}
 </div>
 )}
 <p className="small muted"style={{ margin: '0 0 12px', lineHeight: 1.5 }}>
 {uses || pick(m.drugClass, lang)}
 </p>
 {brandConfig ? (<Suspense fallback={null}><BrandFamilyPanel config={brandConfig} /></Suspense>) : null}

 {/* 4 Clean Info Pills Grid */}
 <div
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
 gap: '8px',
 }}
 >
 <div style={{ background: 'var(--tint, #f8fafc)', padding: '8px 12px', borderRadius: '12px', border: '1px solid var(--line, #e2e8f0)'}}>
 <span className="small muted"style={{ display: 'block', fontSize: '0.72rem'}}>
 {isAr ? 'المادة الفعالة:': 'Active Ingredient:'}
 </span>
 <strong style={{ fontSize: '0.84rem', color: 'var(--ink, #0D1F38)', wordBreak: 'break-word'}}>
 {dawayaRecord?.genericName || idxItemSync?.g || pick(m.activeIngredients, lang) || '—'}
 </strong>
 </div>

 <div style={{ background: 'var(--tint, #f8fafc)', padding: '8px 12px', borderRadius: '12px', border: '1px solid var(--line, #e2e8f0)'}}>
 <span className="small muted"style={{ display: 'block', fontSize: '0.72rem'}}>
 {isAr ? 'التركيز والشكل:': 'Strength & Form:'}
 </span>
 <strong style={{ fontSize: '0.84rem', color: 'var(--ink, #0D1F38)'}}>
 {[dawayaRecord?.strength || idxItemSync?.s, dawayaRecord?.dosageForm || idxItemSync?.f].filter(Boolean).join('• ') || 'عبوة قياسية'}
 </strong>
 </div>

 <div style={{ background: 'var(--tint, #f8fafc)', padding: '8px 12px', borderRadius: '12px', border: '1px solid var(--line, #e2e8f0)'}}>
 <span className="small muted"style={{ display: 'block', fontSize: '0.72rem'}}>
 {isAr ? 'الشركة المصنعة:': 'Manufacturer:'}
 </span>
 <strong style={{ fontSize: '0.84rem', color: 'var(--ink, #0D1F38)'}}>
 {dawayaRecord?.manufacturer || idxItemSync?.c || (brands[0]?.brandName ? pick(brands[0].brandName, lang) : 'معتمد بوزارة الصحة')}
 </strong>
 </div>
 </div>
 </div>
 </div>

 {/* Right/End: Prominent Indicative Recorded Price & Quick Savings Callout */}
 <div
 style={{
 background: '#0d1f38',
 color: '#ffffff',
 borderRadius: '18px',
 padding: '16px 20px',
 minWidth: '205px',
 textAlign: 'center',
 display: 'flex',
 flexDirection: 'column',
 justifyContent: 'center',
 gap: '4px',
 boxShadow: '0 8px 22px rgba(19, 136, 102, 0.24)',
 }}
 >
 {(() => {
 const pInfo = idxItemSync ? getApproximateBatchPriceInfo(idxItemSync) : null;
 const minB = pInfo?.minBatch;
 const maxB = pInfo?.maxBatch;
 return (
 <>
 <span style={{ fontSize: '0.74rem', color: '#CFD29D', fontWeight: 800 }}>
 {isAr ? 'السعر التقريبي في الصيدليات': 'Approx. Pharmacy Price'}
 </span>
 <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#ffffff', lineHeight: 1.2 }}>
 {currentPriceEgp
 ? `~ ${currentPriceEgp.toFixed(0)} ${isAr ? 'ج.م': 'EGP'}`
 : isAr
 ? 'حسب العبوة'
 : 'See Packages'}
 </div>
 {minB && maxB && minB < maxB && (
 <div
 style={{
 fontSize: '0.72rem',
 color: '#ecfdf5',
 background: 'rgba(255,255,255,0.14)',
 padding: '3px 9px',
 borderRadius: '999px',
 fontWeight: 700,
 }}
 >
 {isAr ? `التشغيلات: ${minB} – ${maxB} ج.م`: `Batches: ${minB}–${maxB} EGP`}
 </div>
 )}
 <div style={{ fontSize: '0.67rem', color: 'rgba(255,255,255,0.82)', marginTop: '2px', lineHeight: 1.3 }}>
 {isAr ? 'قد يختلف قليلاً حسب تاريخ تشغيلة العبوة': 'May vary slightly by batch date'}
 </div>
 <PriceSourceNote isAr={isAr} />
 </>
 );
 })()}
 {cheapestBioequivalent && (
 <button
 type="button"
 onClick={() => {
 const el = document.getElementById('dawaya-alternatives-box');
 if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start'});
 }}
 style={{
 marginTop: '6px',
 background: '#CFD29D',
 color: '#0D1F38',
 border: 'none',
 borderRadius: '999px',
 padding: '5px 12px',
 fontSize: '0.76rem',
 fontWeight: 900,
 cursor: 'pointer',
 }}
 >
 {isAr ? `بديل أوفر بسعر الوحدة (${cheapestBioequivalent.comparison.savedPct}%) `: `Cheaper per unit (${cheapestBioequivalent.comparison.savedPct}%) `}
 </button>
 )}
 </div>
 </div>

 {/* Single Unified Personal Safety Strip (No duplicate cards!) */}
 <div
 style={{
 marginTop: '16px',
 padding: '12px 16px',
 borderRadius: '14px',
 background: hasSafetyIssues ? '#fef2f2': profileAssessable ? '#f0fdf4': '#fffbeb',
 border: hasSafetyIssues ? '1.5px solid #ef4444': profileAssessable ? '1.5px solid #10b981': '1.5px solid #d97706',
 display: 'flex',
 alignItems: 'center',
 justifyContent: 'space-between',
 flexWrap: 'wrap',
 gap: '10px',
 }}
 >
 <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flex: 1 }}>
 <span style={{ fontSize: '1.3rem'}}>{hasSafetyIssues ? '': ''}</span>
 <div>
 <strong style={{ color: hasSafetyIssues ? '#991b1b': profileAssessable ? '#065f46': '#92400e', fontSize: '0.92rem', display: 'block'}}>
 {hasSafetyIssues
 ? isAr
 ? 'تنبيه أمان دوائي مع ملفك الصحي أو أدويتك المسجلة:'
 : 'Safety Alert Detected with Your Saved Health Profile:'
 : !profileAssessable
 ? isAr
 ? 'ملفك الصحي غير مكتمل — أمان هذا الدواء بالنسبة لك غير مُقيَّم'
 : 'Your health profile is incomplete — safety for you has not been assessed'
 : isAr
 ? 'لم يُرصد تعارض مع أدويتك أو حساسيتك المسجلة — ده مش ضمان أمان'
 : 'No conflict found with your recorded medications or allergies — not a safety guarantee'}
 </strong>
 {hasSafetyIssues && combinedSafetyLines.length > 0 ? (
 <ul style={{ margin: '4px 0 0', paddingInlineStart: '18px', color: '#991b1b', fontSize: '0.82rem', fontWeight: 700 }}>
 {combinedSafetyLines.slice(0, 3).map((line, i) => (
 <li key={i}>{line}</li>
 ))}
 </ul>
 ) : (
 <span className="small muted">
 {isAr
 ? profileAssessable
 ? 'الفحص بيقارن بالبيانات المسجلة في ملفك بس؛ أي حساسية أو دواء أو حالة مش مسجلة مش هتظهر في النتيجة. اسأل الصيدلي قبل الاستخدام.'
 : 'أكمل ملفك الصحي (الحساسية، أدويتك الحالية، حالتك الصحية وطبيعة عملك) عشان نقدر نقارن الدواء ببياناتك. لحد ما تكمله، مفيش نتيجة أمان.'
 : profileAssessable
 ? 'This check only compares against data recorded in your profile; anything not recorded will not appear. Ask a pharmacist before use.'
 : 'Complete your health profile (allergies, current medicines, conditions, occupation) so this medicine can be compared with your data. Until then there is no safety result.'}
 </span>
 )}
 </div>
 </div>
 <Link
 to="/health-profile"
 className="btn small ghost"
 style={{
 borderRadius: '999px',
 borderColor: hasSafetyIssues ? '#dc2626': profileAssessable ? '#059669': '#d97706',
 color: hasSafetyIssues ? '#991b1b': profileAssessable ? '#065f46': '#92400e',
 fontWeight: 800,
 }}
 >
 {isAr ? 'ملفي الصحي ': 'My Profile '}
 </Link>
 </div>

 {/* Streamlined Primary Action Bar */}
 <div
 style={{
 marginTop: '14px',
 paddingTop: '14px',
 borderTop: '1px solid var(--line, #e2e8f0)',
 display: 'flex',
 flexWrap: 'wrap',
 gap: '8px',
 }}
 >
 <button
 type="button"
 className="btn small"
 style={{ background: '#0D1F38', borderColor: '#0D1F38', color: '#ffffff', fontWeight: 900 }}
 onClick={handleAddCurrentMedication}
 >
 {isAr ? 'أضف لأدويتي الحالية': 'Add to My Medications'}
 </button>

 <button
 type="button"
 className="btn small"
 style={{ background: '#0a6b4e', borderColor: '#0a6b4e', color: '#ffffff', fontWeight: 900 }}
 onClick={() => {
 const el = document.getElementById('dawaya-dose-calibrator-box');
 if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center'});
 }}
 >
 {isAr ? 'ضبط مواعيد الجرعات والمنبه': 'Calibrate Dose Schedule'}
 </button>

 {dawayaEquivalents.length > 0 && (
 <button
 type="button"
 className="btn small ghost"
 style={{ borderColor: '#0a6b4e', color: '#0a6b4e', fontWeight: 900 }}
 onClick={() => {
 const el = document.getElementById('dawaya-alternatives-box');
 if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start'});
 }}
 >
 {isAr ? `البدائل والمثائل (${dawayaEquivalents.length})`: `Alternatives (${dawayaEquivalents.length})`}
 </button>
 )}

 <a
 href={whatsappOrderUrl}
 target="_blank"
 rel="noopener noreferrer"
 className="btn small"
 style={{ background: '#16a34a', borderColor: '#16a34a', color: '#ffffff', fontWeight: 900 }}
 >
 {isAr ? 'اطلب عبر واتساب': 'Order via WhatsApp'}
 </a>

 <button
 type="button"
 className="btn small ghost"
 onClick={() => {
 setActiveBottomTab('order_pharmacy');
 window.setTimeout(() => {
 const el = document.getElementById('dawaya-bottom-tabs-section');
 if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start'});
 }, 50);
 }}
 >
 {isAr ? 'اطلب من صيدلية قريبة': 'Find Nearby Pharmacy'}
 </button>

 <button
 type="button"
 className="btn small ghost"
 onClick={handleToggleWatchlist}
 style={inWatchlist ? { background: '#0a6b4e', color: '#fff', borderColor: '#0a6b4e'} : { borderColor: '#d97706', color: '#b45309'}}
 >
 {inWatchlist ? ''+ (isAr ? 'قيد المتابعة ': 'Watching ') : ''+ (isAr ? 'أبلغني عند التوفر': 'Notify If Available')}
 </button>
 </div>
 </header>

 {/* ══════════════════════════════════════════════════════════════════════════
 BLOCK 2: DEDICATED ALTERNATIVES & BIOEQUIVALENT GENERICS BOX
 ══════════════════════════════════════════════════════════════════════════ */}
 {dawayaEquivalents.length === 0 && differentFormAlternatives.length === 0 && commercialPackages.length === 0 && (
 <section
 id="dawaya-alternatives-box"
 className="card"
 style={{ scrollMarginTop: '80px', borderRadius: '24px', border: '1px solid #e8ecf1', background: '#ffffff', padding: '22px 20px' }}
 >
 <h2 style={{ margin: '0 0 6px', fontSize: '1.28rem', color: '#0D1F38', fontWeight: 900 }}>
 {isAr ? 'البدائل المتاحة' : 'Available Alternatives'}
 </h2>
 <p className="small muted" style={{ margin: 0, lineHeight: 1.8 }}>
 {isAr
 ? 'لا يوجد بديل مطابق تمامًا ولا مستحضر آخر بنفس المادة الفعالة مسجل لهذا الدواء في سجل دوايا حتى الآن. لا تستبدله من نفسك، واسأل الصيدلي أو الطبيب.'
 : 'No exact equivalent and no other same-ingredient product is recorded for this medicine in DAWAYA yet. Do not substitute it yourself; ask your pharmacist or doctor.'}
 </p>
 </section>
 )}
 {(dawayaEquivalents.length > 0 || differentFormAlternatives.length > 0 || commercialPackages.length > 0) && (
 <section
 id="dawaya-alternatives-box"
 className="card"
 style={{
 scrollMarginTop: '80px',
 borderRadius: '24px',
 border: '1px solid #e8ecf1',
 background: '#ffffff',
 padding: '22px 20px',
 boxShadow: '0 14px 34px rgba(13, 33, 66, 0.06)',
 }}
 >
 {/* Header of Alternatives Box */}
 <div
 style={{
 display: 'flex',
 justifyContent: 'space-between',
 alignItems: 'flex-start',
 flexWrap: 'wrap',
 gap: '12px',
 marginBottom: '16px',
 }}
 >
 <div>
 <span
 style={{
 display: 'inline-block',
 background: '#f6f0e2',
 color: '#8a764f',
 border: '1px solid #eee3cb',
 padding: '4px 12px',
 borderRadius: '999px',
 fontSize: '0.76rem',
 fontWeight: 900,
 marginBottom: '6px',
 }}
 >
 {isAr ? 'البدائل بنفس المادة الفعالة — حسب بيانات السجل': 'Same-Ingredient Alternatives — Per Catalogue Record'}
 </span>
 <h2 style={{ margin: 0, fontSize: '1.28rem', color: '#0D1F38', fontWeight: 900 }}>
 {isAr
 ? 'البدائل المتاحة'
 : 'Available Alternatives'}
 </h2>
 <p className="small muted"style={{ margin: '4px 0 0'}}>
 {dawayaEquivalents.length > 0
 ? isAr
 ? 'المثائل التالية بنفس المادة الفعالة والتركيز والشكل الدوائي وطريق الاستخدام حسب سجل دوايا، مرتبة بسعر الوحدة (لا بسعر العبوة) لأن أحجام العبوات تختلف. الاستبدال قرار الصيدلي أو الطبيب:'
 : 'The equivalents below share the active ingredient, strength, dosage form and route in the DAWAYA record, sorted by unit price (not pack price) because pack sizes differ. Substitution is your pharmacist’s or doctor’s decision:'
 : isAr
 ? 'لا يوجد في سجل دوايا بديل مطابق تمامًا لهذا المستحضر في المادة الفعالة والتركيز والشكل الدوائي وطريق الاستخدام. ما يظهر بالأسفل — إن وُجد — نفس المادة الفعالة فقط بتركيز أو شكل مختلف، وليس بديلًا تلقائيًا. الاستبدال قرار الصيدلي أو الطبيب:'
 : 'The DAWAYA record has no exact equivalent for this product matching active ingredient, strength, dosage form and route. Anything listed below shares only the active ingredient at a different strength or form and is not an automatic substitute. Substitution is your pharmacist’s or doctor’s decision:'}
 </p>
 </div>

 <Link
 to={`/cost-saver?q=${encodeURIComponent(dawayaRecord?.brandNameEn || name)}`}
 className="btn small"
 style={{
 background: '#0D1F38',
 color: '#CFD29D',
 borderRadius: '12px',
 fontWeight: 900,
 whiteSpace: 'nowrap',
 }}
 >
 {isAr ? 'مقارنة الروشتة الكاملة في حاسبة التوفير ': 'Open Full Cost Saver '}
 </Link>
 </div>

 {/* Cheapest Bioequivalent Spotlight Banner inside the Box */}
 {cheapestBioequivalent && (
 <div
 style={{
 background: '#0d1f38',
 color: '#ffffff',
 borderRadius: '18px',
 padding: '14px 18px',
 marginBottom: '16px',
 display: 'flex',
 justifyContent: 'space-between',
 alignItems: 'center',
 flexWrap: 'wrap',
 gap: '12px',
 border: '1px solid rgba(216,199,165,0.45)',
 }}
 >
 <div style={{ display: 'flex', alignItems: 'center', gap: '12px'}}>
 <span
 style={{
 width: '44px',
 height: '44px',
 borderRadius: '12px',
 background: '#CFD29D',
 color: '#0D1F38',
 display: 'inline-flex',
 alignItems: 'center',
 justifyContent: 'center',
 fontSize: '1.35rem',
 fontWeight: 900,
 flexShrink: 0,
 }}
 >
 
 </span>
 <div>
 <div style={{ fontSize: '0.78rem', color: '#a7f3d0', fontWeight: 800 }}>
 {isAr
 ? `الأوفر بسعر الوحدة — توفير ${cheapestBioequivalent.comparison.savedPct}% للوحدة (${formatUnitPrice(cheapestBioequivalent.comparison.alternativeUnitPrice, cheapestBioequivalent.comparison.kind, true)} بدلاً من ${formatUnitPrice(cheapestBioequivalent.comparison.targetUnitPrice, cheapestBioequivalent.comparison.kind, true)})`
 : `Cheapest per unit — ${cheapestBioequivalent.comparison.savedPct}% less per unit (${formatUnitPrice(cheapestBioequivalent.comparison.alternativeUnitPrice, cheapestBioequivalent.comparison.kind, false)} vs ${formatUnitPrice(cheapestBioequivalent.comparison.targetUnitPrice, cheapestBioequivalent.comparison.kind, false)})`}
 </div>
 <strong style={{ fontSize: '1.05rem', color: '#ffffff', display: 'block'}}>
 {isAr ? cheapestBioequivalent.item.a || cheapestBioequivalent.item.n : cheapestBioequivalent.item.n}{''}
 <span style={{ color: '#CFD29D', fontSize: '0.9rem'}}>
 ({cheapestBioequivalent.item.p?.toFixed(2)} {isAr ? 'ج.م' : 'EGP'} / {cheapestBioequivalent.comparison.alternativeCount}{cheapestBioequivalent.comparison.kind === 'ml' ? (isAr ? ' مل' : ' ml') : (isAr ? ' وحدة' : ' units')} — {isAr ? `ما يعادل عبوتك (${cheapestBioequivalent.comparison.targetCount}) يكلف` : `the same ${cheapestBioequivalent.comparison.targetCount} would cost`} {cheapestBioequivalent.comparison.equivalentAlternativePrice.toFixed(2)} {isAr ? 'ج.م بدلاً من' : 'EGP vs'} {cheapestBioequivalent.currentPrice.toFixed(2)} {isAr ? 'ج.م' : 'EGP'})
 </span>
 </strong>
 </div>
 </div>
 <Link
 to={`/medicine/${cheapestBioequivalent.item.i}`}
 className="btn small"
 style={{
 background: '#10b981',
 color: '#ffffff',
 border: 'none',
 borderRadius: '999px',
 fontWeight: 900,
 }}
 >
 {isAr ? 'فتح صفحة البديل الأوفر ': 'View Cheapest-per-Unit Generic '}
 </Link>
 </div>
 )}

 {/* Sleek Card Grid of Alternatives */}
 {dawayaEquivalents.length === 0 && (
 <div
 role="note"
 style={{
 background: '#fffbeb',
 border: '1px solid #fde68a',
 borderRadius: '14px',
 padding: '12px 14px',
 marginBottom: '4px',
 color: '#92400e',
 fontWeight: 700,
 fontSize: '0.88rem',
 lineHeight: 1.7,
 }}
 >
 {isAr
 ? 'لا يوجد بديل مطابق تمامًا مسجل لهذا الدواء حتى الآن — لا تستبدله بمستحضر مختلف الشكل أو التركيز من نفسك، واسأل الصيدلي.'
 : 'No exact equivalent is recorded for this medicine yet — do not substitute a different form or strength yourself; ask your pharmacist.'}
 </div>
 )}
 {dawayaEquivalents.length > 0 ? (
 <div
 style={{
 display: 'grid',
 gridTemplateColumns: '1fr',
 gap: '0',
 }}
 >
 {dawayaEquivalents.map((eq, idx) => {
 const comparison = idxItemSync
 ? compareUnitPrices(
 { priceEgp: currentPriceEgp, packText: `${idxItemSync.n} ${idxItemSync.a}` },
 { priceEgp: eq.p, packText: `${eq.n} ${eq.a}` }
 )
 : null;
 const eqUnit = unitPriceOf({ priceEgp: eq.p, packText: `${eq.n} ${eq.a}` });
 const isCheaper = Boolean(comparison && comparison.savedPerUnit > 0);
 const savedPercent = isCheaper && comparison ? comparison.savedPct : 0;

 return (
 <div
 key={eq.i}
 style={{
 background: '#ffffff',
 border: 'none', borderBottom: '1px solid #eef1f5', borderRadius: '0',
 padding: '14px 16px',
 display: 'flex',
 flexDirection: 'column',
 justifyContent: 'space-between',
 gap: '10px',
 boxShadow: '0 4px 12px rgba(13, 31, 56, 0.04)',
 }}
 >
 <div>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginBottom: '6px'}}>
 <span
 style={{
 fontSize: '0.7rem',
 fontWeight: 900,
 padding: '2px 9px',
 borderRadius: '999px',
 background: isCheaper ? '#dcfce7': '#f1f5f9',
 color: isCheaper ? '#166534': '#475569',
 border: isCheaper ? '1px solid #86efac': '1px solid #cbd5e1',
 }}
 >
 {isCheaper
 ? isAr
 ? `أوفر بسعر الوحدة (${savedPercent}%)`
 : `Cheaper per unit (${savedPercent}%)`
 : comparison
 ? isAr
 ? 'نفس المادة والتركيز والشكل'
 : 'Same Ingredient, Strength & Form'
 : isAr
 ? 'حجم العبوة غير مذكور — لا مقارنة سعر'
 : 'Pack size not stated — no price comparison'}
 </span>

 <span
 style={{
 background: '#0D1F38',
 color: '#CFD29D',
 padding: '3px 10px',
 borderRadius: '999px',
 fontSize: '0.8rem',
 fontWeight: 900,
 whiteSpace: 'nowrap',
 }}
 >
 {eq.p ? `${eq.p.toFixed(2)} ${isAr ? 'ج.م': 'EGP'}`: '—'}
 </span>
 </div>

 <strong style={{ fontSize: '1rem', color: '#0D1F38', display: 'block', lineHeight: 1.35 }}>
 {isAr ? eq.a || eq.n : eq.n}
 </strong>
 <div dir="ltr"style={{ fontSize: '0.78rem', color: '#0a6b4e', fontWeight: 700, textAlign: isAr ? 'right': 'left'}}>
 {eq.n}
 </div>

 <div style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '0.76rem', color: '#475569', fontWeight: 700 }}>
 {eq.s && (
 <span style={{ background: '#f8fafc', padding: '2px 8px', borderRadius: '6px', border: '1px solid #e2e8f0'}}>
 {eq.s}
 </span>
 )}
 {eq.f && (
 <span style={{ background: '#f8fafc', padding: '2px 8px', borderRadius: '6px', border: '1px solid #e2e8f0'}}>
 {eq.f}
 </span>
 )}
 {eq.c && (
 <span style={{ background: '#f8fafc', padding: '2px 8px', borderRadius: '6px', border: '1px solid #e2e8f0'}}>
 {eq.c}
 </span>
 )}
 </div>
 <div className="small muted" style={{ marginTop: '6px' }}>
 {eqUnit
 ? isAr
 ? `عبوة ${eqUnit.size.count}${eqUnit.size.kind === 'ml' ? ' مل' : ' وحدة'} — سعر الوحدة ${formatUnitPrice(eqUnit.unitPrice, eqUnit.size.kind, true)}`
 : `Pack of ${eqUnit.size.count}${eqUnit.size.kind === 'ml' ? ' ml' : ''} — ${formatUnitPrice(eqUnit.unitPrice, eqUnit.size.kind, false)}`
 : isAr
 ? 'حجم العبوة غير مذكور في السجل، فسعر العبوة وحده لا يقارن بغيره.'
 : 'Pack size is not stated in the record, so the pack price alone is not comparable.'}
 </div>
 </div>

 <div style={{ display: 'flex', gap: '6px', paddingTop: '8px', borderTop: '1px dashed #e2e8f0'}}>
 <Link
 to={`/medicine/${eq.i}`} onMouseEnter={() => prefetchFastDawayaMedicine(eq.i)} onTouchStart={() => prefetchFastDawayaMedicine(eq.i)}
 className="btn small"
 style={{
 flex: 1,
 background: '#0a6b4e',
 borderColor: '#0a6b4e',
 color: '#ffffff',
 fontWeight: 800,
 textAlign: 'center',
 borderRadius: '10px',
 padding: '6px 10px',
 }}
 >
 {isAr ? 'عرض البديل ': 'View Generic '}
 </Link>
 <a
 href={`https://wa.me/?text=${encodeURIComponent(
 isAr
 ? `السلام عليكم، أستفسر عن توفر الدواء البديل: ${eq.a || eq.n} (${eq.n}) تركيز ${eq.s || ''}`
 : `Inquiring about generic alternative: ${eq.n} (${eq.s || ''})`
 )}`}
 target="_blank"
 rel="noopener noreferrer"
 className="btn small ghost"
 style={{
 borderRadius: '10px',
 padding: '6px 10px',
 borderColor: '#16a34a',
 color: '#15803d',
 fontWeight: 800,
 }}
 title={isAr ? 'اطلب هذا البديل عبر واتساب': 'Order via WhatsApp'}
 >
 
 </a>
 </div>
 </div>
 );
 })}
 </div>
 ) : (
 <div
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fill, minmax(255px, 1fr))',
 gap: '12px',
 }}
 >
 {commercialPackages.map((pkg) => (
 <div
 key={pkg.productId}
 style={{
 background: '#ffffff',
 borderRadius: '16px',
 border: '1.5px solid #cbd5e1',
 padding: '14px 16px',
 display: 'flex',
 flexDirection: 'column',
 justifyContent: 'space-between',
 gap: '8px',
 }}
 >
 <div>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px'}}>
 <span className="small muted">{pkg.manufacturer}</span>
 <span style={{ background: '#0D1F38', color: '#CFD29D', padding: '2px 9px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 900 }}>
 {pkg.priceEgp ? `${pkg.priceEgp.toFixed(2)} ${isAr ? 'ج.م': 'EGP'}`: '—'}
 </span>
 </div>
 <strong style={{ fontSize: '0.98rem', color: '#0D1F38', display: 'block'}}>
 {isAr ? pkg.tradeNameAr : pkg.tradeNameEn}
 </strong>
 <div className="small muted">
 {pkg.strength} • {pick(pkg.dosageFormLabel, lang)}
 </div>
 </div>
 </div>
 ))}
 </div>
 )}

 {differentFormAlternatives.length > 0 && (
 <div style={{ marginTop: '18px', borderTop: '1px dashed #cbd5e1', paddingTop: '14px' }}>
 <h3 style={{ margin: '0 0 4px', fontSize: '1rem', color: '#92400e' }}>
 {isAr
 ? `نفس المادة الفعالة بتركيز أو شكل مختلف (${differentFormAlternatives.length}) — ليست بديلاً تلقائياً`
 : `Same Ingredient, Different Strength or Form (${differentFormAlternatives.length}) — Not an Automatic Substitute`}
 </h3>
 <p className="small muted" style={{ margin: '0 0 10px' }}>
 {isAr
 ? 'هذه المستحضرات تشترك في المادة الفعالة فقط؛ التركيز أو الشكل الدوائي أو طريق الاستخدام مختلف (مثل النقط أو الحقن بدل الأقراص)، فلا تُستبدل دون ضبط الجرعة مع الطبيب أو الصيدلي، ولا تُقارن أسعارها بسعر هذا الدواء.'
 : 'These share only the active ingredient; strength, dosage form or route differs (for example drops or injections instead of tablets), so they must not be substituted without dose adjustment by a doctor or pharmacist, and their prices are not compared with this medicine.'}
 </p>
 <div style={{ display: 'flex', flexDirection: 'column' }}>
 {differentFormAlternatives.map((eq) => (
 <Link
 key={eq.i}
 to={`/medicine/${eq.i}`} onMouseEnter={() => prefetchFastDawayaMedicine(eq.i)} onTouchStart={() => prefetchFastDawayaMedicine(eq.i)}
 style={{ fontWeight: 700, textDecoration: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '13px 2px', borderBottom: '1px solid #eef1f5', color: '#142a4a' }}
 >
 {isAr ? eq.a || eq.n : eq.n}
 {eq.s ? ` — ${eq.s}` : ''}
 {eq.f ? ` (${eq.f})` : ''}
 <span style={{ color: '#0d2142', fontWeight: 900, whiteSpace: 'nowrap' }}>{eq.p ? `${eq.p.toFixed(2)} ${isAr ? 'ج.م' : 'EGP'}` : '—'}</span>
 </Link>
 ))}
 </div>
 </div>
 )}
 </section>
 )}

 {/* ══════════════════════════════════════════════════════════════════════════
 BLOCK 3: SIMPLIFIED PATIENT GUIDE + PILL/MEAL/WATER RULES + 7 CONDITIONS
 ══════════════════════════════════════════════════════════════════════════ */}
 <section
 className="card stack"
 style={{
 borderRadius: '22px',
 border: '1.5px solid #cbd5e1',
 padding: '22px',
 gap: '16px',
 }}
 >
 <div>
 <span className="badge"style={{ background: '#0a6b4e', color: '#fff', fontWeight: 800, marginBottom: '6px'}}>
 {isAr ? 'الخلاصة الطبية المبسطة للمريض': 'Simplified Patient Guide'}
 </span>
 <h2 style={{ margin: 0, fontSize: '1.22rem', color: 'var(--ink, #0D1F38)'}}>
 {isAr ? `كل ما يهمك عن (${name}) في 4 نقاط واضحة:`: `Essential Guide for (${name}) in 4 Simple Points:`}
 </h2>
 </div>

 {/* 4 Simple Answers Grid */}
 <div className="grid">
 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint, #f8fafc)', border: '1px solid var(--line, #e2e8f0)', borderInlineStart: '1px solid #e3e8ef'}}>
 <b style={{ color: 'var(--ink, #0D1F38)', fontSize: '0.94rem', display: 'block', marginBottom: '4px'}}>
 1. {isAr ? 'الدواء ده بيعالج إيه بالظبط؟': '1. What is this medicine used for?'}
 </b>
 <p className="small"style={{ margin: 0, lineHeight: 1.6 }}>
 {uses || (isAr ? m.approvedUses.ar : m.approvedUses.en)}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint, #f8fafc)', border: '1px solid var(--line, #e2e8f0)', borderInlineStart: '4px solid #0284c7'}}>
 <b style={{ color: 'var(--ink, #0D1F38)', fontSize: '0.94rem', display: 'block', marginBottom: '4px'}}>
 2. {isAr ? 'آخده إمتى وإزاي؟ (قبل ولا بعد الأكل؟)': '2. When and how should I take it?'}
 </b>
 <p className="small"style={{ margin: 0, lineHeight: 1.6 }}>
 {splitMeal ? `${isAr ? splitMeal.mealTitleAr : splitMeal.mealTitleEn} — ` : ''}{isAr ? m.dosingReference.ar : m.dosingReference.en}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint, #f8fafc)', border: '1px solid var(--line, #e2e8f0)', borderInlineStart: '4px solid #d97706'}}>
 <b style={{ color: '#b45309', fontSize: '0.94rem', display: 'block', marginBottom: '4px'}}>
 3. {isAr ? 'لو نسيت الجرعة.. أتصرف إزاي؟': '3. What if I miss a dose?'}
 </b>
 <p className="small"style={{ margin: 0, lineHeight: 1.6 }}>
 {isAr
 ? 'لو تذكرتها قبل موعد الجرعة التالية بعدة ساعات خذها فوراً؛ أما إذا اقترب موعد الجرعة القادمة فتجاوز المنسية ولا تضاعف الجرعة أبداً.'
 : 'Take as soon as you remember unless your next dose is near. Never double the dose.'}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint, #f8fafc)', border: '1px solid var(--line, #e2e8f0)', borderInlineStart: '1px solid #e3e8ef'}}>
 <b style={{ color: '#991b1b', fontSize: '0.94rem', display: 'block', marginBottom: '4px'}}>
 4. {isAr ? 'موانع الاستخدام والتحذيرات الهامة:': '4. Who should avoid this medicine?'}
 </b>
 <p className="small"style={{ margin: 0, lineHeight: 1.6 }}>
 {isAr ? m.contraindications.ar : m.contraindications.en}
 </p>
 </div>
 </div>

 {/* Compact Administration & Precautions Strip (Pill Splitting + Hydration + Rebound) */}
 <div
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
 gap: '10px',
 }}
 >
 {splitMeal && (
 <div
 style={{
 padding: '12px 14px',
 borderRadius: '14px',
 background: splitMeal.splittingStatus === 'forbidden_sr_ec'|| splitMeal.splittingStatus === 'capsule_no_open'? '#fef2f2': splitMeal.splittingStatus === 'unknown_check_leaflet'? '#fffbeb': '#f0fdf4',
 border: splitMeal.splittingStatus === 'forbidden_sr_ec'|| splitMeal.splittingStatus === 'capsule_no_open'? '1px solid #fca5a5': splitMeal.splittingStatus === 'unknown_check_leaflet'? '1px solid #fcd34d': '1px solid #86efac',
 }}
 >
 <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#0a6b4e', marginBottom: '2px'}}>
 {splitMeal.splittingBadgeAr}
 </div>
 <strong style={{ fontSize: '0.88rem', color: '#0D1F38', display: 'block'}}>
 {isAr ? splitMeal.splittingTitleAr : splitMeal.splittingTitleEn}
 </strong>
 <span className="small muted">{isAr ? splitMeal.splittingReasonAr : splitMeal.splittingReasonEn}</span>
 </div>
 )}

 {hydrationReq && (
 <div
 style={{
 padding: '12px 14px',
 borderRadius: '14px',
 background: '#f0f9ff',
 border: '1px solid #bae6fd',
 }}
 >
 <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#0369a1', marginBottom: '2px'}}>
 {isAr ? 'إرشاد شرب الماء مع الجرعة': 'Hydration Rule'}
 </div>
 <strong style={{ fontSize: '0.88rem', color: '#0D1F38', display: 'block'}}>
 {isAr ? hydrationReq.titleAr : hydrationReq.titleEn}
 </strong>
 <span className="small muted">{isAr ? hydrationReq.reasonAr : hydrationReq.reasonEn}</span>
 </div>
 )}

 {reboundAlert && (
 <div
 style={{
 padding: '12px 14px',
 borderRadius: '14px',
 background: '#fffbeb',
 border: '1px solid #fde68a',
 }}
 >
 <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#b45309', marginBottom: '2px'}}>
 {reboundAlert.badgeAr}
 </div>
 <strong style={{ fontSize: '0.88rem', color: '#92400e', display: 'block'}}>
 {isAr ? reboundAlert.categoryTitleAr : reboundAlert.categoryTitleEn}
 </strong>
 <span className="small muted">{isAr ? reboundAlert.safeDiscontinuationAr : reboundAlert.safeDiscontinuationEn}</span>
 </div>
 )}
 </div>

 {belowFoldReady && (
 <Suspense fallback={null}>
 <MedicineDriverAndInjectionBanner
 medicineNameAr={dawayaRecord?.brandNameAr || name}
 medicineNameEn={dawayaRecord?.brandNameEn || m.genericName.en || name}
 genericName={dawayaRecord?.genericName || m.activeIngredients.en}
 dosageForm={dawayaRecord?.dosageForm}
 isAr={isAr}
 />
 </Suspense>
 )}

 {/* 7-Condition safety matrix: three states, each backed by a leaflet sentence */}
 {dawayaRecord && (() => {
 const states = resolveSafetyStates(dawayaRecord);
 const rows = SAFETY_CONDITIONS.map((c) => ({ ...c, state: states[c.key] as SafetyState }));
 const verdicts = rows.filter((r) => r.state !== 'undeclared');
 const subs = ((dawayaRecord as unknown as { safetySubstances?: string[] }).safetySubstances || []).filter(Boolean);
 const tone = (st: SafetyState) =>
 st === 'not_safe'
 ? { bg: 'rgba(220, 38, 38, 0.08)', border: '1.5px solid #ef4444', text: '#b91c1c' }
 : st === 'caution'
 ? { bg: 'rgba(217, 119, 6, 0.10)', border: '1.5px solid #d97706', text: '#b45309' }
 : st === 'safe'
 ? { bg: 'rgba(22, 163, 74, 0.08)', border: '1.5px solid #16a34a', text: '#15803d' }
 : { bg: 'var(--tint, #f8fafc)', border: '1px solid var(--line, #e2e8f0)', text: '#64748b' };
 const residualOnly = Boolean((dawayaRecord as unknown as { safetyResidual?: boolean }).safetyResidual);
 const label = (st: SafetyState) =>
 st === 'not_safe'
 ? isAr ? 'تحذير في النشرة': 'Leaflet warns'
 : st === 'caution'
 ? isAr ? 'بحذر': 'Caution'
 : st === 'safe'
 ? isAr ? 'النشرة لا تمنع': 'Leaflet does not contraindicate'
 : residualOnly
 ? isAr ? 'مفيش مصدر يحكم': 'No source speaks'
 : isAr ? 'غير معلن': 'Undeclared';
 const evidenceFor = (cond: string) =>
 subs
 .map((name) => {
 const rec = safetyEvidence?.[name]?.[cond];
 if (!rec) return null;
 return { substance: name, state: rec[0] as SafetyState, text: rec[1], source: rec[2] };
 })
 .filter(Boolean) as { substance: string; state: SafetyState; text: string; source: string }[];
 return (
 <div style={{ paddingTop: '10px', borderTop: '1px solid var(--line, #e2e8f0)'}}>
 <strong style={{ fontSize: '0.92rem', color: 'var(--ink, #0D1F38)', display: 'block', marginBottom: '8px'}}>
 {isAr ? 'موقف الدواء مع الحالات الصحية الـ 7 الخاصة:': '7-Condition Clinical Status:'}
 </strong>
 <div
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
 gap: '8px',
 }}
 >
 {rows.map((w) => {
 const t = tone(w.state);
 return (
 <div
 key={w.key}
 style={{
 padding: '8px 10px',
 borderRadius: '10px',
 background: t.bg,
 border: t.border,
 display: 'flex',
 alignItems: 'center',
 gap: '6px',
 }}
 >
 <span style={{ fontSize: '1.15rem'}}><Icon name={glyphName(w.icon)} size={18} style={{ verticalAlign: '-0.15em', marginInlineEnd: 4 }} /></span>
 <div>
 <div style={{ fontWeight: 800, fontSize: '0.78rem'}}>{isAr ? w.ar : w.en}</div>
 <div style={{ fontSize: '0.7rem', fontWeight: 800, color: t.text}}>{label(w.state)}</div>
 </div>
 </div>
 );
 })}
 </div>
 <p
 className="small muted"
 style={{ margin: '8px 0 0', fontSize: '0.72rem', lineHeight: 1.5 }}
 >
 {isAr
 ? residualOnly
 ? '«مفيش مصدر يحكم» تعني أننا لم نجد في نشرة الدواء الرسمية نصاً يحكم على هذه الحالة، وليست تأكيداً بأنه آمن فيها.'
 : '«غير معلن» تعني أننا لم نجد في نشرة الدواء الرسمية نصاً يحكم على هذه الحالة، وليست تأكيداً بأنه آمن فيها.'
 : 'Undeclared means the official medicine leaflet has no sentence that rules on this condition. It is not a statement that it is safe in that condition.'}
 </p>
 {subs.length > 0 && (
 <div style={{ marginTop: '8px'}}>
 <button
 type="button"
 onClick={() => setSafetyEvidenceOpen((v) => !v)}
 style={{
 border: '1px solid var(--line, #e2e8f0)',
 background: 'var(--tint, #f8fafc)',
 borderRadius: '10px',
 padding: '6px 12px',
 fontSize: '0.75rem',
 fontWeight: 800,
 cursor: 'pointer',
 color: 'var(--ink, #0D1F38)',
 }}
 >
 {safetyEvidenceOpen
 ? isAr ? 'إخفاء الأدلة': 'Hide evidence'
 : isAr ? 'إظهار الأدلة (نص النشرة والمصدر)': 'Show evidence (leaflet sentence and source)'}
 </button>
 {safetyEvidenceOpen && (
 <div style={{ marginTop: '8px', display: 'grid', gap: '8px'}}>
 {safetyEvidenceLoading && (
 <span className="small muted">{isAr ? 'جارٍ تحميل الأدلة…': 'Loading evidence…'}</span>
 )}
 {!safetyEvidenceLoading && verdicts.length === 0 && (
 <p className="small muted" style={{ fontSize: '0.72rem', margin: 0 }}>
 {isAr
 ? 'لا يوجد حكم مسجل لأي من الحالات السبع لهذا الدواء. السبب المسجل لكل حالة معروض أدناه.'
 : 'No verdict is recorded for any of the seven conditions for this medicine. The recorded reason for each condition is shown below.'}
 </p>
 )}
 {rows.map((w) => {
 const items = evidenceFor(w.key);
 if (!items.length) return null;
 return (
 <div
 key={w.key}
 style={{ border: '1px solid var(--line, #e2e8f0)', borderRadius: '10px', padding: '8px 10px'}}
 >
 <div style={{ fontWeight: 800, fontSize: '0.76rem', marginBottom: '4px'}}>
 {(isAr ? w.ar : w.en) + ' — ' + label(w.state)}
 </div>
 {items.map((it, idx) => (
 <div key={idx} style={{ fontSize: '0.72rem', lineHeight: 1.5, marginBottom: '4px'}}>
 <span style={{ fontWeight: 700}}>{it.substance}</span>
 {it.state === 'undeclared' ? <span>{': ' + it.text}</span> : <span>{': «' + it.text + '»'}</span>}
 {it.source && (
 <a href={it.source} target="_blank" rel="noreferrer" style={{ marginInlineStart: '4px'}}>
 {isAr ? 'المصدر': 'source'}
 </a>
 )}
 </div>
 ))}
 </div>
 );
 })}
 </div>
 )}
 </div>
 )}
 </div>
 );
 })()}
 </section>

 {/* ══════════════════════════════════════════════════════════════════════════
 BLOCK 4: INTERACTIVE DOSE & CLOCK TIME CALIBRATOR
 ══════════════════════════════════════════════════════════════════════════ */}
 <section
 id="dawaya-dose-calibrator-box"
 className="card"
 style={{
 scrollMarginTop: '80px',
 borderRadius: '20px',
 border: '1px solid #e3e8ef',
 background: '#ffffff',
 padding: '18px 20px',
 }}
 >
 <div className="row wrapRow"style={{ justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '6px'}}>
 <div>
 <strong style={{ color: '#0D1F38', fontSize: '1.05rem', display: 'block'}}>
 {isAr ? `معايرة مواعيد جرعات (${name}) وتفعيل المنبه اليومي`: `Calibrate Dose Schedule & Alarms for (${name})`}
 </strong>
 <span className="small muted">
 {isAr
 ? 'اختر عدد المرات في اليوم وعدّل ساعات التنبيه لتفعيلها في جدولك ومنبه الموبايل بضغطة واحدة:'
 : 'Select how many times per day you take this medicine and customize your exact clock hours:'}
 </span>
 </div>
 <button
 type="button"
 className="btn small"
 style={{
 background: '#0d1f38',
 color: '#ffffff',
 fontWeight: 900,
 borderRadius: '12px',
 border: 'none',
 }}
 onClick={() => handleActivateCalibratedSchedule()}
 >
 {isAr ? 'حفظ وتفعيل المواعيد في جدولي': 'Save & Activate Schedule'}
 </button>
 </div>

 {belowFoldReady && (
 <Suspense fallback={null}>
 <SmartDoseTimeCalibrator
 medicineName={dawayaRecord?.brandNameEn || m.genericName.en || name}
 frequency={calFrequency}
 doseTimes={calDoseTimes}
 isAr={isAr}
 onChange={(nextFreq, nextTimes, suggestedDose, suggestedDur) => {
 setCalFrequency(nextFreq);
 setCalDoseTimes(nextTimes);
 if (suggestedDose && !calDoseText) setCalDoseText(suggestedDose);
 if (suggestedDur) setCalDurationDays(suggestedDur);
 }}
 />
 </Suspense>
 )}
 </section>

 {/* ══════════════════════════════════════════════════════════════════════════
 BLOCK 5: ORGANIZED 3-TAB SECTION FOR PHARMACY ORDER, SCIENTIFIC LEAFLET & QR
 ══════════════════════════════════════════════════════════════════════════ */}
 <section
 id="dawaya-bottom-tabs-section"
 className="card stack"
 style={{
 scrollMarginTop: '80px',
 borderRadius: '22px',
 padding: '20px',
 gap: '16px',
 }}
 >
 <div
 role="tablist"
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
 gap: '8px',
 background: 'var(--tint, #f1f5f9)',
 padding: '6px',
 borderRadius: '16px',
 }}
 >
 <button
 type="button"
 role="tab"
 aria-selected={activeBottomTab === 'order_pharmacy'}
 onClick={() => setActiveBottomTab('order_pharmacy')}
 style={{
 padding: '10px 14px',
 borderRadius: '12px',
 border: 'none',
 background: activeBottomTab === 'order_pharmacy'? '#0D1F38': 'transparent',
 color: activeBottomTab === 'order_pharmacy'? '#ffffff': 'var(--ink, #0D1F38)',
 fontWeight: 900,
 fontSize: '0.88rem',
 cursor: 'pointer',
 }}
 >
 {isAr ? 'طلب الدواء من الصيدليات': 'Order from Pharmacies'}
 </button>

 <button
 type="button"
 role="tab"
 aria-selected={activeBottomTab === 'scientific_monograph'}
 onClick={() => setActiveBottomTab('scientific_monograph')}
 style={{
 padding: '10px 14px',
 borderRadius: '12px',
 border: 'none',
 background: activeBottomTab === 'scientific_monograph'? '#0D1F38': 'transparent',
 color: activeBottomTab === 'scientific_monograph'? '#ffffff': 'var(--ink, #0D1F38)',
 fontWeight: 900,
 fontSize: '0.88rem',
 cursor: 'pointer',
 }}
 >
 {isAr ? 'النشرة العلمية الكاملة والمصادر': 'Full Scientific Monograph'}
 </button>

 <button
 type="button"
 role="tab"
 aria-selected={activeBottomTab === 'authenticity_qr'}
 onClick={() => setActiveBottomTab('authenticity_qr')}
 style={{
 padding: '10px 14px',
 borderRadius: '12px',
 border: 'none',
 background: activeBottomTab === 'authenticity_qr'? '#0D1F38': 'transparent',
 color: activeBottomTab === 'authenticity_qr'? '#ffffff': 'var(--ink, #0D1F38)',
 fontWeight: 900,
 fontSize: '0.88rem',
 cursor: 'pointer',
 }}
 >
 {isAr ? 'علامات فحص العبوة ورمز QR': 'Package Signs & QR Code'}
 </button>
 </div>

 {activeBottomTab === 'order_pharmacy'&& (
 <div id="dawaya-order-from-pharmacy-section">
 {belowFoldReady && (
 <Suspense fallback={null}><FindMedicationPanel activeIngredientId={m.id} /></Suspense>
 )}
 </div>
 )}

 {activeBottomTab === 'scientific_monograph'&& (
 <div className="stack"style={{ gap: '14px'}}>
 {clinicalPro && (
 <div className="clinical-pro-panel"style={{ padding: '16px', borderRadius: '16px', border: '1px solid #cbd5e1'}}>
 <div className="clinical-pro-header">
 <div>
 <span className="clinical-pro-kicker">
 {tr(lang, 'مرجع الأطباء والصيادلة الإكلينيكي', 'Physician & Clinical Pharmacist Reference')}
 </span>
 <h3 style={{ margin: '4px 0 0'}}>
 {tr(
 lang,
 `الخصائص الفارماكولوجية الدقيقة (${name})`,
 `Clinical Pharmacology & PK/PD (${name})`
 )}
 </h3>
 </div>
 {ingMeta && <code className="clinical-atc-pill">ATC: {ingMeta.atcCode}</code>}
 </div>

 <div className="clinical-pkpd-grid"style={{ marginTop: '10px'}}>
 <div className="clinical-pkpd-card">
 <span className="pkpd-label">{tr(lang, 'فترة نصف العمر (Half-Life)', 'Elimination Half-Life')}</span>
 <strong className="pkpd-val"dir="ltr">{clinicalPro.pkpd.halfLife}</strong>
 </div>
 <div className="clinical-pkpd-card">
 <span className="pkpd-label">{tr(lang, 'الإتاحة الحيوية (Bioavailability)', 'Oral Bioavailability')}</span>
 <strong className="pkpd-val"dir="ltr">{clinicalPro.pkpd.bioavailability}</strong>
 </div>
 <div className="clinical-pkpd-card">
 <span className="pkpd-label">{tr(lang, 'الارتباط ببروتين البلازما', 'Protein Binding')}</span>
 <strong className="pkpd-val"dir="ltr">{clinicalPro.pkpd.proteinBinding}</strong>
 </div>
 <div className="clinical-pkpd-card">
 <span className="pkpd-label">{tr(lang, 'مؤشر الفعالية (PK/PD Driver)', 'PK/PD Target Driver')}</span>
 <strong className="pkpd-val">{pick(clinicalPro.pkpd.pkpdDriver, lang)}</strong>
 </div>
 </div>
 </div>
 )}

 {ingMeta && (
 <Suspense fallback={null}>
 <Mechanism3DViewer
 medicineId={m.id}
 medicineTitle={pick(m.genericName, lang)}
 scientificName={pick(m.activeIngredients, 'en')}
 />
 </Suspense>
 )}

 {displayOrder.filter((f) => FIELD_LABELS[f]).map((f) => {
 const v = pick(m[f], lang);
 if (!v) return null;
 return (
 <div
 key={f}
 style={{
 padding: '14px 16px',
 borderRadius: '14px',
 background: 'var(--tint, #f8fafc)',
 border: '1px solid var(--line, #e2e8f0)',
 }}
 >
 <h3 style={{ margin: '0 0 6px', fontSize: '1rem', color: 'var(--ink, #0D1F38)'}}>
 {pick(FIELD_LABELS[f], lang)}
 </h3>
 <p className="pre"style={{ margin: 0, fontSize: '0.9rem'}}>{v}</p>
 </div>
 );
 })}

 <div style={{ padding: '14px 16px', borderRadius: '14px', background: 'var(--tint, #f8fafc)', border: '1px solid var(--line, #e2e8f0)'}}>
 <h3 style={{ margin: '0 0 8px', fontSize: '1rem'}}>{t('sources')}</h3>
 {m.sources.length === 0 ? (
 <p className="muted"style={{ margin: 0 }}>{t('notEntered')}</p>
 ) : (
 <ul className="srclist"style={{ margin: 0 }}>
 {m.sources.map((s, i) => (
 <li key={i}>
 <a href={s.url} target="_blank"rel="noopener noreferrer">
 {s.title}
 </a>
 <div className="small muted">
 {[s.publisher, s.updated && `${t('updated')}: ${s.updated}`, s.accessed && `${t('accessed')}: ${s.accessed}`]
 .filter(Boolean)
 .join('· ')}
 </div>
 </li>
 ))}
 </ul>
 )}
 <div className="meta"style={{ marginTop: '10px'}}>
 <StatusBadge status={m.status} />
 <span>
 {t('lastReviewed')}: <b>{m.lastReviewed || '2026-10-14'}</b>
 </span>
 </div>
 </div>
 </div>
 )}

 {activeBottomTab === 'authenticity_qr'&& (
 <div className="stack"style={{ gap: '14px'}}>
 <Suspense fallback={null}>
 <EdaCounterfeitRadarCard
 medicineNameAr={dawayaRecord?.brandNameAr || name}
 medicineNameEn={dawayaRecord?.brandNameEn || m.genericName.en || name}
 genericName={dawayaRecord?.genericName || m.activeIngredients.en}
 officialBarcode={dawayaRecord?.barcode}
 isAr={isAr}
 />
 </Suspense>

 <div className="qr-top-flex"style={{ padding: '16px', borderRadius: '16px', background: 'var(--tint, #f8fafc)', border: '1px solid var(--line, #e2e8f0)'}}>
 <div>
 <h3 style={{ margin: '0 0 6px'}}> {isAr ? 'رمز QR للمشاركة وباركود العلبة المعتمد': 'Medicine QR & Official Barcode'}</h3>
 <p className="small muted"style={{ margin: 0 }}>
 {isAr
 ? 'امسح رمز QR لفتح ومشاركة صفحة الدواء على هاتفك فوراً، أو استخدم صفحة «مسح الباركود» لمطابقة العلبة.'
 : 'Scan this QR code to view and share this medicine page.'}
 </p>
 {(dawayaRecord?.barcode || (brands.length > 0 && brands[0].barcode)) && (
 <div style={{ marginTop: '8px'}}>
 <span className="small muted">{isAr ? 'باركود العلبة المسجل: ': 'Registered Carton Barcode: '}</span>
 <code style={{ fontSize: '1.05rem', fontWeight: 700 }}>{dawayaRecord?.barcode || brands[0].barcode}</code>
 </div>
 )}
 </div>
 <div className="qr-box-preview">
 <QRBlock id={m.id} name={name} />
 </div>
 </div>
 </div>
 )}
 </section>

 <Disclaimer />

 {(addingPkg || editingPkg !== null) && (
 <Suspense fallback={null}><QuickProductEditorModal
 product={editingPkg}
 defaultIngredientId={m?.id}
 uid={user?.uid}
 onClose={() => {
 setAddingPkg(false);
 setEditingPkg(null);
 }}
 /></Suspense>
 )}
 
        <p className="report-medicine-error" style={{ marginTop: '14px', fontSize: '0.9rem' }}>
          <Link rel="nofollow" to={`/report-error?medicine=${encodeURIComponent(id)}&name=${encodeURIComponent(dawayaRecord?.brandNameAr || name || '')}`}>
            {lang === 'ar' ? 'وجدت خطأ في بيانات هذا الدواء؟ بلّغ عنه للمراجعة' : 'Found an error in this medicine data? Report it for review'}
          </Link>
          {' · '}
          <Link to="/sources">{lang === 'ar' ? 'المصادر وحالة التحقق' : 'Sources and verification status'}</Link>
        </p>
      </main>
 );
}

export type Lang = 'ar'| 'en'| 'de'| 'fr'| 'es';
export type Bi = { ar: string; en: string; fr?: string; es?: string; de?: string };
export type Bilingual = Bi;
export type Status = 'draft'| 'pending_review'| 'approved'| 'archived';
export const STATUSES: Status[] = ['draft', 'pending_review', 'approved', 'archived'];

export interface LangMeta {
  code: Lang;
  label: string;
  nativeLabel: string;
  shortLabel: string;
  flag: string;
  dir: 'rtl'| 'ltr';
  locale: string;
}

export const SUPPORTED_LANGS: LangMeta[] = [
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', shortLabel: 'عربي', flag: '🇪🇬', dir: 'rtl', locale: 'ar-EG'},
  { code: 'en', label: 'English', nativeLabel: 'English', shortLabel: 'EN', flag: '🇬🇧', dir: 'ltr', locale: 'en-US'},
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', shortLabel: 'DE', flag: '🇩🇪', dir: 'ltr', locale: 'de-DE'},
  { code: 'fr', label: 'French', nativeLabel: 'Français', shortLabel: 'FR', flag: '🇫🇷', dir: 'ltr', locale: 'fr-FR'},
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', shortLabel: 'ES', flag: '🇪🇸', dir: 'ltr', locale: 'es-ES'},
];

export function isValidLang(val: string | null | undefined): val is Lang {
  return val === 'ar'|| val === 'en'|| val === 'de'|| val === 'fr'|| val === 'es';
}

export const TEXT_FIELDS = [
  'genericName',
  'activeIngredients',
  'drugClass',
  'mechanism',
  'strengths',
  'approvedUses',
  'priceEgypt',
  'substitutes',
  'ageRestrictions',
  'dosingReference',
  'contraindications',
  'sideEffects',
  'interactions',
  'pregnancyBreastfeeding',
  'renalHepatic',
  'patientEducation',
] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export const FIELD_LABELS: Record<TextField, Bi> = {
  genericName: {
    ar: 'الاسم العلمي',
    en: 'Generic name',
    fr: 'Dénomination commune internationale (DCI)',
    es: 'Nombre genérico (DCI)',
    de: 'Freiname (INN)',
  },
  activeIngredients: {
    ar: 'المواد الفعالة',
    en: 'Active ingredients',
    fr: 'Principes actifs',
    es: 'Principios activos',
    de: 'Wirkstoffe',
  },
  drugClass: {
    ar: 'الفئة الدوائية',
    en: 'Drug class',
    fr: 'Classe thérapeutique',
    es: 'Clase farmacológica',
    de: 'Wirkstoffklasse',
  },
  mechanism: {
    ar: 'آلية العمل',
    en: 'Mechanism of action',
    fr: 'Mécanisme d’action',
    es: 'Mecanismo de acción',
    de: 'Wirkungsmechanismus',
  },
  strengths: {
    ar: 'التراكيز والأشكال المتوفرة',
    en: 'Strengths & dosage forms',
    fr: 'Dosages et formes galéniques',
    es: 'Concentraciones y formas farmacéuticas',
    de: 'Stärken & Darreichungsformen',
  },
  approvedUses: {
    ar: 'الاستخدامات الطبية المعتمدة',
    en: 'Approved medical uses',
    fr: 'Indications médicales approuvées',
    es: 'Indicaciones médicas aprobadas',
    de: 'Zugelassene Anwendungsgebiete',
  },
  priceEgypt: {
    ar: 'السعر في السوق المصري (EGP)',
    en: 'Price in Egyptian Market (EGP)',
    fr: 'Prix sur le marché égyptien (EGP)',
    es: 'Precio en el mercado egipcio (EGP)',
    de: 'Preis auf dem ägyptischen Markt (EGP)',
  },
  substitutes: {
    ar: 'البدائل والمثائل الدوائية المتاحة في مصر',
    en: 'Available Substitutes in Egypt',
    fr: 'Génériques et équivalents disponibles en Égypte',
    es: 'Sustitutos y genéricos disponibles en Egipto',
    de: 'Verfügbare Generika & Alternativen in Ägypten',
  },
  ageRestrictions: {
    ar: 'قيود العمر',
    en: 'Age restrictions',
    fr: 'Restrictions liées à l’âge',
    es: 'Restricciones de edad',
    de: 'Altersbeschränkungen',
  },
  dosingReference: {
    ar: 'مرجع الجرعات (للاطلاع فقط)',
    en: 'Dosing reference (information only)',
    fr: 'Référence posologique (à titre informatif)',
    es: 'Referencia de dosificación (solo informativa)',
    de: 'Dosierungsrichtlinien',
  },
  contraindications: {
    ar: 'موانع الاستعمال',
    en: 'Contraindications',
    fr: 'Contre-indications',
    es: 'Contraindicaciones',
    de: 'Gegenanzeigen',
  },
  sideEffects: {
    ar: 'الآثار الجانبية',
    en: 'Side effects',
    fr: 'Effets indésirables',
    es: 'Efectos secundarios',
    de: 'Mögliche Nebenwirkungen',
  },
  interactions: {
    ar: 'التداخلات الدوائية والغذائية',
    en: 'Drug & food interactions',
    fr: 'Interactions médicamenteuses et alimentaires',
    es: 'Interacciones medicamentosas y alimentarias',
    de: 'Wechselwirkungen (Medikamente & Nahrung)',
  },
  pregnancyBreastfeeding: {
    ar: 'الحمل والرضاعة',
    en: 'Pregnancy & breastfeeding',
    fr: 'Grossesse et allaitement',
    es: 'Embarazo y lactancia',
    de: 'Schwangerschaft & Stillzeit',
  },
  renalHepatic: {
    ar: 'احتياطات الكلى والكبد',
    en: 'Renal & hepatic precautions',
    fr: 'Précautions rénales et hépatiques',
    es: 'Precauciones renales y hepáticas',
    de: 'Vorsichtsmaßnahmen bei Nieren- & Lebererkrankungen',
  },
  patientEducation: {
    ar: 'إرشادات وتثقيف المريض',
    en: 'Patient education',
    fr: 'Conseils et éducation du patient',
    es: 'Educación y consejos para el paciente',
    de: 'Patientenaufklärung & Beratung',
  },
};

export interface Brand {
  name: string;
  manufacturer: string;
  barcode: string;
  verified: boolean;
  sourceUrl: string;
}

export interface Source {
  title: string;
  url: string;
  publisher?: string;
  updated?: string;
  accessed?: string;
}

export type Medicine = Record<TextField, Bi> & {
  id: string;
  status: Status;
  brands: Brand[];
  barcodes: string[];
  sources: Source[];
  lastReviewed: string;
  reviewedBy: string;
  notes: string;
};

export function emptyMedicine(id = ''): Medicine {
  const texts = Object.fromEntries(
    TEXT_FIELDS.map((f) => [f, { ar: '', en: '', fr: '', es: ''}]),
  ) as Record<TextField, Bi>;
  return {
    id,
    status: 'approved',
    ...texts,
    brands: [],
    barcodes: [],
    sources: [],
    lastReviewed: '2026-10-13',
    reviewedBy: '',
    notes: '',
  };
}

let FR_PHRASE_MAP: [RegExp, string][] = [];
let ES_PHRASE_MAP: [RegExp, string][] = [];

/** Called once the lazy typesFallback chunk arrives (fr/es selected). */
export function registerFallbackPhraseMaps(
  fr: [RegExp, string][],
  es: [RegExp, string][]
): void {
  FR_PHRASE_MAP = fr;
  ES_PHRASE_MAP = es;
}

export function localizeFallbackText(text: string, lang: Lang): string {
  if (!text || (lang !== 'fr'&& lang !== 'es')) return text;
  const rules = lang === 'fr'? FR_PHRASE_MAP : ES_PHRASE_MAP;
  let out = text;
  for (const [pattern, replacement] of rules) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export const tr = (
  lang: Lang,
  ar: string,
  en: string,
  fr?: string,
  es?: string,
  de?: string
): string => {
  if (lang === 'ar') return ar;
  if (lang === 'de') return de || localizeFallbackText(en, 'de');
  if (lang === 'fr') return fr || localizeFallbackText(en, 'fr');
  if (lang === 'es') return es || localizeFallbackText(en, 'es');
  return en;
};

let emergencyTextTransform: ((text: string, lang: Lang) => string) | null = null;

export function registerEmergencyTextTransform(
  fn: (text: string, lang: Lang) => string
): void {
  emergencyTextTransform = fn;
}

export const pick = (b: Bi | string | undefined | null, lang: Lang): string => {
  if (!b) return '';
  if (typeof b === 'string') return b;
  let out: string;
  if (b[lang]) {
    out = b[lang] as string;
  } else {
    const base = b.en || b.ar || '';
    out =
      lang === 'fr'|| lang === 'es'|| lang === 'de'
        ? localizeFallbackText(base, lang)
        : base;
  }
  return emergencyTextTransform ? emergencyTextTransform(out, lang) : out;
};

export interface ReplyLink {
  to: string;
  label: string;
}

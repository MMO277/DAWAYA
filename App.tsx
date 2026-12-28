import Icon from './Icon';
import DawayaDialogHost from './DawayaDialogHost';
import DawayaCommerceAlerts from './DawayaCommerceAlerts';
import { DawayaIconMark } from './DawayaLogo';
import DawayaErrorBoundary from './ErrorBoundary';
import { ComponentType, lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, Link, useLocation } from 'react-router-dom';
import { configured } from './firebaseConfig';
import { useLang } from './i18n';
import { useAuth } from './authContext';
import Layout from './Layout';
import RouteSeoManager from './RouteSeoManager';
import { AuthProvider } from './authContext';
import { EmergencyLocationProvider } from './emergencyLocation';
const AuthModal = lazyWithRetry(() => import('./AuthModal'));
const DawayaWriteFailureBanner = lazyWithRetry(() => import('./DawayaWriteFailureBanner'));

/**
 * AuthModal chunk loads only when it can actually show: modal open, the
 * Android bridge URL, or a pending app-bridge activation. Rendering the
 * lazy component unconditionally downloaded it (and its CSS) on every
 * anonymous first paint.
 */
function AuthModalGate() {
  const { modalOpen, needsAppBridgeActivation } = useAuth();
  const bridgeUrl =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('auto_bridge_email');
  if (!modalOpen && !needsAppBridgeActivation && !bridgeUrl) return null;
  return (
    <Suspense fallback={null}>
      <AuthModal />
    </Suspense>
  );
}

/**
 * Prefetch on intent only: hovering / touching / focusing a nav link warms
 * that route's chunk. Nothing is prefetched on load, scroll, or idle, and
 * save-data / 2G connections are left alone.
 */
const INTENT_PREFETCH: Array<[RegExp, () => Promise<unknown>]> = [
  [/^\/medicines(\/|$|\?)/, () => import('./Medicines')],
  [/^\/medicine\//, () => import('./MedicinePage')],
  [/^\/scan(\/|$)/, () => import('./Scan')],
  [/^\/interactions(\/|$)/, () => import('./Interactions')],
  [/^\/clinics(\/|$)/, () => import('./SpecialtyClinicsHub')],
  [/^\/pharmacies(\/|$)/, () => import('./PartnersDirectory')],
  [/^\/(account|login)(\/|$)/, () => import('./AccountPage')],
  [/^\/(cart|orders|shop)(\/|$)/, () => import('./DawayaUnifiedCommerceHub')],
  [/^\/admin(\/|$)/, () => import('./Dashboard')],
  [/^\/assistant(\/|$)/, () => import('./Assistant')],
  [/^\/patient-dashboard(\/|$)/, () => import('./PatientDashboard')],
  [/^\/articles(\/|$)/, () => import('./Articles')],
];
const intentPrefetched = new Set<string>();
function prefetchOnIntent(path: string) {
  const conn = (navigator as any).connection;
  if (conn?.saveData || ['slow-2g', '2g'].includes(conn?.effectiveType)) return;
  for (const [pattern, load] of INTENT_PREFETCH) {
    const key = pattern.source;
    if (pattern.test(path) && !intentPrefetched.has(key)) {
      intentPrefetched.add(key);
      void load().catch(() => intentPrefetched.delete(key));
      return;
    }
  }
}
const FamilyCareHub = lazyWithRetry(() => import('./FamilyCareHub'));
// Home is a route chunk like every other page: statically importing it
// made every medicine/search visit download the homepage code inside the
// entry chunk. route-preload.js modulepreloads it on '/' only.
const Home = lazyWithRetry(() => import('./Home'));
// Legal pages and the partner ecosystem are route-only: neither belongs in
// the homepage/boot graph.
const TermsPage = lazyWithRetry(() => import('./LegalPages').then((m) => ({ default: m.TermsPage })));
const PrivacyPage = lazyWithRetry(() => import('./LegalPages').then((m) => ({ default: m.PrivacyPage })));
const SourcesPage = lazyWithRetry(() => import('./LegalPages').then((m) => ({ default: m.SourcesPage })));
const AboutPage = lazyWithRetry(() => import('./LegalPages').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazyWithRetry(() => import('./LegalPages').then((m) => ({ default: m.ContactPage })));
const DownloadPage = lazyWithRetry(() => import('./DownloadPage'));

/**
 * Offline-safe & OTA-safe lazy loader.
 * Splits the bundle into small chunks for 5x faster initial startup while avoiding infinite reload loops when offline.
 */
function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(() =>
    factory().catch((err) => {
      if (typeof navigator !== 'undefined'&& navigator.onLine !== false) {
        const key = 'aa_chunk_retry_reloaded';
        const hasReloaded = sessionStorage.getItem(key) === '1';
        if (!hasReloaded) {
          sessionStorage.setItem(key, '1');
          // Bounded stale-shell recovery (fresh HTML bypassing browser +
          // edge caches, saved offline copy preserved) instead of a plain
          // reload, which could be served the same stale shell again.
          const recover = (window as any).__dwRecoverStaleShell;
          if (typeof recover === 'function') recover();
          else window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
        sessionStorage.removeItem(key);
      }
      throw err;
    })
  );
}

// Lazy-loaded clinical tools, directories & pages
const HomeMedicineCabinet = lazyWithRetry(() => import('./HomeMedicineCabinet'));
const RamadanFastingClock = lazyWithRetry(() => import('./RamadanFastingClock'));
const TravelMedKit = lazyWithRetry(() => import('./TravelMedKit'));
const PatientDashboard = lazyWithRetry(() => import('./PatientDashboard'));
const OneClickCheckup = lazyWithRetry(() => import('./OneClickCheckup'));
const PrescriptionRadar = lazyWithRetry(() => import('./PrescriptionRadar'));
const AwarenessWeek = lazyWithRetry(() => import('./AwarenessWeek'));
const GreenPrescription = lazyWithRetry(() => import('./GreenPrescription'));
const CompareDrugs = lazyWithRetry(() => import('./CompareDrugs'));
const SafeDisposal = lazyWithRetry(() => import('./SafeDisposal'));
const PediatricHelper = lazyWithRetry(() => import('./PediatricHelper'));
const HealthProfile = lazyWithRetry(() => import('./HealthProfile'));
const AllergyChecker = lazyWithRetry(() => import('./AllergyChecker'));
const ListenLearn = lazyWithRetry(() => import('./ListenLearn'));
const Tracker = lazyWithRetry(() => import('./Tracker'));
const SideEffectsGuide = lazyWithRetry(() => import('./SideEffectsGuide'));
const Interactions = lazyWithRetry(() => import('./Interactions'));
const CostSaver = lazyWithRetry(() => import('./CostSaver'));
const ColdShotWarning = lazyWithRetry(() => import('./ColdShotWarning'));
const DailyScheduleGenerator = lazyWithRetry(() => import('./DailyScheduleGenerator'));
const SmartPassport = lazyWithRetry(() => import('./SmartPassport'));
const PassportView = lazyWithRetry(() => import('./PassportView'));
const Medicines = lazyWithRetry(() => import('./Medicines'));
const MedicinePage = lazyWithRetry(() => import('./MedicinePage'));
const Articles = lazyWithRetry(() => import('./Articles'));
const ArticlePage = lazyWithRetry(() =>
  import('./Articles').then((m) => ({ default: m.ArticlePage }))
);
const Quiz = lazyWithRetry(() => import('./Quiz'));
const Scan = lazyWithRetry(() => import('./Scan'));
const Learn = lazyWithRetry(() => import('./Learn'));
const Assistant = lazyWithRetry(() => import('./Assistant'));
const MythFact = lazyWithRetry(() => import('./MythFact'));
const ClinicalNutritionClinic = lazyWithRetry(() => import('./ClinicalNutritionClinic'));
const WomensHealthClinic = lazyWithRetry(() => import('./WomensHealthClinic'));
const GeriatricCareClinic = lazyWithRetry(() => import('./GeriatricCareClinic'));
const HairSkincareClinic = lazyWithRetry(() => import('./HairSkincareClinic'));
const ChestRespiratoryClinic = lazyWithRetry(() => import('./ChestRespiratoryClinic'));
const FoodDrugInteractionChecker = lazyWithRetry(() => import('./FoodDrugInteractionChecker'));
const SmartLabAndRxPhotoScanner = lazyWithRetry(() => import('./SmartLabAndRxPhotoScanner'));
const VisualBodyDrugSimulator = lazyWithRetry(() => import('./VisualBodyDrugSimulator'));
const ChronicMealPlanner = lazyWithRetry(() => import('./ChronicMealPlanner'));
const ComprehensiveMedicalReport = lazyWithRetry(() => import('./ComprehensiveMedicalReport'));
const MissedDoseRescueSolver = lazyWithRetry(() => import('./MissedDoseRescueSolver'));
const DoctorVisitPrep = lazyWithRetry(() => import('./DoctorVisitPrep'));
const EgyptianVaccineTracker = lazyWithRetry(() => import('./EgyptianVaccineTracker'));

const SmartSymptomTriage = lazyWithRetry(() => import('./SmartSymptomTriage'));
const OphthalmologyClinic = lazyWithRetry(() => import('./OphthalmologyClinic'));
const EntClinic = lazyWithRetry(() => import('./EntClinic'));
const LabTestDecoderClinic = lazyWithRetry(() => import('./LabTestDecoderClinic'));
const UrologyRenalClinic = lazyWithRetry(() => import('./UrologyRenalClinic'));
const NeurologyClinic = lazyWithRetry(() => import('./NeurologyClinic'));
const PoisonFirstAidClinic = lazyWithRetry(() => import('./PoisonFirstAidClinic'));
const SpecialtyClinicsHub = lazyWithRetry(() => import('./SpecialtyClinicsHub'));
const OrthopedicsClinic = lazyWithRetry(() => import('./OrthopedicsClinic'));
const GastroClinic = lazyWithRetry(() => import('./GastroClinic'));
const DermatologyClinic = lazyWithRetry(() => import('./DermatologyClinic'));
const DentalEmergencyClinic = lazyWithRetry(() => import('./DentalEmergencyClinic'));
const G6pdFavismClinic = lazyWithRetry(() => import('./G6pdFavismClinic'));
const ChronicCareClinic = lazyWithRetry(() => import('./ChronicCareClinic'));
const NewbornFirstYearGuide = lazyWithRetry(() => import('./NewbornFirstYearGuide'));
const PregnancySafetyNavigator = lazyWithRetry(() => import('./PregnancySafetyNavigator'));
const AirportBannedMedsScanner = lazyWithRetry(() => import('./AirportBannedMedsScanner'));
const BabyMilkFormulaNavigator = lazyWithRetry(() => import('./BabyMilkFormulaNavigator'));
const SeniorPillVisualIdentifier = lazyWithRetry(() => import('./SeniorPillVisualIdentifier'));
const SteroidTaperingCalendar = lazyWithRetry(() => import('./SteroidTaperingCalendar'));
const HypoRescuePlan = lazyWithRetry(() => import('./HypoRescuePlan'));
const InhalerDoseCounter = lazyWithRetry(() => import('./InhalerDoseCounter'));
const Methodology = lazyWithRetry(() => import('./Methodology'));
const TrustReportPage = lazyWithRetry(() => import('./TrustReportPage'));
const Research = lazyWithRetry(() => import('./Research'));
const Dashboard = lazyWithRetry(() => import('./Dashboard'));
const Editor = lazyWithRetry(() => import('./Editor'));
const PartnersDirectoryPage = lazyWithRetry(() => import('./PartnersDirectory'));
import RoleGate from './RoleGate';
const PharmacyOwnerDashboard = lazyWithRetry(() => import('./PharmacyOwnerDashboard'));
const DawayaUnifiedCommerceHub = lazyWithRetry(() => import('./DawayaUnifiedCommerceHub'));
const DawayaCourierPortal = lazyWithRetry(() => import('./DawayaCourierPortal'));
const DawayaWarehousePortal = lazyWithRetry(() => import('./DawayaWarehousePortal'));
const AccountPage = lazyWithRetry(() => import('./AccountPage'));
const PartnerPublicProfilePage = lazyWithRetry(() =>
  import('./PartnersDirectory').then((m) => ({ default: m.PartnerPublicProfilePage }))
);

// Lazy-loaded 2D & 3D WebGL Games (keeps Three.js 650KB out of the initial startup bundle)
const GameCenter = lazyWithRetry(() => import('./GameCenter'));
const BacteriaHunter = lazyWithRetry(() => import('./BacteriaHunter'));
const OpenWorldGame = lazyWithRetry(() => import('./OpenWorldGame'));
const MedicalSimulator = lazyWithRetry(() => import('./MedicalSimulator'));
const NurseAcademy = lazyWithRetry(() => import('./NurseAcademy'));
const MedicalMystery = lazyWithRetry(() => import('./MedicalMystery'));
const BacteriaLab = lazyWithRetry(() => import('./BacteriaLab'));
const EmergencyShift = lazyWithRetry(() => import('./EmergencyShift'));
const EscapeTheLab = lazyWithRetry(() => import('./EscapeTheLab'));

function ConfigMissing() {
  const { t } = useLang();
  return (
    <main className="wrap narrow">
      <div className="card">
        <h1>Firebase is not configured</h1>
        <p>
          Copy <code>.env.example</code> to <code>.env.local</code>, paste your Firebase web app values, then restart{' '}
          <code>npm run dev</code>.
        </p>
        <p dir="rtl">
          لوحة الإدارة تتطلب إعدادات Firebase. انسخ الملف <code>.env.example</code> إلى <code>.env.local</code> وأدخل القيم ثم أعد التشغيل.
        </p>
        <p style={{ marginTop: '1rem'}}>
          <Link to="/"className="btn">{t('navHome')}</Link>
        </p>
      </div>
    </main>
  );
}

function PageLoadingFallback() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  // Matches how real inner pages open (checked 2026-12-17): navy Layout
  // header + floating bottom nav stay on screen; page itself is white with
  // a big title, muted intro, 2x2 KPI cards, search pill, chips, list cards.
  return (
    <main className="wrap stack dw-page-skel" dir={isAr ? 'rtl' : 'ltr'} aria-busy="true" aria-label={isAr ? 'جارٍ تحميل الصفحة' : 'Loading page'}>
      <div aria-hidden="true">
        <div className="skel-line" style={{ height: 30, width: '88%' }} />
        <div className="skel-line" style={{ height: 30, width: '62%', marginTop: 10 }} />
        <div className="skel-line" style={{ width: '94%', marginTop: 16 }} />
        <div className="skel-line" style={{ width: '78%', marginTop: 8 }} />
        <div className="dw-skel-kpis">
          {[0, 1, 2, 3].map((i) => (
            <div className="dw-skel-kpi" key={i}>
              <div className="skel-line" style={{ height: 24, width: '55%', marginInline: 'auto' }} />
              <div className="skel-line" style={{ width: '75%', margin: '10px auto 0' }} />
            </div>
          ))}
        </div>
        <div className="skel-line dw-skel-search" />
        <div className="dw-skel-chips">
          {[0, 1, 2].map((i) => <div className="skel-line dw-skel-chip" key={i} />)}
        </div>
        <div className="dw-skel-grid">
          {[0, 1, 2].map((i) => (
            <div className="dw-skel-card" key={i}>
              <div className="dw-skel-row">
                <div className="skel-line dw-skel-thumb" />
                <div className="dw-skel-lines">
                  <div className="skel-line" style={{ width: '72%' }} />
                  <div className="skel-line" style={{ width: '48%' }} />
                </div>
              </div>
              <div className="skel-line" style={{ width: '88%' }} />
            </div>
          ))}
        </div>
      </div>
      <p className="dw-page-skel-label">{isAr ? 'بنجهّز الصفحة...' : 'Preparing the page...'}</p>
    </main>
  );
}

function SimulatorLoadingFallback() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  return (
    <main className="wrap narrow"dir={isAr ? 'rtl': 'ltr'}>
      <div className="card center"style={{ padding: '42px 20px'}}>
        <div style={{ fontSize: '2.4rem', marginBottom: '10px'}} aria-hidden="true"><Icon name="hospital"size={18} /></div>
        <h2 style={{ marginBottom: '6px'}}>
          {isAr ? 'جارٍ تجهيز المشهد التفاعلي ثلاثي الأبعاد (3D)...': 'Loading 3D Interactive Game Scene...'}
        </h2>
        <p className="small muted"style={{ margin: 0 }}>
          {isAr
            ? 'يتم الآن تحميل المشهد ثلاثي الأبعاد والشخصيات والمحطات التفاعلية.'
            : 'Initializing WebGL 3D scene, cartoon avatars, and interactive stations.'}
        </p>
      </div>
    </main>
  );
}

/**
 * Old duplicate routes (/partners, /pharmacy-dashboard) redirect to the
 * one canonical route, keeping the query string and hash so deep links
 * like /partners?tab=nearby still land on the right tab.
 */
function LoginRoute() {
  const { user, loading, openAuthModal } = useAuth();
  useEffect(() => {
    if (!loading && !user) openAuthModal('login');
  }, [loading, user, openAuthModal]);
  if (loading && !user) return null;
  return <Navigate to={user ? '/account' : '/'} replace />;
}

function CanonicalRedirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={`${to}${search}${hash}`} replace />;
}

/**
 * A real not-found page. Unknown URLs used to redirect silently to the
 * home page, which hid broken links from visitors and search engines
 * alike; the Pages Function now answers them with HTTP 404 as well.
 */
function NotFoundPage() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const { pathname } = useLocation();
  return (
    <main className="wrap narrow" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="card center" style={{ padding: '42px 20px' }}>
        <div style={{ fontSize: '2.4rem', fontWeight: 900, marginBottom: '8px' }} aria-hidden="true">
          404
        </div>
        <h1 style={{ fontSize: '1.3rem', marginBottom: '8px' }}>
          {isAr ? 'الصفحة دي مش موجودة' : 'This page does not exist'}
        </h1>
        <p className="small muted" style={{ margin: '0 0 18px' }}>
          {isAr
            ? `الرابط «${pathname}» مش من صفحات دوايا. يمكن اتنقل أو اتكتب غلط — جرّب البحث في دليل الأدوية أو ارجع للرئيسية.`
            : `“${pathname}” is not a DAWAYA page. It may have moved or been mistyped — try the medicines directory or go back home.`}
        </p>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link to="/medicines" className="btn" style={{ textDecoration: 'none' }}>
            {isAr ? 'دليل الأدوية والأسعار' : 'Medicines & Prices'}
          </Link>
          <Link to="/pharmacies" className="btn ghost" style={{ textDecoration: 'none' }}>
            {isAr ? 'دليل الصيدليات' : 'Pharmacy Directory'}
          </Link>
          <Link to="/" className="btn ghost" style={{ textDecoration: 'none' }}>
            {isAr ? 'الصفحة الرئيسية' : 'Home'}
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function App() {
  const { pathname } = useLocation();
  const [writeBannerWanted, setWriteBannerWanted] = useState(false);
  useEffect(() => {
    if (/^\/(shop|cart|orders|admin|pharmacy-|courier|warehouse-portal|dashboard)/.test(pathname)) {
      setWriteBannerWanted(true);
    }
  }, [pathname]);
  useEffect(() => {
    const onIntent = (event: Event) => {
      const anchor = (event.target as HTMLElement | null)?.closest?.('a[href^="/"]');
      const href = anchor?.getAttribute('href');
      if (href) prefetchOnIntent(href);
    };
    document.addEventListener('mouseover', onIntent, { passive: true });
    document.addEventListener('touchstart', onIntent, { passive: true });
    document.addEventListener('focusin', onIntent);
    return () => {
      document.removeEventListener('mouseover', onIntent);
      document.removeEventListener('touchstart', onIntent);
      document.removeEventListener('focusin', onIntent);
    };
  }, []);
  useEffect(() => {
    // Lightweight startup: sync public partners after idle without downloading 8.2MB index until needed
    const timer = window.setTimeout(() => {
      // Quota: partner collections are not needed for public medicine browsing.
      // Start their Firestore listeners only on pharmacy/partner/admin routes.
      if (/^\/(pharmacies|partners|partner\/|pharmacy-|admin|dashboard|shop|cart|orders)/.test(pathname)) {
        void import('./partnerService').then((m) => m.startPartnerEcosystemSync()).catch(() => {});
      }
      // Search index (1.7MB compressed) is NOT warmed on the homepage: it
      // loads on first search focus (Home) or on the medicines page itself,
      // so a plain visit does not pay for it.
      // Commerce Firestore sync is lazy-loaded only on Cart/Orders/Pharmacy/Admin screens to preserve Spark quota.
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <DawayaErrorBoundary>
    <AuthProvider>
      <EmergencyLocationProvider>
        <Layout>
          <DawayaErrorBoundary resetKey={pathname}>
            <Suspense fallback={<PageLoadingFallback />}>
              <RouteSeoManager />
              <Routes>
                <Route path="/"element={<Home />} />
                <Route path="/patient-dashboard"element={<PatientDashboard />} />
                <Route path="/dashboard"element={<PatientDashboard />} />
                <Route path="/medicines"element={<Medicines />} />
                <Route path="/partners" element={<CanonicalRedirect to="/pharmacies" />} />
                <Route path="/pharmacies"element={<PartnersDirectoryPage />} />
                <Route path="/pharmacy-portal"element={<RoleGate kind="pharmacy"><PharmacyOwnerDashboard /></RoleGate>} />
                <Route path="/pharmacy-dashboard" element={<CanonicalRedirect to="/pharmacy-portal" />} />
                <Route path="/shop"element={<DawayaUnifiedCommerceHub />} />
                <Route path="/cart"element={<DawayaUnifiedCommerceHub />} />
                <Route path="/orders"element={<DawayaUnifiedCommerceHub />} />
                <Route path="/courier"element={<RoleGate kind="courier"><DawayaCourierPortal /></RoleGate>} />
                <Route path="/warehouse-portal"element={<DawayaWarehousePortal />} />
                <Route path="/account"element={<AccountPage />} />
                <Route path="/about"element={<AboutPage />} />
                <Route path="/contact"element={<ContactPage />} />
                <Route path="/download"element={<DownloadPage />} />
                <Route path="/report-error"element={<TrustReportPage />} />
                <Route path="/terms"element={<TermsPage />} />
                <Route path="/privacy"element={<PrivacyPage />} />
                <Route path="/sources"element={<SourcesPage />} />
                <Route path="/partner/:id"element={<PartnerPublicProfilePage />} />
                <Route path="/cost-saver"element={<CostSaver />} />
                <Route path="/cold-shot-warning"element={<ColdShotWarning />} />
                <Route path="/home-cabinet"element={<HomeMedicineCabinet />} />
                <Route path="/cabinet"element={<HomeMedicineCabinet />} />
                <Route path="/ramadan-clock"element={<RamadanFastingClock />} />
                <Route path="/fasting-clock"element={<RamadanFastingClock />} />
                <Route path="/travel-kit"element={<TravelMedKit />} />
                <Route path="/travel"element={<TravelMedKit />} />
                <Route path="/daily-schedule"element={<DailyScheduleGenerator />} />
                <Route path="/green-prescription"element={<GreenPrescription />} />
                <Route path="/awareness-week"element={<AwarenessWeek />} />
                <Route path="/compare"element={<CompareDrugs />} />
                <Route path="/complete-checkup"element={<OneClickCheckup />} />
                <Route path="/prescription-radar"element={<PrescriptionRadar />} />
                <Route path="/interactions"element={<Interactions />} />
                <Route path="/safe-disposal"element={<SafeDisposal />} />
                <Route path="/tracker"element={<Tracker />} />
                <Route path="/side-effects"element={<SideEffectsGuide />} />
                <Route path="/listen"element={<ListenLearn />} />
                <Route path="/health-profile"element={<HealthProfile />} />
                <Route path="/allergy-checker"element={<AllergyChecker />} />
                <Route path="/pediatric-helper"element={<PediatricHelper />} />
                <Route path="/medicine/:id"element={<MedicinePage />} />
                <Route path="/articles"element={<Articles />} />
                <Route path="/articles/:id"element={<ArticlePage />} />
                <Route path="/quiz"element={<Quiz />} />
                <Route path="/scan"element={<Scan />} />
                <Route path="/learn"element={<Learn />} />
                <Route path="/assistant"element={<Assistant />} />
                <Route path="/myth"element={<MythFact />} />
                <Route path="/methodology"element={<Methodology />} />
                <Route path="/research"element={<Research />} />
                <Route path="/nutrition-clinic"element={<ClinicalNutritionClinic />} />
                <Route path="/women-clinic"element={<WomensHealthClinic />} />
                <Route path="/geriatric-clinic"element={<GeriatricCareClinic />} />
                <Route path="/hair-clinic"element={<HairSkincareClinic />} />
                <Route path="/chest-clinic"element={<ChestRespiratoryClinic />} />
                <Route path="/body-map"element={<Navigate to="/#body-map-section"replace />} />
                <Route path="/food-drug-checker"element={<FoodDrugInteractionChecker />} />
                <Route path="/lab-photo-scanner"element={<SmartLabAndRxPhotoScanner />} />
                <Route path="/organ-simulator"element={<VisualBodyDrugSimulator />} />
                <Route path="/meal-planner"element={<ChronicMealPlanner />} />
                <Route path="/medical-report"element={<ComprehensiveMedicalReport />} />
                <Route path="/missed-dose-rescue"element={<MissedDoseRescueSolver />} />
                <Route path="/missed-dose"element={<MissedDoseRescueSolver />} />
                <Route path="/doctor-visit-prep"element={<DoctorVisitPrep />} />
                <Route path="/doctor-prep"element={<DoctorVisitPrep />} />
                <Route path="/vaccine-tracker"element={<EgyptianVaccineTracker />} />
                <Route path="/vaccines"element={<EgyptianVaccineTracker />} />
                <Route path="/symptom-triage"element={<SmartSymptomTriage />} />
                <Route path="/eye-clinic"element={<OphthalmologyClinic />} />
                <Route path="/ent-clinic"element={<EntClinic />} />
                <Route path="/lab-clinic"element={<LabTestDecoderClinic />} />
                <Route path="/urology-clinic"element={<UrologyRenalClinic />} />
                <Route path="/neuro-clinic"element={<NeurologyClinic />} />
                <Route path="/poison-clinic"element={<PoisonFirstAidClinic />} />
                <Route path="/clinics"element={<SpecialtyClinicsHub />} />
                <Route path="/specialty-clinics" element={<CanonicalRedirect to="/clinics" />} />
                <Route path="/ortho-clinic"element={<OrthopedicsClinic />} />
                <Route path="/gastro-clinic"element={<GastroClinic />} />
                <Route path="/derma-clinic"element={<DermatologyClinic />} />
                <Route path="/dental-clinic"element={<DentalEmergencyClinic />} />
                <Route path="/g6pd-clinic"element={<G6pdFavismClinic />} />
                <Route path="/chronic-clinic"element={<ChronicCareClinic />} />
                <Route path="/diabetes-clinic"element={<ChronicCareClinic />} />
                <Route path="/login"element={<LoginRoute />} />
                <Route path="/baby-first-year"element={<NewbornFirstYearGuide />} />
                <Route path="/newborn-guide"element={<NewbornFirstYearGuide />} />
                <Route path="/infant-care"element={<NewbornFirstYearGuide />} />
                <Route path="/pregnancy-guide"element={<PregnancySafetyNavigator />} />
                <Route path="/pregnancy"element={<PregnancySafetyNavigator />} />
                <Route path="/pregnant"element={<PregnancySafetyNavigator />} />
                <Route path="/airport-banned-meds"element={<AirportBannedMedsScanner />} />
                <Route path="/banned-meds"element={<AirportBannedMedsScanner />} />
                <Route path="/baby-milk"element={<BabyMilkFormulaNavigator />} />
                <Route path="/milk-formula"element={<BabyMilkFormulaNavigator />} />
                <Route path="/senior-pills"element={<SeniorPillVisualIdentifier />} />
                <Route path="/pill-identifier"element={<SeniorPillVisualIdentifier />} />
                <Route path="/steroid-taper"element={<SteroidTaperingCalendar />} />
                <Route path="/cortisone-taper"element={<SteroidTaperingCalendar />} />
                <Route path="/hypo-rescue"element={<HypoRescuePlan />} />
                <Route path="/hypoglycemia-rescue"element={<HypoRescuePlan />} />
                <Route path="/inhaler-counter"element={<InhalerDoseCounter />} />
                <Route path="/asthma-counter"element={<InhalerDoseCounter />} />
                <Route path="/games"element={<GameCenter />} />
                <Route
                  path="/open-world"
                  element={
                    <Suspense fallback={<SimulatorLoadingFallback />}>
                      <OpenWorldGame />
                    </Suspense>
                  }
                />
                <Route
                  path="/medical-simulator"
                  element={
                    <Suspense fallback={<SimulatorLoadingFallback />}>
                      <MedicalSimulator />
                    </Suspense>
                  }
                />
                <Route
                  path="/nurse-academy"
                  element={
                    <Suspense fallback={<SimulatorLoadingFallback />}>
                      <NurseAcademy />
                    </Suspense>
                  }
                />
                <Route
                  path="/medical-mystery"
                  element={
                    <Suspense fallback={<SimulatorLoadingFallback />}>
                      <MedicalMystery />
                    </Suspense>
                  }
                />
                <Route
                  path="/bacteria-lab"
                  element={
                    <Suspense fallback={<SimulatorLoadingFallback />}>
                      <BacteriaLab />
                    </Suspense>
                  }
                />
                <Route
                  path="/emergency-shift"
                  element={
                    <Suspense fallback={<SimulatorLoadingFallback />}>
                      <EmergencyShift />
                    </Suspense>
                  }
                />
                <Route
                  path="/escape-the-lab"
                  element={
                    <Suspense fallback={<SimulatorLoadingFallback />}>
                      <EscapeTheLab />
                    </Suspense>
                  }
                />
                <Route path="/game"element={<BacteriaHunter />} />
                <Route path="/admin"element={configured ? <Dashboard /> : <ConfigMissing />} />
                <Route path="/admin/new"element={configured ? <Editor /> : <ConfigMissing />} />
                <Route path="/admin/medicine/:id"element={configured ? <Editor /> : <ConfigMissing />} />
                <Route path="/passport"element={<SmartPassport />} />
                <Route path="/smart-passport"element={<SmartPassport />} />
                <Route path="/passport/:uid"element={<PassportView />} />
                <Route path="/family-care"element={<FamilyCareHub />} />
                <Route path="/index.html"element={<Navigate to="/"replace />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </DawayaErrorBoundary>
        </Layout>
        <AuthModalGate />
      </EmergencyLocationProvider>
          <DawayaDialogHost />
          {writeBannerWanted && (
            <Suspense fallback={null}>
              <DawayaWriteFailureBanner />
            </Suspense>
          )}
          <DawayaCommerceAlerts />
    </AuthProvider>
    </DawayaErrorBoundary>
  );
}

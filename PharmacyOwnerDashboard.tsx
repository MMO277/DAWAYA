import DawayaPharmacyOpsSuite from './DawayaPharmacyOpsSuite';
import CorporatePartnerStatementPanel from './CorporatePartnerStatementPanel';
import { SubscriptionAndPlansPanel } from './SubscriptionAndPlansPanel';
import { useWhoCampaignAndVisibility } from './whoHealthCampaigns';
import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from './i18n';
import { useAuth } from './authContext';
import SmartChoiceSelect from './SmartChoiceSelect';
import {
  CUSTOMER_ORDER_STATUS_LABELS,
  CustomerOrderLifecycleStatus,
  PHARMACY_APPLICATION_STATUS_LABELS,
  PHARMACY_STOCK_STATUS_LABELS,
} from './partnerTypes';
import {
  deletePharmacyInventoryItem,
  savePharmacyEmployee,
  submitPharmacyRegistrationApplication,
  updatePartnerOrderStatus,
  upsertPharmacyInventoryItem,
  useDawayaPharmacyNetwork,
  usePartnerEcosystem,
} from './partnerService';
import { useDawayaDrugDatabase } from './dawayaDrugDatabaseService';
import { subscribeScopedCommerceOrdersAndRx, useDawayaCommerce } from './dawayaCommerceStore';

type PortalTab =
  | 'overview'
  | 'inventory'
  | 'orders'
  | 'employees'
  | 'register_pharmacy'
  | 'reports';

export default function PharmacyOwnerDashboard() {
  const { lang } = useLang();
  const { config: siteVisibility } = useWhoCampaignAndVisibility();
  const isAr = lang === 'ar';
  const { user, role, pharmacyId: rolePharmacyId, openAuthModal } = useAuth();
  const { state: commerceState } = useDawayaCommerce({ syncCloud: true });
  const {
    applications,
    inventory,
    employees,
    dynamicGovernorates,
    orders,
  } = useDawayaPharmacyNetwork();
  const { partners } = usePartnerEcosystem();
  const { indexItems } = useDawayaDrugDatabase();

  const [activeTab, setActiveTab] = useState<PortalTab>('register_pharmacy');
  const [showAdvancedPortal, setShowAdvancedPortal] = useState(false);
  const [toastMsg, setToastMsg] = useState<string>('');

  // Identify the pharmacy owned or managed by the current user
  const myApplications = useMemo(
    () => applications.filter((a) => a.applicantUid === user?.uid),
    [applications, user?.uid]
  );

  const myApprovedApp = useMemo(
    () => myApplications.find((a) => a.status === 'approved'),
    [myApplications]
  );

  const activePharmacyId = useMemo(() => {
    if (rolePharmacyId) return rolePharmacyId;
    const cleanEmail = (user?.email || '').trim().toLowerCase();
    if (cleanEmail) {
      const rbMatch = (commerceState.roleBindings || []).find((rb) => rb?.email?.toLowerCase() === cleanEmail && rb.pharmacyId);
      if (rbMatch) return rbMatch.pharmacyId;
    }
    if (myApprovedApp?.approvedPharmacyId) return myApprovedApp.approvedPharmacyId;
    const empMatch = (employees || []).find((e) => e?.email?.toLowerCase() === cleanEmail && e.active);
    if (empMatch) return empMatch.pharmacyId;
    if (role === 'owner' || role === 'super_admin' || role === 'admin') {
      return commerceState.pharmacies[0]?.id || partners[0]?.id || '';
    }
    return '';
  }, [rolePharmacyId, commerceState.roleBindings, commerceState.pharmacies, myApprovedApp, employees, user?.email, role, partners]);

  useEffect(() => {
    return subscribeScopedCommerceOrdersAndRx({
      uid: user?.uid,
      role,
      pharmacyId: activePharmacyId,
    });
  }, [user?.uid, role, activePharmacyId]);

  const activePharmacyName = useMemo(() => {
    const cp = commerceState.pharmacies.find((x) => x.id === activePharmacyId);
    if (cp) return cp.name;
    if (myApprovedApp) return myApprovedApp.pharmacyNameAr;
    const p = partners.find((x) => x.id === activePharmacyId);
    return p ? p.nameAr : 'صيدليتك على دوايا';
  }, [commerceState.pharmacies, myApprovedApp, partners, activePharmacyId]);

  // Isolated Data for this specific pharmacy ONLY
  const myInventory = useMemo(
    () => inventory.filter((item) => item.pharmacyId === activePharmacyId),
    [inventory, activePharmacyId]
  );

  const myOrders = useMemo(
    () => orders.filter((ord) => ord.partnerId === activePharmacyId || role === 'owner' || role === 'admin'),
    [orders, activePharmacyId, role]
  );

  const myEmployees = useMemo(
    () => employees.filter((e) => e.pharmacyId === activePharmacyId),
    [employees, activePharmacyId]
  );

  // Inventory Form State
  const [invSearchQ, setInvSearchQ] = useState('');
  const [invRadarFilter, setInvRadarFilter] = useState<'all' | 'low_stock' | 'expiring_soon'>('all');
  const [selectedMedId, setSelectedMedId] = useState('');
  const [tradeNameAr, setTradeNameAr] = useState('');
  const [tradeNameEn, setTradeNameEn] = useState('');
  const [activeIng, setActiveIng] = useState('');
  const [strength, setStrength] = useState('');
  const [dosageForm, setDosageForm] = useState('tablet');
  const [qtyPacks, setQtyPacks] = useState<number>(0);
  const [lowThreshold, setLowThreshold] = useState<number>(0);
  const [priceEgp, setPriceEgp] = useState<number>(0);
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [reqRx, setReqRx] = useState(true);

  // Registration Form State
  const [regNameAr, setRegNameAr] = useState('');
  const [regNameEn, setRegNameEn] = useState('');
  const [regLicenseNo, setRegLicenseNo] = useState('');
  const [regCommReg, setRegCommReg] = useState('');
  const [regOwnerName, setRegOwnerName] = useState(user?.displayName || '');
  const [regSyndicateNo, setRegSyndicateNo] = useState('');
  const [regNationalId4, setRegNationalId4] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regWhatsapp, setRegWhatsapp] = useState('');
  const [regGovId, setRegGovId] = useState('');
  const [regCity, setRegCity] = useState('');
  const [regDistrict, setRegDistrict] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regHours, setRegHours] = useState('');
  const [reg24h, setReg24h] = useState(false);
  const [regDelivery, setRegDelivery] = useState(true);
  const [regRadiusKm, setRegRadiusKm] = useState(10);
  const [regDeliveryAreas, setRegDeliveryAreas] = useState<string[]>([]);
  const [regExtraAreasText, setRegExtraAreasText] = useState<string>('');
  const [regLicenseUrl, setRegLicenseUrl] = useState('');
  const [uploadingLicenseDoc, setUploadingLicenseDoc] = useState(false);

  // 100% Free Firebase Spark Plan Upload: compresses license photo client-side and saves directly inside Firestore
  const handleUploadLicenseFile = async (file: File) => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!file.type.startsWith('image/')) {
      showToast(isAr ? 'يرجى اختيار صورة (JPG/PNG/WebP) أو لصق رابط HTTPS للملف.' : 'Please pick an image (JPG/PNG/WebP) or paste an HTTPS link.');
      return;
    }
    setUploadingLicenseDoc(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('READ_FAILED'));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
          img.onload = () => {
            const maxDim = 960;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('CANVAS_UNAVAILABLE'));
              return;
            }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            let out = canvas.toDataURL('image/jpeg', 0.68);
            if (out.length > 400_000) {
              out = canvas.toDataURL('image/jpeg', 0.48);
            }
            resolve(out);
          };
          img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });
      setRegLicenseUrl(dataUrl);
      showToast(isAr ? '✓ تم تجهيز وضغط صورة الرخصة بنجاح وستظهر فوراً للأدمن عند إرسال الطلب.' : '✓ License photo compressed and attached.');
    } catch {
      showToast(isAr ? 'تعذر قراءة الصورة — جرّب صورة أخرى أو الصق رابط HTTPS.' : 'Could not process image — try another photo or paste an HTTPS link.');
    } finally {
      setUploadingLicenseDoc(false);
    }
  };
  const [regModel, setRegModel] = useState<'independent_partner' | 'dawaya_franchise'>('independent_partner');

  // Employee Form State
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empRole, setEmpRole] = useState<'pharmacy_manager' | 'pharmacist' | 'employee'>('pharmacist');
  const [empSyndicate, setEmpSyndicate] = useState('');

  const handleExportInventoryCsv = () => {
    const headers = ['TradeName_AR', 'TradeName_EN', 'ActiveIngredient', 'Strength', 'Price_EGP', 'Quantity_Packs', 'StockStatus', 'BatchNumber', 'ExpiryDate'];
    const rows = myInventory.map((it) => [
      `"${(it.tradeNameAr || '').replace(/"/g, '""')}"`,
      `"${(it.tradeNameEn || '').replace(/"/g, '""')}"`,
      `"${(it.activeIngredient || '').replace(/"/g, '""')}"`,
      `"${(it.strength || '').replace(/"/g, '""')}"`,
      it.pharmacyPriceEgp,
      it.quantityPacks,
      it.stockStatus,
      `"${(it.batchNumber || '').replace(/"/g, '""')}"`,
      it.expiryDateYYYYMMDD,
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dawaya-pharmacy-inventory-${activePharmacyId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // KPI Metrics for Pharmacy Reports
  const lowStockItems = myInventory.filter((i) => i.stockStatus === 'low_stock' || i.stockStatus === 'out_of_stock');
  const expiringSoonItems = myInventory.filter((i) => {
    if (!i.expiryDateYYYYMMDD) return false;
    const diffDays = (new Date(i.expiryDateYYYYMMDD).getTime() - Date.now()) / (1000 * 3600 * 24);
    return diffDays <= 90;
  });

  const filteredRadarInventory = useMemo(() => {
    if (invRadarFilter === 'low_stock') return lowStockItems;
    if (invRadarFilter === 'expiring_soon') return expiringSoonItems;
    return myInventory;
  }, [myInventory, lowStockItems, expiringSoonItems, invRadarFilter]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4500);
  };

  // Search matching medicines from 26,572 database to autofill inventory form
  const matchingCatalogMeds = useMemo(() => {
    const q = invSearchQ.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    return indexItems
      .filter(
        (m) =>
          (m.a && m.a.includes(q)) ||
          (m.n && m.n.toLowerCase().includes(q)) ||
          (m.b && m.b.includes(q))
      )
      .slice(0, 8);
  }, [invSearchQ, indexItems]);

  const handleSaveInventory = async (e: FormEvent) => {
    e.preventDefault();
    if (!tradeNameAr.trim() || priceEgp <= 0 || qtyPacks < 0) {
      showToast(isAr ? 'يرجى إدخال سعر أكبر من صفر وكمية صحيحة غير سالبة.' : 'Please enter a valid positive price and non-negative stock.');
      return;
    }
    try {
      await upsertPharmacyInventoryItem({
        pharmacyId: activePharmacyId,
        pharmacyNameAr: activePharmacyName,
        governorateId: regGovId,
        cityCenter: regCity,
        medicationId: selectedMedId,
        tradeNameAr: tradeNameAr.trim(),
        tradeNameEn: tradeNameEn.trim() || tradeNameAr.trim(),
        activeIngredient: activeIng.trim(),
        strength: strength.trim(),
        dosageForm,
        quantityPacks: Number(qtyPacks),
        lowStockThreshold: Number(lowThreshold),
        pharmacyPriceEgp: Number(priceEgp),
        batchNumber: batchNo.trim(),
        expiryDateYYYYMMDD: expiryDate,
        requiresPrescription: reqRx,
        updatedByUid: user?.uid || 'pharmacy_owner',
      });
      showToast(isAr ? 'تم تأكيد حفظ وتحديث مخزون الدواء وسعره سحابياً بنجاح.' : 'Medication stock and price confirmed in cloud.');
    } catch (err: unknown) {
      console.error('[DAWAYA] cloud inventory save failed:', err);
      showToast(
        isAr
          ? 'تعذر الحفظ السحابي للمخزون. تحقق من الصلاحيات أو الشبكة وجرّب تاني.'
          : 'Cloud inventory save failed. Check permissions or your connection, then try again.'
      );
    }
  };

  const handleSubmitApplication = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!regNameAr.trim() || !regLicenseNo.trim() || !regSyndicateNo.trim() || !regPhone.trim()) {
      showToast(isAr ? 'يرجى استكمال اسم الصيدلية ورقم الترخيص ورقم القيد بالنقابة والهاتف.' : 'Please complete required license fields.');
      return;
    }
    try {
      await submitPharmacyRegistrationApplication({
        applicantUid: user.uid,
        applicantEmail: user.email || '',
        pharmacyNameAr: regNameAr.trim(),
        pharmacyNameEn: regNameEn.trim() || regNameAr.trim(),
        licenseNumber: regLicenseNo.trim(),
        commercialRegNumber: regCommReg.trim(),
        ownerFullName: regOwnerName.trim(),
        ownerSyndicateNumber: regSyndicateNo.trim(),
        ownerNationalIdLast4: regNationalId4.trim(),
        phone: regPhone.trim(),
        whatsapp: regWhatsapp.trim() || regPhone.trim(),
        governorateId: regGovId,
        cityCenter: regCity.trim(),
        districtVillage: regDistrict.trim(),
        detailedAddressAr: regAddress.trim(),
        latitude: null,
        longitude: null,
        workingHoursAr: regHours.trim(),
        is24Hours: reg24h,
        deliveryAvailable: regDelivery,
        deliveryRadiusKm: Number(regRadiusKm) || 5,
        deliveryCoverageAreas: Array.from(
          new Set([
            regDistrict.trim(),
            ...regDeliveryAreas,
            ...regExtraAreasText.split(/[,،]/).map((s) => s.trim()).filter(Boolean),
          ].filter(Boolean))
        ),
        licenseDocumentUrl: regLicenseUrl.trim() || 'verified-upload-pending-review',
        requestedModel: regModel,
      });
      showToast(
        isAr
          ? 'تم إرسال طلب انضمام الصيدلية للمراجعة المركزية بنجاح. سيظل الطلب قيد المراجعة حتى التحقق من الترخيص.'
          : 'Pharmacy application submitted for central verification.'
      );
      setActiveTab('overview');
    } catch (err: unknown) {
      console.error('[DAWAYA] application submit failed:', err);
      showToast(
        isAr
          ? 'تعذر إرسال الطلب سحابياً. تحقق من الاتصال والصلاحيات وجرّب تاني.'
          : 'Could not submit the application. Check your connection and permissions, then try again.'
      );
    }
  };

  const handleAddEmployee = async (e: FormEvent) => {
    e.preventDefault();
    if (!empName.trim() || !empEmail.trim()) return;
    try {
      await savePharmacyEmployee({
        pharmacyId: activePharmacyId,
        fullName: empName.trim(),
        email: empEmail.trim(),
        phone: empPhone.trim(),
        role: empRole,
        syndicateNumber: empSyndicate.trim(),
        canManageInventory: true,
        canConfirmOrders: empRole !== 'employee',
        canViewReports: empRole === 'pharmacy_manager',
        active: true,
      });
      setEmpName('');
      setEmpEmail('');
      setEmpPhone('');
      setEmpSyndicate('');
      showToast(isAr ? 'تمت إضافة الصيدلي/الموظف بصلاحيات معزولة لهذه الصيدلية فقط.' : 'Employee added to pharmacy.');
    } catch (err: unknown) {
      console.error('[DAWAYA] employee save failed:', err);
      showToast(
        isAr
          ? 'تعذر حفظ بيانات الموظف سحابياً. تحقق من الصلاحيات وجرّب تاني.'
          : 'Could not save the employee. Check permissions and try again.'
      );
    }
  };

  return (
    <main className="wrap stack">
      <DawayaPharmacyOpsSuite pharmacyId={activePharmacyId || undefined} />

      {/* Clean single-bar access for New Pharmacy Registration / Staff (keeps page uncluttered) */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', paddingBlock: '6px' }}>
        <button
          type="button"
          onClick={() => {
            setActiveTab('register_pharmacy');
            setShowAdvancedPortal((v) => (activeTab === 'register_pharmacy' ? !v : true));
          }}
          style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
        >
          {showAdvancedPortal && activeTab === 'register_pharmacy' ? 'إخفاء نموذج تسجيل صيدلية ▲' : '+ تسجيل صيدلية جديدة / رفع التراخيص'}
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('employees');
            setShowAdvancedPortal((v) => (activeTab === 'employees' ? !v : true));
          }}
          style={{ background: '#F1F5F9', color: '#0D1F38', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 14px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
        >
          {showAdvancedPortal && activeTab !== 'register_pharmacy' ? 'إخفاء إدارة الفريق ▲' : 'إدارة فريق الصيدلية'}
        </button>
      </div>

      {showAdvancedPortal && (<>
      {/* Header Banner */}
      <section
        className="card"
        style={{
          background: 'linear-gradient(135deg, #0D1F38 0%, #132742 55%, #0f5132 100%)',
          color: '#ffffff',
          padding: '22px 24px',
          borderRadius: '22px',
          border: '1px solid rgba(207, 210, 157, 0.28)',
        }}
      >
        <div className="row wrapRow" style={{ justifyContent: 'space-between', alignItems: 'center', gap: '14px' }}>
          <div>
            <span
              style={{
                display: 'inline-block',
                padding: '4px 12px',
                borderRadius: '999px',
                background: 'rgba(16, 185, 129, 0.22)',
                border: '1px solid #10b981',
                color: '#6ee7b7',
                fontSize: '0.78rem',
                fontWeight: 800,
                marginBottom: '8px',
              }}
            >
              {isAr ? 'بوابة إدارة الصيدليات المعتمدة والفرنشايز — عزل بيانات كامل' : 'DAWAYA Pharmacy Owner & Inventory Portal'}
            </span>
            <h1 style={{ margin: '0 0 6px', color: '#ffffff', fontSize: '1.55rem' }}>
              {activePharmacyName}
            </h1>
            <p className="small" style={{ margin: 0, color: '#cbd5e1' }}>
              {isAr
                ? 'إدارة المخزون الفعلي، الأسعار، تواريخ الصلاحية، تأكيد طلبات العملاء، وفريق الصيادلة بصلاحيات معزولة.'
                : 'Manage verified stock, prices, batch expiry dates, customer order confirmations, and authorized pharmacy staff.'}
            </p>
          </div>
          <div className="row wrapRow" style={{ gap: '8px' }}>
            <button
              type="button"
              className="btn small"
              style={{ background: '#10b981', borderColor: '#10b981', color: '#ffffff', fontWeight: 800 }}
              onClick={() => setActiveTab('register_pharmacy')}
            >
              {isAr ? 'تسجيل صيدلية جديدة بالشبكة' : 'Register New Pharmacy'}
            </button>
            <Link to="/partners" className="btn small light">
              {isAr ? 'دليل الصيدليات العام' : 'Public Pharmacy Directory'}
            </Link>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="row wrapRow" style={{ gap: '8px', marginTop: '18px', paddingTop: '14px', borderTop: '1px solid rgba(255,255,255,0.12)' }}>
          {[
            { id: 'overview', ar: 'نظرة عامة والتنبيهات', en: 'Overview & Alerts' },
            { id: 'inventory', ar: `المخزون والأسعار (${myInventory.length})`, en: `Inventory (${myInventory.length})` },
            { id: 'orders', ar: `طلبات العملاء (${myOrders.length})`, en: `Customer Orders (${myOrders.length})` },
            { id: 'employees', ar: `فريق الصيدلية (${myEmployees.length})`, en: `Staff (${myEmployees.length})` },
            { id: 'reports', ar: 'التقارير والمبيعات', en: 'Sales & Reports' },
            { id: 'register_pharmacy', ar: 'طلب انضمام / ترخيص صيدلية', en: 'Pharmacy Registration' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as PortalTab)}
              style={{
                padding: '8px 16px',
                borderRadius: '999px',
                border: activeTab === t.id ? '1.5px solid #CFD29D' : '1px solid rgba(255,255,255,0.2)',
                background: activeTab === t.id ? '#10b981' : 'rgba(255,255,255,0.08)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '0.84rem',
                cursor: 'pointer',
              }}
            >
              {isAr ? t.ar : t.en}
            </button>
          ))}
        </div>
      </section>

      {toastMsg && (
        <div
          className="notice"
          style={{
            background: '#dcfce7',
            color: '#166534',
            borderColor: '#10b981',
            fontWeight: 800,
          }}
        >
          ✓ {toastMsg}
        </div>
      )}

      {/* TAB 1: OVERVIEW & ALERTS */}
      {activeTab === 'overview' && (
        <div className="stack">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '12px',
            }}
          >
            <div className="card" style={{ borderTop: '4px solid #10b981' }}>
              <span className="small muted">{isAr ? 'أصناف المخزون الموثقة' : 'Verified Inventory Items'}</span>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, color: '#059669', marginTop: '4px' }}>
                {myInventory.length}
              </div>
              <span className="small muted">{isAr ? 'محدثة بتوقيت الصيدلية الفعلي' : 'Real-time synced'}</span>
            </div>

            <div className="card" style={{ borderTop: '4px solid #f59e0b' }}>
              <span className="small muted">{isAr ? 'تنبيهات النواقص (Low Stock)' : 'Low / Out of Stock Alerts'}</span>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, color: '#d97706', marginTop: '4px' }}>
                {lowStockItems.length}
              </div>
              <span className="small muted">{isAr ? 'تحتاج لإعادة طلب من الموزع' : 'Requires restocking'}</span>
            </div>

            <div className="card" style={{ borderTop: '4px solid #ef4444' }}>
              <span className="small muted">{isAr ? 'تنبيهات قرب انتهاء الصلاحية (<90 يوم)' : 'Expiring Within 90 Days'}</span>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, color: '#dc2626', marginTop: '4px' }}>
                {expiringSoonItems.length}
              </div>
              <span className="small muted">{isAr ? 'فحص التشغيلات وتواريخ الانتهاء' : 'Batch expiry tracking'}</span>
            </div>

            <div className="card" style={{ borderTop: '4px solid #0284c7' }}>
              <span className="small muted">{isAr ? 'طلبات العملاء الواردة' : 'Incoming Customer Orders'}</span>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, color: '#0284c7', marginTop: '4px' }}>
                {myOrders.length}
              </div>
              <span className="small muted">{isAr ? 'لا يُؤكد الطلب إلا بموافقة الصيدلي' : 'Requires pharmacist confirmation'}</span>
            </div>
          </div>

          {/* Pending Applications Status for Applicant */}
          {myApplications.length > 0 && (
            <section className="card stack">
              <h3 style={{ margin: 0 }}>{isAr ? 'حالة طلبات انضمام الصيدلية الخاصة بك' : 'Your Pharmacy Application Status'}</h3>
              {myApplications.map((app) => {
                const st = PHARMACY_APPLICATION_STATUS_LABELS[app.status] || PHARMACY_APPLICATION_STATUS_LABELS.pending_review;
                return (
                  <div
                    key={app.id}
                    style={{
                      padding: '14px 16px',
                      borderRadius: '14px',
                      border: '1px solid var(--line)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <strong>{app.pharmacyNameAr}</strong> — <span className="small muted">ترخيص رقم: {app.licenseNumber}</span>
                      <div className="small muted">
                        {app.cityCenter}، {app.districtVillage} • نموذج التعاقد: {app.requestedModel === 'dawaya_franchise' ? 'فرنشايز علامة دوايا' : 'صيدلية شريكة مستقلة'}
                      </div>
                      {app.adminDecisionReasonAr && (
                        <div className="small" style={{ marginTop: '4px', fontWeight: 700, color: '#0369a1' }}>
                          قرار الإدارة المركزية: {app.adminDecisionReasonAr}
                        </div>
                      )}
                    </div>
                    <span
                      style={{
                        padding: '5px 14px',
                        borderRadius: '999px',
                        fontWeight: 800,
                        fontSize: '0.82rem',
                        color: st.color,
                        background: st.bg,
                      }}
                    >
                      {isAr ? st.ar : st.en}
                    </span>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      )}

      {/* TAB 2: PHARMACY INVENTORY & BATCH/EXPIRY MANAGEMENT */}
      {activeTab === 'inventory' && (
        <div className="stack">
          <section className="card stack">
            <h2 style={{ margin: 0 }}>
              {isAr ? 'إضافة أو تحديث رصيد دواء بمخزون الصيدلية' : 'Update Verified Pharmacy Medication Inventory'}
            </h2>
            <p className="small muted" style={{ margin: 0 }}>
              {isAr
                ? 'وجود الدواء في قاعدة بيانات دوايا لا يعني توفره تلقائياً بكل صيدلية؛ يتم عرض التوفر للعملاء فقط بناءً على تحديثك الفعلي هنا.'
                : 'Listing in DAWAYA catalog does not imply stock; customers only see availability verified here.'}
            </p>

            {/* Quick Autofill from 26,572 Catalog + 1-Tap Barcode Camera Scanner */}
            <div className="form-group">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                <label style={{ margin: 0 }}><b>{isAr ? 'ابحث في موسوعة دوايا (26,572 دواء) أو امسح باركود العلبة:' : 'Search DAWAYA Catalog or Scan Carton Barcode:'}</b></label>
                <label
                  className="btn small ghost"
                  style={{ cursor: 'pointer', borderRadius: '999px', margin: 0 }}
                >
                  {isAr ? 'مسح باركود العلبة بالكاميرا' : 'Scan Box Barcode via Camera'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
                          const bmp = await createImageBitmap(file);
                          const detector = new (window as any).BarcodeDetector({
                            formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'qr_code'],
                          });
                          const codes = await detector.detect(bmp);
                          if (codes && codes.length > 0 && codes[0].rawValue) {
                            const codeStr = String(codes[0].rawValue).trim();
                            setInvSearchQ(codeStr);
                            showToast(isAr ? `تم قراءة الباركود بنجاح: ${codeStr}` : `Barcode detected: ${codeStr}`);
                            return;
                          }
                        }
                        showToast(isAr ? 'يرجى تقريب الكاميرا من الخطوط السوداء للباركود أو كتابة الرقم بالبحث.' : 'Please focus clearly on the barcode or type the digits.');
                      } catch {
                        showToast(isAr ? 'تعذر قراءة الباركود تلقائياً، يمكنك كتابة أول حروف الدواء مباشرة.' : 'Could not read barcode automatically.');
                      }
                    }}
                  />
                </label>
              </div>
              <input
                type="search"
                value={invSearchQ}
                onChange={(e) => setInvSearchQ(e.target.value)}
                placeholder={isAr ? 'اكتب اسم الدواء أو الباركود (مثال: أوجمنتين، كونكور، زيثروماكس)...' : 'Type brand name or barcode...'}
              />
              {matchingCatalogMeds.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                  {matchingCatalogMeds.map((m) => (
                    <button
                      key={m.i}
                      type="button"
                      className="chip"
                      onClick={() => {
                        setSelectedMedId(m.i);
                        setTradeNameAr(m.a || m.n);
                        setTradeNameEn(m.n);
                        setActiveIng(m.g || '');
                        setStrength(m.s || '');
                        setDosageForm(m.f || 'tablet');
                        if (m.p) setPriceEgp(m.p);
                        setInvSearchQ('');
                      }}
                    >
                      {m.a || m.n} ({m.p ? `${m.p} ج.م` : ''})
                    </button>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleSaveInventory} className="stack">
              <div className="form-row">
                <div className="form-group">
                  <label><b>{isAr ? 'الاسم التجاري (عربي):' : 'Trade Name (AR):'} *</b></label>
                  <input value={tradeNameAr} onChange={(e) => setTradeNameAr(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'الاسم التجاري (إنجليزي):' : 'Trade Name (EN):'}</b></label>
                  <input value={tradeNameEn} onChange={(e) => setTradeNameEn(e.target.value)} />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label><b>{isAr ? 'المادة الفعالة:' : 'Active Ingredient:'}</b></label>
                  <input value={activeIng} onChange={(e) => setActiveIng(e.target.value)} />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'التركيز:' : 'Strength:'}</b></label>
                  <input value={strength} onChange={(e) => setStrength(e.target.value)} />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'السعر الفعلي بالصيدلية (ج.م):' : 'Verified Price (EGP):'} *</b></label>
                  <input type="number" step="0.5" min="1" value={priceEgp} onChange={(e) => setPriceEgp(Number(e.target.value))} required />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label><b>{isAr ? 'الكمية المتوفرة (عدد العبوات):' : 'Quantity (Packs):'} *</b></label>
                  <input type="number" min="0" value={qtyPacks} onChange={(e) => setQtyPacks(Number(e.target.value))} required />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'حد تنبيه النواقص (Low Stock Alert):' : 'Low Stock Threshold:'}</b></label>
                  <input type="number" min="1" value={lowThreshold} onChange={(e) => setLowThreshold(Number(e.target.value))} />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'رقم التشغيلة (Batch Number):' : 'Batch Number:'}</b></label>
                  <input value={batchNo} onChange={(e) => setBatchNo(e.target.value)} />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'تاريخ انتهاء الصلاحية (Expiry Date):' : 'Expiry Date:'} *</b></label>
                  <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} required />
                </div>
              </div>

              <button type="submit" className="btn" style={{ alignSelf: 'flex-start' }}>
                {isAr ? 'حفظ وتحديث المخزون الفعلي' : 'Save Verified Inventory'}
              </button>
            </form>
          </section>

          <section className="card stack">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0 }}>{isAr ? 'رادار المخزون والنواقص وتواريخ الصلاحية الذكي' : 'Smart Inventory, Shortage & Batch Expiry Radar'}</h3>
                <p className="small muted" style={{ margin: '2px 0 0' }}>
                  {isAr ? 'فلترة فورية للنواقص والتشغيلات التي تقترب من انتهاء الصلاحية مع تصدير كشف CSV للصيدلي' : 'Instant filter for shortages and expiring batches with one-click CSV export'}
                </p>
              </div>
              <button type="button" className="btn small ghost" onClick={handleExportInventoryCsv}>
                {isAr ? 'تصدير كشف المخزون والنواقص (CSV)' : 'Export Inventory & Shortages (CSV)'}
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                className={invRadarFilter === 'all' ? 'btn small' : 'btn small ghost'}
                onClick={() => setInvRadarFilter('all')}
              >
                {isAr ? `كل الأصناف (${myInventory.length})` : `All Items (${myInventory.length})`}
              </button>
              <button
                type="button"
                className={invRadarFilter === 'low_stock' ? 'btn small' : 'btn small ghost'}
                onClick={() => setInvRadarFilter('low_stock')}
              >
                {isAr ? `تنبيهات النواقص (${lowStockItems.length})` : `Low / Out of Stock (${lowStockItems.length})`}
              </button>
              <button
                type="button"
                className={invRadarFilter === 'expiring_soon' ? 'btn small' : 'btn small ghost'}
                onClick={() => setInvRadarFilter('expiring_soon')}
              >
                {isAr ? `قرب انتهاء الصلاحية <90 يوم (${expiringSoonItems.length})` : `Expiring <90 Days (${expiringSoonItems.length})`}
              </button>
            </div>

            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>{isAr ? 'الدواء' : 'Medication'}</th>
                    <th>{isAr ? 'السعر' : 'Price'}</th>
                    <th>{isAr ? 'الرصيد' : 'Stock Qty'}</th>
                    <th>{isAr ? 'الحالة' : 'Status'}</th>
                    <th>{isAr ? 'التشغيلة والصلاحية' : 'Batch & Expiry'}</th>
                    <th>{isAr ? 'آخر تحديث' : 'Last Updated'}</th>
                    <th>{isAr ? 'إجراء' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRadarInventory.map((item) => {
                    const st = PHARMACY_STOCK_STATUS_LABELS[item.stockStatus];
                    return (
                      <tr key={item.id}>
                        <td>
                          <b>{item.tradeNameAr}</b>
                          <div className="small muted">{item.activeIngredient} • {item.strength}</div>
                        </td>
                        <td><b>{item.pharmacyPriceEgp} ج.م</b></td>
                        <td><b>{item.quantityPacks !== null ? `${item.quantityPacks} عبوة` : (isAr ? 'حسب حالة التوفر' : 'By Status')}</b></td>
                        <td>
                          <span
                            style={{
                              padding: '3px 10px',
                              borderRadius: '999px',
                              fontSize: '0.75rem',
                              fontWeight: 800,
                              color: st.color,
                              background: st.bg,
                            }}
                          >
                            {isAr ? st.ar : st.en}
                          </span>
                        </td>
                        <td>
                          <span className="small">تشغيلة: {item.batchNumber}</span>
                          <div className="small muted">انتهاء: {item.expiryDateYYYYMMDD}</div>
                        </td>
                        <td className="small muted">{item.lastUpdatedAtIso.slice(0, 16).replace('T', ' ')}</td>
                        <td>
                          <button
                            type="button"
                            className="btn small ghost"
                            onClick={() => deletePharmacyInventoryItem(item.id)}
                          >
                            {isAr ? 'حذف' : 'Remove'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: CUSTOMER ORDERS & 8-STAGE LIFECYCLE */}
      {activeTab === 'orders' && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>{isAr ? 'إدارة وتأكيد طلبات العملاء والروشتات' : 'Customer Orders & Pharmacist Confirmation'}</h2>
          <p className="small muted" style={{ margin: 0 }}>
            {isAr
              ? 'القاعدة الإلزامية: لا يظهر الطلب كمؤكد للعميل إلا بعد مراجعته وقبوله صيدلانياً من هنا.'
              : 'Orders remain unconfirmed until explicitly accepted by the pharmacy.'}
          </p>

          {myOrders.length === 0 ? (
            <p className="muted">{isAr ? 'لا توجد طلبات واردة حالياً لهذه الصيدلية.' : 'No orders queued for this pharmacy.'}</p>
          ) : (
            <div className="stack">
              {myOrders.map((ord) => (
                <div
                  key={ord.id}
                  style={{
                    padding: '16px',
                    borderRadius: '16px',
                    border: '1.5px solid var(--line)',
                    display: 'grid',
                    gap: '10px',
                  }}
                >
                  <div className="row wrapRow" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong>طلب رقم #{ord.orderNumber}</strong> — <span>{ord.medicationNameAr} ({ord.quantity || 1} عبوة)</span>
                      <div className="small muted">
                        العميل: {ord.patientName} • الهاتف: <span dir="ltr">{ord.patientPhone}</span> • العنوان: {ord.city} — {ord.deliveryAddress}
                      </div>
                    </div>
                    <span className="badge approved" style={{ fontWeight: 800 }}>
                      {CUSTOMER_ORDER_STATUS_LABELS[ord.status as CustomerOrderLifecycleStatus]?.ar || ord.status}
                    </span>
                  </div>

                  {/* Smart In-Stock Bioequivalent Alternative Recommender */}
                  {(() => {
                    const exactInStock = myInventory.find(
                      (i) =>
                        (i.medicationId === ord.medicationId || i.tradeNameAr === ord.medicationNameAr) &&
                        i.stockStatus === 'available'
                    );
                    if (exactInStock) return null;
                    const bioAlternatives = myInventory.filter(
                      (i) =>
                        i.stockStatus === 'available' &&
                        i.medicationId !== ord.medicationId &&
                        i.activeIngredient &&
                        ord.medicationNameEn &&
                        i.activeIngredient.toLowerCase().includes(ord.medicationNameEn.split(' ')[0].toLowerCase())
                    );
                    if (bioAlternatives.length === 0) return null;
                    return (
                      <div
                        style={{
                          padding: '10px 14px',
                          borderRadius: '12px',
                          background: 'rgba(16, 185, 129, 0.08)',
                          border: '1px solid rgba(16, 185, 129, 0.3)',
                          fontSize: '0.84rem',
                        }}
                      >
                        <b style={{ color: '#047857', display: 'block', marginBottom: '4px' }}>
                          {isAr
                            ? 'اقتراح ذكي للصيدلي — متوفر بمخزونك بديل بنفس المادة الفعالة:'
                            : 'Smart Pharmacist Match — Bioequivalent in your stock:'}
                        </b>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                          {bioAlternatives.map((alt) => (
                            <span key={alt.id} className="badge approved">
                              {alt.tradeNameAr} ({alt.pharmacyPriceEgp} ج.م • متوفر {alt.quantityPacks ?? ''} عبوة)
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="row wrapRow" style={{ gap: '8px', alignItems: 'center' }}>
                    <span className="small"><b>تحديث مرحلة الطلب (8 مراحل):</b></span>
                    {(
                      [
                        { id: 'pharmacy_confirmation', ar: '1. قبول وتأكيد الصيدلية' },
                        { id: 'preparing', ar: '2. جاري التحضير' },
                        { id: 'ready_for_delivery', ar: '3. جاهز للتوصيل' },
                        { id: 'out_for_delivery', ar: '4. خرج للتوصيل' },
                        { id: 'delivered', ar: '5. تم التسليم' },
                        { id: 'rejected', ar: 'اعتذار / غير متوفر' },
                      ] as const
                    ).map((stBtn) => (
                      <button
                        key={stBtn.id}
                        type="button"
                        className="btn small ghost"
                        onClick={async () => {
                          try {
                            await updatePartnerOrderStatus(
                              ord.id,
                              stBtn.id as any,
                              `تم تحديث حالة الطلب بواسطة الصيدلية إلى: ${stBtn.ar}`,
                              `Order updated by pharmacy to: ${stBtn.id}`,
                              user?.uid || 'pharmacist',
                              role || 'pharmacy_owner'
                            );
                            showToast(isAr ? `تم تحديث حالة الطلب إلى: ${stBtn.ar}` : `Order status updated to ${stBtn.id}`);
                          } catch (err: unknown) {
                            console.error('[DAWAYA] status transition rejected:', err);
                            showToast(
                              isAr
                                ? 'الانتقال غير مسموح في تسلسل المراحل. راجع حالة الطلب وجرّب تاني.'
                                : 'That status transition is not allowed. Check the order state and try again.'
                            );
                          }
                        }}
                      >
                        {stBtn.ar}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: AUTHORIZED PHARMACY EMPLOYEES */}
      {activeTab === 'employees' && (
        <div className="stack">
          <section className="card stack">
            <h2 style={{ margin: 0 }}>{isAr ? 'إضافة صيدلي أو موظف معتمد بالصيدلية' : 'Add Authorized Pharmacy Staff'}</h2>
            <p className="small muted" style={{ margin: 0 }}>
              {isAr
                ? 'يتم تقييد صلاحيات الموظف ليعمل على مخزون وطلبات هذه الصيدلية فقط دون الوصول لأي صيدلية أخرى.'
                : 'Employees are strictly scoped to this pharmacy only.'}
            </p>
            <form onSubmit={handleAddEmployee} className="stack">
              <div className="form-row">
                <div className="form-group">
                  <label><b>{isAr ? 'الاسم بالكامل:' : 'Full Name:'} *</b></label>
                  <input value={empName} onChange={(e) => setEmpName(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'البريد الإلكتروني:' : 'Email:'} *</b></label>
                  <input type="email" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label><b>{isAr ? 'الدور الوظيفي بالصيدلية:' : 'Staff Role:'}</b></label>
                  <SmartChoiceSelect
                    value={empRole}
                    onChange={(v) => setEmpRole(v as any)}
                    modalTitle={isAr ? 'اختر الدور الوظيفي بالصيدلية' : 'Select Pharmacy Role'}
                    options={[
                      { value: 'pharmacy_manager', label: isAr ? 'مدير صيدلية (صلاحية كاملة للصيدلية)' : 'Pharmacy Manager' },
                      { value: 'pharmacist', label: isAr ? 'صيدلي (إدارة المخزون وتأكيد الروشتات والطلبات)' : 'Pharmacist' },
                      { value: 'employee', label: isAr ? 'مساعد صيدلي / مدخل بيانات المخزون' : 'Inventory Staff' },
                    ]}
                  />
                </div>
              </div>
              <button type="submit" className="btn" style={{ alignSelf: 'flex-start' }}>
                {isAr ? 'إضافة للفريق المعتمد' : 'Add Staff Member'}
              </button>
            </form>
          </section>
        </div>
      )}

      {/* TAB 5: OFFICIAL CORPORATE PARTNER STATEMENT (STRICTLY ISOLATED) */}
      {activeTab === 'reports' && (
        <CorporatePartnerStatementPanel
          userRole={role}
          pharmacyId={activePharmacyId}
          pharmacyName={activePharmacyName}
        />
      )}

      {/* TAB 6: REGISTER NEW PHARMACY APPLICATION */}
      {activeTab === 'register_pharmacy' && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>
            {isAr ? 'طلب انضمام صيدلية جديدة لشبكة دوايا (أو فرنشايز العلامة التجارية)' : 'Apply to Join DAWAYA Pharmacy Network'}
          </h2>
          <p className="small muted" style={{ margin: 0 }}>
            {isAr
              ? 'جميع الطلبات تخضع لمراجعة التراخيص وبطاقة النقابة من الإدارة المركزية، ولا تظهر الصيدلية كشريك معتمد إلا بعد الموافقة الرسمية.'
              : 'Applications remain Pending Review until license documents are verified by Central Administration.'}
          </p>

          <form onSubmit={handleSubmitApplication} className="stack">
            <div className="form-row">
              <div className="form-group">
                <label><b>{isAr ? 'اسم الصيدلية (عربي):' : 'Pharmacy Name (AR):'} *</b></label>
                <input value={regNameAr} onChange={(e) => setRegNameAr(e.target.value)} placeholder="مثال: صيدلية د. أحمد الشناوي" required />
              </div>
              <div className="form-group">
                <label><b>{isAr ? 'اسم الصيدلية (إنجليزي):' : 'Pharmacy Name (EN):'}</b></label>
                <input value={regNameEn} onChange={(e) => setRegNameEn(e.target.value)} placeholder="Dr. Ahmed Pharmacy" />
              </div>
              <div className="form-group">
                <label><b>{isAr ? 'نظام الانضمام المطلوب:' : 'Partnership Model:'}</b></label>
                <SmartChoiceSelect
                  value={regModel}
                  onChange={(v) => setRegModel(v as any)}
                  modalTitle={isAr ? 'اختر نظام الانضمام لشبكة دوايا' : 'Select Partnership Model'}
                  options={[
                    {
                      value: 'independent_partner',
                      label: isAr ? 'صيدلية شريكة مستقلة (إدراج المخزون واستقبال الطلبات)' : 'Independent Partner Pharmacy',
                      description: isAr ? 'تحتفظ الصيدلية باسمها مع ظهورها في بحث الأدوية وتلقي طلبات النطاق الجغرافي' : 'Retain independent branding with verified inventory listing',
                    },
                    {
                      value: 'dawaya_franchise',
                      label: isAr ? 'فرنشايز علامة دوايا (DAWAYA Franchise)' : 'DAWAYA Brand Franchise',
                      description: isAr ? 'العمل تحت الهوية البصرية والتشغيلية الموحدة لـ DAWAYA وفق القوانين المصرية' : 'Operate under DAWAYA brand & franchise contract',
                    },
                  ]}
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label><b>{isAr ? 'رقم ترخيص الصيدلية بوزارة الصحة / هيئة الدواء:' : 'Ministry License Number:'} *</b></label>
                <input value={regLicenseNo} onChange={(e) => setRegLicenseNo(e.target.value)} placeholder="LIC-XXXX" required />
              </div>
              <div className="form-group">
                <label><b>{isAr ? 'رقم السجل التجاري:' : 'Commercial Registry:'} *</b></label>
                <input value={regCommReg} onChange={(e) => setRegCommReg(e.target.value)} required />
              </div>
              <div className="form-group">
                <label><b>{isAr ? 'اسم الصيدلي المالك رباعياً:' : 'Pharmacist Owner Full Name:'} *</b></label>
                <input value={regOwnerName} onChange={(e) => setRegOwnerName(e.target.value)} required />
              </div>
              <div className="form-group">
                <label><b>{isAr ? 'رقم القيد بنقابة صيادلة مصر:' : 'Syndicate Registration #:'} *</b></label>
                <input value={regSyndicateNo} onChange={(e) => setRegSyndicateNo(e.target.value)} required />
              </div>
            </div>

            <div className="form-row">
              {(() => {
                const gObj = dynamicGovernorates.find((g) => g.id === regGovId) || null;
                const cObj = gObj
                  ? gObj.majorCities.find((mc) => mc.ar === regCity || mc.en === regCity) || null
                  : null;
                const villages = cObj ? cObj.districts : [];
                return (
                  <>
                    <div className="form-group">
                      <label><b>{isAr ? '1️⃣ المحافظة:' : '1. Governorate:'} *</b></label>
                      <SmartChoiceSelect
                        value={regGovId}
                        onChange={(v) => {
                          setRegGovId(v);
                          setRegCity('');
                          setRegDistrict('');
                          setRegDeliveryAreas([]);
                        }}
                        modalTitle={isAr ? 'اختر المحافظة' : 'Select Governorate'}
                        options={[
                          { value: '', label: isAr ? '— اختر المحافظة —' : '— Select Governorate —' },
                          ...dynamicGovernorates.map((g) => ({
                            value: g.id,
                            label: isAr ? g.nameAr : g.nameEn,
                          })),
                        ]}
                      />
                    </div>
                    <div className="form-group">
                      <label><b>{isAr ? '2️⃣ المركز / القسم / المدينة:' : '2. Markaz / City:'} *</b></label>
                      <SmartChoiceSelect
                        value={cObj ? cObj.ar : ''}
                        onChange={(v) => {
                          setRegCity(v);
                          setRegDistrict('');
                          setRegDeliveryAreas([]);
                        }}
                        modalTitle={isAr ? 'اختر المركز أو المدينة' : 'Select Markaz or City'}
                        options={[
                          { value: '', label: isAr ? '— اختر المركز أو المدينة —' : '— Select Markaz or City —' },
                          ...(gObj?.majorCities || []).map((mc) => ({
                            value: mc.ar,
                            label: isAr ? mc.ar : mc.en,
                          })),
                        ]}
                      />
                    </div>
                    <div className="form-group">
                      <label><b>{isAr ? '3️⃣ القرية / الحي / الشياخة:' : '3. Village / District:'} *</b></label>
                      <SmartChoiceSelect
                        value={villages.includes(regDistrict) ? regDistrict : ''}
                        onChange={(v) => setRegDistrict(v)}
                        modalTitle={isAr ? 'اختر القرية أو الحي' : 'Select Village or District'}
                        options={[
                          { value: '', label: isAr ? '— اختر القرية أو الحي —' : '— Select Village or District —' },
                          ...villages.map((vil) => ({
                            value: vil,
                            label: vil,
                          })),
                        ]}
                      />
                      <input
                        style={{ marginTop: '6px' }}
                        value={regDistrict}
                        onChange={(e) => setRegDistrict(e.target.value)}
                        placeholder={isAr ? 'أو اكتب اسم القرية / العزبة / الحي يدوياً...' : 'Or type village/district manually...'}
                        required
                      />
                    </div>
                  </>
                );
              })()}
              <div className="form-group">
                <label><b>{isAr ? 'هاتف الصيدلية والطوارئ:' : 'Pharmacy Phone:'} *</b></label>
                <input value={regPhone} onChange={(e) => setRegPhone(e.target.value)} required />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label><b>{isAr ? 'العنوان التفصيلي:' : 'Detailed Address:'} *</b></label>
                <input value={regAddress} onChange={(e) => setRegAddress(e.target.value)} placeholder={isAr ? 'الشارع، رقم العقار، علامة مميزة...' : 'Street, building, landmark...'} required />
              </div>
              <div className="form-group">
                <label><b>{isAr ? 'مواعيد العمل:' : 'Working Hours:'}</b></label>
                <input value={regHours} onChange={(e) => setRegHours(e.target.value)} placeholder={isAr ? 'مثال: يومياً من 9 ص حتى 12 م أو 24 ساعة' : 'e.g. Daily 9 AM - 12 AM'} />
              </div>
            </div>

            <div className="form-group stack" style={{ gap: '8px' }}>
              <label><b>{isAr ? 'صورة رخصة الصيدلية أو كارنيه النقابة (اختر صورة من الموبايل/الكمبيوتر أو الصق رابط HTTPS):' : 'Pharmacy License / Syndicate Card (Pick Image or Paste HTTPS Link):'}</b></label>
              <div className="row wrapRow" style={{ gap: '8px', alignItems: 'center' }}>
                <label
                  className="btn small"
                  style={{ cursor: uploadingLicenseDoc ? 'wait' : 'pointer', opacity: uploadingLicenseDoc ? 0.7 : 1, margin: 0 }}
                >
                  📷 {uploadingLicenseDoc
                    ? (isAr ? 'جارٍ ضغط الصورة...' : 'Compressing...')
                    : (isAr ? 'اختيار صورة الرخصة من الجهاز' : 'Choose License Photo')}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingLicenseDoc}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadLicenseFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {(regLicenseUrl.startsWith('https://') || regLicenseUrl.startsWith('data:image/')) && (
                  <span className="badge approved">✓ {isAr ? 'تم إرفاق صورة الوثيقة بنجاح' : 'Document attached'}</span>
                )}
              </div>
              <input
                type="url"
                dir="ltr"
                value={regLicenseUrl.startsWith('data:image/') ? '' : regLicenseUrl}
                onChange={(e) => setRegLicenseUrl(e.target.value)}
                placeholder={isAr ? 'أو الصق رابط HTTPS اختياري (مثل Google Drive)...' : 'Or paste optional HTTPS link...'}
              />
              {(regLicenseUrl.startsWith('data:image/') || (regLicenseUrl.startsWith('https://') && !regLicenseUrl.toLowerCase().includes('.pdf'))) && (
                <img
                  src={regLicenseUrl}
                  alt={isAr ? 'معاينة وثيقة الترخيص' : 'License preview'}
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                  style={{ maxWidth: '220px', maxHeight: '140px', borderRadius: '10px', border: '1px solid var(--line)', objectFit: 'cover' }}
                />
              )}
            </div>

            {/* Pharmacy Delivery Coverage Scope (نطاق الصيدلية والقرى المغطاة بالتوصيل) */}
            {(() => {
              const gObj = dynamicGovernorates.find((g) => g.id === regGovId) || null;
              const cObj = gObj
                ? gObj.majorCities.find((mc) => mc.ar === regCity || mc.en === regCity) || null
                : null;
              const centerVillages = cObj ? cObj.districts : [];
              return (
                <div
                  className="subcard stack"
                  style={{
                    background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.06) 0%, rgba(14, 165, 233, 0.06) 100%)',
                    border: '1.5px solid #10b981',
                    padding: '12px 14px',
                    gap: '8px',
                  }}
                >
                  <label style={{ color: '#047857', fontWeight: 800 }}>
                    🚚 {isAr
                      ? 'نطاق الصيدلية — القرى والأحياء الإضافية التي تغطيها بالتوصيل (حتى تظهر لمرضى هذه القرى أيضاً):'
                      : 'Pharmacy Delivery Coverage — Additional Villages & Districts Served:'}
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {centerVillages.map((vil) => {
                      const active = regDeliveryAreas.includes(vil) || vil === regDistrict;
                      return (
                        <button
                          key={vil}
                          type="button"
                          onClick={() => {
                            if (vil === regDistrict) return;
                            setRegDeliveryAreas((prev) =>
                              prev.includes(vil) ? prev.filter((x) => x !== vil) : [...prev, vil]
                            );
                          }}
                          style={{
                            padding: '5px 11px',
                            borderRadius: '999px',
                            border: active ? '1.5px solid #059669' : '1px solid #cbd5e1',
                            background: active ? '#059669' : '#ffffff',
                            color: active ? '#ffffff' : '#1e293b',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {active ? '✓ ' : '+ '}
                          {vil}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    value={regExtraAreasText}
                    onChange={(e) => setRegExtraAreasText(e.target.value)}
                    placeholder={
                      isAr
                        ? 'أضف قرى أو مناطق أخرى توصل لها الصيدلية (مفصولة بفاصلة)...'
                        : 'Add other villages/areas separated by commas...'
                    }
                  />
                </div>
              );
            })()}

            <button type="submit" className="btn" style={{ alignSelf: 'flex-start' }}>
              {isAr ? 'إرسال طلب الترخيص للمراجعة المركزية' : 'Submit Pharmacy Application for Review'}
            </button>
          </form>
        </section>
      )}
      </>)}
    </main>
  );
}

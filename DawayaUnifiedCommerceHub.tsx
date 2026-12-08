import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from './authContext';
import SmartChoiceSelect from './SmartChoiceSelect';
import { useSyncedHealthProfile } from './allergyData';
import { usePartnerEcosystem } from './partnerService';
import { EGYPTIAN_GOVERNORATES } from './partnerTypes';
import { UnslopIcon } from './UnslopIcons';
import { DawayaCompactIndexItem, getDawayaSearchSuggestions, useDawayaDrugDatabase } from './dawayaDrugDatabaseService';
import { solvePrescriptionBudget } from './dawayaDecisionEngine';
import {
  COMMERCE_UNIT_LABELS,
  computeUnitPricing,
  DawayaCommerceOrder,
  isValidEgyptianMobile,
  RetailUnit,
  submitCommerceOrder,
  saveOrderContact,
  getOrderContact,
  subscribeScopedCommerceOrdersAndRx,
  ORDER_CHAT_TTL_MS,
  encodePrivateOrderMsg,
  getRemainingChatHours,
  getVisibleOrderChat,
  useDawayaCommerce,
  splitOrdersByArchive,
  summarizeOrderLines,
  requestServerStockReturn,
} from './dawayaCommerceStore';
import { requestNotificationPermission } from './dawayaNotifications';
import DawayaCommerceAlerts from './DawayaCommerceAlerts';

const STATUS_BADGE: Record<string, { label: string; bg: string; color: string }> = {
  pending: { label: 'طلب جديد — بانتظار رد الصيدلية', bg: '#FEF3C7', color: '#92400E' },
  ready: { label: 'تم التأكيد والتجهيز — ظهر العنوان تلقائيًا للمندوب', bg: '#D1FAE5', color: '#065F46' },
  awaiting_customer: { label: 'بانتظار موافقتك على المتوفر', bg: '#FEF3C7', color: '#92400E' },
  partial_ready: { label: 'تم تجهيز المتوفر فقط (توجد نواقص)', bg: '#FEF3C7', color: '#92400E' },
  customer_declined: { label: 'رفضت الطلب — رجع المخزون للصيدلية', bg: '#FEE2E2', color: '#991B1B' },
  rejected: { label: 'اعتذرت الصيدلية عن الطلب', bg: '#FEE2E2', color: '#991B1B' },
  picked_up: { label: 'استلمه المندوب — في الطريق إليك', bg: '#CFFAFE', color: '#155E75' },
  delivered: { label: 'تم التوصيل والاستلام بالكامل', bg: '#D1FAE5', color: '#065F46' },
  partial_return: { label: 'تم التسليم مع مرتجع للرف', bg: '#F3E8FF', color: '#6B21A8' },
  returned: { label: 'مرتجع بالكامل للرف', bg: '#FFE4E6', color: '#9F1239' },
  cancelled: { label: 'ملغي', bg: '#E2E8F0', color: '#334155' },
};

function calcDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

interface SelectablePharmacyItem {
  id: string;
  name: string;
  city: string;
  governorateId: string;
  districts: string[];
  deliveryFee: number;
  chainId?: string;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  inUserArea: boolean;
}

export default function DawayaUnifiedCommerceHub() {
  const { user, role, pharmacyId: rolePharmacyId, openAuthModal } = useAuth();
  const { state, updateState } = useDawayaCommerce({ syncCloud: true });
  const { partners: verifiedPartners, branches: partnerBranches } = usePartnerEcosystem();
  const { profile: userHealthProfile } = useSyncedHealthProfile();
  const flags = state.featureFlags;

  const [activeTab, setActiveTab] = useState<'cart' | 'budget' | 'orders' | 'rx' | 'inbox'>('cart');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [checkoutHint, setCheckoutHint] = useState('');
  const [orderError, setOrderError] = useState('');
  const [rxBudgetEgp, setRxBudgetEgp] = useState('250');
  const [rxBudgetSearch, setRxBudgetSearch] = useState('');
  const [rxBudgetLines, setRxBudgetLines] = useState<Array<{ item: DawayaCompactIndexItem; qty: number }>>([]);
  const [rxBudgetPhoto, setRxBudgetPhoto] = useState<string>('');
  const { indexItems: budgetDbMeds } = useDawayaDrugDatabase();
  const rxBudgetMatches = useMemo(() => {
    if (!rxBudgetSearch.trim() || !Array.isArray(budgetDbMeds)) return [];
    return getDawayaSearchSuggestions(budgetDbMeds, rxBudgetSearch.trim(), 8).items || [];
  }, [budgetDbMeds, rxBudgetSearch]);
  const rxBudgetResult = useMemo(
    () => solvePrescriptionBudget(rxBudgetLines, Math.max(0, Number(rxBudgetEgp) || 0)),
    [rxBudgetLines, rxBudgetEgp]
  );
  const [promoInput, setPromoInput] = useState('');
  const [appliedCode, setAppliedCode] = useState('');
  const [orderChatDrafts, setOrderChatDrafts] = useState<Record<string, string>>({});
  const { active: activeOrders, archived: archivedOrders } = splitOrdersByArchive(state.orders || []);
  const [rxChatDraft, setRxChatDraft] = useState('');
  const [rxUploadPreview, setRxUploadPreview] = useState<string>('');
  const [rxTargetPharmacyId, setRxTargetPharmacyId] = useState<string>('');
  const [rxSelectedThreadId, setRxSelectedThreadId] = useState<string>('');
  const [pharmacyGovFilter, setPharmacyGovFilter] = useState<string>(() => userHealthProfile.governorateId || 'all');
  const [pharmacySearchQ, setPharmacySearchQ] = useState<string>('');
  const [userGps, setUserGps] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);

  useEffect(() => {
    return subscribeScopedCommerceOrdersAndRx({
      uid: user?.uid,
      role,
      pharmacyId: rolePharmacyId,
    });
  }, [user?.uid, role, rolePharmacyId]);

  const handleCompressRxPhoto = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setRxUploadPreview(canvas.toDataURL('image/jpeg', 0.72));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };
  const [toast, setToast] = useState<string>('');

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3600);
  };

  const handleLocateNearestPharmacies = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      notify('المتصفح لا يدعم تحديد الموقع الجغرافي — يمكنك التصفية بالمحافظة أو اسم المنطقة.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setPharmacyGovFilter('all');
        setGpsLoading(false);
        notify('تم تحديد موقعك وترتيب الصيدليات من الأقرب إليك.');
      },
      () => {
        setGpsLoading(false);
        notify('تعذر الوصول لموقعك (GPS) — يمكنك اختيار محافظتك أو البحث باسم المنطقة.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // Merge commerce pharmacies with verified published partner pharmacies so user can pick ANY nearby/approved pharmacy
  const availablePharmacies = useMemo<SelectablePharmacyItem[]>(() => {
    const map = new Map<string, SelectablePharmacyItem>();
    const userGov = (userHealthProfile.governorateId || '').toLowerCase().trim();
    const userCity = (userHealthProfile.cityCenter || '').toLowerCase().trim();
    const userVillage = (userHealthProfile.districtVillage || '').toLowerCase().trim();

    for (const p of state.pharmacies) {
      const cityLower = (p.city || '').toLowerCase();
      const inUserArea = Boolean(
        (userCity && cityLower.includes(userCity)) ||
        (userVillage && cityLower.includes(userVillage))
      );
      map.set(p.id, {
        id: p.id,
        name: p.name,
        city: p.city || '',
        governorateId: '',
        districts: [],
        deliveryFee: p.deliveryFee ?? 0,
        chainId: p.chainId,
        lat: null,
        lng: null,
        distanceKm: null,
        inUserArea,
      });
    }

    for (const vp of verifiedPartners) {
      if (vp.publicationStatus !== 'published' || vp.verificationStatus !== 'verified') continue;
      const vpBranches = partnerBranches.filter((b) => b.partnerId === vp.id && b.branchStatus === 'active');
      const primaryBranch = vpBranches.find((b) => b.latitude != null && b.longitude != null) || vpBranches[0];
      const govId = primaryBranch?.governorateId || vp.supportedGovernorates?.[0] || '';
      const cityName = primaryBranch?.city || vp.supportedCities?.[0] || '';
      const districts = Array.from(
        new Set([
          ...(vp.supportedDistricts || []),
          ...(primaryBranch?.serviceDistricts || []),
          ...(primaryBranch?.district ? [primaryBranch.district] : []),
        ].filter(Boolean))
      );
      const lat = primaryBranch?.latitude ?? null;
      const lng = primaryBranch?.longitude ?? null;
      const dist = userGps && lat != null && lng != null ? calcDistanceKm(userGps.lat, userGps.lng, lat, lng) : null;
      const inUserArea = Boolean(
        (userGov && (govId.toLowerCase() === userGov || (vp.supportedGovernorates || []).some((g) => g.toLowerCase() === userGov))) ||
        (userCity && cityName.toLowerCase().includes(userCity)) ||
        (userVillage && districts.some((d) => d.toLowerCase().includes(userVillage)))
      );

      const existing = map.get(vp.id);
      if (existing) {
        existing.governorateId = existing.governorateId || govId;
        existing.city = existing.city || cityName;
        existing.districts = districts.length > 0 ? districts : existing.districts;
        existing.lat = lat;
        existing.lng = lng;
        existing.distanceKm = dist;
        existing.inUserArea = existing.inUserArea || inUserArea;
      } else {
        map.set(vp.id, {
          id: vp.id,
          name: vp.nameAr || vp.name,
          city: cityName,
          governorateId: govId,
          districts,
          deliveryFee: 0,
          lat,
          lng,
          distanceKm: dist,
          inUserArea,
        });
      }
    }

    const list = Array.from(map.values());
    list.sort((a, b) => {
      if (a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm;
      if (a.distanceKm != null) return -1;
      if (b.distanceKm != null) return 1;
      if (a.inUserArea !== b.inUserArea) return a.inUserArea ? -1 : 1;
      return a.name.localeCompare(b.name, 'ar');
    });
    return list;
  }, [state.pharmacies, verifiedPartners, partnerBranches, userGps, userHealthProfile.governorateId, userHealthProfile.cityCenter, userHealthProfile.districtVillage]);

  const filteredPharmacies = useMemo(() => {
    const q = pharmacySearchQ.trim().toLowerCase();
    return availablePharmacies.filter((p) => {
      if (pharmacyGovFilter && pharmacyGovFilter !== 'all') {
        const govObj = EGYPTIAN_GOVERNORATES.find((g) => g.id === pharmacyGovFilter);
        const matchesGov =
          p.governorateId === pharmacyGovFilter ||
          (govObj && (p.city.toLowerCase().includes(govObj.nameAr.toLowerCase()) || p.city.toLowerCase().includes(govObj.nameEn.toLowerCase())));
        if (!matchesGov) return false;
      }
      if (q) {
        const hay = `${p.name} ${p.city} ${p.districts.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [availablePharmacies, pharmacyGovFilter, pharmacySearchQ]);

  // Strict explicit selection: NEVER silently auto-send to an arbitrary pharmacies[0]
  const selectedPh = useMemo(
    () => availablePharmacies.find((p) => p.id === state.selectedPharmacyId) || null,
    [availablePharmacies, state.selectedPharmacyId]
  );

  const cartSummary = useMemo(() => {
    const phId = selectedPh?.id || '';
    const rows = state.cart.map((ci) => {
      const calc = computeUnitPricing(state, phId, ci.medId, ci.customBoxPrice || 50);
      const unitPrice =
        ci.unit === 'box' ? calc.boxPrice : ci.unit === 'strip' ? calc.stripPrice : calc.tabletPrice;
      const lineTotal = Math.round(unitPrice * ci.qty * 100) / 100;
      return { ...ci, calc, unitPrice, lineTotal };
    });
    const subtotal = Math.round(rows.reduce((s, r) => s + r.lineTotal, 0) * 100) / 100;
    const promo =
      flags.promoCodesEnabled && appliedCode
        ? state.promoCodes.find(
            (p) => p.code === appliedCode && p.active && (p.scope === 'all' || p.scope === phId)
          )
        : null;
    const discount = promo ? Math.round(((subtotal * promo.discountPct) / 100) * 100) / 100 : 0;
    const deliveryFee = rows.length > 0 && selectedPh ? (state.salesSettings.deliveryFeeOverrideEgp ?? selectedPh.deliveryFee) : 0;
    const grandTotal = Math.max(0, Math.round((subtotal - discount + deliveryFee) * 100) / 100);
    return { rows, subtotal, discount, deliveryFee, grandTotal, promo };
  }, [state, selectedPh, appliedCode, flags.promoCodesEnabled, budgetDbMeds]);

  const sales = state.salesSettings;
  const checkoutBlock = !sales.acceptingOrders ? 'استقبال الطلبات متوقف مؤقتًا'
    : !sales.cashOnDeliveryEnabled ? 'الدفع كاش متوقف حاليًا، لا توجد وسيلة دفع أخرى مفعّلة'
    : cartSummary.subtotal - cartSummary.discount < sales.minimumOrderEgp ? `الحد الأدنى للأدوية بعد الخصم ${sales.minimumOrderEgp} ج.م`
    : '';

  const addrValid = state.customerAddress.trim().length >= 6;
  const phoneValid = isValidEgyptianMobile(state.customerPhone);
  const canCheckout =
    !checkoutBlock &&
    Boolean(selectedPh) &&
    cartSummary.rows.length > 0 &&
    !cartSummary.rows.some((r) => r.calc.priceUnavailable) &&
    (!flags.mandatoryContactAutoReveal || (addrValid && phoneValid));

  const updateCartItem = (cartKey: string, patch: { qty?: number; unit?: RetailUnit }) => {
    updateState((prev) => ({
      ...prev,
      cart: prev.cart
        .map((c) => {
          if (c.cartKey !== cartKey) return c;
          const nextQty = patch.qty !== undefined ? patch.qty : c.qty;
          const nextUnit = patch.unit !== undefined ? patch.unit : c.unit;
          return { ...c, qty: nextQty, unit: nextUnit, cartKey: `${c.medId}__${nextUnit}` };
        })
        .filter((c) => c.qty > 0),
    }));
  };

  const handleConfirmPurchase = async () => {
    if (submittingOrder) return;
    if (checkoutBlock) { setOrderError(checkoutBlock); return; }
    if (!user) {
      notify('يرجى تسجيل الدخول أولاً لإرسال طلبك للصيدلية ومتابعته لحظياً.');
      openAuthModal('login');
      return;
    }
    if (cartSummary.rows.some((r) => r.calc.priceUnavailable)) { setOrderError('فيه صنف سعره مش متاح في الموسوعة. مش هنرسل طلب بسعر تخميني.'); return; }
    if (!canCheckout || !selectedPh) return;
    const newOrderId = `DW-${Date.now().toString(36).toUpperCase()}-${(user?.uid || '').slice(0, 5)}`;
    const patientName = user?.displayName || user?.email?.split('@')[0] || 'عميل دوايا';

    const contact = {
      patientUid: user?.uid || '',
      pharmacyId: selectedPh.id,
      phone: state.customerPhone.trim(),
      address: state.customerAddress.trim(),
    };

    const newOrder: DawayaCommerceOrder = {
      id: newOrderId,
      patientName,
      patientUid: user?.uid,
      pharmacyId: selectedPh.id,
      pharmacyName: selectedPh.name,
      courierId: '',
      items: cartSummary.rows.map((r) => ({
        medId: r.medId,
        medName: r.medName,
        unit: r.unit,
        qty: r.qty,
        unitPrice: r.unitPrice,
        returnedQty: 0,
      })),
      subtotal: cartSummary.subtotal,
      discount: cartSummary.discount,
      deliveryFee: cartSummary.deliveryFee,
      total: cartSummary.grandTotal,
      collectedCash: cartSummary.grandTotal,
      status: 'pending',
      deducted: false,
      locationRevealed: false,
      returnNote: '',
      time: 'الآن',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      chat: [
        {
          sender: 'patient',
          text: `تم إرسال الطلب من العربة بإجمالي ${cartSummary.grandTotal} ج.م كاش. سيظهر العنوان ورقم الموبايل تلقائيًا عند موافقة الصيدلية.`,
          time: 'الآن',
        },
      ],
    };

    setOrderError('');
    setSubmittingOrder(true);

    // The phone and address go into their own document: the order document the pharmacy
    // can read never carries them, so the server can keep them hidden until acceptance.
    let contactSaved = false;
    try {
      await saveOrderContact(newOrderId, contact);
      contactSaved = true;
    } catch {
      contactSaved = false;
    }
    // Until the contact collection is allowed by the published rules, fall back to the old
    // fields on the order so the pharmacy can still deliver, and say so on screen.
    const orderForServer: DawayaCommerceOrder = contactSaved
      ? newOrder
      : { ...newOrder, savedPhone: contact.phone, savedAddress: contact.address };
    const localOrder: DawayaCommerceOrder = {
      ...newOrder,
      savedPhone: contact.phone,
      savedAddress: contact.address,
    };

    try {
      await submitCommerceOrder(orderForServer);
    } catch {
      setSubmittingOrder(false);
      setOrderError('تعذر إرسال الطلب، حاول تاني');
      return;
    }

    updateState((prev) => {
      const updatedPromos = cartSummary.promo
        ? prev.promoCodes.map((p) =>
            p.code === cartSummary.promo!.code ? { ...p, usedCount: p.usedCount + 1 } : p
          )
        : prev.promoCodes;

      return {
        ...prev,
        cart: [],
        promoCodes: updatedPromos,
        orders: [localOrder, ...prev.orders],
        orderContacts: { ...(prev.orderContacts || {}), [newOrderId]: contact },
      };
    });
    setSubmittingOrder(false);
    setAppliedCode('');
    setPromoInput('');
    setActiveTab('orders');
    notify(`تم تأكيد الشراء وإرسال الطلب ${newOrderId} بنجاح`);
    // The one moment the permission request makes sense: the customer just placed an
    // order and wants to hear when the pharmacy answers. Never on first load.
    void requestNotificationPermission();
    if (!contactSaved) {
      notify('الطلب اتحفظ، لكن بيانات التواصل لسه على مستند الطلب — نشر قواعد Firebase الجديدة هو اللي يخفيها عن الصيدلية لحد الموافقة.');
    }
  };

  /** Rebuilds the cart from a past order, priced at what the pharmacy charges today. */
  const reorderPastOrder = (ord: DawayaCommerceOrder) => {
    const lines = (ord.items || []).filter(
      (it) => it.availability !== 'unavailable' && Number(it.qty) > 0
    );
    if (lines.length === 0) {
      notify('الطلب ده مكنش فيه أصناف متوفرة تعيدها');
      return;
    }
    updateState((prev) => {
      const nextCart = [...(prev.cart || [])];
      lines.forEach((it) => {
        const pricing = computeUnitPricing(prev, ord.pharmacyId, it.medId);
        const unitPrice =
          it.unit === 'box' ? pricing.boxPrice : it.unit === 'strip' ? pricing.stripPrice : pricing.tabletPrice;
        const key = `${it.medId}::${it.unit}`;
        const existing = nextCart.find((c) => c.cartKey === key);
        if (existing) existing.qty += Number(it.qty);
        else
          nextCart.push({
            cartKey: key,
            medId: it.medId,
            medName: it.medName,
            unit: it.unit,
            qty: Number(it.qty),
            customBoxPrice: unitPrice,
          });
      });
      return { ...prev, cart: nextCart, selectedPharmacyId: ord.pharmacyId };
    });
    setActiveTab('cart');
    notify('رجّعنا أصناف الطلب للسلة بأسعار النهاردة — راجعها وأكّد الطلب');
  };

  /** A printable receipt for one delivered order, built on the device: no dependency. */
  const downloadOrderReceipt = (ord: DawayaCommerceOrder) => {
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const rows = (ord.items || [])
      .map((it) => {
        const lineTotal = Math.round(Number(it.unitPrice || 0) * Number(it.qty || 0) * 100) / 100;
        return `<tr><td>${esc(it.medName)}</td><td>${esc(it.qty)} ${esc(COMMERCE_UNIT_LABELS[it.unit])}</td><td>${esc(it.unitPrice || 0)}</td><td>${esc(lineTotal)}</td></tr>`;
      })
      .join('');
    const delivered = ord.archivedAt || ord.updatedAt || ord.createdAt;
    const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>فاتورة ${esc(ord.id)}</title>
<style>body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;padding:28px;color:#0D1F38}
h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:0 0 18px;color:#475569;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #CBD5E1;padding:7px 9px;text-align:right}
th{background:#F1F5F9}tr:nth-child(even) td{background:#F8FAFC}
.total{margin-top:14px;font-size:15px;font-weight:800}
.muted{font-size:12px;color:#64748B;margin-top:18px;line-height:1.7}</style></head><body>
<h1>دوايا — فاتورة طلب</h1>
<h2>${esc(ord.pharmacyName)} • رقم الطلب ${esc(ord.id)} • ${esc(new Date(delivered || Date.now()).toLocaleString('ar-EG'))}</h2>
<table><thead><tr><th>الصنف</th><th>الكمية</th><th>سعر الوحدة (ج.م)</th><th>الإجمالي (ج.م)</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="total">الإجمالي المدفوع كاش: ${esc(ord.collectedCash)} ج.م</div>
<div class="muted">الدفع عند الاستلام. الفاتورة دي صادرة من حسابك على دوايا بعد استلام الطلب، وبتخصم أي مرتجع اتسجل على الطلب.</div>
</body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dawaya-receipt-${ord.id}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    notify('نزّلنا الفاتورة على جهازك');
  };

  /** One tap, written on the order the pharmacy already reads in its reports. */
  const rateDeliveredOrder = (ord: DawayaCommerceOrder, stars: number) => {
    const now = Date.now();
    updateState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === ord.id ? { ...o, rating: { stars, at: now }, updatedAt: now } : o
      ),
    }));
    notify('شكرًا — تقييمك ظهر في تقارير الصيدلية');
  };

  if (!flags.shoppingAndCartEnabled) {
    return (
      <main className="wrap narrow" dir="rtl" style={{ paddingBlock: '24px' }}>
        <div
          className="card"
          style={{
            background: '#0D1F38',
            color: '#FFFFFF',
            borderRadius: '20px',
            padding: '28px',
            borderBottom: '4px solid #0a6b4e',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <UnslopIcon name="lock" size={20} color="#CFD29D" />
            <h1 style={{ margin: 0, fontSize: '1.2rem' }}>الطلب والشراء أونلاين غير مفعّل حاليًا</h1>
          </div>
          <p style={{ margin: '0 0 14px', color: '#CBD5E1', fontSize: '0.88rem' }}>
            يمكنك تصفح موسوعة الأدوية والبدائل والأسعار الرسمية بحرية.
          </p>
          <Link
            to="/medicines"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: '#0a6b4e',
              color: '#FFFFFF',
              padding: '9px 16px',
              borderRadius: '12px',
              textDecoration: 'none',
              fontWeight: 800,
              fontSize: '0.84rem',
            }}
          >
            <UnslopIcon name="pill" size={15} />
            <span>الانتقال إلى موسوعة الأدوية</span>
          </Link>
        </div>
      </main>
    );
  }

  const rx = state.rxThreads[0] || null;

  return (
    <main className="wrap" dir="rtl" style={{ paddingBlock: '20px', maxWidth: '920px' }}>
      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: '20px',
            left: '20px',
            zIndex: 90,
            background: '#0D1F38',
            color: '#FFFFFF',
            borderRight: '4px solid #0a6b4e',
            padding: '12px 18px',
            borderRadius: '14px',
            fontWeight: 700,
            fontSize: '0.85rem',
            boxShadow: '0 14px 30px rgba(0,0,0,0.28)',
          }}
        >
          {toast}
        </div>
      )}

      {/* Clean Header */}
      <section
        style={{
          background: '#0D1F38',
          color: '#FFFFFF',
          borderRadius: '12px',
          padding: '18px',
          borderBottom: '1px solid rgba(255,255,255,0.14)',
          marginBottom: '18px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600, color: '#ffffff' }}>عربة التسوق وطلباتي</h1>
            <p style={{ margin: '4px 0 0', color: '#CBD5E1', fontSize: '0.82rem' }}>
              تظهر هنا فقط الأدوية التي أضفتها من موسوعة الأدوية — الدفع كاش عند الاستلام.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {(
              [
                { id: 'cart', label: `العربة (${state.cart.length})`, icon: 'cart' },
                { id: 'budget', label: 'محسّن ميزانية الروشتة ', icon: 'sparkles' },
                { id: 'orders', label: `طلباتي (${activeOrders.length})`, icon: 'filetext' },
                ...(flags.rxChatEnabled ? [{ id: 'rx', label: 'الروشتات', icon: 'camera' }] : []),
                ...(flags.promoCodesEnabled ? [{ id: 'inbox', label: `رسائلي (${state.customerInbox.length})`, icon: 'bell' }] : []),
              ] as Array<{ id: 'cart' | 'budget' | 'orders' | 'rx' | 'inbox'; label: string; icon: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 13px',
                  borderRadius: '12px',
                  border: activeTab === tab.id ? '1.5px solid #CFD29D' : '1px solid rgba(255,255,255,0.18)',
                  background: activeTab === tab.id ? '#0a6b4e' : 'rgba(255,255,255,0.08)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                <UnslopIcon name={tab.icon} size={14} />
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* TAB 1: PURE CART ONLY (ZERO SAMPLE MEDICINES) */}
      {activeTab === 'cart' && (
        <section className="card" style={{ padding: '20px', borderRadius: '20px', display: 'grid', gap: '16px' }}>
          {/* Interactive Nearby & Manual Pharmacy Selector (Never auto-sends to a random pharmacy) */}
          <div style={{ display: 'grid', gap: '10px', padding: '14px', borderRadius: '16px', background: '#F8FAFC', border: selectedPh ? '1.5px solid #0a6b4e' : '1.5px solid #F59E0B' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <label style={{ fontSize: '0.86rem', fontWeight: 900, color: '#0D1F38' }}>
                 اختر الصيدلية التي تريد الطلب منها (الأقرب لك أو حسب اختيارك):
              </label>
              <button
                type="button"
                onClick={handleLocateNearestPharmacies}
                disabled={gpsLoading}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '999px',
                  border: '1px solid #0284C7',
                  background: userGps ? '#0284C7' : '#E0F2FE',
                  color: userGps ? '#FFFFFF' : '#0369A1',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                }}
              >
                <UnslopIcon name="map_pin" size={14} />
                <span>{gpsLoading ? 'جارٍ تحديد موقعك...' : userGps ? '✓ مرتّب حسب الأقرب لموقعك' : ' الأقرب لموقعي (GPS)'}</span>
              </button>
            </div>

            {availablePharmacies.length > 0 ? (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px' }}>
                  <SmartChoiceSelect
                    value={pharmacyGovFilter}
                    onChange={(val) => setPharmacyGovFilter(val)}
                    options={[
                      { value: 'all', label: 'كل المحافظات والمناطق' },
                      ...EGYPTIAN_GOVERNORATES.map((g) => ({ value: g.id, label: g.nameAr })),
                    ]}
                    modalTitle="تصفية حسب المحافظة"
                  />
                  <input
                    type="search"
                    value={pharmacySearchQ}
                    onChange={(e) => setPharmacySearchQ(e.target.value)}
                    placeholder="ابحث باسم الصيدلية أو القرية / الحي..."
                    style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px 12px', fontSize: '0.82rem', background: '#FFFFFF' }}
                  />
                </div>

                {!selectedPh && (
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#B45309', background: '#FEF3C7', padding: '8px 12px', borderRadius: '10px' }}>
                     اختر الصيدلية المطلوبة من القائمة بالأسفل أولاً — لن يتم إرسال طلبك لأي صيدلية عشوائية بدون اختيارك.
                  </div>
                )}

                {filteredPharmacies.length === 0 ? (
                  <div style={{ padding: '12px', borderRadius: '10px', background: '#FFFFFF', border: '1px dashed #CBD5E1', fontSize: '0.82rem', color: '#475569' }}>
                    لا توجد صيدليات مطابقة في هذه المنطقة حالياً — جرّب اختيار «كل المحافظات والمناطق» أو مسح البحث.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                    {filteredPharmacies.map((p) => {
                      const isPicked = selectedPh?.id === p.id;
                      const govName = EGYPTIAN_GOVERNORATES.find((g) => g.id === p.governorateId)?.nameAr || '';
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => updateState((prev) => ({ ...prev, selectedPharmacyId: p.id }))}
                          style={{
                            textAlign: 'right',
                            padding: '10px 12px',
                            borderRadius: '12px',
                            border: isPicked ? '2px solid #0a6b4e' : '1px solid #CBD5E1',
                            background: isPicked ? '#ECFDF5' : '#FFFFFF',
                            cursor: 'pointer',
                            display: 'grid',
                            gap: '4px',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontSize: '0.86rem', color: '#0D1F38' }}>{p.name}</strong>
                            {isPicked && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#065F46', background: '#A7F3D0', padding: '2px 8px', borderRadius: '999px' }}>
                                ✓ مختارة
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                            {[govName, p.city, p.districts.slice(0, 2).join('، ')].filter(Boolean).join(' — ') || 'صيدلية معتمدة'}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '0.72rem', fontWeight: 800 }}>
                            {p.distanceKm != null && (
                              <span style={{ color: '#0369A1', background: '#E0F2FE', padding: '2px 7px', borderRadius: '999px' }}>
                                 على بُعد {p.distanceKm} كم
                              </span>
                            )}
                            {p.inUserArea && p.distanceKm == null && (
                              <span style={{ color: '#065F46', background: '#D1FAE5', padding: '2px 7px', borderRadius: '999px' }}>
                                 في منطقتك
                              </span>
                            )}
                            <span style={{ color: '#334155', background: '#F1F5F9', padding: '2px 7px', borderRadius: '999px' }}>
                              التوصيل: {(state.salesSettings.deliveryFeeOverrideEgp ?? p.deliveryFee) === 0 ? 'مجاني' : `${state.salesSettings.deliveryFeeOverrideEgp ?? p.deliveryFee} ج.م`}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div style={{ padding: '12px', borderRadius: '12px', background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: '0.82rem', fontWeight: 700 }}>
                لم يتم تفعيل صيدليات شريكة بعد — يمكنك تجميع أدويتك في العربة لحين اعتماد أول صيدلية.
              </div>
            )}
          </div>

          {/* Cart Items */}
          {cartSummary.rows.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 16px', background: '#F8FAFC', borderRadius: '16px', border: '1.5px dashed #CBD5E1', display: 'grid', gap: '12px', justifyItems: 'center' }}>
              <UnslopIcon name="cart" size={32} color="#94A3B8" />
              <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0D1F38' }}>عربة التسوق فارغة حاليًا</div>
              <div style={{ fontSize: '0.82rem', color: '#64748B' }}>
                ابحث عن الأدوية التي تحتاجها واضغط «أضف للعربة» لتظهر هنا تلقائيًا.
              </div>
              <Link
                to="/medicines"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  background: '#0a6b4e',
                  color: '#FFFFFF',
                  padding: '10px 18px',
                  borderRadius: '12px',
                  textDecoration: 'none',
                  fontWeight: 800,
                  fontSize: '0.84rem',
                }}
              >
                <UnslopIcon name="search" size={15} />
                <span>تصفح الأدوية وإضافة للعربة</span>
              </Link>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '10px' }}>
              {cartSummary.rows.map((r) => (
                <div
                  key={r.cartKey}
                  style={{
                    padding: '14px',
                    borderRadius: '14px',
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    display: 'grid',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0D1F38' }}>{r.medName}</div>
                      {flags.unifiedPharmacyPrices && <div style={{ color: r.calc.priceUnavailable ? '#B91C1C' : '#047857', fontSize: '0.78rem' }}>{r.calc.priceUnavailable ? 'السعر غير متاح، الطلب متوقف لهذا الصنف' : 'سعر موحّد من الموسوعة'}</div>}
                      <div style={{ fontSize: '0.78rem', color: '#475569' }}>
                        {r.qty} {COMMERCE_UNIT_LABELS[r.unit]} × {r.unitPrice} ج.م ={' '}
                        <strong style={{ color: '#0097A7' }}>{r.lineTotal} ج.م</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateCartItem(r.cartKey, { qty: 0 })}
                      style={{ border: 'none', background: '#FFE4E6', color: '#BE123C', borderRadius: '8px', padding: '7px', cursor: 'pointer' }}
                      aria-label="حذف"
                    >
                      <UnslopIcon name="trash" size={14} />
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {(
                        [
                          { id: 'box' as RetailUnit, ok: true },
                          { id: 'strip' as RetailUnit, ok: flags.unitRetailEnabled && r.calc.allowStrip },
                          { id: 'tablet' as RetailUnit, ok: flags.unitRetailEnabled && r.calc.allowTablet },
                        ]
                      )
                        .filter((u) => u.ok)
                        .map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => updateCartItem(r.cartKey, { unit: u.id })}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '8px',
                              fontSize: '0.74rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                              border: r.unit === u.id ? '1.5px solid #0a6b4e' : '1px solid #CBD5E1',
                              background: r.unit === u.id ? '#0a6b4e' : '#FFFFFF',
                              color: r.unit === u.id ? '#FFFFFF' : '#0D1F38',
                            }}
                          >
                            {COMMERCE_UNIT_LABELS[u.id]}
                          </button>
                        ))}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => updateCartItem(r.cartKey, { qty: r.qty - 1 })}
                        style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 800, cursor: 'pointer' }}
                      >
                        -
                      </button>
                      <strong style={{ minWidth: '28px', textAlign: 'center', fontSize: '0.84rem' }}>{r.qty}</strong>
                      <button
                        type="button"
                        onClick={() => updateCartItem(r.cartKey, { qty: r.qty + 1 })}
                        style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 800, cursor: 'pointer' }}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Promo Code */}
          {flags.promoCodesEnabled && cartSummary.rows.length > 0 && (
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                placeholder="أدخل كود الخصم إن وجد..."
                style={{ flex: 1, border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.82rem', fontWeight: 800 }}
              />
              <button
                type="button"
                onClick={() => {
                  const code = promoInput.trim().toUpperCase();
                  const match = state.promoCodes.find(
                    (p) => p.code === code && p.active && (p.scope === 'all' || p.scope === selectedPh?.id)
                  );
                  if (!match) {
                    notify('كود الخصم غير صالح');
                    return;
                  }
                  if (match.usedCount >= match.maxUsesPerUser) {
                    notify(`انتهى الحد الأقصى لاستخدام الكود ${code}`);
                    return;
                  }
                  setAppliedCode(match.code);
                  notify(`تم تفعيل الكود ${match.code} بخصم ${match.discountPct}%`);
                }}
                style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
              >
                تطبيق
              </button>
            </div>
          )}

          {/* Mandatory Address & Mobile Phone */}
          {cartSummary.rows.length > 0 && (
            <div
              style={{
                padding: '14px',
                borderRadius: '14px',
                border: addrValid && phoneValid ? '1.5px solid #A7F3D0' : '1.5px solid #FDA4AF',
                background: addrValid && phoneValid ? '#ECFDF5' : '#FFF1F2',
                display: 'grid',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '0.82rem', color: '#0D1F38' }}>
                <UnslopIcon name="map_pin" size={15} color="#0a6b4e" />
                <span>العنوان ورقم الموبايل (إلزامي لإتمام الشراء)</span>
              </div>
              <input
                type="text"
                value={state.customerAddress}
                onChange={(e) => updateState((prev) => ({ ...prev, customerAddress: e.target.value }))}
                placeholder="المنطقة والشارع ورقم العمارة والدور..."
                style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.82rem', fontWeight: 700, background: '#FFFFFF' }}
              />
              <input
                type="tel"
                dir="ltr"
                value={state.customerPhone}
                onChange={(e) => updateState((prev) => ({ ...prev, customerPhone: e.target.value }))}
                placeholder="010xxxxxxxx"
                style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.82rem', fontWeight: 700, background: '#FFFFFF' }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', fontWeight: 700, color: addrValid && phoneValid ? '#065F46' : '#9F1239' }}>
                <UnslopIcon name="lock" size={13} />
                <span>
                  {addrValid && phoneValid
                    ? 'بياناتك محمية بالخصوصية ولا تظهر للصيدلية أو المندوب إلا أوتوماتيك عند موافقة الصيدلية.'
                    : 'لا يمكن إتمام الطلب بدون إدخال العنوان بالتفصيل ورقم موبايل مصري صحيح (11 رقم).'}
                </span>
              </div>
            </div>
          )}

          {/* Totals & Confirm Button */}
          {cartSummary.rows.length > 0 && (
            <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '12px', display: 'grid', gap: '6px', fontSize: '0.86rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569', fontWeight: 700 }}>
                <span>إجمالي الأدوية</span>
                <span>{cartSummary.subtotal} ج.م</span>
              </div>
              {cartSummary.discount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0a6b4e', fontWeight: 800 }}>
                  <span>خصم الكوبون ({cartSummary.promo?.code})</span>
                  <span>-{cartSummary.discount} ج.م</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569', fontWeight: 700 }}>
                <span>التوصيل</span>
                <span>{cartSummary.deliveryFee === 0 ? 'مجاني' : `${cartSummary.deliveryFee} ج.م`}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.05rem', color: '#0D1F38', paddingTop: '4px' }}>
                <span>الصافي كاش</span>
                <span style={{ color: '#0097A7' }}>{cartSummary.grandTotal} ج.م</span>
              </div>
              {sales.checkoutNotice && <div style={{ padding: '12px', background: '#EFF6FF', color: '#1E40AF', borderRadius: '10px' }}>{sales.checkoutNotice}</div>}
              {checkoutBlock && <div style={{ padding: '12px', background: '#FFFBEB', color: '#92400E', borderRadius: '10px', fontWeight: 800 }}>{checkoutBlock}</div>}
              {orderError && (
                <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.82rem', fontWeight: 800 }}>
                   {orderError}
                </div>
              )}
              <button
                type="button"
                disabled={submittingOrder}
                onClick={() => {
                  if (submittingOrder) return;
                  if (!selectedPh) {
                    setCheckoutHint('اختر الصيدلية اللي عايز تطلب منها الأول.');
                    return;
                  }
                  if (cartSummary.rows.length === 0) {
                    setCheckoutHint('العربة فاضية — أضف دواء من موسوعة الأدوية الأول.');
                    return;
                  }
                  if (!addrValid) {
                    setCheckoutHint('اكتب عنوان التوصيل بالتفصيل (المنطقة والشارع ورقم العمارة) الأول.');
                    return;
                  }
                  if (!phoneValid) {
                    setCheckoutHint('اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01) الأول.');
                    return;
                  }
                  setCheckoutHint('');
                  handleConfirmPurchase();
                }}
                style={{
                  marginTop: '8px',
                  width: '100%',
                  padding: '13px',
                  borderRadius: '12px',
                  border: 'none',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  cursor: canCheckout && !submittingOrder ? 'pointer' : 'not-allowed',
                  background: canCheckout && !submittingOrder ? '#0a6b4e' : '#E2E8F0',
                  color: canCheckout && !submittingOrder ? '#FFFFFF' : '#64748B',
                }}
              >
                {submittingOrder
                  ? 'جاري إرسال الطلب...'
                  : !selectedPh
                    ? 'اختر الصيدلية الأول'
                    : !canCheckout
                      ? 'أكمل العنوان ورقم الموبايل لتأكيد الشراء'
                      : `تأكيد الشراء وإرسال الطلب (${cartSummary.grandTotal} ج.م كاش)`}
              </button>
              {checkoutHint && (
                <div
                  role="alert"
                  style={{ marginTop: '8px', padding: '10px 12px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#9F1239', fontWeight: 800, fontSize: '0.78rem', lineHeight: 1.6 }}
                >
                   {checkoutHint}
                </div>
              )}
            </div>
          )}
        </section>
      )}

            {/* TAB 1B: DAWAYA CORE — PRESCRIPTION BUDGET OPTIMIZER (0 FIRESTORE, 0 AI) */}
      {activeTab === 'budget' && (
        <section className="card" style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '14px' }}>
          <div style={{ background: 'linear-gradient(135deg, #071E2E 0%, #0F5E56 100%)', color: '#FFFFFF', borderRadius: '14px', padding: '14px', display: 'grid', gap: '6px' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6EE7B7' }}>
               DAWAYA CORE — محسّن ميزانية الروشتة (حساب محلي 100% • 0 استهلاك إنترنت)
            </div>
            <strong style={{ fontSize: '1rem' }}>
              أضف أدوية روشتتك واكتب ميزانيتك — ونطلعلك أمثل بدائل مصرية بنفس المادة الفعالة والتركيز
            </strong>
          </div>

          {/* Budget input + optional prescription photo */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', alignItems: 'end' }}>
            <div style={{ display: 'grid', gap: '4px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0D1F38' }}>ميزانيتك المتاحة للروشتة (ج.م):</label>
              <input
                type="number"
                min={0}
                step={25}
                value={rxBudgetEgp}
                onChange={(e) => setRxBudgetEgp(e.target.value)}
                placeholder="أدخل الميزانية بالجنيه"
                style={{ border: '1.5px solid #0a6b4e', borderRadius: '10px', padding: '9px 12px', fontSize: '0.88rem', fontWeight: 800 }}
              />
            </div>
            <div style={{ display: 'grid', gap: '4px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0D1F38' }}>إرفاق صورة الروشتة (اختياري للمراجعة):</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const reader = new FileReader();
                  reader.onload = () => setRxBudgetPhoto(String(reader.result || ''));
                  reader.readAsDataURL(f);
                }}
                style={{ fontSize: '0.78rem' }}
              />
            </div>
          </div>

          {rxBudgetPhoto && (
            <img src={rxBudgetPhoto} alt="صورة الروشتة" style={{ maxHeight: '150px', borderRadius: '12px', objectFit: 'contain', border: '1px solid #CBD5E1' }} />
          )}

          {/* Fast Local Medicine Picker */}
          <div style={{ display: 'grid', gap: '6px' }}>
            <input
              type="text"
              value={rxBudgetSearch}
              onChange={(e) => setRxBudgetSearch(e.target.value)}
              placeholder="ابحث وأضف أدوية الروشتة من الموسوعة (26,597 دواء)..."
              style={{ width: '100%', border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', fontWeight: 700 }}
            />
            {rxBudgetMatches.length > 0 && (
              <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '4px', display: 'grid', gap: '4px' }}>
                {rxBudgetMatches.map((m) => (
                  <button
                    key={m.i}
                    type="button"
                    onClick={() => {
                      setRxBudgetLines((prev) => {
                        const existing = prev.find((l) => l.item.i === m.i);
                        if (existing) return prev.map((l) => (l.item.i === m.i ? { ...l, qty: l.qty + 1 } : l));
                        return [...prev, { item: m, qty: 1 }];
                      });
                      setRxBudgetSearch('');
                    }}
                    style={{ textAlign: 'right', border: 'none', background: '#FFFFFF', padding: '7px 10px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700 }}
                  >
                    + {m.a || m.n} <span style={{ color: '#64748B', fontSize: '0.74rem' }}>({m.g})</span> —{' '}
                    <strong style={{ color: '#0097A7' }}>{m.p || '—'} ج.م</strong>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Solved Budget Result */}
          {rxBudgetLines.length > 0 && (
            <div style={{ display: 'grid', gap: '10px' }}>
              <div
                style={{
                  padding: '12px',
                  borderRadius: '12px',
                  background: rxBudgetResult.fitsBudget ? '#ECFDF5' : '#FFFBEB',
                  border: `1.5px solid ${rxBudgetResult.fitsBudget ? '#10B981' : '#F59E0B'}`,
                  color: rxBudgetResult.fitsBudget ? '#065F46' : '#92400E',
                  display: 'grid',
                  gap: '6px',
                }}
              >
                <div style={{ fontWeight: 900, fontSize: '0.86rem' }}>{rxBudgetResult.summaryAr}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '0.8rem', fontWeight: 800 }}>
                  <span>الأصلي: {rxBudgetResult.originalTotalEgp} ج.م</span>
                  <span>بعد التحسين: {rxBudgetResult.optimizedTotalEgp} ج.م</span>
                  <span style={{ color: '#059669' }}>التوفير: {rxBudgetResult.totalSavedEgp} ج.م ({rxBudgetResult.savedPct}%)</span>
                </div>
              </div>

              {rxBudgetResult.hasNtiWarning && (
                <div style={{ padding: '9px 12px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.78rem', fontWeight: 800 }}>
                   تنبيه طبي: تحتوي الروشتة على صنف ذي نطاق علاجي دقيق — يُرجى مراجعة الطبيب أو الصيدلي قبل استبداله.
                </div>
              )}

              <div style={{ display: 'grid', gap: '8px' }}>
                {rxBudgetResult.lines.map((ln) => (
                  <div key={ln.original.i} style={{ border: '1px solid #E2E8F0', borderRadius: '12px', padding: '10px', background: '#FFFFFF', display: 'grid', gap: '6px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0D1F38' }}>
                        {ln.original.a || ln.original.n} ({ln.qty} علبة × {ln.originalUnitPrice} ج.م)
                      </div>
                      <button
                        type="button"
                        onClick={() => setRxBudgetLines((prev) => prev.filter((x) => x.item.i !== ln.original.i))}
                        style={{ background: '#FEF2F2', color: '#B91C1C', border: 'none', borderRadius: '8px', padding: '3px 8px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                      >
                        حذف
                      </button>
                    </div>
                    {ln.switched ? (
                      <div style={{ background: '#ECFDF5', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', color: '#065F46', fontWeight: 800 }}>
                        ⇄ المثيل الاقتصادي المقترح: {ln.selected.a || ln.selected.n} ({ln.selectedUnitPrice} ج.م/علبة) — توفير {ln.savedEgp} ج.م
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.76rem', color: '#475569' }}>{ln.reasonAr}</div>
                    )}
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  updateState((prev) => {
                    const nextCart = [...(prev.cart || [])];
                    rxBudgetResult.lines.forEach((ln) => {
                      const med = ln.selected;
                      const key = `${med.i}::box`;
                      const existing = nextCart.find((c) => c.cartKey === key);
                      if (existing) {
                        existing.qty += ln.qty;
                      } else {
                        nextCart.push({
                          cartKey: key,
                          medId: med.i,
                          medName: med.a || med.n,
                          unit: 'box',
                          qty: ln.qty,
                          customBoxPrice: ln.selectedUnitPrice || 50,
                        });
                      }
                    });
                    return { ...prev, cart: nextCart };
                  });
                  setActiveTab('cart');
                }}
                style={{
                  background: '#0a6b4e',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '12px',
                  padding: '11px 18px',
                  fontWeight: 900,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                ✓ اعتماد وإضافة التوليفة الاقتصادية للسلة ({rxBudgetResult.optimizedTotalEgp} ج.م)
              </button>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: REAL ORDERS ONLY */}
      {activeTab === 'orders' && (
        <div style={{ display: 'grid', gap: '14px' }}>
          {activeOrders.length === 0 ? (
            <div className="card" style={{ padding: '28px', textAlign: 'center', color: '#64748B', fontWeight: 700, borderRadius: '18px' }}>
              لا توجد طلبات جارية حاليًا.{archivedOrders.length > 0 ? ' طلباتك المنتهية في الأرشيف بالأسفل.' : ''}
            </div>
          ) : (
            activeOrders.map((ord) => {
              const badge =
                ord.status === 'partial_ready' && ord.customerApproval === 'approved'
                  ? { label: 'وافقت على الطلب — تم تجهيز المتوفر', bg: '#D1FAE5', color: '#065F46' }
                  : STATUS_BADGE[ord.status] || STATUS_BADGE.pending;
              const visibleChat = getVisibleOrderChat(ord);
              const hoursLeft = getRemainingChatHours(ord);
              const draftVal = orderChatDrafts[ord.id] || '';
              return (
                <div key={ord.id} className="card" style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0D1F38' }}>
                        {ord.id} — {ord.pharmacyName}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: '#0097A7', fontWeight: 800 }}>
                        الإجمالي: {ord.collectedCash} ج.م
                      </div>
                    </div>
                    <span style={{ padding: '5px 12px', borderRadius: '10px', fontWeight: 800, fontSize: '0.76rem', background: badge.bg, color: badge.color }}>
                      {badge.label}
                    </span>
                  </div>

                  {/* Itemized Medicines List */}
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {(ord.items || []).map((i, idx) => {
                      const avail = i.availability || 'available';
                      return (
                        <div
                          key={`${i.medId}-${idx}`}
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 10px',
                            borderRadius: '10px',
                            background: avail === 'unavailable' ? '#FEF2F2' : avail === 'alternative' ? '#FFFBEB' : '#F8FAFC',
                            border: `1px solid ${avail === 'unavailable' ? '#FECACA' : avail === 'alternative' ? '#FDE68A' : '#E2E8F0'}`,
                            fontSize: '0.8rem',
                          }}
                        >
                          <strong style={{ color: '#0D1F38' }}>
                            {i.medName} ({i.qty} {COMMERCE_UNIT_LABELS[i.unit]})
                          </strong>
                          <span
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '7px',
                              background: avail === 'unavailable' ? '#FEE2E2' : avail === 'alternative' ? '#FEF3C7' : '#D1FAE5',
                              color: avail === 'unavailable' ? '#991B1B' : avail === 'alternative' ? '#92400E' : '#065F46',
                            }}
                          >
                            {avail === 'unavailable'
                              ? '✕ غير متوفر بالصيدلية'
                              : avail === 'alternative'
                              ? `⇄ بديل مقترح${i.alternativeName ? `: ${i.alternativeName}` : ''}`
                              : ord.status === 'pending'
                              ? 'بانتظار التأكيد'
                              : '✓ متوفر'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {ord.status === 'pending' && (
                    <div style={{ border: '1.5px solid #CBD5E1', background: '#F8FAFC', borderRadius: '12px', padding: '12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>
                        الطلب لسه بانتظار رد الصيدلية — تقدر تلغيه دلوقتي من غير أي التزام.
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm('متأكد إنك عايز تلغي الطلب؟')) return;
                          const now = Date.now();
                          updateState((prev) => ({
                            ...prev,
                            orders: prev.orders.map((o) =>
                              o.id === ord.id && o.status === 'pending'
                                ? { ...o, status: 'cancelled', cancelledAt: now, cancelledBy: 'patient', updatedAt: now }
                                : o
                            ),
                          }));
                          notify('تم إلغاء الطلب');
                        }}
                        style={{ background: '#FFFFFF', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '10px', padding: '9px 16px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
                      >
                        إلغاء الطلب
                      </button>
                    </div>
                  )}

                  {ord.status === 'awaiting_customer' && (() => {
                    const sum = summarizeOrderLines(ord.items || []);
                    return (
                      <div style={{ border: '1.5px solid #F59E0B', background: '#FFFBEB', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px' }}>
                        <div style={{ fontSize: '0.88rem', fontWeight: 900, color: '#92400E' }}>
                          الصيدلية جهّزت المتوفر — محتاجين موافقتك
                        </div>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#92400E' }}>
                          الإجمالي بعد خصم النواقص: {ord.collectedCash} ج.م
                          {sum.deduction > 0 ? ` — اتخصم ${sum.deduction} ج.م من ${sum.gross} ج.م` : ''}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              const now = Date.now();
                              updateState((prev) => ({
                                ...prev,
                                orders: prev.orders.map((o) =>
                                  o.id === ord.id
                                    ? { ...o, status: 'partial_ready', customerApproval: 'approved', customerDecidedAt: now, updatedAt: now }
                                    : o
                                ),
                              }));
                            }}
                            style={{ flex: 1, minWidth: '140px', background: '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                          >
                            ✓ موافق على الطلب
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const now = Date.now();
                              updateState((prev) => ({
                                ...prev,
                                orders: prev.orders.map((o) =>
                                  o.id === ord.id
                                    ? { ...o, status: 'customer_declined', customerApproval: 'declined', customerDecidedAt: now, updatedAt: now }
                                    : o
                                ),
                              }));
                              // The pharmacy may be shut: ask the server to put the units back.
                              void requestServerStockReturn(ord.id, 'cancel');
                            }}
                            style={{ flex: 1, minWidth: '140px', background: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                          >
                            ✕ رفض الطلب
                          </button>
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#92400E', fontWeight: 700 }}>
                          لو رفضت، الطلب بيتقفل والمخزون بيرجع للصيدلية تلقائيًا.
                        </div>
                      </div>
                    );
                  })()}

                  {ord.status === 'rejected' && ord.rejectionReason && (
                    <div style={{ fontSize: '0.82rem', fontWeight: 800, padding: '10px 12px', borderRadius: '12px', background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA' }}>
                      سبب اعتذار الصيدلية: {ord.rejectionReason}
                    </div>
                  )}

                  <div style={{ fontSize: '0.82rem', fontWeight: 700, padding: '10px 12px', borderRadius: '12px', background: ord.locationRevealed ? '#ECFDF5' : '#FFFBEB', color: ord.locationRevealed ? '#065F46' : '#92400E' }}>
                    {ord.locationRevealed
                      ? `تم إظهار عنوانك ورقمك تلقائيًا فور موافقة الصيدلية: ${
                          getOrderContact(state, ord.id)?.address || ord.savedAddress || state.customerAddress
                        } — ${
                          getOrderContact(state, ord.id)?.phone || ord.savedPhone || state.customerPhone
                        }`
                      : 'عنوانك ورقم موبايلك محفوظان بخصوصية وسيظهران تلقائيًا فور موافقة الصيدلية.'}
                  </div>

                  {(ord.courierName || ord.deliveredBy === 'pharmacy' || ord.status === 'picked_up' || ord.status === 'delivered' || ord.status === 'partial_return') && (
                    <div style={{ border: '1px solid #CFFAFE', background: '#ECFEFF', borderRadius: '12px', padding: '12px', display: 'grid', gap: '6px' }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#155E75' }}>
                        {ord.status === 'picked_up'
                          ? 'طلبك خرج من الصيدلية'
                          : ord.status === 'delivered' || ord.status === 'partial_return'
                          ? 'تم تسليم طلبك'
                          : 'بيانات التوصيل'}
                      </div>
                      {ord.courierName ? (
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#155E75' }}>
                          المندوب: <strong>{ord.courierName}</strong>
                          {ord.courierPhone ? (
                            <>
                              {' — '}
                              <a href={`tel:${ord.courierPhone}`} dir="ltr" style={{ color: '#0E7490', fontWeight: 900 }}>
                                {ord.courierPhone}
                              </a>
                            </>
                          ) : null}
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#155E75' }}>
                          التوصيل: <strong>الصيدلية</strong> — من غير مندوب.
                        </div>
                      )}
                    </div>
                  )}

                  {(ord.status === 'delivered' || ord.status === 'partial_return') && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => reorderPastOrder(ord)}
                        style={{ flex: 1, minWidth: '130px', background: '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
                      >
                        اطلب تاني
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadOrderReceipt(ord)}
                        style={{ flex: 1, minWidth: '130px', background: '#FFFFFF', color: '#0F6E52', border: '1.5px solid #0a6b4e', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
                      >
                        تحميل الفاتورة
                      </button>
                    </div>
                  )}

                  {ord.status === 'delivered' && (
                    <div style={{ border: '1px solid #E2E8F0', background: '#FFFBEB', borderRadius: '12px', padding: '12px', display: 'grid', gap: '6px' }}>
                      {ord.rating ? (
                        <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#92400E' }}>
                          تقييمك: {''.repeat(ord.rating.stars)}
                          {''.repeat(Math.max(0, 5 - ord.rating.stars))} — شكرًا، ظهر في تقارير الصيدلية.
                        </div>
                      ) : (
                        <>
                          <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#92400E' }}>
                            الطلب وصلك تمام؟ قيّمه بضغطة:
                          </div>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => rateDeliveredOrder(ord, n)}
                                aria-label={`${n} نجوم`}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.5rem', lineHeight: 1, color: '#F59E0B' }}
                              >
                                
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Private Encrypted 24h Auto-Expiring Chat */}
                  <div style={{ background: '#0F172A', color: '#F8FAFC', borderRadius: '12px', padding: '12px', border: '1px solid #1E293B', display: 'grid', gap: '8px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px', borderBottom: '1px solid #1E293B', paddingBottom: '6px' }}>
                      <div>
                        <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#34D399' }}>
                           محادثة خاصة ومشفّرة مع {ord.pharmacyName}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#94A3B8' }}>
                          تُحذف تلقائياً بعد 24 ساعة (متبقي ~{hoursLeft} ساعة)
                        </div>
                      </div>
                      {visibleChat.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const now = Date.now();
                            updateState((prev) => ({
                              ...prev,
                              orders: prev.orders.map((o) =>
                                o.id === ord.id ? { ...o, chat: [], chatClearedAt: now } : o
                              ),
                            }));
                          }}
                          style={{ background: 'rgba(239,68,68,0.15)', color: '#FCA5A5', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                        >
                          مسح 
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'grid', gap: '6px', maxHeight: '200px', overflowY: 'auto' }}>
                      {visibleChat.length === 0 ? (
                        <div style={{ fontSize: '0.76rem', color: '#94A3B8', textAlign: 'center', padding: '6px' }}>
                          تواصل مباشرة مع الصيدلية بخصوص هذا الطلب — الرسائل مشفّرة وتُحذف بعد 24 ساعة.
                        </div>
                      ) : (
                        visibleChat.map((m, idx) => (
                          <div
                            key={m.id || idx}
                            style={{
                              justifySelf: m.sender === 'patient' ? 'start' : 'end',
                              maxWidth: '88%',
                              padding: '7px 10px',
                              borderRadius: '10px',
                              fontSize: '0.78rem',
                              background: m.sender === 'patient' ? '#0a6b4e' : '#1E293B',
                              color: '#FFFFFF',
                            }}
                          >
                            <div style={{ fontSize: '0.68rem', opacity: 0.8, marginBottom: '2px', fontWeight: 700 }}>
                              {m.sender === 'patient' ? 'أنت' : ord.pharmacyName} • {m.time}
                            </div>
                            <div>{m.text}</div>
                          </div>
                        ))
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
                      <input
                        type="text"
                        value={draftVal}
                        onChange={(e) => setOrderChatDrafts((prev) => ({ ...prev, [ord.id]: e.target.value }))}
                        placeholder="اكتب رسالة خاصة للصيدلية..."
                        style={{ flex: 1, border: '1px solid #334155', background: '#1E293B', color: '#FFFFFF', borderRadius: '10px', padding: '7px 10px', fontSize: '0.8rem' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const txt = draftVal.trim();
                          if (!txt) return;
                          const now = Date.now();
                          updateState((prev) => ({
                            ...prev,
                            orders: prev.orders.map((o) =>
                              o.id === ord.id
                                ? {
                                    ...o,
                                    chatExpiresAt: now + ORDER_CHAT_TTL_MS,
                                    chat: [
                                      ...(o.chat || []),
                                      {
                                        id: `m-${now}`,
                                        sender: 'patient',
                                        text: encodePrivateOrderMsg(txt, o.id, o.pharmacyId),
                                        encrypted: true,
                                        sentAt: now,
                                        time: 'الآن',
                                      },
                                    ],
                                  }
                                : o
                            ),
                          }));
                          setOrderChatDrafts((prev) => ({ ...prev, [ord.id]: '' }));
                        }}
                        style={{ background: '#10B981', color: '#052E16', border: 'none', borderRadius: '10px', padding: '7px 14px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer' }}
                      >
                        إرسال
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {archivedOrders.length > 0 && (
            <details className="card" style={{ padding: '12px 16px', borderRadius: '16px' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: '0.86rem', color: '#334155' }}> أرشيف الطلبات ({archivedOrders.length})</summary>
              <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
                {archivedOrders.map((ord) => (
                  <div key={ord.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '9px 12px', fontSize: '0.78rem', color: '#475569' }}>
                    <span style={{ fontWeight: 800, color: '#0D1F38' }}>{ord.pharmacyName}</span>
                    <span>({ord.id})</span>
                    <span>{ord.collectedCash} ج.م</span>
                    <span>{(STATUS_BADGE[ord.status] || STATUS_BADGE.pending).label}</span>
                    <span>{ord.archivedAt ? new Date(ord.archivedAt).toLocaleDateString('ar-EG') : ord.time}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {/* TAB 3: DIRECT PHOTO RX CHAT WITH PHARMACY (NO WHATSAPP NEEDED) */}
      {activeTab === 'rx' && flags.rxChatEnabled && (() => {
        const myRxThreads = state.rxThreads.filter((t) => !user?.uid || !t.patientUid || t.patientUid === user.uid);
        const activeThread = myRxThreads.find((t) => t.id === rxSelectedThreadId) || myRxThreads[0] || null;
        const chosenPharmacy =
          availablePharmacies.find((p) => p.id === (rxTargetPharmacyId || state.selectedPharmacyId)) || null;

        const handleStartNewRxThread = () => {
          if (!user) {
            notify('يرجى تسجيل الدخول أولاً لإرسال الروشتة للصيدلية ومتابعة الرد.');
            openAuthModal('login');
            return;
          }
          const txt = rxChatDraft.trim();
          if (!txt && !rxUploadPreview) {
            notify('أرفق صورة الروشتة أو اكتب سؤالك للصيدلي أولاً.');
            return;
          }
          if (!chosenPharmacy) {
            notify('يرجى اختيار الصيدلية التي تريد إرسال الروشتة إليها أولاً.');
            return;
          }
          const newId = `RX-${Date.now().toString().slice(-6)}`;
          const nowTs = Date.now();
          updateState((prev) => ({
            ...prev,
            rxThreads: [
              {
                id: newId,
                patientUid: user?.uid || 'guest_patient',
                patientName: user?.displayName || user?.email?.split('@')[0] || 'مريض دوايا',
                pharmacyId: chosenPharmacy.id,
                pharmacyName: chosenPharmacy.name,
                chainId: chosenPharmacy.chainId,
                prescriptionImageUrl: rxUploadPreview || undefined,
                status: 'waiting_pharmacist',
                createdAt: nowTs,
                updatedAt: nowTs,
                items: [],
                messages: [
                  {
                    sender: 'patient',
                    text: txt || 'تم إرسال صورة الروشتة للتسعير والتأكد من التوفر.',
                    time: 'الآن',
                    imageDataUrl: rxUploadPreview || undefined,
                  },
                ],
              },
              ...prev.rxThreads,
            ],
          }));
          setRxSelectedThreadId(newId);
          setRxChatDraft('');
          setRxUploadPreview('');
          notify(`تم إرسال الروشتة مباشرة إلى ${chosenPharmacy.name}`);
        };

        return (
          <div style={{ display: 'grid', gap: '14px' }}>
            {/* Composer: Send New Prescription Photo Directly to Pharmacy */}
            <div className="card" style={{ padding: '18px', borderRadius: '16px', display: 'grid', gap: '10px', border: '1px solid #CBD5E1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ color: '#0D1F38', fontSize: '0.96rem' }}>إرسال روشتة أو استفسار مباشر للصيدلية (داخل دوايا)</strong>
                <span style={{ fontSize: '0.78rem', color: '#0F7659', fontWeight: 700 }}>محادثة مباشرة بدون واتساب</span>
              </div>

              {availablePharmacies.length > 0 && (
                <div style={{ display: 'grid', gap: '6px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: chosenPharmacy ? '#065F46' : '#B45309' }}>
                    {chosenPharmacy ? `✓ الصيدلية المختارة: ${chosenPharmacy.name}` : 'اختر الصيدلية التي تريد إرسال الروشتة إليها:'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {availablePharmacies.map((p) => {
                      const active = chosenPharmacy?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setRxTargetPharmacyId(p.id)}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: active ? '1.5px solid #0F7659' : '1px solid #CBD5E1',
                            background: active ? '#ECFDF5' : '#FFFFFF',
                            color: active ? '#065F46' : '#334155',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          {p.name}{p.city ? ` (${p.city})` : ''}{p.distanceKm != null ? ` • ${p.distanceKm} كم` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: '1.5px dashed #0F7659',
                    background: '#F0FDF4',
                    color: '#065F46',
                    fontWeight: 800,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleCompressRxPhoto(f);
                    }}
                  />
                  إرفاق صورة الروشتة / العلبة
                </label>
                {rxUploadPreview && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <img src={rxUploadPreview} alt="معاينة الروشتة" style={{ width: '48px', height: '48px', objectFit: 'cover', borderRadius: '8px', border: '1px solid #10B981' }} />
                    <button type="button" onClick={() => setRxUploadPreview('')} style={{ background: '#FEE2E2', color: '#B91C1C', border: 'none', borderRadius: '6px', padding: '4px 8px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>
                      حذف الصورة
                    </button>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  value={rxChatDraft}
                  onChange={(e) => setRxChatDraft(e.target.value)}
                  placeholder="اكتب ملاحظاتك أو اسأل عن توفر الدواء والسعر..."
                  style={{ flex: 1, border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem' }}
                />
                <button
                  type="button"
                  onClick={handleStartNewRxThread}
                  style={{ background: '#0F7659', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer' }}
                >
                  إرسال للصيدلية
                </button>
              </div>
            </div>

            {/* Active Rx Thread Chat */}
            {activeThread && (
              <div className="card" style={{ padding: '18px', borderRadius: '16px', display: 'grid', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid #E2E8F0', paddingBottom: '8px' }}>
                  <div>
                    <strong style={{ color: '#0D1F38' }}>محادثة الروشتة ({activeThread.id}) — {activeThread.pharmacyName}</strong>
                    {typeof activeThread.quotedTotalEgp === 'number' && activeThread.quotedTotalEgp > 0 && (
                      <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F7659', marginTop: '2px' }}>
                        التسعيرة المرسلة من الصيدلي: {activeThread.quotedTotalEgp.toLocaleString()} ج.م
                      </div>
                    )}
                  </div>
                  <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, background: activeThread.status === 'quoted' ? '#ECFDF5' : '#FEF3C7', color: activeThread.status === 'quoted' ? '#065F46' : '#92400E' }}>
                    {activeThread.status === 'quoted' ? 'تم التسعير من الصيدلي' : activeThread.status === 'approved' ? 'تم التأكيد' : 'بانتظار رد الصيدلي'}
                  </span>
                </div>

                {myRxThreads.length > 1 && (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {myRxThreads.map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => setRxSelectedThreadId(th.id)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '8px',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: activeThread.id === th.id ? '1.5px solid #0D1F38' : '1px solid #CBD5E1',
                          background: activeThread.id === th.id ? '#0D1F38' : '#F8FAFC',
                          color: activeThread.id === th.id ? '#FFFFFF' : '#334155',
                        }}
                      >
                        {th.pharmacyName} ({th.id})
                      </button>
                    ))}
                  </div>
                )}

                <div style={{ display: 'grid', gap: '8px', maxHeight: '340px', overflowY: 'auto', padding: '4px' }}>
                  {activeThread.messages.map((m, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '12px',
                        fontSize: '0.84rem',
                        background: m.sender === 'patient' ? '#0F7659' : '#F1F5F9',
                        color: m.sender === 'patient' ? '#FFFFFF' : '#0D1F38',
                        justifySelf: m.sender === 'patient' ? 'start' : 'end',
                        maxWidth: '88%',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '0.76rem', marginBottom: '3px', opacity: 0.9 }}>
                        {m.sender === 'patient' ? 'أنت' : activeThread.pharmacyName} • {m.time}
                      </div>
                      {m.imageDataUrl && (
                        <img src={m.imageDataUrl} alt="صورة مرفقة" style={{ maxWidth: '240px', width: '100%', borderRadius: '8px', marginBottom: '6px', display: 'block', border: '1px solid rgba(255,255,255,0.25)' }} />
                      )}
                      <div>{m.text}</div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    value={rxChatDraft}
                    onChange={(e) => setRxChatDraft(e.target.value)}
                    placeholder="اكتب رداً في نفس المحادثة..."
                    style={{ flex: 1, border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const txt = rxChatDraft.trim();
                      if (!txt && !rxUploadPreview) return;
                      updateState((prev) => ({
                        ...prev,
                        rxThreads: prev.rxThreads.map((t) =>
                          t.id === activeThread.id
                            ? {
                                ...t,
                                updatedAt: Date.now(),
                                messages: [
                                  ...t.messages,
                                  {
                                    sender: 'patient',
                                    text: txt || 'تم إرفاق صورة إضافية.',
                                    time: 'الآن',
                                    imageDataUrl: rxUploadPreview || undefined,
                                  },
                                ],
                              }
                            : t
                        ),
                      }));
                      setRxChatDraft('');
                      setRxUploadPreview('');
                    }}
                    style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    رد
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* TAB 4: REAL VIP INBOX ONLY */}
      {activeTab === 'inbox' && flags.promoCodesEnabled && (
        state.customerInbox.filter((m) => !m.targetPatientUid || !user?.uid || m.targetPatientUid === user.uid).length === 0 ? (
          <div className="card" style={{ padding: '28px', textAlign: 'center', color: '#64748B', fontWeight: 700, borderRadius: '18px' }}>
            لا توجد رسائل أو أكواد خصم جديدة حاليًا.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '12px' }}>
            {state.customerInbox.filter((m) => !m.targetPatientUid || !user?.uid || m.targetPatientUid === user.uid).map((msg) => (
              <div key={msg.id} className="card" style={{ padding: '16px', borderRadius: '16px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px', border: '1px solid #A7F3D0' }}>
                <div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0a6b4e' }}>{msg.from} — {msg.time}</div>
                  <div style={{ fontWeight: 800, fontSize: '0.94rem', color: '#0D1F38' }}>{msg.title}</div>
                  <div style={{ fontSize: '0.82rem', color: '#475569' }}>{msg.body}</div>
                </div>
                {msg.code && (
                  <button
                    type="button"
                    onClick={() => {
                      setPromoInput(msg.code!);
                      setAppliedCode(msg.code!);
                      setActiveTab('cart');
                      notify(`تم تطبيق كود الخصم ${msg.code} في العربة`);
                    }}
                    style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    تطبيق الكود {msg.code} في العربة
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      )}
    </main>
  );
}

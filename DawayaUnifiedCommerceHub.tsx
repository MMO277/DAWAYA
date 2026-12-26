import { glyphName } from './medicalGlyph';
import Icon from './Icon';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
 submitRxThread,
 approveRxQuote,
 saveOrderContact,
 saveCustomerDeliveryToAccount,
 getOrderContact,
 subscribeScopedCommerceOrdersAndRx,
 ORDER_CHAT_TTL_MS,
 encodePrivateOrderMsg,
 getRemainingChatHours,
 getVisibleOrderChat,
 checkMessageRateLimit,
 useDawayaCommerce,
 splitOrdersByArchive,
 summarizeOrderLines,
 customerDecisionOrder,
 patientCancelOrder,
 reportOrderNotReceived,
 fetchPaymentInstructions,
 fetchPromoCodeRule,
 reportPaymentSent,
 PaymentInstructionsResult,
} from './dawayaCommerceStore';
import {
 PAYMENT_METHOD_LABELS,
 PAYMENT_STATUS_LABELS,
 PaymentMethod,
 enabledPaymentMethods,
 orderPaymentOf,
} from './paymentMethods';
import { requestNotificationPermission } from './dawayaNotifications';
import {
 ORDER_ASSISTANT_ENABLED, parseOrderAssistantText, AssistantLine,
} from './orderAssistant';
import DawayaCommerceAlerts from './DawayaCommerceAlerts';
import {
 NO_APPROVED_PHARMACY_MESSAGE,
 QUOTE_APPROVAL_NOT_ORDER_MESSAGE,
 canApproveRxQuote,
 effectivePatientCommerceTab,
 isPatientCommerceClosed,
 rxQuoteNote,
 visiblePatientCommerceTabs,
} from './rxChatPatient';

const STATUS_BADGE: Record<string, { label: string; bg: string; color: string }> = {
 pending: { label: 'طلب جديد — بانتظار رد الصيدلية', bg: '#FEF3C7', color: '#92400E'},
 ready: { label: 'تم التأكيد والتجهيز — ظهر العنوان تلقائيًا للمندوب', bg: '#D1FAE5', color: '#065F46'},
 awaiting_customer: { label: 'بانتظار موافقتك على المتوفر', bg: '#FEF3C7', color: '#92400E'},
 partial_ready: { label: 'تم تجهيز المتوفر فقط (توجد نواقص)', bg: '#FEF3C7', color: '#92400E'},
 customer_declined: { label: 'رفضت الطلب — رجع المخزون للصيدلية', bg: '#FEE2E2', color: '#991B1B'},
 rejected: { label: 'اعتذرت الصيدلية عن الطلب', bg: '#FEE2E2', color: '#991B1B'},
 picked_up: { label: 'استلمه المندوب — في الطريق إليك', bg: '#CFFAFE', color: '#155E75'},
 delivered: { label: 'تم التوصيل والاستلام بالكامل', bg: '#D1FAE5', color: '#065F46'},
 partial_return: { label: 'تم التسليم مع مرتجع للرف', bg: '#F3E8FF', color: '#6B21A8'},
 returned: { label: 'مرتجع بالكامل للرف', bg: '#FFE4E6', color: '#9F1239'},
 cancelled: { label: 'ملغي', bg: '#E2E8F0', color: '#334155'},
 seen: { label: 'الصيدلية شافت الطلب — بانتظار التأكيد', bg: '#FEF3C7', color: '#92400E'},
 expired: { label: 'انتهى — الصيدلية ما ردتش في المعاد', bg: '#E2E8F0', color: '#334155'},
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
 paymentMethods?: unknown;
}

export default function DawayaUnifiedCommerceHub() {
 const { user, role, pharmacyId: rolePharmacyId, openAuthModal } = useAuth();
 const { state, updateState } = useDawayaCommerce({ syncCloud: true });
 const { partners: verifiedPartners, branches: partnerBranches } = usePartnerEcosystem();
 const { profile: userHealthProfile } = useSyncedHealthProfile();
 const flags = state.featureFlags;

 const [activeTab, setActiveTab] = useState<'cart'| 'budget'| 'orders'| 'rx'| 'inbox'| 'messages'>(() => {
 const requested = typeof window !== 'undefined'
 ? new URLSearchParams(window.location.search).get('tab')
 : null;
 return requested === 'messages' || requested === 'rx' || requested === 'orders'
 || requested === 'budget' || requested === 'inbox'
 ? requested
 : 'cart';
 });
 const [msgFilter, setMsgFilter] = useState<'all'| 'unread'| 'rx'| 'orders'>('all');
 const [selectedConvKey, setSelectedConvKey] = useState<string>('');
 const [convDraft, setConvDraft] = useState('');
 const [spamNotice, setSpamNotice] = useState<{ key: string; until: number; text: string } | null>(null);
 const [nowTick, setNowTick] = useState(() => Date.now());
 // Last-opened timestamps per conversation (timestamps only, never message content),
 // used locally to mark pharmacy replies as unread for this customer alone.
 const [convOpenedAt, setConvOpenedAt] = useState<Record<string, number>>(() => {
 try {
 return JSON.parse(window.localStorage.getItem('dawaya_conv_opened_at') || '{}') || {};
 } catch {
 return {};
 }
 });
 const [submittingOrder, setSubmittingOrder] = useState(false);
 // One idempotency key per checkout signature: a retry after a lost
 // response returns the same server order instead of a duplicate.
 const checkoutKeyRef = useRef<{ signature: string; key: string } | null>(null);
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
 const [assistantText, setAssistantText] = useState('');
 const [assistantPreview, setAssistantPreview] = useState<AssistantLine[] | null>(null);
 const [customCart, setCustomCart] = useState<Array<{ name: string; qty: number }>>([]);
 const [promoInput, setPromoInput] = useState('');
 const [appliedCode, setAppliedCode] = useState('');
 const [orderChatDrafts, setOrderChatDrafts] = useState<Record<string, string>>({});
 const [flowBusyOrderIds, setFlowBusyOrderIds] = useState<Set<string>>(new Set());
 const [notReceivedOrderId, setNotReceivedOrderId] = useState<string | null>(null);
 const [notReceivedReasonDrafts, setNotReceivedReasonDrafts] = useState<Record<string, string>>({});
 const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
 // Transfer identifiers live only in memory for the order being paid —
 // never localStorage, never on the order document.
 const [paymentInstructions, setPaymentInstructions] = useState<Record<string, PaymentInstructionsResult>>({});
 const [paymentRefDrafts, setPaymentRefDrafts] = useState<Record<string, string>>({});
 // Proof screenshots live in memory only until sent — never
 // localStorage, never the offline cache.
 const [paymentProofDrafts, setPaymentProofDrafts] = useState<Record<string, string>>({});
 const [paymentBusyOrderIds, setPaymentBusyOrderIds] = useState<Set<string>>(new Set());

 // Trusted order-flow actions: server endpoint only, no direct status
 // write and no silent fallback; listeners bring the committed state back.
 const runCustomerDecision = async (orderId: string, decision: 'approve' | 'decline') => {
 if (flowBusyOrderIds.has(orderId)) return;
 setFlowBusyOrderIds((prev) => new Set(prev).add(orderId));
 try {
 const result = await customerDecisionOrder(orderId, decision);
 notify(result.message);
 } finally {
 setFlowBusyOrderIds((prev) => { const next = new Set(prev); next.delete(orderId); return next; });
 }
 };
 const runNotReceived = async (orderId: string) => {
 const reason = (notReceivedReasonDrafts[orderId] || '').trim();
 if (!reason) { notify('اكتب سبب إن الطلب ما وصلكش الأول.'); return; }
 if (flowBusyOrderIds.has(orderId)) return;
 setFlowBusyOrderIds((prev) => new Set(prev).add(orderId));
 try {
 const result = await reportOrderNotReceived(orderId, reason);
 if (result.ok) setNotReceivedOrderId(null);
 notify(result.message);
 } finally {
 setFlowBusyOrderIds((prev) => { const next = new Set(prev); next.delete(orderId); return next; });
 }
 };
 const runPaymentInstructions = async (orderId: string) => {
 if (paymentBusyOrderIds.has(orderId)) return;
 setPaymentBusyOrderIds((prev) => new Set(prev).add(orderId));
 try {
 const result = await fetchPaymentInstructions(orderId);
 if (result.ok && result.identifier) {
 setPaymentInstructions((prev) => ({ ...prev, [orderId]: result }));
 } else {
 notify(result.message);
 }
 } finally {
 setPaymentBusyOrderIds((prev) => { const next = new Set(prev); next.delete(orderId); return next; });
 }
 };
 const runPaymentSent = async (orderId: string) => {
 if (paymentBusyOrderIds.has(orderId)) return;
 const imageDataUrl = paymentProofDrafts[orderId] || '';
 if (!imageDataUrl) { notify('ارفع سكرين شوت إثبات التحويل الأول.'); return; }
 setPaymentBusyOrderIds((prev) => new Set(prev).add(orderId));
 try {
 const result = await reportPaymentSent(orderId, paymentRefDrafts[orderId] || '', imageDataUrl);
 if (result.ok) {
 setPaymentProofDrafts((prev) => { const next = { ...prev }; delete next[orderId]; return next; });
 }
 notify(result.message);
 } finally {
 setPaymentBusyOrderIds((prev) => { const next = new Set(prev); next.delete(orderId); return next; });
 }
 };
 // Same compression ladder as the Rx photo, one step smaller, so the
 // proof screenshot fits the client cap (350k chars) before sending.
 const handleCompressProofPhoto = (orderId: string, file: File) => {
 const reader = new FileReader();
 reader.onload = () => {
 const img = new Image();
 img.onload = () => {
 const attempts: Array<[number, number]> = [[960, 0.72], [880, 0.64], [800, 0.56], [720, 0.5], [640, 0.44], [560, 0.38]];
 let best = '';
 for (const [maxDim, quality] of attempts) {
 const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
 const canvas = document.createElement('canvas');
 canvas.width = Math.round(img.width * scale);
 canvas.height = Math.round(img.height * scale);
 const ctx = canvas.getContext('2d');
 if (!ctx) break;
 ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
 best = canvas.toDataURL('image/jpeg', quality);
 if (best.length <= 350000) break;
 }
 if (best && best.length <= 350000) {
 setPaymentProofDrafts((prev) => ({ ...prev, [orderId]: best }));
 } else {
 notify('الصورة كبيرة زيادة ومش عارفين نصغّرها كفاية. جرّب سكرين شوت تانية أو قصّ الصورة على جزء التحويل بس.');
 }
 };
 img.onerror = () => notify('مش عارفين نقرا الصورة دي. جرّب سكرين شوت تانية.');
 img.src = String(reader.result || '');
 };
 reader.readAsDataURL(file);
 };
 const { active: activeOrders, archived: archivedOrders } = splitOrdersByArchive(state.orders || []);
 const [rxChatDraft, setRxChatDraft] = useState('');
 const [rxUploadPreview, setRxUploadPreview] = useState<string>('');
 const [rxTargetPharmacyId, setRxTargetPharmacyId] = useState<string>('');
 const [rxSelectedThreadId, setRxSelectedThreadId] = useState<string>('');
 const [quoteApprovingIds, setQuoteApprovingIds] = useState<Set<string>>(new Set());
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

 // Tick once a second only while an anti-spam countdown is showing.
 useEffect(() => {
 if (!spamNotice) return;
 const id = window.setInterval(() => setNowTick(Date.now()), 1000);
 return () => window.clearInterval(id);
 }, [spamNotice]);

 const handleCompressRxPhoto = (file: File) => {
 const reader = new FileReader();
 reader.onload = () => {
 const img = new Image();
 img.onload = () => {
 // Step size/quality down until the data URL fits the server cap
 // (400k chars): the image is stored once in Firestore, so a smaller
 // upload is cheaper storage and cheaper reads for both sides.
 const attempts: Array<[number, number]> = [[960, 0.72], [880, 0.64], [800, 0.56], [720, 0.5]];
 let best = '';
 for (const [maxDim, quality] of attempts) {
 const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
 const canvas = document.createElement('canvas');
 canvas.width = Math.round(img.width * scale);
 canvas.height = Math.round(img.height * scale);
 const ctx = canvas.getContext('2d');
 if (!ctx) break;
 ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
 best = canvas.toDataURL('image/jpeg', quality);
 if (best.length <= 350000) break;
 }
 if (best) setRxUploadPreview(best);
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
 if (typeof navigator === 'undefined'|| !navigator.geolocation) {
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
 // Approved only: the trusted creation endpoint rejects orders/Rx to a
 // pharmacy that is not verified+active, so never offer one here.
 if (p.verificationStatus !== 'verified' || p.partnershipStatus !== 'active' || p.operatingStatus === 'closed') continue;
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
 paymentMethods: p.paymentMethods,
 });
 }

 for (const vp of verifiedPartners) {
 if (vp.publicationStatus !== 'published'|| vp.verificationStatus !== 'verified') continue;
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
 const hay = `${p.name} ${p.city} ${p.districts.join('')}`.toLowerCase();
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
 ci.unit === 'box'? calc.boxPrice : ci.unit === 'strip'? calc.stripPrice : calc.tabletPrice;
 const lineTotal = Math.round(unitPrice * ci.qty * 100) / 100;
 return { ...ci, calc, unitPrice, lineTotal };
 });
 const subtotal = Math.round(rows.reduce((s, r) => s + r.lineTotal, 0) * 100) / 100;
 const promo =
 flags.promoCodesEnabled && appliedCode
 ? state.promoCodes.find(
 (p) => p.code === appliedCode && p.active && (p.scope === 'all'|| p.scope === phId)
 )
 : null;
 const discount = promo ? Math.round(((subtotal * promo.discountPct) / 100) * 100) / 100 : 0;
 const deliveryFee = (rows.length > 0 || customCart.length > 0) && selectedPh ? (state.salesSettings.deliveryFeeOverrideEgp ?? selectedPh.deliveryFee) : 0;
 const grandTotal = Math.max(0, Math.round((subtotal - discount + deliveryFee) * 100) / 100);
 return { rows, subtotal, discount, deliveryFee, grandTotal, promo };
 }, [state, selectedPh, appliedCode, flags.promoCodesEnabled, budgetDbMeds, customCart.length]);

 const sales = state.salesSettings;
 const availablePaymentMethods = selectedPh
 ? enabledPaymentMethods(selectedPh.paymentMethods, sales.cashOnDeliveryEnabled)
 : [];
 const chosenPaymentMethod: PaymentMethod = availablePaymentMethods.includes(paymentMethod)
 ? paymentMethod
 : availablePaymentMethods[0] || 'cash';
 const checkoutBlock = !sales.acceptingOrders ? 'استقبال الطلبات متوقف مؤقتًا'
 : selectedPh && availablePaymentMethods.length === 0 ? 'الصيدلية دي مش مفعّلة أي وسيلة دفع حاليًا — اختار صيدلية تانية'
 : customCart.length === 0 && cartSummary.subtotal - cartSummary.discount < sales.minimumOrderEgp ? `الحد الأدنى للأدوية بعد الخصم ${sales.minimumOrderEgp} ج.م`
 : '';

 const addrValid = state.customerAddress.trim().length >= 6;
 const phoneValid = isValidEgyptianMobile(state.customerPhone);
 const canCheckout =
 !checkoutBlock &&
 Boolean(selectedPh) &&
 (cartSummary.rows.length > 0 || customCart.length > 0) &&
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
 return { ...c, qty: nextQty, unit: nextUnit, cartKey: `${c.medId}__${nextUnit}`};
 })
 .filter((c) => c.qty > 0),
 }));
 };

 const reviewAssistantText = () => {
 const catalogue = (budgetDbMeds || []).map((m) => ({
 id: m.i, nameAr: m.a || '', nameEn: m.n || '', price: m.p, category: m.k, ingredient: m.g,
 }));
 const result = parseOrderAssistantText(assistantText, catalogue);
 if (!result.lines.length) {
 setOrderError('اكتب اللي محتاجه الأول، مثال: عايز 2 فرشة أسنان ومعجون أسنان وبانادول');
 setAssistantPreview(null);
 return;
 }
 setOrderError('');
 setAssistantPreview(result.lines);
 };
 const confirmAssistantPreview = () => {
 if (!assistantPreview) return;
 const usable = assistantPreview.filter((l) => l.kind !== 'needsPharmacist');
 if (!usable.length) {
 setOrderError('البنود دي محتاجة كتالوج أو روشتة، فما اتضافتش. عدّل كلامك أو اختارها من الموسوعة.');
 return;
 }
 updateState((prev) => {
 const nextCart = [...(prev.cart || [])];
 for (const line of usable) {
 if (line.kind !== 'catalogue') continue;
 const key = `${line.medId}__box`;
 const existing = nextCart.find((c) => c.cartKey === key);
 if (existing) existing.qty += line.qty;
 else nextCart.push({
 cartKey: key, medId: line.medId, medName: line.name,
 unit: 'box' as RetailUnit, qty: line.qty,
 customBoxPrice: line.unitPrice || undefined,
 });
 }
 return { ...prev, cart: nextCart };
 });
 setCustomCart((prev) => {
 const next = [...prev];
 for (const line of usable) {
 if (line.kind !== 'custom') continue;
 const existing = next.find((c) => c.name === line.name);
 if (existing) existing.qty = Math.min(20, existing.qty + line.qty);
 else next.push({ name: line.name, qty: line.qty });
 }
 return next.slice(0, 10);
 });
 setAssistantPreview(null);
 setAssistantText('');
 notify('اتضافت البنود لطلبك — راجعها تحت واختار الصيدلية قبل الإرسال');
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
 const patientName = user?.displayName || user?.email?.split('@')[0] || 'عميل دوايا';
 const contact = {
 patientUid: user?.uid || '',
 pharmacyId: selectedPh.id,
 phone: state.customerPhone.trim(),
 address: state.customerAddress.trim(),
 };
 setOrderError('');
 setSubmittingOrder(true);
 // Trusted creation only: the server validates the medicines,
 // quantities, approved pharmacy and promo code, and prices the order
 // itself. The cart totals above are a preview; the stored order (and
 // any discount) is exactly what the server returns. A rejected promo
 // or unapproved pharmacy fails here with the server's reason and no
 // order is shown as sent.
 let serverOrder: DawayaCommerceOrder & { contactSaved?: boolean };
 const checkoutSignature = JSON.stringify({
 pharmacyId: selectedPh.id,
 items: cartSummary.rows.map((r) => [r.medId, r.unit, r.qty]),
 custom: customCart.map((c) => [c.name, c.qty]),
 paymentMethod: chosenPaymentMethod,
 phone: contact.phone, address: contact.address,
 });
 if (!checkoutKeyRef.current || checkoutKeyRef.current.signature !== checkoutSignature) {
 checkoutKeyRef.current = {
 signature: checkoutSignature,
 key: `checkout-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
 };
 }
 try {
 serverOrder = await submitCommerceOrder({
 pharmacyId: selectedPh.id,
 items: cartSummary.rows.map((r) => ({ medId: r.medId, unit: r.unit, qty: r.qty })),
 customItems: customCart.map((c) => ({ name: c.name, qty: c.qty })),
 paymentMethod: chosenPaymentMethod,
 promoCode: cartSummary.promo?.code || appliedCode || undefined,
 patientName,
 contact: { phone: contact.phone, address: contact.address },
 idempotencyKey: checkoutKeyRef.current.key,
 });
 } catch (e) {
 setSubmittingOrder(false);
 setOrderError(e instanceof Error && e.message ? e.message : 'تعذر إرسال الطلب، حاول تاني');
 return;
 }
 const newOrderId = serverOrder.id;
 const localOrder: DawayaCommerceOrder = {
 ...serverOrder,
 courierId: serverOrder.courierId || '',
 deducted: serverOrder.deducted ?? false,
 locationRevealed: serverOrder.locationRevealed ?? false,
 savedPhone: contact.phone,
 savedAddress: contact.address,
 };
 // Order first, contact second: the rules bind the contact document to
 // a real order owned by this patient.
 let contactSaved = serverOrder.contactSaved === true;
 if (!contactSaved) {
 try {
 await saveOrderContact(newOrderId, contact);
 contactSaved = true;
 } catch {
 contactSaved = false;
 }
 }
 checkoutKeyRef.current = null;
 if (user?.uid) {
 void saveCustomerDeliveryToAccount(user.uid, contact.phone, contact.address);
 }
 setCustomCart([]);
 updateState((prev) => ({
 ...prev,
 cart: [],
 orders: [localOrder, ...prev.orders.filter((o) => o.id !== newOrderId)],
 orderContacts: { ...(prev.orderContacts || {}), [newOrderId]: contact },
 }));
 setSubmittingOrder(false);
 setAppliedCode('');
 setPromoInput('');
 setActiveTab('orders');
 notify(`تم تأكيد الشراء وإرسال الطلب ${newOrderId} بنجاح${serverOrder.prescriptionReviewRequired ? ' — فيه أصناف محتاجة مراجعة روشتة من الصيدلية قبل التجهيز' : ''}`);
 void requestNotificationPermission();
 if (!contactSaved) {
 notify('الطلب وصل للصيدلية، لكن رقمك وعنوانك لسه ما اتحفظوش في مستند التواصل — ابعتهم في شات الطلب عشان التوصيل ما يتعطلش.');
 }
 };

 /** Rebuilds the cart from a past order, priced at what the pharmacy charges today. */
 const reorderPastOrder = (ord: DawayaCommerceOrder) => {
 const lines = (ord.items || []).filter(
 (it) => it.availability !== 'unavailable'&& Number(it.qty) > 0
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
 it.unit === 'box'? pricing.boxPrice : it.unit === 'strip'? pricing.stripPrice : pricing.tabletPrice;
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
 const html = `<!doctype html><html dir="rtl"lang="ar"><head><meta charset="utf-8">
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
<div class="total">الإجمالي: ${esc(ord.collectedCash)} ج.م</div>
<div class="muted">الدفع عند الاستلام. الفاتورة دي صادرة من حسابك على دوايا بعد استلام الطلب، وبتخصم أي مرتجع اتسجل على الطلب.</div>
</body></html>`;
 const blob = new Blob([html], { type: 'text/html;charset=utf-8'});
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

 // Commerce closed (shopping switch off and/or acceptingOrders=false)
 // closes cart/checkout/orders only. «الرسائل والروشتات» stays open so a
 // signed-in patient can contact an approved pharmacy, send an Rx and
 // get it priced without placing an order (approved 2026-12-26).
 const commerceGate = {
 shoppingAndCartEnabled: flags.shoppingAndCartEnabled,
 acceptingOrders: sales.acceptingOrders,
 rxChatEnabled: flags.rxChatEnabled,
 promoCodesEnabled: flags.promoCodesEnabled,
 };
 const commerceClosed = isPatientCommerceClosed(commerceGate);
 const visibleTabs = visiblePatientCommerceTabs(commerceGate);
 const effectiveTab = effectivePatientCommerceTab(activeTab, commerceGate);

 // ── Unified «الرسائل والروشتات» inbox ──────────────────────────────────────
 // Privacy: only this signed-in customer's own orders/threads are listed.
 // Broadcast offers (no targetPatientUid) are the existing promo inbox items.
 const myUid = user?.uid || '';
 const ownTimestamps = (msgs: Array<{ sender: string; sentAt?: number }>) =>
 (msgs || []).filter((m) => m.sender === 'patient' && m.sentAt).map((m) => m.sentAt as number);
 const guardSpam = (key: string, msgs: Array<{ sender: string; sentAt?: number }>): boolean => {
 const res = checkMessageRateLimit(ownTimestamps(msgs));
 if (res.allowed) return true;
 const text =
 res.reason === 'hourly'
 ? `وصلت للحد الأقصى (٢٠ رسالة في الساعة) في المحادثة دي. تقدر تبعت تاني بعد ${Math.ceil(res.waitSeconds / 60)} دقيقة.`
 : `استنى ${res.waitSeconds} ثواني بين كل رسالة والتانية عشان نحمي المحادثة من السبام.`;
 setSpamNotice({ key, until: Date.now() + res.waitSeconds * 1000, text });
 notify(text);
 return false;
 };
 const spamCountdown = (key: string) =>
 spamNotice && spamNotice.key === key && spamNotice.until > nowTick
 ? Math.ceil((spamNotice.until - nowTick) / 1000)
 : 0;
 const markConvOpened = (key: string) => {
 setConvOpenedAt((prev) => {
 const next = { ...prev, [key]: Date.now() };
 try {
 window.localStorage.setItem('dawaya_conv_opened_at', JSON.stringify(next));
 } catch {
 /* private mode: unread badges simply reset next visit */
 }
 return next;
 });
 };
 const sendOrderChatMessage = (ord: DawayaCommerceOrder, rawText: string): boolean => {
 const txt = rawText.trim();
 if (!txt || !myUid || (ord.patientUid && ord.patientUid !== myUid)) return false;
 if (!guardSpam(`order:${ord.id}`, getVisibleOrderChat(ord))) return false;
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((o) =>
 o.id === ord.id && (!o.patientUid || o.patientUid === myUid)
 ? {
 ...o,
 chatExpiresAt: now + ORDER_CHAT_TTL_MS,
 chat: [
 ...(o.chat || []),
 {
 id: `m-${now}`,
 sender: 'patient' as const,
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
 // Push the pharmacy side (server derives recipient/copy; no content).
 void import('./pushRegistration')
   .then((m) => m.notifyChatPush(user as never, 'chat', ord.id))
   .catch(() => {});
 return true;
 };
 const sendRxThreadMessage = (
 thread: { id: string; patientUid?: string; messages: Array<{ sender: string; sentAt?: number }> },
 rawText: string,
 imageDataUrl?: string
 ): boolean => {
 const txt = rawText.trim();
 if ((!txt && !imageDataUrl) || !myUid || (thread.patientUid && thread.patientUid !== myUid)) return false;
 if (!guardSpam(`rx:${thread.id}`, thread.messages || [])) return false;
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 rxThreads: prev.rxThreads.map((t) =>
 t.id === thread.id && (!t.patientUid || t.patientUid === myUid)
 ? {
 ...t,
 updatedAt: now,
 messages: [
 ...t.messages,
 {
 sender: 'patient' as const,
 text: txt || 'تم إرفاق صورة إضافية.',
 time: 'الآن',
 sentAt: now,
 imageDataUrl: imageDataUrl || undefined,
 },
 ],
 }
 : t
 ),
 }));
 void import('./pushRegistration')
   .then((m) => m.notifyChatPush(user as never, 'rx-chat', thread.id))
   .catch(() => {});
 return true;
 };

 // Approve a pharmacy quote: price approval only — creates no order
 // and no payment, and works while commerce is closed.
 const handleApproveQuote = async (thread: (typeof state.rxThreads)[number]) => {
 if (!myUid || quoteApprovingIds.has(thread.id)) return;
 if (!canApproveRxQuote(thread, myUid)) {
 notify('التسعيرة دي مش جاهزة للموافقة دلوقتي.');
 return;
 }
 setQuoteApprovingIds((prev) => new Set(prev).add(thread.id));
 try {
 const ok = await approveRxQuote(thread, myUid);
 if (ok) {
 notify('وافقت على التسعيرة — دي موافقة على السعر بس، مش طلب ومفيش دفع.');
 void import('./pushRegistration')
 .then((m) => m.notifyChatPush(user as never, 'rx-chat', thread.id))
 .catch(() => {});
 } else {
 notify('تعذرت الموافقة على التسعيرة، حاول تاني.');
 }
 } catch {
 notify('تعذرت الموافقة على التسعيرة، حاول تاني.');
 } finally {
 setQuoteApprovingIds((prev) => { const next = new Set(prev); next.delete(thread.id); return next; });
 }
 };

 const renderQuoteCard = (thread: (typeof state.rxThreads)[number]) => {
 const total = typeof thread.quotedTotalEgp === 'number' ? thread.quotedTotalEgp : null;
 if (total === null || total <= 0) return null;
 const note = rxQuoteNote(thread);
 const approving = quoteApprovingIds.has(thread.id);
 return (
 <div style={{ display: 'grid', gap: '6px', padding: '12px', borderRadius: '12px', background: '#F0FDF4', border: '1px solid #A7F3D0'}}>
 <div style={{ fontSize: '0.9rem', fontWeight: 900, color: '#065F46'}}>
 تسعيرة الصيدلية: {total.toLocaleString('ar-EG')} ج.م
 </div>
 {note && (
 <div style={{ fontSize: '0.82rem', color: '#334155', fontWeight: 700 }}>
 ملاحظة الصيدلية: {note}
 </div>
 )}
 {thread.status === 'quoted' && canApproveRxQuote(thread, myUid) && (
 <>
 <button
 type="button"
 disabled={approving}
 onClick={() => void handleApproveQuote(thread)}
 style={{ justifySelf: 'start', background: approving ? '#94A3B8' : '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontSize: '0.84rem', fontWeight: 900, cursor: approving ? 'not-allowed' : 'pointer'}}
 >
 {approving ? 'جارٍ إرسال الموافقة...' : 'موافق على التسعيرة'}
 </button>
 <div style={{ fontSize: '0.76rem', color: '#475569', fontWeight: 700 }}>{QUOTE_APPROVAL_NOT_ORDER_MESSAGE}</div>
 </>
 )}
 {thread.status === 'approved' && (
 <div style={{ fontSize: '0.82rem', color: '#065F46', fontWeight: 900 }}>
 وافقت على التسعيرة دي — موافقة على السعر بس، مش طلب ومفيش دفع.
 </div>
 )}
 </div>
 );
 };

 type UnifiedConv = {
 key: string;
 kind: 'order' | 'rx' | 'inbox';
 title: string;
 subtitle: string;
 lastText: string;
 lastAt: number;
 unread: boolean;
 hasRxImage: boolean;
 order?: DawayaCommerceOrder;
 thread?: (typeof state.rxThreads)[number];
 inboxMsg?: (typeof state.customerInbox)[number];
 };
 const unifiedConvs: UnifiedConv[] = !myUid
 ? []
 : [
 ...(state.orders || [])
 .filter((o) => o.patientUid === myUid)
 .map((o): UnifiedConv => {
 const chat = getVisibleOrderChat(o);
 const last = chat[chat.length - 1];
 const key = `order:${o.id}`;
 return {
 key,
 kind: 'order',
 title: o.pharmacyName,
 subtitle: `طلب ${o.id} — ${(STATUS_BADGE[o.status] || STATUS_BADGE.pending).label}`,
 lastText: last ? last.text : 'محادثة الطلب — ابعت رسالة للصيدلية',
 lastAt: last?.sentAt || o.updatedAt || o.createdAt || 0,
 unread: Boolean(last && last.sender === 'pharmacist' && (last.sentAt || 0) > (convOpenedAt[key] || 0)),
 hasRxImage: chat.some((m) => Boolean(m.imageDataUrl)),
 order: o,
 };
 }),
 ...(state.rxThreads || [])
 .filter((t) => t.patientUid === myUid)
 .map((t): UnifiedConv => {
 const last = t.messages[t.messages.length - 1];
 const key = `rx:${t.id}`;
 return {
 key,
 kind: 'rx',
 title: t.pharmacyName,
 subtitle: `روشتة ${t.id} — ${t.status === 'quoted' ? 'تم التسعير من الصيدلي' : t.status === 'approved' ? 'تم التأكيد' : 'بانتظار رد الصيدلي'}`,
 lastText: last ? last.text : 'محادثة روشتة',
 lastAt: last?.sentAt || t.updatedAt || t.createdAt || 0,
 unread: Boolean(last && last.sender === 'pharmacist' && (last.sentAt || t.updatedAt || 0) > (convOpenedAt[key] || 0)),
 hasRxImage: Boolean(t.prescriptionImageUrl) || t.messages.some((m) => Boolean(m.imageDataUrl)),
 thread: t,
 };
 }),
 ...(state.customerInbox || [])
 .filter((m) => !m.targetPatientUid || m.targetPatientUid === myUid)
 .map((m): UnifiedConv => ({
 key: `inbox:${m.id}`,
 kind: 'inbox',
 title: m.from,
 subtitle: m.title,
 lastText: m.body,
 lastAt: m.createdAt || 0,
 unread: !m.read,
 hasRxImage: false,
 inboxMsg: m,
 })),
 ].sort((a, b) => Number(b.unread) - Number(a.unread) || b.lastAt - a.lastAt);
 const unifiedUnread = unifiedConvs.filter((c) => c.unread).length;
 const visibleConvs = unifiedConvs.filter((c) =>
 msgFilter === 'all'
 ? true
 : msgFilter === 'unread'
 ? c.unread
 : msgFilter === 'rx'
 ? c.kind === 'rx'
 : c.kind === 'order'
 );
 const selectedConv = unifiedConvs.find((c) => c.key === selectedConvKey) || null;

 const rx = state.rxThreads[0] || null;

 return (
 <main className="wrap"dir="rtl"style={{ paddingBlock: '20px', maxWidth: '920px'}}>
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
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px'}}>
 <div>
 <h1 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600, color: '#ffffff'}}>{commerceClosed ? 'الرسائل والروشتات' : 'عربة التسوق وطلباتي'}</h1>
 <p style={{ margin: '4px 0 0', color: '#CBD5E1', fontSize: '0.82rem'}}>
 {commerceClosed
 ? 'الطلب والشراء أونلاين غير مفعّل حاليًا، لكن تقدر تتواصل مع الصيدلية وتبعت روشتتك وتتسعر من غير ما تعمل طلب.'
 : 'تظهر هنا فقط الأدوية التي أضفتها من موسوعة الأدوية — الدفع كاش عند الاستلام.'}
 </p>
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 {(
 [
 { id: 'cart', label: `العربة (${state.cart.length})`, icon: 'cart'},
 { id: 'budget', label: 'محسّن ميزانية الروشتة ', icon: 'sparkles'},
 { id: 'orders', label: `طلباتي (${activeOrders.length})`, icon: 'filetext'},
 { id: 'messages', label: `الرسائل والروشتات${unifiedUnread > 0 ? ` (${unifiedUnread})` : ''}`, icon: 'bell'},
 ...(flags.rxChatEnabled ? [{ id: 'rx', label: 'الروشتات', icon: 'camera'}] : []),
 ...(flags.promoCodesEnabled ? [{ id: 'inbox', label: `رسائلي (${state.customerInbox.length})`, icon: 'bell'}] : []),
 ] as Array<{ id: 'cart'| 'budget'| 'orders'| 'rx'| 'inbox'| 'messages'; label: string; icon: string }>
 ).filter((tab) => visibleTabs.includes(tab.id)).map((tab) => (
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
 border: effectiveTab === tab.id ? '1.5px solid #CFD29D': '1px solid rgba(255,255,255,0.18)',
 background: effectiveTab === tab.id ? '#0a6b4e': 'rgba(255,255,255,0.08)',
 color: '#FFFFFF',
 fontWeight: 700,
 fontSize: '0.8rem',
 cursor: 'pointer',
 }}
 >
 <Icon name={glyphName(tab.icon)} size={14} />
 <span>{tab.label}</span>
 </button>
 ))}
 </div>
 </div>
 </section>

 {/* TAB 1: PURE CART ONLY (ZERO SAMPLE MEDICINES) */}
 {effectiveTab === 'cart'&& (
 <section className="card"style={{ padding: '20px', borderRadius: '20px', display: 'grid', gap: '16px'}}>
 {/* Interactive Nearby & Manual Pharmacy Selector (Never auto-sends to a random pharmacy) */}
 <div style={{ display: 'grid', gap: '10px', padding: '14px', borderRadius: '16px', background: '#F8FAFC', border: selectedPh ? '1.5px solid #0a6b4e': '1.5px solid #F59E0B'}}>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px'}}>
 <label style={{ fontSize: '0.86rem', fontWeight: 900, color: '#0D1F38'}}>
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
 background: userGps ? '#0284C7': '#E0F2FE',
 color: userGps ? '#FFFFFF': '#0369A1',
 fontWeight: 800,
 fontSize: '0.78rem',
 cursor: 'pointer',
 }}
 >
 <UnslopIcon name="map_pin"size={14} />
 <span>{gpsLoading ? 'جارٍ تحديد موقعك...': userGps ? 'مرتّب حسب الأقرب لموقعك': 'الأقرب لموقعي (GPS)'}</span>
 </button>
 </div>

 {availablePharmacies.length > 0 ? (
 <>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px'}}>
 <SmartChoiceSelect
 value={pharmacyGovFilter}
 onChange={(val) => setPharmacyGovFilter(val)}
 options={[
 { value: 'all', label: 'كل المحافظات والمناطق'},
 ...EGYPTIAN_GOVERNORATES.map((g) => ({ value: g.id, label: g.nameAr })),
 ]}
 modalTitle="تصفية حسب المحافظة"
 />
 <input
 type="search"
 value={pharmacySearchQ}
 onChange={(e) => setPharmacySearchQ(e.target.value)}
 placeholder="ابحث باسم الصيدلية أو القرية / الحي..."
 style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px 12px', fontSize: '0.82rem', background: '#FFFFFF'}}
 />
 </div>

 {!selectedPh && (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#B45309', background: '#FEF3C7', padding: '8px 12px', borderRadius: '10px'}}>
 اختر الصيدلية المطلوبة من القائمة بالأسفل أولاً — لن يتم إرسال طلبك لأي صيدلية عشوائية بدون اختيارك.
 </div>
 )}

 {filteredPharmacies.length === 0 ? (
 <div style={{ padding: '12px', borderRadius: '10px', background: '#FFFFFF', border: '1px dashed #CBD5E1', fontSize: '0.82rem', color: '#475569'}}>
 لا توجد صيدليات مطابقة في هذه المنطقة حالياً — جرّب اختيار «كل المحافظات والمناطق» أو مسح البحث.
 </div>
 ) : (
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px', maxHeight: '260px', overflowY: 'auto'}}>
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
 border: isPicked ? '2px solid #0a6b4e': '1px solid #CBD5E1',
 background: isPicked ? '#ECFDF5': '#FFFFFF',
 cursor: 'pointer',
 display: 'grid',
 gap: '4px',
 }}
 >
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px'}}>
 <strong style={{ fontSize: '0.86rem', color: '#0D1F38'}}>{p.name}</strong>
 {isPicked && (
 <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#065F46', background: '#A7F3D0', padding: '2px 8px', borderRadius: '999px'}}>
 <Icon name="check"size={15} style={{ verticalAlign: "-0.15em"}} /> مختارة
 </span>
 )}
 </div>
 <div style={{ fontSize: '0.76rem', color: '#475569'}}>
 {[govName, p.city, p.districts.slice(0, 2).join('، ')].filter(Boolean).join('— ') || 'صيدلية معتمدة'}
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '0.72rem', fontWeight: 800 }}>
 {p.distanceKm != null && (
 <span style={{ color: '#0369A1', background: '#E0F2FE', padding: '2px 7px', borderRadius: '999px'}}>
 على بُعد {p.distanceKm} كم
 </span>
 )}
 {p.inUserArea && p.distanceKm == null && (
 <span style={{ color: '#065F46', background: '#D1FAE5', padding: '2px 7px', borderRadius: '999px'}}>
 في منطقتك
 </span>
 )}
 <span style={{ color: '#334155', background: '#F1F5F9', padding: '2px 7px', borderRadius: '999px'}}>
 التوصيل: {(state.salesSettings.deliveryFeeOverrideEgp ?? p.deliveryFee) === 0 ? 'مجاني': `${state.salesSettings.deliveryFeeOverrideEgp ?? p.deliveryFee} ج.م`}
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

 {ORDER_ASSISTANT_ENABLED && (
 <div style={{ display: 'grid', gap: '10px', padding: '14px', borderRadius: '16px', background: '#F8FAFC', border: '1.5px solid #0a6b4e' }}>
 <div style={{ fontWeight: 900, fontSize: '0.95rem', color: '#0D1F38' }}>مساعد الطلب</div>
 <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569', lineHeight: 1.7 }}>
 اكتب اللي محتاجه بكلامك، وراجع قبل ما تبعت. المساعد ما بيقراش شاتك مع الصيدلية.
 اللي في الكتالوج هيتضاف بسعره، واللي مش في الكتالوج (فرشة، معجون...) هيبقى طلب خاص:
 الصيدلية تسعّره أو تعتذر عنه، وانت توافق على الإجمالي النهائي قبل الدفع.
 </div>
 <textarea
 value={assistantText}
 onChange={(e) => { setAssistantText(e.target.value); setAssistantPreview(null); }}
 placeholder="مثال: عايز 2 فرشة أسنان ومعجون أسنان وبانادول"
 rows={2}
 style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '10px 12px', fontSize: '0.88rem', fontWeight: 700, background: '#FFFFFF', resize: 'vertical' }}
 />
 <button
 type="button"
 onClick={reviewAssistantText}
 style={{ justifySelf: 'start', background: '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px 18px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer' }}
 >
 راجع الطلب
 </button>
 {assistantPreview && (
 <div style={{ display: 'grid', gap: '8px' }}>
 {assistantPreview.map((line, idx) => (
 <div key={idx} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', padding: '9px 11px', borderRadius: '10px', background: line.kind === 'needsPharmacist' ? '#FFFBEB' : '#FFFFFF', border: `1px solid ${line.kind === 'needsPharmacist' ? '#FDE68A' : '#E2E8F0'}`, fontSize: '0.82rem', fontWeight: 700, color: '#0D1F38' }}>
 <span>{line.name} × {line.qty}</span>
 <span style={{ color: line.kind === 'custom' ? '#92400E' : line.kind === 'needsPharmacist' ? '#B45309' : '#065F46' }}>
 {line.kind === 'catalogue'
 ? `من الكتالوج${line.unitPrice != null ? ` — ${line.unitPrice} ج.م` : ''}`
 : line.kind === 'custom'
 ? 'طلب خاص — السعر عند الصيدلية'
 : line.reason}
 </span>
 </div>
 ))}
 <button
 type="button"
 onClick={confirmAssistantPreview}
 style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '11px 18px', fontWeight: 800, fontSize: '0.86rem', cursor: 'pointer' }}
 >
 أكّد وضيف لطلبي
 </button>
 </div>
 )}
 {customCart.length > 0 && (
 <div style={{ display: 'grid', gap: '8px' }}>
 <div style={{ fontWeight: 900, fontSize: '0.84rem', color: '#0D1F38' }}>طلبات خاصة في طلبك</div>
 {customCart.map((c) => (
 <div key={c.name} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '9px 11px', borderRadius: '10px', background: '#FFFBEB', border: '1px solid #FDE68A', fontSize: '0.82rem', fontWeight: 700, color: '#0D1F38' }}>
 <span>{c.name} — السعر عند الصيدلية</span>
 <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
 <button type="button" aria-label={`قلل ${c.name}`} onClick={() => setCustomCart((prev) => prev.map((x) => x.name === c.name ? { ...x, qty: x.qty - 1 } : x).filter((x) => x.qty > 0))} style={{ border: '1px solid #CBD5E1', background: '#FFFFFF', borderRadius: '8px', width: '28px', height: '28px', fontWeight: 900, cursor: 'pointer' }}>-</button>
 <strong>{c.qty}</strong>
 <button type="button" aria-label={`زود ${c.name}`} onClick={() => setCustomCart((prev) => prev.map((x) => x.name === c.name ? { ...x, qty: Math.min(20, x.qty + 1) } : x))} style={{ border: '1px solid #CBD5E1', background: '#FFFFFF', borderRadius: '8px', width: '28px', height: '28px', fontWeight: 900, cursor: 'pointer' }}>+</button>
 <button type="button" onClick={() => setCustomCart((prev) => prev.filter((x) => x.name !== c.name))} style={{ border: 'none', background: 'transparent', color: '#B91C1C', fontWeight: 800, cursor: 'pointer' }}>شيل</button>
 </span>
 </div>
 ))}
 </div>
 )}
 </div>
 )}

 {/* Cart Items */}
 {cartSummary.rows.length === 0 && customCart.length === 0 ? (
 <div style={{ textAlign: 'center', padding: '32px 16px', background: '#F8FAFC', borderRadius: '16px', border: '1.5px dashed #CBD5E1', display: 'grid', gap: '12px', justifyItems: 'center'}}>
 <UnslopIcon name="cart"size={32} color="#94A3B8"/>
 <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0D1F38'}}>عربة التسوق فارغة حاليًا</div>
 <div style={{ fontSize: '0.82rem', color: '#64748B'}}>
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
 <UnslopIcon name="search"size={15} />
 <span>تصفح الأدوية وإضافة للعربة</span>
 </Link>
 </div>
 ) : (
 <div style={{ display: 'grid', gap: '10px'}}>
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
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px'}}>
 <div>
 <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0D1F38'}}>{r.medName}</div>
 {flags.unifiedPharmacyPrices && <div style={{ color: r.calc.priceUnavailable ? '#B91C1C': '#047857', fontSize: '0.78rem'}}>{r.calc.priceUnavailable ? 'السعر غير متاح، الطلب متوقف لهذا الصنف': 'سعر موحّد من الموسوعة'}</div>}
 <div style={{ fontSize: '0.78rem', color: '#475569'}}>
 {r.qty} {COMMERCE_UNIT_LABELS[r.unit]} × {r.unitPrice} ج.م ={''}
 <strong style={{ color: '#0097A7'}}>{r.lineTotal} ج.م</strong>
 </div>
 </div>
 <button
 type="button"
 onClick={() => updateCartItem(r.cartKey, { qty: 0 })}
 style={{ border: 'none', background: '#FFE4E6', color: '#BE123C', borderRadius: '8px', padding: '7px', cursor: 'pointer'}}
 aria-label="حذف"
 >
 <UnslopIcon name="trash"size={14} />
 </button>
 </div>

 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div style={{ display: 'flex', gap: '6px'}}>
 {(
 [
 { id: 'box'as RetailUnit, ok: true },
 { id: 'strip'as RetailUnit, ok: flags.unitRetailEnabled && r.calc.allowStrip },
 { id: 'tablet'as RetailUnit, ok: flags.unitRetailEnabled && r.calc.allowTablet },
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
 border: r.unit === u.id ? '1.5px solid #0a6b4e': '1px solid #CBD5E1',
 background: r.unit === u.id ? '#0a6b4e': '#FFFFFF',
 color: r.unit === u.id ? '#FFFFFF': '#0D1F38',
 }}
 >
 {COMMERCE_UNIT_LABELS[u.id]}
 </button>
 ))}
 </div>

 <div style={{ display: 'flex', alignItems: 'center', gap: '6px'}}>
 <button
 type="button"
 onClick={() => updateCartItem(r.cartKey, { qty: r.qty - 1 })}
 style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 800, cursor: 'pointer'}}
 >
 -
 </button>
 <strong style={{ minWidth: '28px', textAlign: 'center', fontSize: '0.84rem'}}>{r.qty}</strong>
 <button
 type="button"
 onClick={() => updateCartItem(r.cartKey, { qty: r.qty + 1 })}
 style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 800, cursor: 'pointer'}}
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
 <div style={{ display: 'flex', gap: '8px'}}>
 <input
 type="text"
 value={promoInput}
 onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
 placeholder="أدخل كود الخصم إن وجد..."
 style={{ flex: 1, border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.82rem', fontWeight: 800 }}
 />
 <button
 type="button"
 onClick={async () => {
 const code = promoInput.trim().toUpperCase();
 const fetched = state.promoCodes.find((p) => p.code === code) || await fetchPromoCodeRule(code);
 const match = fetched && fetched.active && (fetched.scope === 'all'|| fetched.scope === selectedPh?.id)
 ? fetched
 : null;
 if (!match) {
 notify('كود الخصم غير صالح');
 return;
 }
 setAppliedCode(match.code);
 notify(`الكود ${match.code} خصمه ${match.discountPct}% — هيتأكد ويتطبق على السيرفر وقت إرسال الطلب`);
 }}
 style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer'}}
 >
 تطبيق
 </button>
 </div>
 )}

 {/* Mandatory Address & Mobile Phone */}
 {(cartSummary.rows.length > 0 || customCart.length > 0) && (
 <div
 style={{
 padding: '14px',
 borderRadius: '14px',
 border: addrValid && phoneValid ? '1.5px solid #A7F3D0': '1.5px solid #FDA4AF',
 background: addrValid && phoneValid ? '#ECFDF5': '#FFF1F2',
 display: 'grid',
 gap: '8px',
 }}
 >
 <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '0.82rem', color: '#0D1F38'}}>
 <UnslopIcon name="map_pin"size={15} color="#0a6b4e"/>
 <span>العنوان ورقم الموبايل (إلزامي لإتمام الشراء)</span>
 </div>
 <input
 type="text"
 value={state.customerAddress}
 onChange={(e) => updateState((prev) => ({ ...prev, customerAddress: e.target.value }))}
 placeholder="المنطقة والشارع ورقم العمارة والدور..."
 style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.82rem', fontWeight: 700, background: '#FFFFFF'}}
 />
 <input
 type="tel"
 dir="ltr"
 value={state.customerPhone}
 onChange={(e) => updateState((prev) => ({ ...prev, customerPhone: e.target.value }))}
 placeholder="010xxxxxxxx"
 style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.82rem', fontWeight: 700, background: '#FFFFFF'}}
 />
 <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', fontWeight: 700, color: addrValid && phoneValid ? '#065F46': '#9F1239'}}>
 <UnslopIcon name="lock"size={13} />
 <span>
 {addrValid && phoneValid
 ? 'العنوان والرقم محفوظين على حسابك وبيمتلوا الطلب الجاي لوحدهم، ومش بيظهروا للصيدلية أو المندوب غير لما الصيدلية توافق.'
 : 'لا يمكن إتمام الطلب بدون إدخال العنوان بالتفصيل ورقم موبايل مصري صحيح (11 رقم).'}
 </span>
 </div>
 </div>
 )}

 {/* Payment method: only what this pharmacy enabled. Transfer
 identifiers are never shown here — they appear inside the order
 after the pharmacy accepts and the final total is fixed. */}
 {selectedPh && (cartSummary.rows.length > 0 || customCart.length > 0) && (
 <div style={{ display: 'grid', gap: '8px' }}>
 <div style={{ fontWeight: 900, fontSize: '0.86rem', color: '#0D1F38' }}>وسيلة الدفع</div>
 {availablePaymentMethods.length === 0 ? (
 <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FFFBEB', color: '#92400E', fontWeight: 800, fontSize: '0.8rem' }}>
 الصيدلية دي مش مفعّلة أي وسيلة دفع حاليًا — اختار صيدلية تانية.
 </div>
 ) : (
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }} role="radiogroup" aria-label="وسيلة الدفع">
 {availablePaymentMethods.map((m) => (
 <button
 key={m}
 type="button"
 role="radio"
 aria-checked={chosenPaymentMethod === m}
 onClick={() => setPaymentMethod(m)}
 style={{
 flex: '1 1 140px', padding: '11px', borderRadius: '12px', cursor: 'pointer',
 fontWeight: 800, fontSize: '0.84rem',
 border: chosenPaymentMethod === m ? '2px solid #0a6b4e' : '1px solid #CBD5E1',
 background: chosenPaymentMethod === m ? '#ECFDF5' : '#FFFFFF',
 color: '#0D1F38',
 }}
 >
 {PAYMENT_METHOD_LABELS[m]}
 </button>
 ))}
 </div>
 )}
 <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', lineHeight: 1.7 }}>
 {chosenPaymentMethod === 'cash'
 ? 'هتدفع كاش للمندوب أو الصيدلية عند الاستلام.'
 : 'بعد ما الصيدلية تقبل الطلب وتأكد الإجمالي النهائي، هتظهر لك بيانات حساب الصيدلية جوه الطلب عشان تحوّل بنفسك — دوايا ما بتخصمش من حسابك.'}
 </div>
 </div>
 )}

 {/* Totals & Confirm Button */}
 {(cartSummary.rows.length > 0 || customCart.length > 0) && (
 <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '12px', display: 'grid', gap: '6px', fontSize: '0.86rem'}}>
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
 <span>{cartSummary.deliveryFee === 0 ? 'مجاني': `${cartSummary.deliveryFee} ج.م`}</span>
 </div>
 <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.05rem', color: '#0D1F38', paddingTop: '4px'}}>
 <span>{customCart.length > 0 ? 'الصافي المؤقت (من غير الطلبات الخاصة)' : 'الصافي'}</span>
 <span style={{ color: '#0097A7'}}>{cartSummary.grandTotal} ج.م</span>
 </div>
 {customCart.length > 0 && (
 <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FFFBEB', color: '#92400E', fontWeight: 800, fontSize: '0.8rem', lineHeight: 1.7 }}>
 الصيدلية هتسعّر الطلبات الخاصة أو تعتذر عنها، وانت توافق على الإجمالي النهائي قبل الدفع.
 </div>
 )}
 {sales.checkoutNotice && <div style={{ padding: '12px', background: '#EFF6FF', color: '#1E40AF', borderRadius: '10px'}}>{sales.checkoutNotice}</div>}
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
 if (cartSummary.rows.length === 0 && customCart.length === 0) {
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
 cursor: canCheckout && !submittingOrder ? 'pointer': 'not-allowed',
 background: canCheckout && !submittingOrder ? '#0a6b4e': '#E2E8F0',
 color: canCheckout && !submittingOrder ? '#FFFFFF': '#64748B',
 }}
 >
 {submittingOrder
 ? 'جاري إرسال الطلب...'
 : !selectedPh
 ? 'اختر الصيدلية الأول'
 : !canCheckout
 ? 'أكمل العنوان ورقم الموبايل لتأكيد الشراء'
 : `تأكيد الشراء وإرسال الطلب (${cartSummary.grandTotal} ج.م — ${PAYMENT_METHOD_LABELS[chosenPaymentMethod]})`}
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
 {effectiveTab === 'budget'&& (
 <section className="card"style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '14px'}}>
 <div style={{ background: 'linear-gradient(135deg, #071E2E 0%, #0F5E56 100%)', color: '#FFFFFF', borderRadius: '14px', padding: '14px', display: 'grid', gap: '6px'}}>
 <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6EE7B7'}}>
 DAWAYA CORE — محسّن ميزانية الروشتة (حساب محلي 100% • 0 استهلاك إنترنت)
 </div>
 <strong style={{ fontSize: '1rem'}}>
 أضف أدوية روشتتك واكتب ميزانيتك — ونطلعلك أمثل بدائل مصرية بنفس المادة الفعالة والتركيز
 </strong>
 </div>

 {/* Budget input + optional prescription photo */}
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', alignItems: 'end'}}>
 <div style={{ display: 'grid', gap: '4px'}}>
 <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0D1F38'}}>ميزانيتك المتاحة للروشتة (ج.م):</label>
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
 <div style={{ display: 'grid', gap: '4px'}}>
 <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0D1F38'}}>إرفاق صورة الروشتة (اختياري للمراجعة):</label>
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
 style={{ fontSize: '0.78rem'}}
 />
 </div>
 </div>

 {rxBudgetPhoto && (
 <img src={rxBudgetPhoto} alt="صورة الروشتة"style={{ maxHeight: '150px', borderRadius: '12px', objectFit: 'contain', border: '1px solid #CBD5E1'}} />
 )}

 {/* Fast Local Medicine Picker */}
 <div style={{ display: 'grid', gap: '6px'}}>
 <input
 type="text"
 value={rxBudgetSearch}
 onChange={(e) => setRxBudgetSearch(e.target.value)}
 placeholder="ابحث وأضف أدوية الروشتة من الموسوعة (26,572 دواء)..."
 style={{ width: '100%', border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem', fontWeight: 700 }}
 />
 {rxBudgetMatches.length > 0 && (
 <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '4px', display: 'grid', gap: '4px'}}>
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
 + {m.a || m.n} <span style={{ color: '#64748B', fontSize: '0.74rem'}}>({m.g})</span> —{''}
 <strong style={{ color: '#0097A7'}}>{m.p || '—'} ج.م</strong>
 </button>
 ))}
 </div>
 )}
 </div>

 {/* Solved Budget Result */}
 {rxBudgetLines.length > 0 && (
 <div style={{ display: 'grid', gap: '10px'}}>
 <div
 style={{
 padding: '12px',
 borderRadius: '12px',
 background: rxBudgetResult.fitsBudget ? '#ECFDF5': '#FFFBEB',
 border: `1.5px solid ${rxBudgetResult.fitsBudget ? '#10B981': '#F59E0B'}`,
 color: rxBudgetResult.fitsBudget ? '#065F46': '#92400E',
 display: 'grid',
 gap: '6px',
 }}
 >
 <div style={{ fontWeight: 900, fontSize: '0.86rem'}}>{rxBudgetResult.summaryAr}</div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '0.8rem', fontWeight: 800 }}>
 <span>الأصلي: {rxBudgetResult.originalTotalEgp} ج.م</span>
 <span>بعد التحسين: {rxBudgetResult.optimizedTotalEgp} ج.م</span>
 <span style={{ color: '#059669'}}>التوفير: {rxBudgetResult.totalSavedEgp} ج.م ({rxBudgetResult.savedPct}%)</span>
 </div>
 </div>

 {rxBudgetResult.hasNtiWarning && (
 <div style={{ padding: '9px 12px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.78rem', fontWeight: 800 }}>
 تنبيه طبي: تحتوي الروشتة على صنف ذي نطاق علاجي دقيق — يُرجى مراجعة الطبيب أو الصيدلي قبل استبداله.
 </div>
 )}

 <div style={{ display: 'grid', gap: '8px'}}>
 {rxBudgetResult.lines.map((ln) => (
 <div key={ln.original.i} style={{ border: '1px solid #E2E8F0', borderRadius: '12px', padding: '10px', background: '#FFFFFF', display: 'grid', gap: '6px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px'}}>
 <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0D1F38'}}>
 {ln.original.a || ln.original.n} ({ln.qty} علبة × {ln.originalUnitPrice} ج.م)
 </div>
 <button
 type="button"
 onClick={() => setRxBudgetLines((prev) => prev.filter((x) => x.item.i !== ln.original.i))}
 style={{ background: '#FEF2F2', color: '#B91C1C', border: 'none', borderRadius: '8px', padding: '3px 8px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer'}}
 >
 حذف
 </button>
 </div>
 {ln.switched ? (
 <div style={{ background: '#ECFDF5', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', color: '#065F46', fontWeight: 800 }}>
 ⇄ المثيل الاقتصادي المقترح: {ln.selected.a || ln.selected.n} ({ln.selectedUnitPrice} ج.م/علبة) — توفير {ln.savedEgp} ج.م
 </div>
 ) : (
 <div style={{ fontSize: '0.76rem', color: '#475569'}}>{ln.reasonAr}</div>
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
 <Icon name="check"size={15} style={{ verticalAlign: "-0.15em"}} /> اعتماد وإضافة التوليفة الاقتصادية للسلة ({rxBudgetResult.optimizedTotalEgp} ج.م)
 </button>
 </div>
 )}
 </section>
 )}

 {/* TAB 2: REAL ORDERS ONLY */}
 {effectiveTab === 'orders'&& (
 <div style={{ display: 'grid', gap: '14px'}}>
 {activeOrders.length === 0 ? (
 <div className="card"style={{ padding: '28px', textAlign: 'center', color: '#64748B', fontWeight: 700, borderRadius: '18px'}}>
 لا توجد طلبات جارية حاليًا.{archivedOrders.length > 0 ? 'طلباتك المنتهية في الأرشيف بالأسفل.': ''}
 </div>
 ) : (
 activeOrders.map((ord) => {
 const badge =
 ord.status === 'partial_ready'&& ord.customerApproval === 'approved'
 ? { label: 'وافقت على الطلب — تم تجهيز المتوفر', bg: '#D1FAE5', color: '#065F46'}
 : STATUS_BADGE[ord.status] || STATUS_BADGE.pending;
 const visibleChat = getVisibleOrderChat(ord);
 const hoursLeft = getRemainingChatHours(ord);
 const draftVal = orderChatDrafts[ord.id] || '';
 return (
 <div key={ord.id} className="card"style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0D1F38'}}>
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
 <div style={{ display: 'grid', gap: '6px'}}>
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
 background: avail === 'unavailable'? '#FEF2F2': avail === 'alternative'? '#FFFBEB': '#F8FAFC',
 border: `1px solid ${avail === 'unavailable'? '#FECACA': avail === 'alternative'? '#FDE68A': '#E2E8F0'}`,
 fontSize: '0.8rem',
 }}
 >
 <strong style={{ color: '#0D1F38'}}>
 {i.medName} ({i.qty} {COMMERCE_UNIT_LABELS[i.unit]})
 </strong>
 <span
 style={{
 fontSize: '0.72rem',
 fontWeight: 800,
 padding: '3px 8px',
 borderRadius: '7px',
 background: avail === 'unavailable'? '#FEE2E2': avail === 'alternative'? '#FEF3C7': '#D1FAE5',
 color: avail === 'unavailable'? '#991B1B': avail === 'alternative'? '#92400E': '#065F46',
 }}
 >
 {avail === 'unavailable'
 ? 'غير متوفر بالصيدلية'
 : avail === 'alternative'
 ? `⇄ بديل مقترح${i.alternativeName ? `: ${i.alternativeName}`: ''}${i.alternative ? ` — ${i.alternative.unitPrice} ج.م بدل ${i.unitPrice} ج.م (${Math.round((i.alternative.unitPrice - i.unitPrice) * i.qty * 100) / 100 >= 0 ? '+' : ''}${Math.round((i.alternative.unitPrice - i.unitPrice) * i.qty * 100) / 100} ج.م)` : ''}`
 : ord.status === 'pending'
 ? 'بانتظار التأكيد'
 : 'متوفر'}
 </span>
 </div>
 );
 })}
 {(ord.customItems || []).map((c) => (
 <div
 key={c.customId}
 style={{
 display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px',
 padding: '8px 10px', borderRadius: '10px', fontSize: '0.8rem',
 background: c.availability === 'unavailable' ? '#FEF2F2' : '#FFFBEB',
 border: `1px solid ${c.availability === 'unavailable' ? '#FECACA' : '#FDE68A'}`,
 }}
 >
 <strong style={{ color: '#0D1F38' }}>{c.name} ({c.qty}) — طلب خاص</strong>
 <span style={{ fontSize: '0.72rem', fontWeight: 800, color: c.availability === 'unavailable' ? '#991B1B' : '#92400E' }}>
 {c.availability === 'unavailable'
 ? 'الصيدلية اعتذرت عن البند ده'
 : c.availability === 'available' && c.unitPrice != null
 ? `الصيدلية سعّرته ${c.unitPrice} ج.م للوحدة`
 : 'السعر عند الصيدلية — لسه ما اتسعّرش'}
 </span>
 </div>
 ))}
 </div>

 {(() => {
 const pay = orderPaymentOf(ord);
 const accepted = ['ready', 'partial_ready', 'picked_up', 'delivered'].includes(ord.status);
 const instr = paymentInstructions[ord.id];
 const busy = paymentBusyOrderIds.has(ord.id);
 const proofDraft = paymentProofDrafts[ord.id] || '';
 const needsReupload = pay.status === 'proof_rejected' || pay.status === 'proof_needs_clearer';
 const proofInputId = `payment-proof-${ord.id}`;
 const uploadBlock = (
 <div style={{ display: 'grid', gap: '8px' }}>
 <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#0D1F38' }}>
 سكرين شوت إثبات التحويل <span style={{ color: '#B91C1C' }}>(إلزامي)</span>
 </div>
 <div style={{ fontSize: '0.74rem', color: '#475569', lineHeight: 1.7 }}>
 بعد ما تحوّل، ارفع صورة شاشة التحويل هنا. الصورة بتشوفها الصيدلية المسؤولة عن طلبك بس، وبتتمسح بعد تأكيد الاستلام بـ24 ساعة — ولو اترفضت بتتمسح على طول. الطلب مش هيخرج للتوصيل غير بعد ما الصيدلية تأكد استلام المبلغ.
 </div>
 <input
 id={proofInputId}
 type="file"
 accept="image/*"
 style={{ display: 'none' }}
 onChange={(e) => {
 const file = e.target.files?.[0];
 e.target.value = '';
 if (file) handleCompressProofPhoto(ord.id, file);
 }}
 />
 {proofDraft ? (
 <div style={{ display: 'grid', gap: '8px', justifyItems: 'start' }}>
 <img src={proofDraft} alt="معاينة صورة إثبات التحويل" style={{ maxWidth: '220px', width: '100%', maxHeight: '220px', objectFit: 'contain', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF' }} />
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
 <label htmlFor={proofInputId} style={{ background: '#FFFFFF', color: '#0F6E52', border: '1.5px solid #0a6b4e', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}>
 تغيير الصورة
 </label>
 <button
 type="button"
 onClick={() => setPaymentProofDrafts((prev) => { const next = { ...prev }; delete next[ord.id]; return next; })}
 style={{ background: '#FFFFFF', color: '#B91C1C', border: '1.5px solid #FECACA', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
 >
 حذف الصورة
 </button>
 </div>
 </div>
 ) : (
 <label htmlFor={proofInputId} style={{ justifySelf: 'start', background: '#FFFFFF', color: '#0F6E52', border: '1.5px dashed #0a6b4e', borderRadius: '10px', padding: '10px 16px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}>
 ارفع صورة إثبات التحويل
 </label>
 )}
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
 <input
 type="text"
 inputMode="numeric"
 value={paymentRefDrafts[ord.id] || ''}
 onChange={(e) => setPaymentRefDrafts((prev) => ({ ...prev, [ord.id]: e.target.value }))}
 placeholder="آخر أرقام مرجع التحويل (اختياري)"
 aria-label="آخر أرقام مرجع التحويل"
 style={{ flex: '1 1 180px', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px 12px', fontSize: '0.8rem', fontWeight: 700, background: '#FFFFFF' }}
 />
 <button
 type="button"
 disabled={busy || !proofDraft}
 onClick={() => void runPaymentSent(ord.id)}
 style={{ background: busy || !proofDraft ? '#E2E8F0' : '#0a6b4e', color: busy || !proofDraft ? '#64748B' : '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontWeight: 800, fontSize: '0.82rem', cursor: busy || !proofDraft ? 'not-allowed' : 'pointer' }}
 >
 {busy ? 'بيتبعت…' : 'حوّلت — ابعت إثبات التحويل'}
 </button>
 </div>
 </div>
 );
 return (
 <div style={{ border: '1px solid #A7F3D0', background: '#F0FDF9', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px' }}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', fontSize: '0.84rem', fontWeight: 900, color: '#065F46' }}>
 <span>الدفع: {PAYMENT_METHOD_LABELS[pay.method]}</span>
 <span>{PAYMENT_STATUS_LABELS[pay.status]}{pay.amountConfirmed != null ? ` (${pay.amountConfirmed} ج.م)` : ''}</span>
 </div>
 {pay.method !== 'cash' && pay.status === 'receipt_confirmed' && (
 <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#065F46', lineHeight: 1.7 }}>
 الصيدلية أكدت استلام مبلغ التحويل. صورة الإثبات هتتمسح تلقائيًا بعد 24 ساعة من التأكيد.
 </div>
 )}
 {pay.method !== 'cash' && pay.status === 'transfer_reported' && (
 <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#475569', lineHeight: 1.7 }}>
 صورة إثبات التحويل وصلت والصيدلية بتراجعها. هنبلّغك أول ما تأكد الاستلام، والطلب مش هيخرج للتوصيل قبل التأكيد.
 </div>
 )}
 {pay.method !== 'cash' && needsReupload && accepted && (
 <div style={{ border: '1px solid #FDE68A', background: '#FFFBEB', borderRadius: '10px', padding: '10px 12px', display: 'grid', gap: '4px' }}>
 <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#92400E' }}>
 {pay.status === 'proof_needs_clearer' ? 'الصيدلية محتاجة صورة أوضح' : 'الصيدلية رفضت إثبات التحويل'}
 </div>
 {pay.proofDecisionReason && (
 <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#78350F', lineHeight: 1.7 }}>
 سبب الصيدلية: {pay.proofDecisionReason}
 </div>
 )}
 <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#92400E', lineHeight: 1.7 }}>
 الصورة القديمة اتمسحت. ارفع صورة جديدة تحت — ولو لسه ما حوّلتش أو محتاج بيانات الحساب تاني، دوس «إظهار بيانات التحويل».
 </div>
 </div>
 )}
 {pay.method !== 'cash' && pay.status !== 'receipt_confirmed' && pay.status !== 'transfer_reported' && !accepted && (
 <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', lineHeight: 1.7 }}>
 بيانات حساب الصيدلية هتظهر هنا بعد قبول الطلب وتأكيد الإجمالي النهائي، عشان ما تحوّلش مبلغ غلط.
 </div>
 )}
 {pay.method !== 'cash' && pay.status !== 'receipt_confirmed' && pay.status !== 'transfer_reported' && accepted && !instr && (
 <button
 type="button"
 disabled={busy}
 onClick={() => void runPaymentInstructions(ord.id)}
 style={{ justifySelf: 'start', background: needsReupload ? '#FFFFFF' : '#0a6b4e', color: needsReupload ? '#0F6E52' : '#FFFFFF', border: needsReupload ? '1.5px solid #0a6b4e' : 'none', borderRadius: '10px', padding: '9px 16px', fontWeight: 800, fontSize: '0.82rem', cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.65 : 1 }}
 >
 {busy ? 'بنجهز بيانات التحويل…' : 'إظهار بيانات التحويل للصيدلية'}
 </button>
 )}
 {instr?.identifier && pay.status !== 'receipt_confirmed' && pay.status !== 'transfer_reported' && (
 <div style={{ display: 'grid', gap: '8px', fontSize: '0.84rem', fontWeight: 700, color: '#0D1F38' }}>
 <div>
 حوّل <strong>{instr.amountDue ?? ord.total ?? ord.collectedCash} ج.م</strong> إلى {PAYMENT_METHOD_LABELS[pay.method]}:
 {' '}<strong dir="ltr" style={{ userSelect: 'all' }}>{instr.identifier}</strong>
 {instr.accountName ? <> — باسم: {instr.accountName}</> : null}
 </div>
 <div>
 <button
 type="button"
 onClick={() => { void navigator.clipboard?.writeText(instr.identifier || ''); notify('اتنسخت بيانات الحساب.'); }}
 style={{ background: '#FFFFFF', color: '#0F6E52', border: '1.5px solid #0a6b4e', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
 >
 نسخ رقم الحساب
 </button>
 </div>
 <div style={{ fontSize: '0.74rem', color: '#475569', lineHeight: 1.7 }}>
 اتأكد من اسم صاحب الحساب قبل التحويل. دوايا ما بتستلمش الفلوس ولا بتخصم من حسابك؛ التحويل مباشرة لحساب الصيدلية.
 </div>
 </div>
 )}
 {pay.method !== 'cash' && accepted && (needsReupload || (pay.status === 'awaiting_transfer' && Boolean(instr?.identifier))) && uploadBlock}
 {pay.method === 'cash' && pay.status !== 'receipt_confirmed' && accepted && (
 <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
 جهّز {ord.total ?? ord.collectedCash} ج.م كاش عند الاستلام.
 </div>
 )}
 </div>
 );
 })()}

 {ord.status === 'pending'&& (
 <div style={{ border: '1.5px solid #CBD5E1', background: '#F8FAFC', borderRadius: '12px', padding: '12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px'}}>
 <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569'}}>
 الطلب لسه بانتظار رد الصيدلية — تقدر تلغيه دلوقتي من غير أي التزام.
 </div>
 <button
 type="button"
 onClick={() => {
 if (!window.confirm('متأكد إنك عايز تلغي الطلب؟')) return;
 if (flowBusyOrderIds.has(ord.id)) return;
 setFlowBusyOrderIds((prev) => new Set(prev).add(ord.id));
 void patientCancelOrder(ord.id)
 .then((result) => {
 if (result.ok && result.status === 'cancelled') {
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((o) =>
 o.id === ord.id
 ? { ...o, status: 'cancelled' as const, cancelledAt: now, cancelledBy: 'patient', updatedAt: now }
 : o
 ),
 }));
 }
 notify(result.message);
 })
 .finally(() => setFlowBusyOrderIds((prev) => { const next = new Set(prev); next.delete(ord.id); return next; }));
 }}
 style={{ background: '#FFFFFF', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '10px', padding: '9px 16px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer'}}
 >
 إلغاء الطلب
 </button>
 </div>
 )}

 {ord.status === 'awaiting_customer'&& (() => {
 const sum = summarizeOrderLines(ord.items || []);
 return (
 <div style={{ border: '1.5px solid #F59E0B', background: '#FFFBEB', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px'}}>
 <div style={{ fontSize: '0.88rem', fontWeight: 900, color: '#92400E'}}>
 الصيدلية جهّزت المتوفر — محتاجين موافقتك
 </div>
 <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#92400E'}}>
 الإجمالي النهائي لو وافقت: {ord.totalsProvisional ? (ord.provisionalTotal ?? ord.collectedCash) : ord.collectedCash} ج.م
 {(ord.customItems || []).some((c) => c.availability === 'available') ? `— شامل الطلبات الخاصة اللي الصيدلية سعّرتها (${ord.customSubtotal ?? 0} ج.م)` : ''}
 {sum.alternativeCount > 0 ? `— منه بدائل بـ${sum.alternativeSubtotal} ج.م لسه ما اتحاسبتش ولا اتخصمت من مخزون الصيدلية، وخصمها وحسابها بيحصل بس لو وافقت` : ''}
 {sum.deduction > 0 ? `— اتخصم ${sum.deduction} ج.م من ${sum.gross} ج.م عشان النواقص` : ''}
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 <button
 type="button"
 disabled={flowBusyOrderIds.has(ord.id)}
 onClick={() => void runCustomerDecision(ord.id, 'approve')}
 style={{ flex: 1, minWidth: '140px', background: '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer', opacity: flowBusyOrderIds.has(ord.id) ? 0.65 : 1 }}
 >
 <Icon name="check"size={15} style={{ verticalAlign: "-0.15em"}} /> {flowBusyOrderIds.has(ord.id) ? 'جاري التسجيل…' : 'موافق على الطلب'}
 </button>
 <button
 type="button"
 disabled={flowBusyOrderIds.has(ord.id)}
 onClick={() => void runCustomerDecision(ord.id, 'decline')}
 style={{ flex: 1, minWidth: '140px', background: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer', opacity: flowBusyOrderIds.has(ord.id) ? 0.65 : 1 }}
 >
 رفض الطلب
 </button>
 </div>
 <div style={{ fontSize: '0.74rem', color: '#92400E', fontWeight: 700 }}>
 لو رفضت، الطلب بيتقفل والمخزون بيرجع للصيدلية تلقائيًا على السيرفر.
 </div>
 </div>
 );
 })()}

 {ord.status === 'rejected'&& ord.rejectionReason && (
 <div style={{ fontSize: '0.82rem', fontWeight: 800, padding: '10px 12px', borderRadius: '12px', background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA'}}>
 سبب اعتذار الصيدلية: {ord.rejectionReason}
 </div>
 )}

 {ord.status === 'cancelled'&& (ord.cancelReason || ord.rejectionReason) && (
 <div style={{ fontSize: '0.82rem', fontWeight: 800, padding: '10px 12px', borderRadius: '12px', background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1'}}>
 سبب إلغاء الصيدلية للطلب: {ord.cancelReason || ord.rejectionReason}
 </div>
 )}

 {(ord.status === 'returned' || ord.status === 'partial_return') && (ord.returnNote || ord.returnReason) && (
 <div style={{ fontSize: '0.82rem', fontWeight: 800, padding: '10px 12px', borderRadius: '12px', background: '#F3E8FF', color: '#6B21A8', border: '1px solid #E9D5FF'}}>
 مرتجع: {ord.returnNote || ord.returnReason}
 {ord.returnedAt ? ` — اتسجل ${new Date(ord.returnedAt).toLocaleString('ar-EG')}` : ''}
 </div>
 )}

 {ord.returnRequest?.state === 'pending'&& (
 <div style={{ fontSize: '0.82rem', fontWeight: 800, padding: '10px 12px', borderRadius: '12px', background: '#FFF7ED', color: '#9A3412', border: '1px solid #FDBA74'}}>
 بلاغك إن الطلب ما وصلكش متسجل والصيدلية بتراجعه: {ord.returnRequest.reason}
 </div>
 )}

 {['ready', 'partial_ready', 'picked_up', 'delivered'].includes(ord.status)
 && ord.returnRequest?.state !== 'pending' && (
 <div style={{ border: '1px solid #FDBA74', background: '#FFF7ED', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px'}}>
 <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#9A3412'}}>
 الطلب ما وصلكش؟
 </div>
 {notReceivedOrderId === ord.id ? (
 <div style={{ display: 'grid', gap: '6px'}}>
 <input
 type="text"
 value={notReceivedReasonDrafts[ord.id] || ''}
 onChange={(e) => setNotReceivedReasonDrafts((prev) => ({ ...prev, [ord.id]: e.target.value }))}
 placeholder="اكتب السبب (مثال: المندوب ما جاش / اتسجل تسليم وأنا ما استلمتش)..."
 style={{ border: '1px solid #FDBA74', borderRadius: '8px', padding: '8px 10px', fontSize: '0.8rem', background: '#FFFFFF' }}
 />
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 <button
 type="button"
 disabled={flowBusyOrderIds.has(ord.id)}
 onClick={() => void runNotReceived(ord.id)}
 style={{ background: '#EA580C', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 900, cursor: 'pointer' }}
 >
 تأكيد: لم يصلني الطلب
 </button>
 <button
 type="button"
 onClick={() => setNotReceivedOrderId(null)}
 style={{ background: '#FFFFFF', color: '#334155', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
 >
 رجوع
 </button>
 </div>
 </div>
 ) : (
 <button
 type="button"
 onClick={() => setNotReceivedOrderId(ord.id)}
 style={{ justifySelf: 'start', background: '#FFFFFF', color: '#9A3412', border: '1.5px solid #FDBA74', borderRadius: '9px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 900, cursor: 'pointer' }}
 >
 لم يصلني الطلب
 </button>
 )}
 </div>
 )}

 <div style={{ fontSize: '0.82rem', fontWeight: 700, padding: '10px 12px', borderRadius: '12px', background: ord.locationRevealed ? '#ECFDF5': '#FFFBEB', color: ord.locationRevealed ? '#065F46': '#92400E'}}>
 {ord.locationRevealed
 ? `تم إظهار عنوانك ورقمك تلقائيًا فور موافقة الصيدلية: ${
 getOrderContact(state, ord.id)?.address || ord.savedAddress || state.customerAddress
 } — ${
 getOrderContact(state, ord.id)?.phone || ord.savedPhone || state.customerPhone
 }`
 : 'عنوانك ورقم موبايلك محفوظان بخصوصية وسيظهران تلقائيًا فور موافقة الصيدلية.'}
 </div>

 {(ord.courierName || ord.deliveredBy === 'pharmacy'|| ord.status === 'picked_up'|| ord.status === 'delivered'|| ord.status === 'partial_return') && (
 <div style={{ border: '1px solid #CFFAFE', background: '#ECFEFF', borderRadius: '12px', padding: '12px', display: 'grid', gap: '6px'}}>
 <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#155E75'}}>
 {ord.status === 'picked_up' && (ord as any).deliveryStage === 'arrived'
 ? 'المندوب وصل'
 : ord.status === 'picked_up'
 ? 'طلبك خرج من الصيدلية'
 : ord.status === 'delivered'|| ord.status === 'partial_return'
 ? 'تم تسليم طلبك'
 : 'بيانات التوصيل'}
 </div>
 {ord.courierName ? (
 <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#155E75'}}>
 المندوب: <strong>{ord.courierName}</strong>
 {ord.courierPhone ? (
 <>
 {'— '}
 <a href={`tel:${ord.courierPhone}`} dir="ltr"style={{ color: '#0E7490', fontWeight: 900 }}>
 {ord.courierPhone}
 </a>
 </>
 ) : null}
 </div>
 ) : (
 <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#155E75'}}>
 التوصيل: <strong>الصيدلية</strong> — من غير مندوب.
 </div>
 )}
 </div>
 )}

 {(ord.status === 'delivered'|| ord.status === 'partial_return') && (
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 <button
 type="button"
 onClick={() => reorderPastOrder(ord)}
 style={{ flex: 1, minWidth: '130px', background: '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer'}}
 >
 اطلب تاني
 </button>
 <button
 type="button"
 onClick={() => downloadOrderReceipt(ord)}
 style={{ flex: 1, minWidth: '130px', background: '#FFFFFF', color: '#0F6E52', border: '1.5px solid #0a6b4e', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer'}}
 >
 تحميل الفاتورة
 </button>
 </div>
 )}

 {ord.status === 'delivered'&& (
 <div style={{ border: '1px solid #E2E8F0', background: '#FFFBEB', borderRadius: '12px', padding: '12px', display: 'grid', gap: '6px'}}>
 {ord.rating ? (
 <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#92400E'}}>
 تقييمك: {''.repeat(ord.rating.stars)}
 {''.repeat(Math.max(0, 5 - ord.rating.stars))} — شكرًا، ظهر في تقارير الصيدلية.
 </div>
 ) : (
 <>
 <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#92400E'}}>
 الطلب وصلك تمام؟ قيّمه بضغطة:
 </div>
 <div style={{ display: 'flex', gap: '4px'}}>
 {[1, 2, 3, 4, 5].map((n) => (
 <button
 key={n}
 type="button"
 onClick={() => rateDeliveredOrder(ord, n)}
 aria-label={`${n} نجوم`}
 style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.5rem', lineHeight: 1, color: '#F59E0B'}}
 ><span aria-hidden="true">★</span></button>
 ))}
 </div>
 </>
 )}
 </div>
 )}

 {/* Private Encrypted 24h Auto-Expiring Chat */}
 <div style={{ background: '#0F172A', color: '#F8FAFC', borderRadius: '12px', padding: '12px', border: '1px solid #1E293B', display: 'grid', gap: '8px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px', borderBottom: '1px solid #1E293B', paddingBottom: '6px'}}>
 <div>
 <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#34D399'}}>
 محادثة خاصة مع {ord.pharmacyName}
 </div>
 <div style={{ fontSize: '0.7rem', color: '#94A3B8'}}>
 يُحذف محتواها من الخادم بعد 24 ساعة من آخر رسالة (متبقي ~{hoursLeft} ساعة)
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
 o.id === ord.id ? { ...o, chatClearedAt: now } : o
 ),
 }));
 }}
 style={{ background: 'rgba(239,68,68,0.15)', color: '#FCA5A5', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer'}}
 >
 مسح 
 </button>
 )}
 </div>

 <div style={{ display: 'grid', gap: '6px', maxHeight: '200px', overflowY: 'auto'}}>
 {visibleChat.length === 0 ? (
 <div style={{ fontSize: '0.76rem', color: '#94A3B8', textAlign: 'center', padding: '6px'}}>
 تواصل مباشرة مع الصيدلية بخصوص هذا الطلب — محتوى المحادثة يُحذف من الخادم بعد 24 ساعة من آخر رسالة.
 </div>
 ) : (
 visibleChat.map((m, idx) => (
 <div
 key={m.id || idx}
 style={{
 justifySelf: m.sender === 'patient'? 'start': 'end',
 maxWidth: '88%',
 padding: '7px 10px',
 borderRadius: '10px',
 fontSize: '0.78rem',
 background: m.sender === 'patient'? '#0a6b4e': '#1E293B',
 color: '#FFFFFF',
 }}
 >
 <div style={{ fontSize: '0.68rem', opacity: 0.8, marginBottom: '2px', fontWeight: 700 }}>
 {m.sender === 'patient'? 'أنت': ord.pharmacyName} • {m.time}
 </div>
 <div>{m.text}</div>
 </div>
 ))
 )}
 </div>

 <div style={{ display: 'flex', gap: '6px', marginTop: '2px'}}>
 <input
 type="text"
 value={draftVal}
 onChange={(e) => setOrderChatDrafts((prev) => ({ ...prev, [ord.id]: e.target.value }))}
 placeholder="اكتب رسالة خاصة للصيدلية..."
 style={{ flex: 1, border: '1px solid #334155', background: '#1E293B', color: '#FFFFFF', borderRadius: '10px', padding: '7px 10px', fontSize: '0.8rem'}}
 />
 <button
 type="button"
 onClick={() => {
 if (sendOrderChatMessage(ord, draftVal)) {
 setOrderChatDrafts((prev) => ({ ...prev, [ord.id]: ''}));
 }
 }}
 style={{ background: '#10B981', color: '#052E16', border: 'none', borderRadius: '10px', padding: '7px 14px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer'}}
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
 <details className="card"style={{ padding: '12px 16px', borderRadius: '16px'}}>
 <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: '0.86rem', color: '#334155'}}> أرشيف الطلبات ({archivedOrders.length})</summary>
 <div style={{ display: 'grid', gap: '8px', marginTop: '10px'}}>
 {archivedOrders.map((ord) => (
 <div key={ord.id} style={{ display: 'grid', gap: '4px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '9px 12px', fontSize: '0.78rem', color: '#475569'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px' }}>
 <span style={{ fontWeight: 800, color: '#0D1F38'}}>{ord.pharmacyName}</span>
 <span>({ord.id})</span>
 <span>{ord.collectedCash} ج.م</span>
 <span>{(STATUS_BADGE[ord.status] || STATUS_BADGE.pending).label}</span>
 <span>{ord.archivedAt ? new Date(ord.archivedAt).toLocaleDateString('ar-EG') : ord.time}</span>
 </div>
 {ord.status === 'rejected'&& ord.rejectionReason && (
 <div style={{ fontWeight: 800, color: '#991B1B'}}>سبب اعتذار الصيدلية: {ord.rejectionReason}</div>
 )}
 {ord.status === 'cancelled'&& (ord.cancelReason || ord.rejectionReason) && (
 <div style={{ fontWeight: 800, color: '#334155'}}>سبب الإلغاء: {ord.cancelReason || ord.rejectionReason}</div>
 )}
 {(ord.status === 'returned' || ord.status === 'partial_return') && (ord.returnNote || ord.returnReason) && (
 <div style={{ fontWeight: 800, color: '#6B21A8'}}>
 مرتجع: {ord.returnNote || ord.returnReason}
 {ord.returnedAt ? ` — ${new Date(ord.returnedAt).toLocaleDateString('ar-EG')}` : ''}
 </div>
 )}
 </div>
 ))}
 </div>
 </details>
 )}
 </div>
 )}

 {/* TAB 3: DIRECT PHOTO RX CHAT WITH PHARMACY (NO WHATSAPP NEEDED) */}
 {effectiveTab === 'rx'&& flags.rxChatEnabled && (() => {
 const myRxThreads = state.rxThreads.filter((t) => !user?.uid || !t.patientUid || t.patientUid === user.uid);
 const activeThread = myRxThreads.find((t) => t.id === rxSelectedThreadId) || myRxThreads[0] || null;
 const chosenPharmacy =
 availablePharmacies.find((p) => p.id === (rxTargetPharmacyId || state.selectedPharmacyId)) || null;

 const handleStartNewRxThread = async () => {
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
 // Anti-spam also covers opening a new thread with the same pharmacy.
 const samePharmacyMsgs = (state.rxThreads || [])
 .filter((t) => t.patientUid === myUid && t.pharmacyId === chosenPharmacy.id)
 .flatMap((t) => t.messages || []);
 if (!guardSpam(`rx-new:${chosenPharmacy.id}`, samePharmacyMsgs)) return;
 // Trusted creation only (approved pharmacy, bounded message/image);
 // success is shown only after the server stores the thread.
 let thread;
 try {
 thread = await submitRxThread({
 pharmacyId: chosenPharmacy.id,
 patientName: user?.displayName || user?.email?.split('@')[0] || 'مريض دوايا',
 text: txt || undefined,
 imageDataUrl: rxUploadPreview || undefined,
 });
 } catch (e) {
 notify(e instanceof Error && e.message ? e.message : 'تعذر إرسال الروشتة، حاول تاني');
 return;
 }
 updateState((prev) => ({
 ...prev,
 rxThreads: [thread, ...prev.rxThreads.filter((t) => t.id !== thread.id)],
 }));
 setRxSelectedThreadId(thread.id);
 setRxChatDraft('');
 setRxUploadPreview('');
 notify(`تم إرسال الروشتة مباشرة إلى ${chosenPharmacy.name}`);
 };

 return (
 <div style={{ display: 'grid', gap: '14px'}}>
 {/* Composer: Send New Prescription Photo Directly to Pharmacy */}
 <div className="card"style={{ padding: '18px', borderRadius: '16px', display: 'grid', gap: '10px', border: '1px solid #CBD5E1'}}>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px'}}>
 <strong style={{ color: '#0D1F38', fontSize: '0.96rem'}}>إرسال روشتة أو استفسار مباشر للصيدلية (داخل دوايا)</strong>
 <span style={{ fontSize: '0.78rem', color: '#0F7659', fontWeight: 700 }}>محادثة مباشرة بدون واتساب</span>
 </div>

 {availablePharmacies.length === 0 && (
 <div role="status" style={{ padding: '12px', borderRadius: '12px', background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: '0.84rem', fontWeight: 800 }}>
 {NO_APPROVED_PHARMACY_MESSAGE}
 </div>
 )}
 {availablePharmacies.length > 0 && (
 <div style={{ display: 'grid', gap: '6px'}}>
 <div style={{ fontSize: '0.78rem', fontWeight: 800, color: chosenPharmacy ? '#065F46': '#B45309'}}>
 {chosenPharmacy ? `الصيدلية المختارة: ${chosenPharmacy.name}`: 'اختر الصيدلية التي تريد إرسال الروشتة إليها:'}
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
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
 border: active ? '1.5px solid #0F7659': '1px solid #CBD5E1',
 background: active ? '#ECFDF5': '#FFFFFF',
 color: active ? '#065F46': '#334155',
 fontWeight: 700,
 fontSize: '0.8rem',
 cursor: 'pointer',
 }}
 >
 {p.name}{p.city ? `(${p.city})`: ''}{p.distanceKm != null ? `• ${p.distanceKm} كم`: ''}
 </button>
 );
 })}
 </div>
 </div>
 )}

 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center'}}>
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
 style={{ display: 'none'}}
 onChange={(e) => {
 const f = e.target.files?.[0];
 if (f) handleCompressRxPhoto(f);
 }}
 />
 إرفاق صورة الروشتة / العلبة
 </label>
 {rxUploadPreview && (
 <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px'}}>
 <img src={rxUploadPreview} alt="معاينة الروشتة"style={{ width: '48px', height: '48px', objectFit: 'cover', borderRadius: '8px', border: '1px solid #10B981'}} />
 <button type="button"onClick={() => setRxUploadPreview('')} style={{ background: '#FEE2E2', color: '#B91C1C', border: 'none', borderRadius: '6px', padding: '4px 8px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer'}}>
 حذف الصورة
 </button>
 </div>
 )}
 </div>

 <div style={{ display: 'flex', gap: '8px'}}>
 <input
 type="text"
 value={rxChatDraft}
 onChange={(e) => setRxChatDraft(e.target.value)}
 placeholder="اكتب ملاحظاتك أو اسأل عن توفر الدواء والسعر..."
 style={{ flex: 1, border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem'}}
 />
 <button
 type="button"
 disabled={availablePharmacies.length === 0}
 onClick={() => void handleStartNewRxThread()}
 style={{ background: availablePharmacies.length === 0 ? '#94A3B8' : '#0F7659', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontSize: '0.84rem', fontWeight: 800, cursor: availablePharmacies.length === 0 ? 'not-allowed' : 'pointer'}}
 >
 إرسال للصيدلية
 </button>
 </div>
 </div>

 {/* Active Rx Thread Chat */}
 {activeThread && (
 <div className="card"style={{ padding: '18px', borderRadius: '16px', display: 'grid', gap: '10px'}}>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid #E2E8F0', paddingBottom: '8px'}}>
 <div>
 <strong style={{ color: '#0D1F38'}}>محادثة الروشتة ({activeThread.id}) — {activeThread.pharmacyName}</strong>
 {typeof activeThread.quotedTotalEgp === 'number'&& activeThread.quotedTotalEgp > 0 && (
 <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F7659', marginTop: '2px'}}>
 التسعيرة المرسلة من الصيدلي: {activeThread.quotedTotalEgp.toLocaleString()} ج.م
 </div>
 )}
 </div>
 <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, background: activeThread.status === 'quoted'? '#ECFDF5': '#FEF3C7', color: activeThread.status === 'quoted'? '#065F46': '#92400E'}}>
 {activeThread.status === 'quoted'? 'تم التسعير من الصيدلي': activeThread.status === 'approved'? 'تم التأكيد': 'بانتظار رد الصيدلي'}
 </span>
 </div>

 {renderQuoteCard(activeThread)}

 {myRxThreads.length > 1 && (
 <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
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
 border: activeThread.id === th.id ? '1.5px solid #0D1F38': '1px solid #CBD5E1',
 background: activeThread.id === th.id ? '#0D1F38': '#F8FAFC',
 color: activeThread.id === th.id ? '#FFFFFF': '#334155',
 }}
 >
 {th.pharmacyName} ({th.id})
 </button>
 ))}
 </div>
 )}

 <div style={{ display: 'grid', gap: '8px', maxHeight: '340px', overflowY: 'auto', padding: '4px'}}>
 {activeThread.messages.map((m, idx) => (
 <div
 key={idx}
 style={{
 padding: '10px 12px',
 borderRadius: '12px',
 fontSize: '0.84rem',
 background: m.sender === 'patient'? '#0F7659': '#F1F5F9',
 color: m.sender === 'patient'? '#FFFFFF': '#0D1F38',
 justifySelf: m.sender === 'patient'? 'start': 'end',
 maxWidth: '88%',
 }}
 >
 <div style={{ fontWeight: 800, fontSize: '0.76rem', marginBottom: '3px', opacity: 0.9 }}>
 {m.sender === 'patient'? 'أنت': activeThread.pharmacyName} • {m.time}
 </div>
 {m.imageDataUrl && (
 <img src={m.imageDataUrl} alt="صورة مرفقة"style={{ maxWidth: '240px', width: '100%', borderRadius: '8px', marginBottom: '6px', display: 'block', border: '1px solid rgba(255,255,255,0.25)'}} />
 )}
 <div>{m.text}</div>
 </div>
 ))}
 </div>

 <div style={{ display: 'flex', gap: '6px'}}>
 <input
 type="text"
 value={rxChatDraft}
 onChange={(e) => setRxChatDraft(e.target.value)}
 placeholder="اكتب رداً في نفس المحادثة..."
 style={{ flex: 1, border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem'}}
 />
 <button
 type="button"
 onClick={() => {
 if (sendRxThreadMessage(activeThread, rxChatDraft, rxUploadPreview || undefined)) {
 setRxChatDraft('');
 setRxUploadPreview('');
 }
 }}
 style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer'}}
 >
 رد
 </button>
 </div>
 </div>
 )}
 </div>
 );
 })()}

 {/* TAB: UNIFIED MESSAGES & PRESCRIPTIONS INBOX */}
 {effectiveTab === 'messages' && (
 <div style={{ display: 'grid', gap: '12px' }}>
 <div className="card" style={{ padding: '16px', borderRadius: '16px', display: 'grid', gap: '10px' }}>
 <strong style={{ color: '#0D1F38', fontSize: '0.98rem' }}>الرسائل والروشتات</strong>
 <div style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 700 }}>
 كل محادثة خاصة بينك وبين الصيدلية المعنية بس — محدش تاني يقدر يشوفها، ومحتواها بيتمسح بعد ٢٤ ساعة من آخر رسالة.
 </div>
 {myUid && flags.rxChatEnabled && (
 <button type="button" onClick={() => setActiveTab('rx')} style={{ justifySelf: 'start', background: '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontWeight: 900, cursor: 'pointer' }}>
 ابعت روشتة أو رسالة لصيدلية
 </button>
 )}
 {!myUid ? (
 <div style={{ textAlign: 'center', padding: '18px', color: '#64748B', fontWeight: 800 }}>
 سجّل دخولك عشان تشوف رسائلك وروشتاتك الخاصة.
 <div>
 <button type="button" onClick={() => openAuthModal('login')} style={{ marginTop: '10px', background: '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 18px', fontWeight: 900, cursor: 'pointer' }}>
 تسجيل الدخول
 </button>
 </div>
 </div>
 ) : (
 <>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
 {([
 { id: 'all', label: 'الكل' },
 { id: 'unread', label: `غير مقروء (${unifiedUnread})` },
 { id: 'rx', label: 'روشتات' },
 { id: 'orders', label: 'طلبات' },
 ] as Array<{ id: 'all' | 'unread' | 'rx' | 'orders'; label: string }>).map((f) => (
 <button key={f.id} type="button" onClick={() => setMsgFilter(f.id)} style={{ padding: '7px 13px', borderRadius: '999px', border: msgFilter === f.id ? '1.5px solid #0a6b4e' : '1px solid #CBD5E1', background: msgFilter === f.id ? '#ECFDF5' : '#FFFFFF', color: msgFilter === f.id ? '#065F46' : '#334155', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}>
 {f.label}
 </button>
 ))}
 </div>
 {visibleConvs.length === 0 ? (
 <div style={{ textAlign: 'center', padding: '22px', color: '#64748B', fontWeight: 800 }}>
 هنا هتوصلك رسائل الصيدليات وردود الروشتات ومتابعة طلباتك.
 </div>
 ) : (
 <div style={{ display: 'grid', gap: '8px' }}>
 {visibleConvs.map((c) => (
 <button key={c.key} type="button" onClick={() => { setSelectedConvKey(c.key); markConvOpened(c.key); if (c.kind === 'inbox' && c.inboxMsg && !c.inboxMsg.read) { updateState((prev) => ({ ...prev, customerInbox: prev.customerInbox.map((m) => (m.id === c.inboxMsg!.id ? { ...m, read: true } : m)) })); } }} style={{ textAlign: 'right', display: 'grid', gap: '3px', padding: '12px', borderRadius: '14px', border: selectedConvKey === c.key ? '1.5px solid #0a6b4e' : '1px solid #E2E8F0', background: c.unread ? '#F0FDF4' : '#FFFFFF', cursor: 'pointer' }}>
 <span style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
 <strong style={{ color: '#0D1F38', fontSize: '0.9rem' }}>{c.title}{c.hasRxImage ? ' — روشتة مرفقة' : ''}</strong>
 {c.unread && <span style={{ background: '#0a6b4e', color: '#FFFFFF', borderRadius: '999px', padding: '1px 9px', fontSize: '0.7rem', fontWeight: 900 }}>جديد</span>}
 </span>
 <span style={{ fontSize: '0.76rem', color: '#0097A7', fontWeight: 800 }}>{c.subtitle}</span>
 <span style={{ fontSize: '0.82rem', color: '#475569', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.lastText}</span>
 </button>
 ))}
 </div>
 )}
 </>
 )}
 </div>

 {myUid && selectedConv && (
 <div className="card" style={{ padding: '16px', borderRadius: '16px', display: 'grid', gap: '10px' }}>
 <strong style={{ color: '#0D1F38' }}>{selectedConv.title}</strong>
 <div style={{ fontSize: '0.78rem', color: '#0097A7', fontWeight: 800 }}>{selectedConv.subtitle}</div>
 {selectedConv.kind === 'rx' && selectedConv.thread && renderQuoteCard(selectedConv.thread)}
 {selectedConv.kind === 'rx' && selectedConv.thread?.prescriptionImageUrl && (
 <img src={selectedConv.thread.prescriptionImageUrl} alt="صورة الروشتة" style={{ maxWidth: '320px', width: '100%', borderRadius: '12px', border: '1px solid #E2E8F0' }} />
 )}
 {selectedConv.kind === 'order' && selectedConv.order && (
 <div style={{ fontSize: '0.76rem', color: '#64748B', fontWeight: 700 }}>
 محادثة خاصة مع الصيدلية دي بخصوص الطلب ده — محتواها يُحذف من الخادم بعد ٢٤ ساعة من آخر رسالة (متبقي ~{getRemainingChatHours(selectedConv.order)} ساعة).
 </div>
 )}
 <div style={{ display: 'grid', gap: '8px', maxHeight: '360px', overflowY: 'auto', padding: '4px' }}>
 {selectedConv.kind === 'inbox' && selectedConv.inboxMsg ? (
 <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#F1F5F9', color: '#0D1F38', fontSize: '0.84rem' }}>
 <div style={{ fontWeight: 900 }}>{selectedConv.inboxMsg.title}</div>
 <div>{selectedConv.inboxMsg.body}</div>
 {selectedConv.inboxMsg.code && (
 <button type="button" onClick={() => { setPromoInput(selectedConv.inboxMsg!.code!); setAppliedCode(selectedConv.inboxMsg!.code!); setActiveTab('cart'); notify(`تم تطبيق كود الخصم ${selectedConv.inboxMsg!.code} في العربة`); }} style={{ marginTop: '8px', background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, cursor: 'pointer' }}>
 تطبيق الكود {selectedConv.inboxMsg.code} في العربة
 </button>
 )}
 </div>
 ) : (
 (selectedConv.kind === 'order' && selectedConv.order
 ? getVisibleOrderChat(selectedConv.order)
 : selectedConv.thread?.messages || []
 ).map((m, idx) => (
 <div key={m.id || idx} style={{ padding: '10px 12px', borderRadius: '12px', fontSize: '0.84rem', background: m.sender === 'patient' ? '#0F7659' : '#F1F5F9', color: m.sender === 'patient' ? '#FFFFFF' : '#0D1F38', justifySelf: m.sender === 'patient' ? 'start' : 'end', maxWidth: '88%' }}>
 <div style={{ fontWeight: 800, fontSize: '0.76rem', marginBottom: '3px', opacity: 0.9 }}>
 {m.sender === 'patient' ? 'أنت' : selectedConv.title} • {m.time}
 </div>
 {m.imageDataUrl && (
 <img src={m.imageDataUrl} alt="صورة مرفقة" style={{ maxWidth: '240px', width: '100%', borderRadius: '8px', marginBottom: '6px', display: 'block' }} />
 )}
 <div>{m.text}</div>
 </div>
 ))
 )}
 </div>
 {selectedConv.kind !== 'inbox' && (
 <>
 {spamCountdown(selectedConv.key) > 0 && spamNotice && (
 <div role="status" style={{ fontSize: '0.8rem', fontWeight: 800, color: '#92400E', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '10px', padding: '9px 12px' }}>
 {spamNotice.text} (متبقي {spamCountdown(selectedConv.key)} ثانية)
 </div>
 )}
 <div style={{ display: 'flex', gap: '6px' }}>
 <input type="text" value={convDraft} onChange={(e) => setConvDraft(e.target.value)} placeholder="اكتب ردك للصيدلية..." style={{ flex: 1, border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', fontSize: '0.84rem' }} />
 <button type="button" disabled={spamCountdown(selectedConv.key) > 0} onClick={() => { const ok = selectedConv.kind === 'order' && selectedConv.order ? sendOrderChatMessage(selectedConv.order, convDraft) : selectedConv.thread ? sendRxThreadMessage(selectedConv.thread, convDraft) : false; if (ok) setConvDraft(''); }} style={{ background: spamCountdown(selectedConv.key) > 0 ? '#94A3B8' : '#0a6b4e', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontWeight: 900, cursor: spamCountdown(selectedConv.key) > 0 ? 'not-allowed' : 'pointer' }}>
 {spamCountdown(selectedConv.key) > 0 ? `استنى ${spamCountdown(selectedConv.key)}` : 'إرسال'}
 </button>
 </div>
 </>
 )}
 </div>
 )}
 </div>
 )}

 {/* TAB 4: REAL VIP INBOX ONLY */}
 {effectiveTab === 'inbox'&& flags.promoCodesEnabled && (
 state.customerInbox.filter((m) => !m.targetPatientUid || !user?.uid || m.targetPatientUid === user.uid).length === 0 ? (
 <div className="card"style={{ padding: '28px', textAlign: 'center', color: '#64748B', fontWeight: 700, borderRadius: '18px'}}>
 لا توجد رسائل أو أكواد خصم جديدة حاليًا.
 </div>
 ) : (
 <div style={{ display: 'grid', gap: '12px'}}>
 {state.customerInbox.filter((m) => !m.targetPatientUid || !user?.uid || m.targetPatientUid === user.uid).map((msg) => (
 <div key={msg.id} className="card"style={{ padding: '16px', borderRadius: '16px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px', border: '1px solid #A7F3D0'}}>
 <div>
 <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0a6b4e'}}>{msg.from} — {msg.time}</div>
 <div style={{ fontWeight: 800, fontSize: '0.94rem', color: '#0D1F38'}}>{msg.title}</div>
 <div style={{ fontSize: '0.82rem', color: '#475569'}}>{msg.body}</div>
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
 style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer'}}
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

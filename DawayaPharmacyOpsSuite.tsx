import { glyphName } from './medicalGlyph';
import Icon from './Icon';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import SmartChoiceSelect from './SmartChoiceSelect';
import { Link } from 'react-router-dom';
import { UnslopIcon } from './UnslopIcons';
import { PharmacyDecisionCard, solvePharmacyOperationalDecisions } from './dawayaDecisionEngine';
import { downloadPharmacyStockTemplateCsv, exportCoreDecisionPlanCsv, exportPharmacyStockCsv, parseSpreadsheetFileDetailed } from './pharmacySheetImporter';
import PharmacySheetImportReview from './PharmacySheetImportReview';
import PharmacyReports, { ReportRange, buildPharmacyReport, buildReportCsv, downloadReportCsv } from './PharmacyReports';
import { SheetMedRef, SheetRowPlan, planSheetImport, sheetRowKey } from './pharmacySheetImportPlan';
import {
 getDawayaSearchSuggestions,
 useDawayaDrugDatabase,
} from './dawayaDrugDatabaseService';
import { usePartnerEcosystem } from './partnerService';
import {
 COMMERCE_UNIT_LABELS,
 ORDER_CHAT_TTL_MS,
 acceptPharmacyOrderTransactionally,
 OrderItemAvailability,
 computeUnitPricing,
 encodePrivateOrderMsg,
 ensureOrderContacts,
 formatShelfBreakdown,
 getRemainingChatHours,
 getVisibleOrderChat,
 pharmacyReturnOrder,
 pharmacyCancelAwaitingOrder,
 pharmacyVerifyPrescriptionOrder,
 unitsToBaseTablets,
 useDawayaCommerce,
 splitOrdersByArchive,
 summarizeOrderLines,
 subscribePharmacyPrivate,
 confirmPaymentReceipt,
 decidePaymentProof,
 fetchPaymentProof,
 PaymentProof,
 pullPromoCodesForPharmacy,
} from './dawayaCommerceStore';
import PharmacyPaymentSettings from './PharmacyPaymentSettings';
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, orderPaymentOf } from './paymentMethods';
import { usePharmacyStockCatchUp } from './usePharmacyStockCatchUp';
import { applyManualStockDeltaTabs, setStockEntryBoxes, stockEntryBoxes } from './pharmacyStockRestore';

export interface DawayaPharmacyOpsSuiteProps {
 /** Strictly isolated pharmacy ID for this tenant (owners see only their bound pharmacy). */
 pharmacyId?: string;
}

export default function DawayaPharmacyOpsSuite({ pharmacyId }: DawayaPharmacyOpsSuiteProps) {
 const { state, updateState } = useDawayaCommerce({ syncCloud: true });
 const { partners: partnerPharmacies } = usePartnerEcosystem();
 const { indexItems: allDbMeds } = useDawayaDrugDatabase();
 const activePhId = pharmacyId || state.pharmacies[0]?.id || '';
 // Applies courier returns and cancellations to the shelf as soon as this pharmacy has
 // the app open anywhere, so a courier's return never waits for the operations tab.
 usePharmacyStockCatchUp(activePhId);
 // Cost prices, courier phones and the ledger live in the pharmacy's private document.
 useEffect(() => subscribePharmacyPrivate(activePhId), [activePhId]);
 useEffect(() => { if (activePhId) void pullPromoCodesForPharmacy(activePhId); }, [activePhId]);
 const ph = useMemo(() => {
 const direct = state.pharmacies.find((p) => p.id === activePhId);
 if (direct) return direct;
 const partnerMatch = partnerPharmacies.find((p) => p.id === activePhId);
 if (partnerMatch) {
 return {
 id: partnerMatch.id,
 name: partnerMatch.nameAr || partnerMatch.name,
 ownerName: '',
 city: partnerMatch.supportedCities?.[0] || '',
 deliveryFee: 0,
 allowLooseMarkup: true,
 };
 }
 return null;
 }, [state.pharmacies, partnerPharmacies, activePhId]);

 const unifiedPrices = Boolean(state.featureFlags.unifiedPharmacyPrices);
 const [tab, setTab] = useState<'orders'| 'core'| 'rx_chat'| 'couriers'| 'stock'| 'formula'| 'coupons'| 'reports'| 'settings'>('orders');
 const [coreBudgetDraft, setCoreBudgetDraft] = useState('25000');
 const [reportRange, setReportRange] = useState<ReportRange>('7d');
 const [receiveExpiry, setReceiveExpiry] = useState('');
 const [receiveMinShelf, setReceiveMinShelf] = useState('5');
 const [receiveVelocity, setReceiveVelocity] = useState('1.5');
 const [barcodeInput, setBarcodeInput] = useState('');
 const [barcodeMode, setBarcodeMode] = useState<'receive'| 'sell'>('sell');
 const [cameraScanActive, setCameraScanActive] = useState(false);
 const cameraScannerRef = useRef<any>(null);
 const [rxReplyDrafts, setRxReplyDrafts] = useState<Record<string, string>>({});
 const [rxQuoteDrafts, setRxQuoteDrafts] = useState<Record<string, string>>({});
 const [itemAvailDrafts, setItemAvailDrafts] = useState<Record<string, Record<string, OrderItemAvailability>>>({});
 const [itemAltDrafts, setItemAltDrafts] = useState<Record<string, Record<string, string>>>({});
 const [customPriceDrafts, setCustomPriceDrafts] = useState<Record<string, Record<string, string>>>({});
 const [customAvailDrafts, setCustomAvailDrafts] = useState<Record<string, Record<string, 'available' | 'unavailable'>>>({});
 // Catalogue-picked alternative per line (free-text alone is not accepted).
 const [itemAltPicks, setItemAltPicks] = useState<Record<string, Record<string, { medId: string; name: string; boxPrice: number; ingredient: string; form: string; route: string; strength: string }>>>({});
 const [cancelReasonDrafts, setCancelReasonDrafts] = useState<Record<string, string>>({});
 const [returningOrderId, setReturningOrderId] = useState<string | null>(null);
 const [returnReasonDrafts, setReturnReasonDrafts] = useState<Record<string, string>>({});
 const [flowBusyOrderIds, setFlowBusyOrderIds] = useState<Set<string>>(new Set());
 const [paymentBusyOrderIds, setPaymentBusyOrderIds] = useState<Set<string>>(new Set());
 // Proof screenshots are fetched by order id only when a reviewer taps
 // to review (owner/manager only in rules), kept in memory, never in
 // the commerce store or offline cache.
 const [paymentProofs, setPaymentProofs] = useState<Record<string, PaymentProof | null>>({});
 const [paymentProofReasonDrafts, setPaymentProofReasonDrafts] = useState<Record<string, string>>({});
 const [openChatOrderId, setOpenChatOrderId] = useState<string | null>(null);
 const [orderChatInputs, setOrderChatInputs] = useState<Record<string, string>>({});
 const [rejectingOrderId, setRejectingOrderId] = useState<string | null>(null);
 const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
 const [courierPick, setCourierPick] = useState<Record<string, string>>({});
 const [courierEditingId, setCourierEditingId] = useState<string | null>(null);
 const [rejectReasonDraft, setRejectReasonDraft] = useState('الدواء غير متوفر حالياً بالصيدلية');
 const [medSearch, setMedSearch] = useState('');
 const [selectedMedId, setSelectedMedId] = useState('');
 const [selectedMedName, setSelectedMedName] = useState('');
 const [selectedMedPrice, setSelectedMedPrice] = useState<number>(50);
 const [receiveQty, setReceiveQty] = useState('10');
 const [receiveDest, setReceiveDest] = useState<'shelf'| 'warehouse'>('shelf');
 const [offlineQty, setOfflineQty] = useState('1');
 const [newCurName, setNewCurName] = useState('');
 const [newCurPhone, setNewCurPhone] = useState('');
 const [newCurArea, setNewCurArea] = useState('');
 const [promoCode, setPromoCode] = useState('');
 const [promoPct, setPromoPct] = useState('10');
 const [promoMax, setPromoMax] = useState('1');
 const [deliveryDraft, setDeliveryDraft] = useState(String(ph?.deliveryFee ?? 0));
 const [toast, setToast] = useState('');
 const [toastIsError, setToastIsError] = useState(false);
 const [acceptErrors, setAcceptErrors] = useState<Record<string, string>>({});
 const [acceptingOrderIds, setAcceptingOrderIds] = useState<Set<string>>(new Set());
 const acceptingOrderIdsRef = useRef<Set<string>>(new Set());
 const [sheetImport, setSheetImport] = useState<{ fileName: string; plan: SheetRowPlan[]; hasDiscountColumn: boolean } | null>(null);
 const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
 try {
 return localStorage.getItem('dawaya_pharmacy_alert_sound_v1') !== '0';
 } catch {
 return true;
 }
 });
 const seenOrderIdsRef = useRef<Set<string> | null>(null);
 const seenRxIdsRef = useRef<Set<string> | null>(null);

 const playNewOrderChime = () => {
 if (!soundEnabled || typeof window === 'undefined') return;
 try {
 const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
 if (!AudioCtx) return;
 const ctx = new AudioCtx();
 const now = ctx.currentTime;
 const playTone = (freq: number, start: number, dur: number) => {
 const osc = ctx.createOscillator();
 const gain = ctx.createGain();
 osc.type = 'sine';
 osc.frequency.setValueAtTime(freq, start);
 gain.gain.setValueAtTime(0.001, start);
 gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
 gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
 osc.connect(gain);
 gain.connect(ctx.destination);
 osc.start(start);
 osc.stop(start + dur);
 };
 playTone(880, now, 0.16);
 playTone(1174.66, now + 0.17, 0.24);
 window.setTimeout(() => {
 try { void ctx.close(); } catch {}
 }, 600);
 } catch {
 /* audio blocked until user interaction */
 }
 };

 const toggleAlertSound = () => {
 setSoundEnabled((prev) => {
 const next = !prev;
 try { localStorage.setItem('dawaya_pharmacy_alert_sound_v1', next ? '1': '0'); } catch {}
 return next;
 });
 };

 const notify = (msg: string) => {
 setToastIsError(false);
 setToast(msg);
 window.setTimeout(() => setToast(''), 3400);
 };

 /** Acceptance failures stay up longer and in red: a failed accept must never look like a success. */
 const notifyError = (msg: string) => {
 setToastIsError(true);
 setToast(msg);
 window.setTimeout(() => setToast(''), 9000);
 };

 const searchMatches = useMemo(() => {
 const q = medSearch.trim();
 if (q.length < 2 || !Array.isArray(allDbMeds)) return [];
 const res = getDawayaSearchSuggestions(allDbMeds, q, 6);
 return Array.isArray(res) ? res : (res?.items || []);
 }, [allDbMeds, medSearch]);

 const phIdSafe = ph?.id || '';
 const myOrders = phIdSafe ? (state.orders || []).filter((o) => o && o.pharmacyId === phIdSafe) : [];
 // Working list vs archive: finished orders never sit in the live queue.
 const { active: activeOrders, archived: archivedOrders } = splitOrdersByArchive(myOrders);
 const myRxThreads = phIdSafe ? (state.rxThreads || []).filter((r) => r && r.pharmacyId === phIdSafe) : [];
 const pendingOrdersCount = myOrders.filter((o) => o.status === 'pending').length;
 const pendingRxCount = myRxThreads.filter((r) => r.status === 'waiting_pharmacist').length;

 useEffect(() => {
 if (!phIdSafe) return;
 const curOrderIds = new Set(myOrders.map((o) => o.id));
 const curRxIds = new Set(myRxThreads.map((r) => r.id));

 if (seenOrderIdsRef.current === null) {
 seenOrderIdsRef.current = curOrderIds;
 seenRxIdsRef.current = curRxIds;
 return;
 }

 let hasNewOrder = false;
 for (const o of myOrders) {
 if (o.status === 'pending'&& !seenOrderIdsRef.current.has(o.id)) {
 hasNewOrder = true;
 break;
 }
 }
 let hasNewRx = false;
 for (const r of myRxThreads) {
 if (r.status === 'waiting_pharmacist'&& !seenRxIdsRef.current?.has(r.id)) {
 hasNewRx = true;
 break;
 }
 }

 seenOrderIdsRef.current = curOrderIds;
 seenRxIdsRef.current = curRxIds;

 if (hasNewOrder || hasNewRx) {
 playNewOrderChime();
 notify(
 hasNewOrder && hasNewRx
 ? 'وصلت طلبات وروشتات جديدة لصيدليتك الآن!'
 : hasNewOrder
 ? 'وصل طلب جديد لصيدليتك الآن — اضغط للموافقة والتجهيز!'
 : 'وصلت روشتة جديدة بانتظار تسعير الصيدلي الآن!'
 );
 }
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [myOrders.length, myRxThreads.length, phIdSafe]);

 // Stock restoration (customer decline / courier return / failed server
 // cancel-restore) is owned solely by usePharmacyStockCatchUp above, which
 // plans from pharmacyStockRestore.ts. A second identical effect used to run
 // here and double-restored every decline/return; do not re-add one.

 /**
 * The customer's phone and address live in their own document now, and the server only
 * hands it over once the order is accepted. Ask for it as soon as an order reaches an
 * accepted status instead of reading it off the order.
 */
 useEffect(() => {
 const ids = myOrders
 .filter((o) =>
 ['ready', 'partial_ready', 'awaiting_customer', 'picked_up', 'delivered', 'partial_return', 'returned'].includes(o.status)
 )
 .map((o) => o.id);
 void ensureOrderContacts(ids);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [myOrders.map((o) => `${o.id}:${o.status}`).join('|')]);

 if (!ph) {
 return (
 <section
 dir="rtl"
 className="card"
 style={{ padding: '20px', borderRadius: '18px', marginBottom: '16px', textAlign: 'center', color: '#7A5C44', fontWeight: 700 }}
 >
 لم يتم ربط صيدلية بهذا الحساب بعد — أضف الصيدلية أولاً من لوحة الأدمن.
 </section>
 );
 }
 const myCouriers = (state.couriers || []).filter((c) => c && c.pharmacyId === ph.id);
 const myLedger = (state.stockLedger && state.stockLedger[ph.id]) || [];
 const myPromos = (state.promoCodes || []).filter((p) => p && p.scope === ph.id);
 const myInventoryEntries = Object.entries((state.inventories && state.inventories[ph.id]) || {});
 const myWarehouseOrders = (state.warehouseOrders || []).filter((po) => po && po.pharmacyId === ph.id);

 const medNameById = useMemo(() => {
 const map: Record<string, { name: string; price: number }> = {};
 if (Array.isArray(allDbMeds)) {
 for (const m of allDbMeds) {
 if (m && m.i) map[m.i] = { name: m.a || m.n, price: Number(m.p) || 65 };
 }
 }
 return map;
 }, [allDbMeds]);

 const coreReport = useMemo(
 () =>
 solvePharmacyOperationalDecisions({
 state,
 pharmacyId: ph.id,
 budgetEgp: Math.max(0, Number(coreBudgetDraft) || 0),
 medNameById,
 }),
 [state, ph.id, coreBudgetDraft, medNameById]
 );

 const sendWarehousePurchaseOrder = (d: PharmacyDecisionCard) => {
 if (!d.bestWarehouse || d.recommendedOrderBoxes <= 0) {
 notify('سجّل مخزن أدوية متعاقد أولاً من بوابة مخازن الأدوية لإرسال الطلبيات مباشرة');
 return;
 }
 const now = Date.now();
 const po = {
 id: `PO-${String(now).slice(-5)}`,
 pharmacyId: ph.id,
 pharmacyName: ph.name,
 warehouseId: d.bestWarehouse.warehouseId,
 warehouseName: d.bestWarehouse.warehouseName,
 items: [
 {
 medId: d.medId,
 medName: d.medName,
 boxes: d.recommendedOrderBoxes,
 netUnitCostEgp: d.bestWarehouse.netUnitCostEgp,
 discountPct: d.bestWarehouse.discountPct,
 },
 ],
 totalNetEgp: d.bestWarehouse.totalNetCostEgp,
 status: 'sent'as const,
 note: `طلبية ذكية تلقائية من محرك دوايا كور — أولوية #${d.rank}`,
 createdAt: now,
 };
 updateState((prev) => ({
 ...prev,
 warehouseOrders: [po, ...(prev.warehouseOrders || [])],
 }));
 notify(`تم إرسال طلبية ${d.recommendedOrderBoxes} علبة من ${d.medName} إلى ${d.bestWarehouse.warehouseName} بنجاح`);
 };

 const getItemAvail = (orderId: string, itemKey: string, fallback?: OrderItemAvailability): OrderItemAvailability =>
 itemAvailDrafts[orderId]?.[itemKey] || fallback || 'available';

 const setItemAvail = (orderId: string, itemKey: string, status: OrderItemAvailability) => {
 setItemAvailDrafts((prev) => ({
 ...prev,
 [orderId]: { ...(prev[orderId] || {}), [itemKey]: status },
 }));
 };

 const setItemAlt = (orderId: string, itemKey: string, altName: string) => {
 setItemAltDrafts((prev) => ({
 ...prev,
 [orderId]: { ...(prev[orderId] || {}), [itemKey]: altName },
 }));
 };

 /**
  * Transactional acceptance (Phase 3.3 Priority 1): the order status, the
  * repriced lines and the inventory deduction commit in one Firestore
  * transaction computed from the cloud documents, or not at all. Phase 3.6:
  * when VITE_TRUSTED_ACCEPT_BASE_URL is set, the same decisions/expectedItems
  * snapshot below goes to the trusted Worker instead (see
  * acceptPharmacyOrderTransactionally), errors fail closed with no
  * direct-write fallback, and the plan shape consumed here is identical.
  * Insufficient stock rejects the whole acceptance with a clear error —
  * it is never clamped to zero — and a duplicate tap cannot deduct twice.
  */
 const approveAndRevealOrder = async (orderId: string, mode: 'full' | 'partial' = 'full') => {
 if (acceptingOrderIdsRef.current.has(orderId)) return;
 const target = state.orders.find((o) => o.id === orderId);
 if (!target) {
 notifyError('الطلب ده مش ظاهر في القائمة الحالية، حدّث الصفحة وجرب تاني.');
 return;
 }
 // Snapshot exactly what the pharmacist reviewed: the transaction validates
 // the cloud order still carries these medicines, units and quantities.
 const expectedItems = (target.items || []).map((it) => ({ medId: it.medId, unit: it.unit, qty: it.qty }));
 const decisions = (target.items || []).map((it, idx) => {
 const key = `${it.medId}-${idx}`;
 const availability: OrderItemAvailability = mode === 'full' ? 'available' : getItemAvail(orderId, key, it.availability);
 const pick = itemAltPicks[orderId]?.[key];
 const altCalc = pick ? computeUnitPricing(state, ph.id, pick.medId, pick.boxPrice || 50) : null;
 const altUnitPrice = altCalc ? (it.unit === 'box' ? altCalc.boxPrice : it.unit === 'strip' ? altCalc.stripPrice : altCalc.tabletPrice) : 0;
 return {
 medId: it.medId,
 availability,
 ...(availability === 'alternative' && pick
 ? { alternativeMedId: pick.medId, alternativeName: pick.name, alternative: { medId: pick.medId, name: pick.name, unitPrice: altUnitPrice, ingredient: pick.ingredient, form: pick.form, route: pick.route, strength: pick.strength } }
 : {}),
 };
 });
 const customDecisions = (target.customItems || []).map((line) => {
 const availability = customAvailDrafts[orderId]?.[line.customId] || 'available';
 return availability === 'unavailable'
 ? { customId: line.customId, availability: 'unavailable' as const }
 : { customId: line.customId, availability: 'available' as const, unitPrice: Number(customPriceDrafts[orderId]?.[line.customId]) };
 });
 const unpricedCustom = customDecisions.findIndex(
 (d) => d.availability === 'available' && !(Number(d.unitPrice) > 0));
 if (unpricedCustom >= 0) {
 const message = `حط سعر البند الخاص «${target.customItems?.[unpricedCustom]?.name || ''}» أو اعتذر عنه الأول — الطلب ما اتقبلش.`;
 setAcceptErrors((prev) => ({ ...prev, [orderId]: message }));
 notifyError(message);
 return;
 }
 const missingAlt = decisions.findIndex((d) => d.availability === 'alternative' && !d.alternativeMedId);
 if (mode === 'partial' && missingAlt >= 0) {
 const message = `اختار البديل من الموسوعة لصنف «${target.items[missingAlt]?.medName || ''}» الأول — الاسم الحر لوحده ما ينفعش، والطلب ما اتقبلش.`;
 setAcceptErrors((prev) => ({ ...prev, [orderId]: message }));
 notifyError(message);
 return;
 }
 acceptingOrderIdsRef.current.add(orderId);
 setAcceptingOrderIds(new Set(acceptingOrderIdsRef.current));
 setAcceptErrors((prev) => {
 const next = { ...prev };
 delete next[orderId];
 return next;
 });
 try {
 const plan = await acceptPharmacyOrderTransactionally({
 orderId,
 pharmacyId: ph.id,
 mode,
 decisions,
 expectedItems,
 customDecisions: customDecisions.length ? customDecisions : undefined,
 });
 notify(
 plan.noop
 ? plan.message
 : plan.remoteStatus === 'awaiting_customer'
 ? `تم تجهيز المتوفر وتسعير البنود الخاصة وإرسال الطلب ${orderId} لموافقة العميل على الإجمالي النهائي`
 : plan.message
 );
 } catch (e) {
 const message =
 e instanceof Error && e.message
 ? e.message
 : 'قبول الطلب ما كملش ومفيش حاجة اتغيرت. جرّب تاني.';
 setAcceptErrors((prev) => ({ ...prev, [orderId]: message }));
 notifyError(message);
 } finally {
 acceptingOrderIdsRef.current.delete(orderId);
 setAcceptingOrderIds(new Set(acceptingOrderIdsRef.current));
 }
 };

 /**
 * Picks the courier for one order. `courierUid`is written from the courier's
 * linked login so the courier rules can scope the order to that account.
 */
 const assignCourierToOrder = (orderId: string, courierRecordId: string) => {
 const courier = myCouriers.find((c) => c.id === courierRecordId) || null;
 if (!courier) return;
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((o) =>
 o.id === orderId
 ? {
 ...o,
 courierId: courier.id,
 courierUid: courier.uid || '',
 courierName: courier.name || '',
 courierPhone: courier.phone || '',
 courierAssignedAt: now,
 updatedAt: now,
 }
 : o
 ),
 }));
 setCourierEditingId(null);
 notify(`تم تعيين ${courier.name} لتوصيل الطلب ${orderId}`);
 };

 const rejectOrder = (orderId: string, reason: string) => {
 const cleanReason = reason.trim() || 'الدواء غير متوفر حالياً بالصيدلية';
 const now = Date.now();
 const current = state.orders.find((o) => o.id === orderId);
 // Rejecting is only for orders not yet accepted. A deducted order
 // (awaiting_customer) rejected here would strand the deducted stock:
 // no restore path covers status 'rejected'. That flow is cancel, which
 // restores through the server endpoint / catch-up hook.
 if (!current || !['pending', 'seen'].includes(current.status) || current.deducted) {
 notifyError('الطلب ده اتقبل واتخصم مخزونه قبل كده، فما ينفعش يترفض من هنا — استخدم إلغاء الطلب عشان المخزون يرجع للرف.');
 return;
 }
 updateState((prev) => {
 const target = prev.orders.find((o) => o.id === orderId);
 if (!target || !['pending', 'seen'].includes(target.status) || target.deducted) return prev;
 const updatedItems = (target.items || []).map((it, idx) => {
 const key = `${it.medId}-${idx}`;
 const avail = getItemAvail(orderId, key, it.availability);
 const pick = itemAltPicks[orderId]?.[key];
 return {
 ...it,
 availability: avail,
 alternativeName: avail === 'alternative'&& pick ? pick.name : undefined,
 };
 });
 const plainMsg = `نعتذر عن عدم إمكانية تنفيذ الطلب حالياً — السبب: ${cleanReason}`;
 const rejLostEntries = (target.items || []).map((u, idx) => ({
 id: `ld-rej-${now}-${idx}-${u.medId}`,
 pharmacyId: ph.id,
 medId: u.medId,
 medName: u.medName,
 qty: u.qty || 1,
 timestamp: now,
 }));

 return {
 ...prev,
 lostDemands: [...rejLostEntries, ...(prev.lostDemands || [])].slice(0, 120),
 orders: prev.orders.map((o) =>
 o.id === orderId
 ? {
 ...o,
 items: updatedItems,
 status: 'rejected',
 rejectionReason: cleanReason,
 chatExpiresAt: now + ORDER_CHAT_TTL_MS,
 chat: [
 ...(o.chat || []),
 {
 id: `m-${now}`,
 sender: 'pharmacist',
 text: encodePrivateOrderMsg(plainMsg, o.id, o.pharmacyId),
 encrypted: true,
 sentAt: now,
 time: 'الآن',
 },
 ],
 }
 : o
 ),
 };
 });
 setRejectingOrderId(null);
 notify(`تم الاعتذار عن الطلب ${orderId} وإبلاغ المريض بالسبب`);
 };

 /**
 * Cancels an offer the patient has not answered yet. The rules allow exactly one pharmacy
 * transition out of awaiting_customer that closes the order: to cancelled. The units the
 * approval deducted go back on the shelf through the server endpoint, so they land even if
 * no pharmacy device opens the app afterwards. The on-open catch-up hook stays as it is and
 * covers the case where the endpoint is unreachable.
 */
 const cancelAwaitingCustomerOrder = async (orderId: string) => {
 const reason = (cancelReasonDrafts[orderId] || '').trim();
 if (!reason) {
 notifyError('اكتب سبب الإلغاء الأول — السبب بيظهر للعميل.');
 return;
 }
 if (flowBusyOrderIds.has(orderId)) return;
 setFlowBusyOrderIds((prev) => new Set(prev).add(orderId));
 try {
 // Server endpoint restores the deducted stock exactly once and stamps
 // the reason; no direct status write, no silent fallback.
 const result = await pharmacyCancelAwaitingOrder(orderId, reason);
 if (result.ok) {
 setCancellingOrderId(null);
 notify(result.message);
 } else {
 notifyError(result.message);
 }
 } finally {
 setFlowBusyOrderIds((prev) => { const next = new Set(prev); next.delete(orderId); return next; });
 }
 };

 /**
 * Pharmacy confirms a return / customer-not-received: the server restocks
 * the deducted fulfilled lines exactly once (cumulative delta) and stamps
 * returnNote/reason for the customer. Works with or without a prior
 * customer «لم يصلني الطلب» report.
 */
 const confirmPharmacyReturn = async (orderId: string) => {
 const reason = (returnReasonDrafts[orderId] || '').trim();
 if (!reason) {
 notifyError('اكتب سبب المرتجع الأول — السبب بيظهر للعميل.');
 return;
 }
 if (flowBusyOrderIds.has(orderId)) return;
 setFlowBusyOrderIds((prev) => new Set(prev).add(orderId));
 try {
 const result = await pharmacyReturnOrder(orderId, reason);
 if (result.ok) {
 setReturningOrderId(null);
 notify(result.message);
 } else {
 notifyError(result.message);
 }
 } finally {
 setFlowBusyOrderIds((prev) => { const next = new Set(prev); next.delete(orderId); return next; });
 }
 };

 const verifyPrescription = async (orderId: string) => {
 if (flowBusyOrderIds.has(orderId)) return;
 if (!window.confirm('راجعت روشتة صالحة للطلب ده بنفسك؟ التسجيل ده بيفتح قبول الطلب.')) return;
 setFlowBusyOrderIds((prev) => new Set(prev).add(orderId));
 try {
 const result = await pharmacyVerifyPrescriptionOrder(orderId, 'تمت مراجعة روشتة صالحة من الصيدلية');
 if (result.ok) notify(result.message);
 else notifyError(result.message);
 } finally {
 setFlowBusyOrderIds((prev) => { const next = new Set(prev); next.delete(orderId); return next; });
 }
 };

 const sendPrivateOrderMessage = (orderId: string) => {
 const draft = (orderChatInputs[orderId] || '').trim();
 if (!draft) return;
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((o) =>
 o.id === orderId
 ? {
 ...o,
 chatExpiresAt: now + ORDER_CHAT_TTL_MS,
 chat: [
 ...(o.chat || []),
 {
 id: `m-${now}`,
 sender: 'pharmacist',
 text: encodePrivateOrderMsg(draft, o.id, o.pharmacyId),
 encrypted: true,
 sentAt: now,
 time: 'الآن',
 },
 ],
 }
 : o
 ),
 }));
 setOrderChatInputs((prev) => ({ ...prev, [orderId]: ''}));
 };

 const clearPrivateOrderChat = (orderId: string) => {
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((o) =>
 o.id === orderId
 ? {
 ...o,
 chatClearedAt: now,
 }
 : o
 ),
 }));
 notify('تم مسح المحادثة الخاصة بنجاح');
 };

 const applyBarcodeAction = (rawCode: string) => {
 const code = String(rawCode || '').trim();
 if (!code) return;
 const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
 const hit = dbList.find((m) => String(m.b || '').trim() === code);
 if (!hit) {
 notify(`لم يتم العثور على باركود "${code}"في الموسوعة — جرب البحث بالاسم.`);
 return;
 }
 const medId = hit.i;
 const medName = hit.a || hit.n;
 const now = Date.now();
 let applied = false;
 updateState((prev) => {
 const nextInvs = { ...prev.inventories };
 const phInv = { ...(nextInvs[ph.id] || {}) };
 const nextLedger = [...(prev.stockLedger[ph.id] || [])];
 const cur = phInv[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
 const boxTabs = unitsToBaseTablets(prev, ph.id, medId, 'box', 1);
 // Applied in the entry's own stock model; a sale beyond stock returns
 // null instead of clamping to zero with a false full-sale ledger row.
 const updated = applyManualStockDeltaTabs(
 cur as unknown as Record<string, unknown>,
 barcodeMode === 'receive' ? boxTabs : -boxTabs,
 boxTabs,
 now
 );
 if (!updated) return prev;
 applied = true;
 phInv[medId] = updated as unknown as typeof cur;
 nextLedger.unshift({
 id: barcodeMode === 'receive' ? `mv-bc-in-${now}` : `mv-bc-out-${now}`,
 type: barcodeMode === 'receive' ? 'receive' : 'offline',
 medName,
 delta: barcodeMode === 'receive' ? '+1 علبة (باركود)' : '-1 علبة (كاشير باركود)',
 note: barcodeMode === 'receive' ? `استلام سريع بالباركود ${code}` : `بيع نقدي سريع بالباركود ${code}`,
 time: 'الآن',
 });
 nextInvs[ph.id] = phInv;
 return { ...prev, inventories: nextInvs, stockLedger: { ...prev.stockLedger, [ph.id]: nextLedger.slice(0, 120) } };
 });
 if (!applied) {
 notifyError(`المخزون مش كافي لبيع علبة من ${medName} — ما اتخصمش حاجة. حدّث الجرد أو استلم توريد الأول.`);
 return;
 }
 notify(barcodeMode === 'receive'? `تمت إضافة 1 علبة من ${medName} بالباركود`: `تم خصم 1 علبة (بيع كاشير) من ${medName}`);
 setBarcodeInput('');
 };

 const toggleCameraBarcodeScanner = async () => {
 if (cameraScanActive) {
 try {
 await cameraScannerRef.current?.stop();
 cameraScannerRef.current?.clear();
 } catch {
 /* ignore */
 }
 cameraScannerRef.current = null;
 setCameraScanActive(false);
 return;
 }
 setCameraScanActive(true);
 window.setTimeout(async () => {
 try {
 const mod = await import('html5-qrcode');
 const scanner = new mod.Html5Qrcode('dawaya-stock-barcode-reader');
 cameraScannerRef.current = scanner;
 await scanner.start(
 { facingMode: 'environment'},
 { fps: 10, qrbox: { width: 240, height: 120 } },
 (decodedText: string) => {
 applyBarcodeAction(decodedText);
 void scanner.stop().catch(() => {});
 setCameraScanActive(false);
 },
 () => {}
 );
 } catch {
 notify('تعذر فتح الكاميرا — يمكنك استخدام قارئ الباركود USB مباشرة في الخانة.');
 setCameraScanActive(false);
 }
 }, 120);
 };

 const salesReport = useMemo(
 () =>
 buildPharmacyReport({
 orders: myOrders,
 lostDemands: state.lostDemands || [],
 pharmacyId: ph.id,
 range: reportRange,
 }),
 [myOrders, state.lostDemands, ph.id, reportRange]
 );

 const sheetImportSuggest = (query: string, limit: number): SheetMedRef[] => {
 const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
 if (!dbList.length) return [];
 return getDawayaSearchSuggestions(dbList, query, limit).items as unknown as SheetMedRef[];
 };

 /**
 * Reads the sheet and builds a review plan. Nothing is written here: the pharmacist
 * confirms the bindings first, so a wrong match can never silently change stock.
 */
 const handleBulkStockSheetImport = async (file: File) => {
 try {
 const parsed = await parseSpreadsheetFileDetailed(file);
 if (parsed.rows.length === 0) {
 notify('الملف فاضي أو الأعمدة مش مفهومة — نزّل النموذج الجاهز من نفس الشاشة وجرّب تاني.');
 return;
 }
 const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
 const inv = state.inventories[ph.id] || {};
 const rules = state.unitRules[ph.id] || {};
 const existingBoxes: Record<string, number> = {};
 const existingPrices: Record<string, number> = {};
 Object.keys(inv).forEach((medId) => {
 const st = inv[medId];
 const rule = rules[medId];
 const tabsPerBox = Math.max(1, (rule?.stripsPerBox || 2) * (rule?.tabsPerStrip || 10));
 existingBoxes[medId] = Math.round(stockEntryBoxes(st as unknown as Record<string, unknown>, tabsPerBox) * 10) / 10;
 existingPrices[medId] = Number(rule?.boxPrice || 0);
 });
 const plan = planSheetImport({
 rows: parsed.rows,
 meds: dbList as unknown as SheetMedRef[],
 savedMappings: (state.sheetMappings || {})[ph.id] || {},
 existingBoxes,
 existingPrices,
 suggest: sheetImportSuggest,
 });
 setSheetImport({ fileName: file.name, plan, hasDiscountColumn: parsed.hasDiscountColumn });
 } catch (err) {
 console.error('[DAWAYA] sheet read failed:', err);
 notify('تعذر قراءة الملف — تأكد أنه بصيغة .xlsx أو .csv');
 }
 };

 /** Binds one sheet line to a catalogue item the pharmacist picked (or accepted). */
 const resolveSheetRow = (line: number, med: SheetMedRef) => {
 const rule = state.unitRules[ph.id]?.[med.i];
 const st = state.inventories[ph.id]?.[med.i];
 const tabsPerBox = Math.max(1, (rule?.stripsPerBox || 2) * (rule?.tabsPerStrip || 10));
 const oldBoxes = Math.round(stockEntryBoxes(st as unknown as Record<string, unknown>, tabsPerBox) * 10) / 10;
 const oldPrice = Number(rule?.boxPrice || 0);
 setSheetImport((prev) =>
 prev
 ? {
 ...prev,
 plan: prev.plan.map((p) =>
 p.line === line
 ? {
 ...p,
 kind: 'mapped'as const,
 medId: med.i,
 medName: med.a || med.n || med.i,
 score: 1,
 suggestionId: undefined,
 suggestionName: undefined,
 note: 'اختيار يدوي من موسوعة دوايا',
 oldBoxes,
 oldPrice,
 }
 : p
 ),
 }
 : prev
 );
 };

 /** Leaves a sheet line out of the import entirely. */
 const skipSheetRow = (line: number) => {
 setSheetImport((prev) =>
 prev
 ? {
 ...prev,
 plan: prev.plan.map((p) =>
 p.line === line
 ? { ...p, kind: 'ignored'as const, medId: undefined, medName: undefined, note: 'تجاهلته بنفسك'}
 : p
 ),
 }
 : prev
 );
 };

 /**
 * Writes only the confirmed rows, in one state update, so the new prices and shelf
 * quantities are live for customers straight away (the same path as a manual stock edit).
 * The sheet quantity is the shelf truth, so re-importing the same sheet writes the same
 * numbers and produces no new ledger rows.
 */
 const confirmSheetImport = () => {
 if (!sheetImport) return;
 const fileName = sheetImport.fileName;
 const ready = sheetImport.plan.filter(
 (p) => p.medId && p.kind !== 'ignored'&& p.kind !== 'unmatched'&& p.kind !== 'review'
 );
 if (ready.length === 0) return;
 const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
 const metaById = new Map<string, { name: string; price: number }>();
 dbList.forEach((m) => metaById.set(m.i, { name: m.a || m.n || m.i, price: Number(m.p) || 0 }));
 const now = Date.now();
 let wrote = 0;
 let changedRows = 0;

 updateState((prev) => {
 const nextInvs = { ...prev.inventories };
 const phInv = { ...(nextInvs[ph.id] || {}) };
 const nextRules = { ...prev.unitRules };
 const phRules = { ...(nextRules[ph.id] || {}) };
 const nextLedger = [...(prev.stockLedger[ph.id] || [])];
 const nextMappings = { ...(prev.sheetMappings || {}) };
 const phMappings = { ...(nextMappings[ph.id] || {}) };
 const seenMedIds = new Set<string>();

 ready.forEach((p, idx) => {
 const medId = p.medId as string;
 // Two sheet lines bound to the same item: the first line wins, like the duplicate rule.
 if (seenMedIds.has(medId)) return;
 seenMedIds.add(medId);
 const meta = metaById.get(medId);
 const medName = p.medName || meta?.name || medId;
 const cur = phInv[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
 const existingRule = phRules[medId];
 const tabsPerBox = Math.max(1, (existingRule?.stripsPerBox || 2) * (existingRule?.tabsPerStrip || 10));
 const oldBoxes = Math.round(stockEntryBoxes(cur as unknown as Record<string, unknown>, tabsPerBox) * 10) / 10;
 const oldPrice = Number(existingRule?.boxPrice || 0);
 const newBoxes = Math.max(0, p.newBoxes);

 if (!existingRule && !prev.featureFlags.unifiedPharmacyPrices) {
 const basePrice = p.newPrice > 0 ? p.newPrice : meta?.price || 50;
 phRules[medId] = {
 boxPrice: basePrice,
 looseBoxBase: basePrice,
 stripsPerBox: 2,
 tabsPerStrip: 10,
 allowStrip: true,
 allowTablet: false,
 };
 } else if (!prev.featureFlags.unifiedPharmacyPrices && p.newPrice > 0) {
 phRules[medId] = { ...existingRule, boxPrice: p.newPrice };
 }

 phInv[medId] = {
 ...(setStockEntryBoxes(cur as unknown as Record<string, unknown>, newBoxes, tabsPerBox) as unknown as typeof cur),
 expiryDate: p.row.expiryDate || cur.expiryDate,
 costPrice: p.row.costPrice > 0 ? p.row.costPrice : cur.costPrice,
 minShelfBoxes: p.row.minShelfBoxes || cur.minShelfBoxes || 5,
 dailyVelocity: p.row.dailyVelocity || cur.dailyVelocity || 1,
 };
 phMappings[sheetRowKey(p.row)] = medId;
 wrote += 1;

 const delta = Math.round((newBoxes - oldBoxes) * 10) / 10;
 const priceNote =
 prev.featureFlags.unifiedPharmacyPrices || p.newPrice <= 0 || p.newPrice === oldPrice
 ? ''
 : oldPrice > 0
 ? `— السعر من ${oldPrice} لـ ${p.newPrice} ج.م`
 : `— السعر ${p.newPrice} ج.م`;
 if (delta !== 0 || priceNote) {
 changedRows += 1;
 nextLedger.unshift({
 id: `mv-imp-${now}-${idx}`,
 type: 'receive',
 medName,
 delta:
 delta === 0
 ? 'بدون تغيير في الرصيد'
 : delta > 0
 ? `+${delta} علبة (استيراد شيت)`
 : `ناقص ${Math.abs(delta)} علبة (استيراد شيت)`,
 note: `الشيت قال ${newBoxes} علبة، كان في الرف ${oldBoxes} — استبدال من ${fileName}${priceNote}`,
 time: 'الآن',
 });
 }
 });

 nextInvs[ph.id] = phInv;
 nextRules[ph.id] = phRules;
 nextMappings[ph.id] = phMappings;
 return {
 ...prev,
 inventories: nextInvs,
 unitRules: nextRules,
 sheetMappings: nextMappings,
 stockLedger: { ...prev.stockLedger, [ph.id]: nextLedger.slice(0, 200) },
 };
 });

 setSheetImport(null);
 notify(
 `تم حفظ ${wrote} صنف من الشيت — ${changedRows} صنف اتغير رصيده أو سعره، والباقي كان مطابق. الأسعار والأرصدة ظاهرة للعملاء دلوقتي.`
 );
 };

 const calc = selectedMedId ? computeUnitPricing(state, ph.id, selectedMedId, selectedMedPrice) : null;

 const renderRealMedPicker = () => (
 <div style={{ display: 'grid', gap: '6px'}}>
 <input
 type="text"
 value={medSearch}
 onChange={(e) => setMedSearch(e.target.value)}
 placeholder="ابحث في موسوعة دوايا (26,572 دواء) لاختيار الصنف..."
 style={{ width: '100%', border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '8px 12px', fontSize: '0.8rem', fontWeight: 700 }}
 />
 {searchMatches.length > 0 && (
 <div style={{ background: '#FFFFFF', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '4px', display: 'grid', gap: '4px'}}>
 {searchMatches.map((m) => (
 <button
 key={m.i}
 type="button"
 onClick={() => {
 setSelectedMedId(m.i);
 setSelectedMedName(m.a || m.n);
 setSelectedMedPrice(m.p && m.p > 0 ? m.p : 50);
 setMedSearch('');
 }}
 style={{
 textAlign: 'right',
 border: 'none',
 background: '#FBF3E9',
 borderRadius: '8px',
 padding: '7px 10px',
 fontSize: '0.78rem',
 fontWeight: 800,
 color: '#3A2113',
 cursor: 'pointer',
 display: 'flex',
 justifyContent: 'space-between',
 }}
 >
 <span>{m.a || m.n}</span>
 <span style={{ color: '#84301A'}}>{m.p ? `${m.p} ج.م`: ''}</span>
 </button>
 ))}
 </div>
 )}
 {selectedMedId && (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#3A2113', background: '#FBF3E9', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '7px 10px'}}>
 الصنف المختار: {selectedMedName}
 </div>
 )}
 </div>
 );

 return (
 <section
 dir="rtl"
 className="card"
 style={{
 padding: '20px',
 borderRadius: '20px',
 border: '1.5px solid #3A2113',
 background: '#FBF3E9',
 display: 'grid',
 gap: '16px',
 marginBottom: '20px',
 }}
 >
 {(pendingOrdersCount > 0 || pendingRxCount > 0) && (
 <div
 style={{
 background: 'linear-gradient(135deg, #FEF3C7 0%, #FFEDD5 100%)',
 border: '1.5px solid #F59E0B',
 borderRadius: '14px',
 padding: '10px 14px',
 display: 'flex',
 flexWrap: 'wrap',
 alignItems: 'center',
 justifyContent: 'space-between',
 gap: '8px',
 }}
 >
 <strong style={{ color: '#92400E', fontSize: '0.86rem'}}>
 لديك{''}
 {pendingOrdersCount > 0 ? `${pendingOrdersCount} طلب جديد بانتظار الموافقة`: ''}
 {pendingOrdersCount > 0 && pendingRxCount > 0 ? 'و ': ''}
 {pendingRxCount > 0 ? `${pendingRxCount} روشتة بانتظار التسعير`: ''}
 </strong>
 <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
 {pendingOrdersCount > 0 && (
 <button
 type="button"
 onClick={() => setTab('orders')}
 style={{ background: '#D97706', color: '#FFFFFF', border: 'none', borderRadius: '999px', padding: '5px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
 >
 فتح الطلبات الجديدة ({pendingOrdersCount})
 </button>
 )}
 {pendingRxCount > 0 && (
 <button
 type="button"
 onClick={() => setTab('rx_chat')}
 style={{ background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '999px', padding: '5px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
 >
 فتح الروشتات ({pendingRxCount})
 </button>
 )}
 </div>
 </div>
 )}

 {toast && (
 <div
 role={toastIsError ? 'alert' : 'status'}
 style={{
 background: toastIsError ? '#7F1D1D' : '#3A2113',
 color: '#FFFFFF',
 borderRight: `4px solid ${toastIsError ? '#FCA5A5' : '#84301A'}`,
 padding: '10px 14px',
 borderRadius: '12px',
 fontSize: '0.82rem',
 fontWeight: 700,
 }}
 >
 {toast}
 </div>
 )}

 {sheetImport && (
 <PharmacySheetImportReview
 fileName={sheetImport.fileName}
 plan={sheetImport.plan.map((p) => {
 if (!unifiedPrices || !p.medId) return p;
 const price = computeUnitPricing(state, ph.id, p.medId).boxPrice;
 return { ...p, oldPrice: price, newPrice: price, note: `${p.note || ''} • سعر الشيت متجاهَل`};
 })}
 suggest={sheetImportSuggest}
 onResolve={resolveSheetRow}
 onSkip={skipSheetRow}
 onConfirm={confirmSheetImport}
 onCancel={() => setSheetImport(null)}
 notice={
 unifiedPrices
 ? 'السعر الموحّد شغال: سعر البيع في الشيت متجاهَل. سعر الموسوعة هو اللي العميل بيشوفه، وأسعار الصيدلية المحفوظة مش هتتغير.'
 : sheetImport.hasDiscountColumn
 ? 'الشيت فيه عمود خصم — الاستيراد مش بيطبّق الخصم، سعر البيع اللي في الشيت هو اللي هيتسجل زي ما هو.'
 : undefined
 }
 />
 )}

 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', borderBottom: '1px solid #F9E4D8', paddingBottom: '12px'}}>
 <div>
 <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '1.08rem', color: '#3A2113'}}>
 <UnslopIcon name="building"size={18} color="#84301A"/>
 <span>جناح تشغيل الصيدلية الموحد — {ph.name}</span>
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '4px'}}>
 <span style={{ fontSize: '0.78rem', color: '#7A5C44'}}>
 معزول بالكامل على صيدليتك وإشعاراتها فقط.
 </span>
 <button
 type="button"
 onClick={toggleAlertSound}
 style={{
 border: soundEnabled ? '1px solid #84301A': '1px solid #F3C6A5',
 background: soundEnabled ? '#FBF3E9': '#FBF3E9',
 color: soundEnabled ? '#3A2113': '#6B4E36',
 borderRadius: '999px',
 padding: '3px 10px',
 fontSize: '0.74rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 {soundEnabled ? 'التنبيه الصوتي: مفعّل': 'التنبيه الصوتي: صامت'}
 </button>
 </div>
 </div>

 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 {(
 [
 { id: 'orders', label: `الطلبات (${activeOrders.length})`, icon: 'filetext'},
 { id: 'core', label: `مركز القرارات الذكي (${coreReport.decisions.length})`, icon: 'sparkles'},
 { id: 'rx_chat', label: `الروشتات والرسائل (${myRxThreads.length})`, icon: 'chat'},
 { id: 'couriers', label: `المناديب (${myCouriers.length})`, icon: 'truck'},
 { id: 'reports', label: 'التقارير', icon: 'filetext'},
 { id: 'stock', label: 'الجرد والنواقص', icon: 'barcode'},
 { id: 'formula', label: 'معادلة التجزئة والفرط', icon: 'calc'},
 { id: 'coupons', label: 'الأكواد و VIP', icon: 'tag'},
 { id: 'settings', label: 'التوصيل', icon: 'settings'},
 ] as Array<{ id: typeof tab; label: string; icon: string }>
 ).map((t) => (
 <button
 key={t.id}
 type="button"
 onClick={() => setTab(t.id)}
 style={{
 display: 'inline-flex',
 alignItems: 'center',
 gap: '6px',
 padding: '8px 12px',
 borderRadius: '10px',
 border: tab === t.id ? '1.5px solid #84301A': '1px solid #F3C6A5',
 background: tab === t.id ? '#84301A': '#FFFFFF',
 color: tab === t.id ? '#FFFFFF': '#3A2113',
 fontWeight: 800,
 fontSize: '0.78rem',
 cursor: 'pointer',
 }}
 >
 <Icon name={glyphName(t.icon)} size={14} />
 <span>{t.label}</span>
 </button>
 ))}
 </div>
 </div>

 {tab === 'core'&& (
 <div style={{ display: 'grid', gap: '14px'}}>
 {/* DAWAYA Core Header & Budget Constraint */}
 <div
 style={{
 background: 'linear-gradient(135deg, #241610 0%, #3A2113 60%, #5C3420 100%)',
 color: '#FFFFFF',
 borderRadius: '16px',
 padding: '16px',
 display: 'grid',
 gap: '12px',
 }}
 >
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#D97B4F'}}>
 DAWAYA CORE — محرك القرارات التشغيلية الحتمي (محسوب في {coreReport.computedInMs}ms • 0 قراءات Firebase)
 </div>
 <strong style={{ fontSize: '1.05rem'}}>
 خطة الأولويات اليومية: العجز، الشراء الأمثل، الراكد، وإنقاذ الصلاحية
 </strong>
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 <button
 type="button"
 onClick={() =>
 exportCoreDecisionPlanCsv(
 ph.name,
 coreReport.decisions.map((d) => ({
 rank: d.rank,
 medName: d.medName,
 severity: d.severity,
 currentBoxes: d.currentBoxes,
 recommendedOrderBoxes: d.recommendedOrderBoxes,
 estimatedNetCostEgp: d.estimatedNetCostEgp,
 freedCashEgp: d.freedCashEgp,
 bestWarehouseName: d.bestWarehouse?.warehouseName,
 discountPct: d.bestWarehouse?.discountPct,
 primaryActionAr: d.primaryActionAr,
 }))
 )
 }
 style={{
 background: '#84301A',
 color: '#052E16',
 border: 'none',
 borderRadius: '10px',
 padding: '6px 12px',
 fontSize: '0.76rem',
 fontWeight: 900,
 cursor: 'pointer',
 }}
 >
 تصدير خطة الشراء (Excel/CSV)
 </button>
 <Link
 to="/warehouse-portal"
 style={{
 background: 'rgba(255,255,255,0.14)',
 color: '#F9E4D8',
 border: '1px solid rgba(217, 123, 79, 0.45)',
 borderRadius: '10px',
 padding: '6px 12px',
 fontSize: '0.76rem',
 fontWeight: 800,
 textDecoration: 'none',
 }}
 >
 إدارة مخازن الأدوية المتعاقدة ({(state.warehouses || []).length})
 </Link>
 </div>
 </div>

 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px'}}>
 <div style={{ background: 'rgba(132, 48, 26, 0.16)', border: '1px solid rgba(184, 74, 38, 0.4)', borderRadius: '12px', padding: '10px'}}>
 <div style={{ fontSize: '0.72rem', color: '#F3C6A5'}}>سيولة تم إنقاذها</div>
 <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#B84A26'}}>{coreReport.totalFreedCashEgp} ج.م</div>
 </div>
 <div style={{ background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(251,191,36,0.4)', borderRadius: '12px', padding: '10px'}}>
 <div style={{ fontSize: '0.72rem', color: '#FDE68A'}}>نواقص وأولويات حرجة</div>
 <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FCD34D'}}>{coreReport.criticalDeficitsCount} أصناف</div>
 </div>
 <div style={{ background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(248,113,113,0.4)', borderRadius: '12px', padding: '10px'}}>
 <div style={{ fontSize: '0.72rem', color: '#FECACA'}}>رادار إنقاذ الصلاحية</div>
 <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FCA5A5'}}>{coreReport.expiryRiskCount} أصناف</div>
 </div>
 <div style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '12px', padding: '10px'}}>
 <div style={{ fontSize: '0.72rem', color: '#F3C6A5'}}>المخصص من الميزانية</div>
 <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FFFFFF'}}>{coreReport.allocatedBudgetEgp} ج.م</div>
 </div>
 </div>

 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px'}}>
 <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#F9E4D8'}}>
 سقف ميزانية الشراء اليوم (ج.م):
 </label>
 <input
 type="number"
 min={0}
 step={500}
 value={coreBudgetDraft}
 onChange={(e) => setCoreBudgetDraft(e.target.value)}
 style={{ width: '130px', borderRadius: '9px', border: '1px solid #B84A26', background: '#241610', color: '#FFFFFF', padding: '6px 10px', fontWeight: 800, fontSize: '0.84rem'}}
 />
 <span style={{ fontSize: '0.74rem', color: '#A98A6D'}}>
 المتبقي: {coreReport.remainingBudgetEgp} ج.م
 </span>
 </div>
 </div>

 {/* Ranked Priority Decisions */}
 {coreReport.decisions.length === 0 ? (
 <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F9E4D8', padding: '22px', textAlign: 'center', color: '#6B4E36', fontWeight: 700, fontSize: '0.84rem'}}>
 لا توجد عجز أو مخاطر مسجلة حالياً — أضف أصنافك (مع تاريخ الصلاحية والحد الأدنى) من تبويب «المخزون» أو عند تسجيل أي نقص في طلبات المرضى ليبدأ المحرك فوراً في ترتيب الأولويات.
 </div>
 ) : (
 <div style={{ display: 'grid', gap: '10px'}}>
 {coreReport.decisions.map((d) => {
 const sevStyle =
 d.severity === 'critical'
 ? { bg: '#FEF2F2', border: '#FECACA', badgeBg: '#DC2626', label: `#${d.rank} أولوية قصوى`}
 : d.severity === 'high'
 ? { bg: '#FFFBEB', border: '#FDE68A', badgeBg: '#D97706', label: `#${d.rank} أولوية عالية`}
 : d.severity === 'expiry_risk'
 ? { bg: '#FFF1F2', border: '#FECDD3', badgeBg: '#E11D48', label: `#${d.rank} إنقاذ صلاحية FEFO`}
 : d.severity === 'dead_stock'
 ? { bg: '#FBF3E9', border: '#F3C6A5', badgeBg: '#6B4E36', label: `#${d.rank} إيقاف راكد`}
 : { bg: '#F0FDF4', border: '#BBF7D0', badgeBg: '#84301A', label: `#${d.rank} إعادة تعبئة`};

 return (
 <div
 key={d.medId}
 style={{
 background: sevStyle.bg,
 border: `1.5px solid ${sevStyle.border}`,
 borderRadius: '14px',
 padding: '14px',
 display: 'grid',
 gap: '8px',
 }}
 >
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px'}}>
 <strong style={{ color: '#3A2113', fontSize: '0.92rem'}}>{d.headlineAr}</strong>
 <span style={{ background: sevStyle.badgeBg, color: '#FFFFFF', borderRadius: '999px', padding: '3px 10px', fontSize: '0.72rem', fontWeight: 900 }}>
 {sevStyle.label}
 </span>
 </div>
 <div style={{ fontSize: '0.76rem', color: '#6B4E36', fontWeight: 700 }}>{d.reasonBreakdownAr}</div>
 <div style={{ background: '#FFFFFF', borderRadius: '10px', padding: '9px 12px', border: '1px solid #F9E4D8', fontSize: '0.8rem', color: '#3A2113', display: 'grid', gap: '4px'}}>
 <div>
 <strong style={{ color: '#3A2113'}}> التصرف الأفضل رياضياً:</strong> {d.primaryActionAr}
 </div>
 <div style={{ fontSize: '0.76rem', color: '#6B4E36'}}>
 <strong>⇄ خيار بديل فوري:</strong> {d.secondaryActionAr}
 </div>
 </div>
 {d.recommendedOrderBoxes > 0 && (
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center'}}>
 <button
 type="button"
 onClick={() => sendWarehousePurchaseOrder(d)}
 style={{
 background: '#3A2113',
 color: '#FFFFFF',
 border: 'none',
 borderRadius: '10px',
 padding: '8px 14px',
 fontSize: '0.78rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 {d.bestWarehouse
 ? `إرسال طلبية (${d.recommendedOrderBoxes} علبة) إلى ${d.bestWarehouse.warehouseName}`
 : `اربط مخزن أدوية لإرسال طلبية (${d.recommendedOrderBoxes} علبة)`}
 </button>
 </div>
 )}
 </div>
 );
 })}
 </div>
 )}

 {/* Sent Purchase Orders Tracker */}
 {myWarehouseOrders.length > 0 && (
 <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F9E4D8', padding: '14px', display: 'grid', gap: '8px'}}>
 <strong style={{ fontSize: '0.88rem', color: '#3A2113'}}> طلبياتك المرسلة لمخازن الأدوية ({myWarehouseOrders.length})</strong>
 {myWarehouseOrders.map((po) => (
 <div key={po.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '10px', background: '#FBF3E9', border: '1px solid #F9E4D8', fontSize: '0.78rem'}}>
 <div>
 <strong>{po.warehouseName}</strong> ({po.id}) —{''}
 {(po.items || []).map((i) => `${i.medName} (${i.boxes} علبة)`).join('، ')} —{''}
 <strong style={{ color: '#84301A'}}>{po.totalNetEgp} ج.م</strong>
 </div>
 <span style={{ fontWeight: 800, color: po.status === 'received'? '#3A2113': '#5C3420'}}>
 {po.status === 'sent'? 'تم الإرسال للمخزن': po.status === 'confirmed'? 'تم التأكيد': po.status === 'dispatched'? 'في الطريق': po.status === 'received'? 'تم الاستلام ': 'مرفوضة'}
 </span>
 </div>
 ))}
 </div>
 )}
 </div>
 )}

 {tab === 'orders'&& (
 <div style={{ display: 'grid', gap: '12px'}}>
 {activeOrders.length === 0 ? (
 <div style={{ padding: '24px', textAlign: 'center', color: '#7A5C44', fontWeight: 700, background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F9E4D8'}}>
 لا توجد طلبات أونلاين واردة لصيدليتك حاليًا.{archivedOrders.length > 0 ? 'الطلبات المنتهية محفوظة في الأرشيف بالأسفل.': ''}
 </div>
 ) : (
 activeOrders.map((o) => {
 const visibleChat = getVisibleOrderChat(o);
 const patientMsgCount = visibleChat.filter((m) => m.sender === 'patient').length;
 const isChatOpen = openChatOrderId === o.id;
 const hoursLeft = getRemainingChatHours(o);
 const hasUnavailableOrAlt = (o.items || []).some((it, idx) => {
 const st = getItemAvail(o.id, `${it.medId}-${idx}`, it.availability);
 return st === 'unavailable'|| st === 'alternative';
 });
 const liveSummary = summarizeOrderLines(
 (o.items || []).map((it, idx) => {
 const key = `${it.medId}-${idx}`;
 const pick = itemAltPicks[o.id]?.[key];
 const altCalc = pick ? computeUnitPricing(state, ph.id, pick.medId, pick.boxPrice || 50) : null;
 return {
 ...it,
 availability: getItemAvail(o.id, key, it.availability),
 alternative: pick && altCalc
 ? { medId: pick.medId, name: pick.name, qty: it.qty, unit: it.unit, unitPrice: it.unit === 'box' ? altCalc.boxPrice : it.unit === 'strip' ? altCalc.stripPrice : altCalc.tabletPrice }
 : it.alternative,
 };
 })
 );
 const confirmedSummary = summarizeOrderLines(o.items || []);
 const assignedCourier = myCouriers.find((c) => c.id === o.courierId) || null;
 const courierStateLabel = !assignedCourier
 ? 'غير معيّن'
 : o.status === 'picked_up'
 ? 'مع المندوب في الطريق'
 : o.status === 'delivered'
 ? 'تم التسليم'
 : o.status === 'partial_return'|| o.status === 'returned'
 ? 'تسليم بمرتجع'
 : o.status === 'ready'|| o.status === 'partial_ready'
 ? 'جاهز للاستلام من الصيدلية'
 : o.status === 'awaiting_customer'
 ? 'بانتظار موافقة العميل'
 : 'بانتظار تأكيد الصيدلية';
 const statusLabelMap: Record<string, { label: string; bg: string; color: string }> = {
 pending: { label: 'طلب جديد', bg: '#FEF3C7', color: '#92400E'},
 awaiting_customer: { label: 'بانتظار موافقة العميل', bg: '#FEF3C7', color: '#92400E'},
 cancelled: { label: 'ملغي — رجع للمخزون', bg: '#F9E4D8', color: '#5C3420'},
 customer_declined: { label: 'العميل رفض — رجع للمخزون', bg: '#FEE2E2', color: '#991B1B'},
 ready: { label: 'تم التأكيد والتجهيز', bg: '#D1FAE5', color: '#3A2113'},
 partial_ready: { label: 'تجهيز المتوفر (نواقص)', bg: '#FEF3C7', color: '#92400E'},
 rejected: { label: 'تم الاعتذار / مرفوض', bg: '#FEE2E2', color: '#991B1B'},
 picked_up: { label: 'مع المندوب', bg: '#F9E4D8', color: '#5C3420'},
 delivered: { label: 'تم التوصيل', bg: '#D1FAE5', color: '#3A2113'},
 partial_return: { label: 'مرتجع جزئي', bg: '#FBF3E9', color: '#84301A'},
 returned: { label: 'مرتجع', bg: '#FFE4E6', color: '#9F1239'},
 };
 const stBadge = statusLabelMap[o.status] || { label: o.status, bg: '#FBF3E9', color: '#3A2113'};

 return (
 <div key={o.id} style={{ background: '#FFFFFF', borderRadius: '14px', border: '1.5px solid #F9E4D8', padding: '14px', display: 'grid', gap: '10px'}}>
 {/* Order Header + Private Chat Button next to Patient Name */}
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px'}}>
 <div>
 <strong style={{ color: '#3A2113', fontSize: '0.92rem'}}>{o.patientName}</strong>
 <span style={{ fontSize: '0.74rem', color: '#7A5C44', marginInlineStart: '6px'}}>({o.id})</span>
 <div style={{ fontSize: '0.78rem', color: '#84301A', fontWeight: 800 }}>
 {o.status === 'pending'
 ? `الإجمالي المتوقع بعد التأكيد: ${liveSummary.chargeable} ج.م`
 : `الإجمالي: ${o.collectedCash} ج.م`}
 </div>
 {o.status === 'pending'&& liveSummary.deduction > 0 && (
 <div style={{ fontSize: '0.74rem', color: '#B91C1C', fontWeight: 800 }}>
 يتخصم {liveSummary.deduction} ج.م ({liveSummary.unavailableCount} صنف غير متوفر) — الأصلي {liveSummary.gross} ج.م
 </div>
 )}
 {o.status !== 'pending'&& confirmedSummary.deduction > 0 && (
 <div style={{ fontSize: '0.74rem', color: '#B91C1C', fontWeight: 800 }}>
 اتخصم {confirmedSummary.deduction} ج.م (صنف غير متوفر) — الأصلي {confirmedSummary.gross} ج.م
 </div>
 )}
 </div>
 <button
 type="button"
 onClick={() => setOpenChatOrderId(isChatOpen ? null : o.id)}
 style={{
 display: 'inline-flex',
 alignItems: 'center',
 gap: '6px',
 background: isChatOpen ? '#3A2113': '#FBF3E9',
 color: isChatOpen ? '#FFFFFF': '#3A2113',
 border: '1.5px solid #84301A',
 borderRadius: '999px',
 padding: '5px 12px',
 fontSize: '0.76rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 <span> محادثة خاصة</span>
 {visibleChat.length > 0 && (
 <span style={{ background: patientMsgCount > 0 ? '#EF4444': '#84301A', color: '#FFFFFF', borderRadius: '999px', padding: '1px 6px', fontSize: '0.7rem', fontWeight: 900 }}>
 {visibleChat.length}
 </span>
 )}
 </button>
 </div>
 <span style={{ fontSize: '0.74rem', fontWeight: 800, padding: '4px 10px', borderRadius: '8px', background: stBadge.bg, color: stBadge.color }}>
 {stBadge.label}
 </span>
 </div>

 {(() => {
 const pay = orderPaymentOf(o);
 const accepted = ['ready', 'partial_ready', 'picked_up', 'delivered'].includes(o.status);
 const busy = paymentBusyOrderIds.has(o.id);
 const proof = paymentProofs[o.id];
 const proofLoaded = o.id in paymentProofs;
 const isTransfer = pay.method !== 'cash';
 const awaitingProofReview = isTransfer && pay.status === 'transfer_reported';
 const runConfirm = async () => {
 if (busy) return;
 if (!window.confirm(pay.method === 'cash'
 ? `تأكيد استلام ${o.total ?? o.collectedCash} ج.م كاش من العميل؟`
 : `اتأكدت من وصول تحويل ${o.total ?? o.collectedCash} ج.م لحساب الصيدلية من صورة الإثبات وحسابك؟ التأكيد ده هيظهر للعميل والطلب هيقدر يخرج.`)) return;
 setPaymentBusyOrderIds((prev) => new Set(prev).add(o.id));
 try {
 const result = await confirmPaymentReceipt(o.id);
 if (result.ok) {
 setPaymentProofs((prev) => { const next = { ...prev }; delete next[o.id]; return next; });
 notify(result.message);
 } else notifyError(result.message);
 } finally {
 setPaymentBusyOrderIds((prev) => { const next = new Set(prev); next.delete(o.id); return next; });
 }
 };
 const runDecision = async (decision: 'reject' | 'needs_clearer') => {
 if (busy) return;
 const reason = (paymentProofReasonDrafts[o.id] || '').trim();
 if (!reason) { notifyError('اكتب سبب الرفض أو طلب صورة أوضح الأول، عشان العميل يعرف يصلّح إيه.'); return; }
 if (!window.confirm(decision === 'needs_clearer'
 ? 'طلب صورة أوضح من العميل؟ الصورة الحالية هتتمسح على طول.'
 : 'رفض إثبات التحويل؟ الصورة هتتمسح على طول والعميل هيقدر يرفع صورة جديدة.')) return;
 setPaymentBusyOrderIds((prev) => new Set(prev).add(o.id));
 try {
 const result = await decidePaymentProof(o.id, decision, reason);
 if (result.ok) {
 setPaymentProofs((prev) => { const next = { ...prev }; delete next[o.id]; return next; });
 setPaymentProofReasonDrafts((prev) => { const next = { ...prev }; delete next[o.id]; return next; });
 notify(result.message);
 } else notifyError(result.message);
 } finally {
 setPaymentBusyOrderIds((prev) => { const next = new Set(prev); next.delete(o.id); return next; });
 }
 };
 return (
 <div style={{ border: '1px solid #F3C6A5', background: '#FBF3E9', borderRadius: '12px', padding: '10px 12px', display: 'grid', gap: '8px', fontSize: '0.82rem', fontWeight: 800, color: '#3A2113' }}>
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
 <span>الدفع: {PAYMENT_METHOD_LABELS[pay.method]} — {PAYMENT_STATUS_LABELS[pay.status]}{pay.referenceLast ? ` (مرجع ينتهي بـ ${pay.referenceLast})` : ''}{pay.amountConfirmed != null ? ` — ${pay.amountConfirmed} ج.م` : ''}</span>
 {accepted && pay.status !== 'receipt_confirmed' && !isTransfer && (
 <button
 type="button"
 disabled={busy}
 onClick={() => void runConfirm()}
 style={{ marginInlineStart: 'auto', background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.65 : 1 }}
 >
 {busy ? 'بيتسجل…' : 'تأكيد استلام الكاش'}
 </button>
 )}
 {accepted && awaitingProofReview && !proofLoaded && (
 <button
 type="button"
 disabled={busy}
 onClick={async () => {
 if (busy) return;
 setPaymentBusyOrderIds((prev) => new Set(prev).add(o.id));
 try {
 setPaymentProofs((prev) => ({ ...prev, [o.id]: null }));
 const loaded = await fetchPaymentProof(o.id);
 setPaymentProofs((prev) => ({ ...prev, [o.id]: loaded }));
 } finally {
 setPaymentBusyOrderIds((prev) => { const next = new Set(prev); next.delete(o.id); return next; });
 }
 }}
 style={{ marginInlineStart: 'auto', background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.65 : 1 }}
 >
 {busy ? 'بنفتح الصورة…' : 'مراجعة إثبات التحويل'}
 </button>
 )}
 </div>
 {isTransfer && accepted && pay.status !== 'receipt_confirmed' && !awaitingProofReview && (
 <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#6B4E36', lineHeight: 1.7 }}>
 {pay.status === 'proof_rejected' || pay.status === 'proof_needs_clearer'
 ? 'مستنيين العميل يرفع صورة إثبات جديدة. الطلب مش هيخرج للتوصيل قبل تأكيد الاستلام.'
 : 'مستنيين العميل يحوّل ويرفع صورة إثبات التحويل. الطلب مش هيخرج للتوصيل قبل تأكيد الاستلام.'}
 </div>
 )}
 {awaitingProofReview && proofLoaded && !proof?.imageDataUrl && (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#92400E', lineHeight: 1.7 }}>
 مش قادرين نعرض صورة الإثبات هنا. الصورة بتتشاف من مالك أو مدير الصيدلية المسؤولة عن الطلب بس — لو حسابك كده ولسه مش ظاهرة، حدّث الصفحة وجرب تاني.
 </div>
 )}
 {awaitingProofReview && proof?.imageDataUrl && (
 <div style={{ display: 'grid', gap: '8px' }}>
 <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#3A2113', lineHeight: 1.8 }}>
 إثبات تحويل {PAYMENT_METHOD_LABELS[pay.method]} — المبلغ المطلوب: {proof.amountDue ?? o.total ?? o.collectedCash} ج.م
 {proof.referenceLast ? ` — مرجع ينتهي بـ ${proof.referenceLast}` : ''}
 {proof.submittedAt ? ` — اتبعت ${new Date(proof.submittedAt).toLocaleString('ar-EG')}` : ''}
 </div>
 <img src={proof.imageDataUrl} alt="صورة إثبات التحويل من العميل" style={{ maxWidth: '320px', width: '100%', maxHeight: '420px', objectFit: 'contain', borderRadius: '10px', border: '1px solid #F3C6A5', background: '#FFFFFF' }} />
 <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#6B4E36', lineHeight: 1.7 }}>
 راجع الصورة مع حساب الصيدلية قبل التأكيد. لو أكدت، الصورة هتتمسح بعد 24 ساعة؛ ولو رفضت أو طلبت صورة أوضح، هتتمسح على طول.
 </div>
 <input
 type="text"
 value={paymentProofReasonDrafts[o.id] || ''}
 onChange={(e) => setPaymentProofReasonDrafts((prev) => ({ ...prev, [o.id]: e.target.value }))}
 placeholder="سبب الرفض أو طلب صورة أوضح (هيظهر للعميل)"
 aria-label="سبب قرار إثبات التحويل"
 style={{ border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px 12px', fontSize: '0.8rem', fontWeight: 700, background: '#FFFFFF' }}
 />
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
 <button
 type="button"
 disabled={busy}
 onClick={() => void runConfirm()}
 style={{ background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.65 : 1 }}
 >
 {busy ? 'بيتسجل…' : 'تأكيد استلام التحويل'}
 </button>
 <button
 type="button"
 disabled={busy}
 onClick={() => void runDecision('needs_clearer')}
 style={{ background: '#FFFFFF', color: '#92400E', border: '1.5px solid #FDE68A', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: busy ? 'not-allowed' : 'pointer' }}
 >
 طلب صورة أوضح
 </button>
 <button
 type="button"
 disabled={busy}
 onClick={() => void runDecision('reject')}
 style={{ background: '#FFFFFF', color: '#B91C1C', border: '1.5px solid #FECACA', borderRadius: '10px', padding: '8px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: busy ? 'not-allowed' : 'pointer' }}
 >
 رفض الإثبات
 </button>
 </div>
 </div>
 )}
 </div>
 );
 })()}

 {/* Itemized Medicine Rows (One row per medicine) */}
 <div style={{ display: 'grid', gap: '6px'}}>
 {(o.items || []).map((it, idx) => {
 const itemKey = `${it.medId}-${idx}`;
 const curAvail = getItemAvail(o.id, itemKey, it.availability);
 const curAlt = itemAltDrafts[o.id]?.[itemKey] ?? it.alternativeName ?? '';
 return (
 <div
 key={itemKey}
 style={{
 display: 'grid',
 gap: '6px',
 padding: '8px 10px',
 borderRadius: '10px',
 background: curAvail === 'unavailable'? '#FEF2F2': curAvail === 'alternative'? '#FFFBEB': '#FBF3E9',
 border: `1px solid ${curAvail === 'unavailable'? '#FECACA': curAvail === 'alternative'? '#FDE68A': '#F9E4D8'}`,
 }}
 >
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px'}}>
 <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#3A2113'}}>
 {it.medName}{''}
 <span style={{ color: '#6B4E36', fontWeight: 700 }}>
 ({it.qty} {COMMERCE_UNIT_LABELS[it.unit]}) — {Math.round(Number(it.unitPrice || 0) * Number(it.qty || 1))} ج.م
 </span>
 </div>
 {o.status === 'pending'? (
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px'}}>
 {(
 [
 { id: 'available', label: 'متوفر', activeBg: '#84301A', activeColor: '#FFFFFF'},
 { id: 'unavailable', label: 'غير متوفر', activeBg: '#DC2626', activeColor: '#FFFFFF'},
 { id: 'alternative', label: '⇄ بديل', activeBg: '#D97706', activeColor: '#FFFFFF'},
 ] as const
 ).map((opt) => (
 <button
 key={opt.id}
 type="button"
 onClick={() => setItemAvail(o.id, itemKey, opt.id)}
 style={{
 padding: '4px 8px',
 borderRadius: '8px',
 border: curAvail === opt.id ? 'none': '1px solid #F3C6A5',
 background: curAvail === opt.id ? opt.activeBg : '#FFFFFF',
 color: curAvail === opt.id ? opt.activeColor : '#6B4E36',
 fontSize: '0.72rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 {opt.label}
 </button>
 ))}
 </div>
 ) : (
 <span
 style={{
 fontSize: '0.72rem',
 fontWeight: 800,
 padding: '3px 8px',
 borderRadius: '7px',
 background: curAvail === 'unavailable'? '#FEE2E2': curAvail === 'alternative'? '#FEF3C7': '#D1FAE5',
 color: curAvail === 'unavailable'? '#991B1B': curAvail === 'alternative'? '#92400E': '#3A2113',
 }}
 >
 {curAvail === 'unavailable'
 ? 'غير متوفر'
 : curAvail === 'alternative'
 ? `⇄ بديل${it.alternativeName ? `: ${it.alternativeName}`: ''}`
 : 'متوفر'}
 </span>
 )}
 </div>
 {o.status === 'pending'&& curAvail === 'alternative'&& (() => {
 const pick = itemAltPicks[o.id]?.[itemKey];
 const original = (allDbMeds || []).find((m) => m.i === it.medId);
 // Only exact equivalents are offered: same ingredient, dosage form,
 // route and strength/concentration as the original, all recorded.
 // The server re-checks this at accept time and fails closed.
 const normField = (v: unknown) => String(v || '').trim().toLowerCase();
 const suggestions = !pick && curAlt.trim().length >= 2 && original
 ? getDawayaSearchSuggestions(allDbMeds || [], curAlt, 24).items.filter((m) =>
 m.i !== it.medId && normField(original.g) && normField(m.g) === normField(original.g)
 && normField(original.f) && normField(m.f) === normField(original.f)
 && normField(original.r) && normField(m.r) === normField(original.r)
 && normField(original.s) && normField(m.s) === normField(original.s)).slice(0, 6)
 : [];
 const altUnitPriceOf = (medId: string, boxPrice: number) => {
 const calc = computeUnitPricing(state, ph.id, medId, boxPrice || 50);
 return it.unit === 'box' ? calc.boxPrice : it.unit === 'strip' ? calc.stripPrice : calc.tabletPrice;
 };
 const diffLabel = (altUnitPrice: number) => {
 const diff = Math.round((altUnitPrice - Number(it.unitPrice || 0)) * Number(it.qty || 1) * 100) / 100;
 return diff === 0 ? 'نفس السعر' : diff > 0 ? `أغلى بـ${diff} ج.م` : `أرخص بـ${Math.abs(diff)} ج.م`;
 };
 if (pick) {
 const altUnitPrice = altUnitPriceOf(pick.medId, pick.boxPrice);
 return (
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem' }}>
 <strong style={{ color: '#92400E' }}>البديل: {pick.name}</strong>
 <span style={{ color: '#92400E', fontWeight: 700 }}>
 {altUnitPrice} ج.م/{COMMERCE_UNIT_LABELS[it.unit]} بدل {it.unitPrice} ج.م — {diffLabel(altUnitPrice)}
 </span>
 <span style={{ color: '#92400E', fontWeight: 700 }}>مش هيتخصم ولا يتحاسب غير لو العميل وافق</span>
 <button
 type="button"
 onClick={() => setItemAltPicks((prev) => ({ ...prev, [o.id]: { ...(prev[o.id] || {}), [itemKey]: undefined as never } }))}
 style={{ background: '#FFFFFF', color: '#B91C1C', border: '1px solid #FCA5A5', borderRadius: '7px', padding: '3px 10px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
 >
 تغيير
 </button>
 </div>
 );
 }
 return (
 <div style={{ display: 'grid', gap: '6px' }}>
 <input
 type="text"
 value={curAlt}
 onChange={(e) => setItemAlt(o.id, itemKey, e.target.value)}
 placeholder="ابحث في الموسوعة عن البديل بالاسم أو المادة الفعالة..."
 style={{ border: '1px solid #F59E0B', borderRadius: '8px', padding: '6px 10px', fontSize: '0.78rem', background: '#FFFFFF' }}
 />
 {suggestions.map((m) => {
 const altUnitPrice = altUnitPriceOf(m.i, Number(m.p) || 50);
 const sameIngredient = Boolean(original?.g && m.g
 && original.g.trim().toLowerCase() === m.g.trim().toLowerCase());
 return (
 <button
 key={m.i}
 type="button"
 onClick={() => {
 setItemAltPicks((prev) => ({
 ...prev,
 [o.id]: { ...(prev[o.id] || {}), [itemKey]: { medId: m.i, name: m.a || m.n, boxPrice: Number(m.p) || 50, ingredient: m.g || '', form: m.f || '', route: m.r || '', strength: m.s || '' } },
 }));
 setItemAlt(o.id, itemKey, m.a || m.n);
 }}
 style={{ textAlign: 'start', background: '#FFFFFF', border: '1px solid #FDE68A', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', cursor: 'pointer', display: 'grid', gap: '2px' }}
 >
 <strong style={{ color: '#3A2113' }}>{m.a || m.n}</strong>
 <span style={{ color: '#92400E', fontWeight: 700 }}>
 {m.g ? `المادة الفعالة: ${m.g}${sameIngredient ? ' — نفس مادة الأصلي' : ''} • التركيز: ${m.s} • الشكل: ${m.f} • الطريقة: ${m.r} • ` : ''}
 {altUnitPrice} ج.م/{COMMERCE_UNIT_LABELS[it.unit]} بدل {it.unitPrice} ج.م — {diffLabel(altUnitPrice)}
 </span>
 </button>
 );
 })}
 {curAlt.trim().length >= 2 && suggestions.length === 0 && (
 <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#92400E' }}>
 مفيش بديل مطابق تمامًا (نفس المادة والتركيز والشكل وطريقة الاستعمال) في نتائج البحث — جرّب اسم تاني أو علّم الصنف غير متوفر.
 </div>
 )}
 </div>
 );
 })()}
 </div>
 );
 })}
 </div>

 {(o.customItems || []).length > 0 && (
 <div style={{ display: 'grid', gap: '6px' }}>
 {(o.customItems || []).map((line) => {
 const curAvail = customAvailDrafts[o.id]?.[line.customId]
 || (line.availability === 'unavailable' ? 'unavailable' : 'available');
 const editable = ['pending', 'seen'].includes(o.status) && line.pricingStatus === 'pending_pharmacy';
 return (
 <div key={line.customId} style={{ display: 'grid', gap: '6px', padding: '8px 10px', borderRadius: '10px', background: curAvail === 'unavailable' && !editable ? '#FEF2F2' : '#FFFBEB', border: '1px solid #FDE68A' }}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 800, color: '#3A2113' }}>
 <span>{line.name} ({line.qty}) — طلب خاص{line.note ? ` — ${line.note}` : ''}</span>
 <span style={{ color: '#92400E' }}>
 {line.pricingStatus === 'priced' && line.unitPrice != null
 ? `اتسعّر ${line.unitPrice} ج.م للوحدة`
 : line.pricingStatus === 'rejected'
 ? 'اعتذرت عن البند ده'
 : 'لسه من غير سعر'}
 </span>
 </div>
 {editable && (
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
 <label style={{ fontSize: '0.78rem', fontWeight: 800, color: '#92400E' }}>
 سعر الوحدة (ج.م):
 <input
 type="number" min="0" step="0.5" inputMode="decimal"
 value={customPriceDrafts[o.id]?.[line.customId] || ''}
 disabled={curAvail === 'unavailable'}
 onChange={(e) => setCustomPriceDrafts((prev) => ({ ...prev, [o.id]: { ...(prev[o.id] || {}), [line.customId]: e.target.value } }))}
 placeholder="حط السعر"
 style={{ marginInlineStart: '6px', width: '110px', border: '1px solid #F59E0B', borderRadius: '8px', padding: '6px 9px', fontSize: '0.82rem', fontWeight: 800, background: '#FFFFFF' }}
 />
 </label>
 <button
 type="button"
 onClick={() => setCustomAvailDrafts((prev) => ({ ...prev, [o.id]: { ...(prev[o.id] || {}), [line.customId]: curAvail === 'unavailable' ? 'available' : 'unavailable' } }))}
 style={{ border: '1.5px solid #FCA5A5', background: curAvail === 'unavailable' ? '#DC2626' : '#FFFFFF', color: curAvail === 'unavailable' ? '#FFFFFF' : '#B91C1C', borderRadius: '8px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
 >
 {curAvail === 'unavailable' ? 'رجّع البند' : 'اعتذر عن البند ده'}
 </button>
 <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#92400E' }}>
 العميل هيوافق على الإجمالي النهائي قبل الدفع، والبند ده ما بيخصمش مخزون كتالوج.
 </span>
 </div>
 )}
 </div>
 );
 })}
 </div>
 )}

 {/* Contact & Privacy Box */}
 <div style={{ fontSize: '0.78rem', fontWeight: 700, padding: '8px 12px', borderRadius: '10px', background: o.locationRevealed ? '#FBF3E9': '#FBF3E9', color: o.locationRevealed ? '#3A2113': '#6B4E36', border: '1px solid #F9E4D8'}}>
 {(() => {
 const oc = state.orderContacts?.[o.id];
 const phone = oc?.phone || o.savedPhone || '';
 const address = oc?.address || o.savedAddress || '';
 if (!o.locationRevealed) {
 return 'بيانات العميل (الموبايل والعنوان) بتظهر هنا أوتوماتيك أول ما تأكد الطلب — لحد ساعتها مخفية على السيرفر نفسه، مش على الشاشة بس.';
 }
 if (!phone && !address) {
 return 'الطلب قديم وبيانات العميل متسجلة على مستند الطلب القديم — لو مش ظاهرة، اطلبها من العميل في المحادثة.';
 }
 return `العنوان والرقم: ${address} — موبايل: ${phone}`;
 })()}
 </div>

 {(() => {
 const c = (state.couriers || []).find((x) => x.id === o.courierId);
 const cName = o.courierName || c?.name || '';
 const cPhone = o.courierPhone || c?.phone || '';
 if (!cName && o.status !== 'picked_up'&& o.status !== 'delivered'&& o.status !== 'partial_return') return null;
 return (
 <div style={{ fontSize: '0.78rem', fontWeight: 700, padding: '8px 12px', borderRadius: '10px', background: '#FBF3E9', color: '#5C3420', border: '1px solid #F9E4D8'}}>
 {cName
 ? `المندوب: ${cName}${cPhone ? `— ${cPhone}`: ''}`
 : o.deliveredBy === 'pharmacy'
 ? 'التسليم: الصيدلية — من غير مندوب.'
 : 'التوصيل: الصيدلية — من غير مندوب.'}
 </div>
 );
 })()}

 {(o.prescriptionReviewRequired || o.items.some((it) => it.rxRequired)) && !o.prescriptionVerifiedAt && ['pending', 'seen'].includes(o.status) && (
 <div style={{ border: '1px solid #FCA5A5', background: '#FFF7F7', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px'}}>
 <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#991B1B'}}>
 الطلب فيه أصناف محتاجة روشتة — القبول مقفول لحد ما تراجع روشتة صالحة وتسجل المراجعة
 </div>
 <button
 type="button"
 disabled={flowBusyOrderIds.has(o.id)}
 onClick={() => void verifyPrescription(o.id)}
 style={{ justifySelf: 'start', background: '#B91C1C', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer'}}
 >
 راجعت الروشتة — تسجيل المراجعة
 </button>
 </div>
 )}

 {o.status === 'awaiting_customer'&& (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A'}}>
 الطلب اتبعت للعميل عشان يوافق على المتوفر — لو رفض، الطلب بيتقفل والمخزون بيرجع تلقائيًا للرف.
 </div>
 )}

 {/* The one pharmacy cancel the rules allow: an offer the patient has not answered yet. */}
 {o.status === 'awaiting_customer'&& (
 <div style={{ border: '1px solid #FCA5A5', background: '#FFF7F7', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px'}}>
 <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#991B1B'}}>
 إلغاء الطلب قبل ما العميل يرد
 </div>
 <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#7F1D1D'}}>
 المخزون اللي اتخصم وقت التجهيز بيرجع للرف على السيرفر، حتى لو محدش فاتح التطبيق بعد كده.
 </div>
 {cancellingOrderId === o.id ? (
 <div style={{ display: 'grid', gap: '6px'}}>
 <input
 type="text"
 value={cancelReasonDrafts[o.id] || ''}
 onChange={(e) => setCancelReasonDrafts((prev) => ({ ...prev, [o.id]: e.target.value }))}
 placeholder="سبب الإلغاء (بيظهر للعميل)..."
 style={{ border: '1px solid #FCA5A5', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', background: '#FFFFFF' }}
 />
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center'}}>
 <button
 type="button"
 disabled={flowBusyOrderIds.has(o.id)}
 onClick={() => void cancelAwaitingCustomerOrder(o.id)}
 style={{ background: '#DC2626', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer'}}
 >
 تأكيد إلغاء الطلب
 </button>
 <button
 type="button"
 onClick={() => setCancellingOrderId(null)}
 style={{ background: '#FFFFFF', color: '#5C3420', border: '1px solid #F3C6A5', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer'}}
 >
 رجوع
 </button>
 </div>
 </div>
 ) : (
 <button
 type="button"
 onClick={() => setCancellingOrderId(o.id)}
 style={{ justifySelf: 'start', background: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer'}}
 >
 إلغاء الطلب
 </button>
 )}
 </div>
 )}

 {o.customerApproval === 'approved'&& o.status !== 'awaiting_customer'&& (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#FBF3E9', color: '#3A2113', border: '1px solid #F3C6A5'}}>
 العميل وافق على المتوفر — جاهز للتسليم للمندوب.
 </div>
 )}

 {o.returnRequest?.state === 'pending'&& (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#FFF7ED', color: '#9A3412', border: '1px solid #FDBA74'}}>
 العميل بلّغ إن الطلب ما وصلوش: {o.returnRequest.reason} — راجع وسجّل المرتجع لو الطلب فعلًا ما اتسلمش.
 </div>
 )}

 {['ready', 'partial_ready', 'picked_up', 'delivered', 'partial_return'].includes(o.status) && (
 <div style={{ border: '1px solid #F9E4D8', background: '#FBF3E9', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px'}}>
 <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#84301A'}}>
 مرتجع / العميل لم يستلم
 </div>
 <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#84301A'}}>
 تسجيل المرتجع بيرجّع الأصناف المخصومة للرف على السيرفر مرة واحدة، والسبب بيظهر للعميل.
 </div>
 {returningOrderId === o.id ? (
 <div style={{ display: 'grid', gap: '6px'}}>
 <input
 type="text"
 value={returnReasonDrafts[o.id] || ''}
 onChange={(e) => setReturnReasonDrafts((prev) => ({ ...prev, [o.id]: e.target.value }))}
 placeholder="سبب المرتجع (بيظهر للعميل)..."
 style={{ border: '1px solid #F3C6A5', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', background: '#FFFFFF' }}
 />
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 <button
 type="button"
 disabled={flowBusyOrderIds.has(o.id)}
 onClick={() => void confirmPharmacyReturn(o.id)}
 style={{ background: '#B84A26', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer' }}
 >
 تأكيد المرتجع ورجوع المخزون
 </button>
 <button
 type="button"
 onClick={() => setReturningOrderId(null)}
 style={{ background: '#FFFFFF', color: '#5C3420', border: '1px solid #F3C6A5', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
 >
 رجوع
 </button>
 </div>
 </div>
 ) : (
 <button
 type="button"
 onClick={() => setReturningOrderId(o.id)}
 style={{ justifySelf: 'start', background: '#FBF3E9', color: '#84301A', border: '1.5px solid #F3C6A5', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer' }}
 >
 مرتجع / العميل لم يستلم
 </button>
 )}
 </div>
 )}

 {/* Delivery without a courier: any pharmacy member can hand the order over. */}
 {(o.status === 'ready'|| o.status === 'partial_ready'|| o.status === 'picked_up') && (
 <div style={{ border: '1px solid #F3C6A5', background: '#FBF3E9', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px'}}>
 <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#3A2113'}}>
 تسليم من الصيدلية نفسها — مش لازم مندوب
 </div>
 {(() => {
 const pay = orderPaymentOf(o);
 const dispatchBlocked = o.status !== 'picked_up'
 && pay.method !== 'cash' && pay.status !== 'receipt_confirmed';
 return dispatchBlocked ? (
 <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#92400E', lineHeight: 1.7 }}>
 الطلب ده دفع تحويل، ومش هيخرج للتوصيل غير بعد تأكيد استلام المبلغ من صورة إثبات التحويل فوق.
 </div>
 ) : null;
 })()}
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 {o.status !== 'picked_up'&& (() => {
 const pay = orderPaymentOf(o);
 const dispatchBlocked = pay.method !== 'cash' && pay.status !== 'receipt_confirmed';
 return (
 <button
 type="button"
 disabled={dispatchBlocked}
 onClick={() => {
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((x) =>
 x.id === o.id ? { ...x, status: 'picked_up', pickedUpAt: now, updatedAt: now } : x
 ),
 }));
 notify('الطلب اتسجل «مع موظف الصيدلية» — في الطريق للعميل');
 }}
 style={{ background: dispatchBlocked ? '#F9E4D8' : '#3A2113', color: dispatchBlocked ? '#7A5C44' : '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '0.76rem', fontWeight: 800, cursor: dispatchBlocked ? 'not-allowed' : 'pointer'}}
 >
 استلمه موظف الصيدلية
 </button>
 );
 })()}
 {(() => {
 const pay = orderPaymentOf(o);
 const dispatchBlocked = o.status !== 'picked_up'
 && pay.method !== 'cash' && pay.status !== 'receipt_confirmed';
 return (
 <button
 type="button"
 disabled={dispatchBlocked}
 onClick={() => {
 const now = Date.now();
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((x) =>
 x.id === o.id
 ? { ...x, status: 'delivered', deliveredAt: now, deliveredBy: 'pharmacy', updatedAt: now }
 : x
 ),
 }));
 notify('تم تسجيل التسليم للعميل — الطلب راح للأرشيف');
 }}
 style={{ background: dispatchBlocked ? '#F9E4D8' : '#84301A', color: dispatchBlocked ? '#7A5C44' : '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '0.76rem', fontWeight: 800, cursor: dispatchBlocked ? 'not-allowed' : 'pointer'}}
 >
 تم التسليم للعميل
 </button>
 );
 })()}
 </div>
 <div style={{ fontSize: '0.72rem', color: '#6B4E36', fontWeight: 700 }}>
 التسليم بيتسجل باسم الصيدلية، ومش بيحتاج حساب مندوب ولا ربط uid.
 </div>
 </div>
 )}

 {/* Courier assignment + live delivery state */}
 <div style={{ border: '1px solid #F9E4D8', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px', background: '#FBF3E9'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px'}}>
 <span style={{ fontSize: '0.78rem', fontWeight: 900, color: '#3A2113'}}>المندوب المسؤول عن التوصيل</span>
 <span
 style={{
 fontSize: '0.72rem',
 fontWeight: 800,
 padding: '3px 8px',
 borderRadius: '7px',
 background: !assignedCourier
 ? '#FEF3C7'
 : o.status === 'picked_up'
 ? '#F9E4D8'
 : o.status === 'delivered'|| o.status === 'partial_return'|| o.status === 'returned'
 ? '#D1FAE5'
 : '#F9E4D8',
 color: !assignedCourier
 ? '#92400E'
 : o.status === 'picked_up'
 ? '#5C3420'
 : o.status === 'delivered'|| o.status === 'partial_return'|| o.status === 'returned'
 ? '#3A2113'
 : '#5C3420',
 }}
 >
 {courierStateLabel}
 </span>
 </div>

 {assignedCourier ? (
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <div style={{ fontWeight: 800, fontSize: '0.84rem', color: '#3A2113'}}>{assignedCourier.name}</div>
 <div style={{ fontSize: '0.76rem', color: '#84301A', fontWeight: 700 }} dir="ltr">
 {assignedCourier.phone}
 </div>
 <div style={{ fontSize: '0.74rem', color: '#7A5C44'}}>{assignedCourier.area}</div>
 </div>
 <button
 type="button"
 onClick={() => setCourierEditingId(courierEditingId === o.id ? null : o.id)}
 style={{ background: '#FFFFFF', color: '#3A2113', border: '1px solid #F3C6A5', borderRadius: '9px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
 >
 {courierEditingId === o.id ? 'إلغاء': 'تغيير المندوب'}
 </button>
 </div>
 ) : (
 <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#B45309'}}>
 المندوب اختياري: لو التوصيل بمناديب عيّن واحد، أو سلّم الطلب من الصيدلية نفسها.
 </div>
 )}

 {(!assignedCourier || courierEditingId === o.id) &&
 (myCouriers.length === 0 ? (
 <span style={{ fontSize: '0.76rem', color: '#7A5C44'}}>أضف مندوب من تاب «المناديب» الأول.</span>
 ) : (
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center'}}>
 <SmartChoiceSelect
 value={courierPick[o.id] || assignedCourier?.id || myCouriers[0].id}
 onChange={(v) => setCourierPick((prev) => ({ ...prev, [o.id]: v }))}
 modalTitle="اختر المندوب"
 options={myCouriers.map((c) => ({ value: c.id, label: `${c.name} — ${c.area}` }))}
 />
 <button
 type="button"
 onClick={() => assignCourierToOrder(o.id, courierPick[o.id] || assignedCourier?.id || myCouriers[0].id)}
 style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '7px 16px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer'}}
 >
 تعيين
 </button>
 </div>
 ))}
 </div>

 {o.returnNote && (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#FBF3E9', color: '#84301A', border: '1px solid #F9E4D8'}}>
 مرتجع ورجع للمخزون: {o.returnNote}
 </div>
 )}

 {o.status === 'rejected'&& o.rejectionReason && (
 <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA'}}>
 سبب الاعتذار: {o.rejectionReason}
 </div>
 )}

 {/* Multi-Response Action Buttons */}
 {o.status === 'pending'&& (
 <div style={{ display: 'grid', gap: '8px'}}>
 {acceptErrors[o.id] && (
 <div
 role="alert"
 style={{ background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA', borderRadius: '10px', padding: '10px 12px', fontSize: '0.8rem', fontWeight: 800 }}
 >
 {acceptErrors[o.id]}
 </div>
 )}
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 <button
 type="button"
 disabled={acceptingOrderIds.has(o.id)}
 onClick={() => void approveAndRevealOrder(o.id, 'full')}
 style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: acceptingOrderIds.has(o.id) ? 'wait' : 'pointer', opacity: acceptingOrderIds.has(o.id) ? 0.65 : 1 }}
 >
 <Icon name="check"size={15} style={{ verticalAlign: "-0.15em"}} /> {acceptingOrderIds.has(o.id) ? 'جاري التأكيد وخصم المخزون…' : 'تأكيد وتجهيز الطلب بالكامل'}
 </button>
 <button
 type="button"
 disabled={acceptingOrderIds.has(o.id)}
 onClick={() => void approveAndRevealOrder(o.id, 'partial')}
 style={{
 background: hasUnavailableOrAlt ? '#D97706': '#FFFBEB',
 color: hasUnavailableOrAlt ? '#FFFFFF': '#92400E',
 border: '1.5px solid #F59E0B',
 borderRadius: '10px',
 padding: '9px 14px',
 fontWeight: 800,
 fontSize: '0.8rem',
 cursor: acceptingOrderIds.has(o.id) ? 'wait' : 'pointer',
 opacity: acceptingOrderIds.has(o.id) ? 0.65 : 1,
 }}
 >
 {acceptingOrderIds.has(o.id) ? 'جاري التأكيد وخصم المخزون…' : 'تجهيز المتوفر فقط (إبلاغ بالنواقص)'}
 </button>
 <button
 type="button"
 onClick={() => setRejectingOrderId(rejectingOrderId === o.id ? null : o.id)}
 style={{ background: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer'}}
 >
 رفض / اعتذار عن الطلب
 </button>
 </div>

 {rejectingOrderId === o.id && (
 <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px'}}>
 <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#991B1B'}}>اختر أو اكتب سبب الاعتذار للمريض:</div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 {[
 'الدواء غير متوفر حالياً بالصيدلية',
 'العنوان خارج نطاق التوصيل حالياً',
 'الصيدلية مغلقة حالياً',
 ].map((preset) => (
 <button
 key={preset}
 type="button"
 onClick={() => setRejectReasonDraft(preset)}
 style={{
 padding: '4px 10px',
 borderRadius: '999px',
 border: rejectReasonDraft === preset ? '1.5px solid #DC2626': '1px solid #FECACA',
 background: rejectReasonDraft === preset ? '#DC2626': '#FFFFFF',
 color: rejectReasonDraft === preset ? '#FFFFFF': '#991B1B',
 fontSize: '0.72rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 {preset}
 </button>
 ))}
 </div>
 <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
 <input
 type="text"
 value={rejectReasonDraft}
 onChange={(e) => setRejectReasonDraft(e.target.value)}
 placeholder="سبب مخصص..."
 style={{ flex: 1, minWidth: '180px', border: '1px solid #FCA5A5', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem'}}
 />
 <button
 type="button"
 onClick={() => rejectOrder(o.id, rejectReasonDraft)}
 style={{ background: '#DC2626', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer'}}
 >
 تأكيد الرفض
 </button>
 </div>
 </div>
 )}
 </div>
 )}

 {/* Private Encrypted 24h Auto-Expiring Chat Drawer */}
 {isChatOpen && (
 <div style={{ background: '#241610', color: '#FBF3E9', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px', border: '1px solid #3A2113'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px', borderBottom: '1px solid #3A2113', paddingBottom: '8px'}}>
 <div>
 <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#B84A26'}}>
 محادثة خاصة مع {o.patientName}
 </div>
 <div style={{ fontSize: '0.7rem', color: '#A98A6D'}}>
 يُحذف محتواها من الخادم بعد 24 ساعة من آخر رسالة (متبقي ~{hoursLeft} ساعة)
 </div>
 </div>
 <button
 type="button"
 onClick={() => clearPrivateOrderChat(o.id)}
 style={{ background: 'rgba(239,68,68,0.15)', color: '#FCA5A5', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer'}}
 >
 مسح المحادثة 
 </button>
 </div>

 <div style={{ display: 'grid', gap: '6px', maxHeight: '220px', overflowY: 'auto', padding: '2px'}}>
 {visibleChat.length === 0 ? (
 <div style={{ fontSize: '0.76rem', color: '#A98A6D', textAlign: 'center', padding: '10px'}}>
 لا توجد رسائل نشطة حالياً — ابدأ محادثة خاصة مع المريض هنا.
 </div>
 ) : (
 visibleChat.map((m, idx) => (
 <div
 key={m.id || idx}
 style={{
 justifySelf: m.sender === 'pharmacist'? 'start': 'end',
 maxWidth: '88%',
 padding: '7px 10px',
 borderRadius: '10px',
 fontSize: '0.78rem',
 background: m.sender === 'pharmacist'? '#84301A': '#3A2113',
 color: '#FFFFFF',
 }}
 >
 <div style={{ fontSize: '0.68rem', opacity: 0.8, marginBottom: '2px', fontWeight: 700 }}>
 {m.sender === 'pharmacist'? 'الصيدلية': o.patientName} • {m.time}
 </div>
 <div>{m.text}</div>
 </div>
 ))
 )}
 </div>

 <div style={{ display: 'flex', gap: '6px'}}>
 <input
 type="text"
 value={orderChatInputs[o.id] || ''}
 onChange={(e) => setOrderChatInputs((prev) => ({ ...prev, [o.id]: e.target.value }))}
 onKeyDown={(e) => {
 if (e.key === 'Enter') sendPrivateOrderMessage(o.id);
 }}
 placeholder="اكتب رسالة خاصة للمريض..."
 style={{ flex: 1, border: '1px solid #5C3420', background: '#3A2113', color: '#FFFFFF', borderRadius: '9px', padding: '7px 10px', fontSize: '0.78rem'}}
 />
 <button
 type="button"
 onClick={() => sendPrivateOrderMessage(o.id)}
 style={{ background: '#84301A', color: '#052E16', border: 'none', borderRadius: '9px', padding: '7px 14px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer'}}
 >
 إرسال
 </button>
 </div>
 </div>
 )}
 </div>
 );
 })
 )}

 {archivedOrders.length > 0 && (
 <details style={{ background: '#FBF3E9', border: '1px solid #F9E4D8', borderRadius: '14px', padding: '10px 12px'}}>
 <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: '0.86rem', color: '#5C3420'}}> الأرشيف ({archivedOrders.length})</summary>
 <div style={{ display: 'grid', gap: '8px', marginTop: '10px'}}>
 {archivedOrders.map((o) => {
 const archiveLabel: Record<string, string> = {
 delivered: 'تم التوصيل',
 rejected: 'تم الاعتذار',
 returned: 'مرتجع',
 partial_return: 'مرتجع جزئي',
 partial_ready: 'مكتمل بنواقص',
 customer_declined: 'رفض العميل',
 cancelled: 'ملغي — رجع للمخزون',
 };
 return (
 <div key={o.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', background: '#FFFFFF', border: '1px solid #F9E4D8', borderRadius: '10px', padding: '9px 12px', fontSize: '0.78rem', color: '#6B4E36'}}>
 <span style={{ fontWeight: 800, color: '#3A2113'}}>{o.patientName}</span>
 <span>({o.id})</span>
 <span>{o.collectedCash} ج.م</span>
 <span>{archiveLabel[o.status] || o.status}</span>
 <span>{o.archivedAt ? new Date(o.archivedAt).toLocaleDateString('ar-EG') : o.time}</span>
 {o.returnNote && (
 <span style={{ flexBasis: '100%', color: '#84301A', fontWeight: 700 }}>
 مرتجع رجع للمخزون: {o.returnNote}
 </span>
 )}
 {o.status === 'rejected'&& o.rejectionReason && (
 <span style={{ flexBasis: '100%', color: '#991B1B', fontWeight: 700 }}>
 سبب الاعتذار: {o.rejectionReason}
 </span>
 )}
 {o.status === 'cancelled'&& (o.cancelReason || o.rejectionReason) && (
 <span style={{ flexBasis: '100%', color: '#5C3420', fontWeight: 700 }}>
 سبب الإلغاء: {o.cancelReason || o.rejectionReason}
 </span>
 )}
 </div>
 );
 })}
 </div>
 </details>
 )}
 </div>
 )}

 {tab === 'couriers'&& (
 <div style={{ display: 'grid', gap: '14px'}}>
 <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #F3C6A5', display: 'grid', gap: '10px'}}>
 <strong style={{ fontSize: '0.88rem', color: '#3A2113'}}>إضافة مندوب توصيل جديد لصيدليتك</strong>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px'}}>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#5C3420'}}>
 <span>اسم المندوب</span>
 <input type="text"value={newCurName} onChange={(e) => setNewCurName(e.target.value)} placeholder="اكتب اسم المندوب"style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%'}} />
 </label>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#5C3420'}}>
 <span>رقم موبايل المندوب</span>
 <input type="tel"dir="ltr"value={newCurPhone} onChange={(e) => setNewCurPhone(e.target.value)} placeholder="أدخل رقم الموبايل"style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%'}} />
 </label>
 <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#5C3420'}}>
 <span>منطقة التوصيل</span>
 <input type="text"value={newCurArea} onChange={(e) => setNewCurArea(e.target.value)} placeholder="نطاق التغطية"style={{ border: '1.5px solid #F3C6A5', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%'}} />
 </label>
 </div>
 <button
 type="button"
 onClick={() => {
 if (!newCurName.trim() || !newCurPhone.trim()) return;
 updateState((prev) => ({
 ...prev,
 couriers: [
 ...prev.couriers,
 { id: `cur-${Date.now()}`, pharmacyId: ph.id, name: newCurName.trim(), phone: newCurPhone.trim(), area: newCurArea.trim() || ph.city, active: true },
 ],
 }));
 setNewCurName('');
 setNewCurPhone('');
 setNewCurArea('');
 notify('تمت إضافة المندوب لقائمة الصيدلية بنجاح');
 }}
 style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer', width: 'fit-content'}}
 >
 إضافة المندوب
 </button>
 </div>
 {myCouriers.length === 0 ? (
 <div style={{ padding: '18px', textAlign: 'center', color: '#7A5C44', fontWeight: 700, background: '#FFFFFF', borderRadius: '12px', border: '1px solid #F9E4D8'}}>
 لا يوجد مناديب مضافون بعد.
 </div>
 ) : (
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px'}}>
 {myCouriers.map((c) => (
 <div key={c.id} style={{ background: '#FFFFFF', padding: '12px', borderRadius: '12px', border: '1px solid #F9E4D8', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <div style={{ fontWeight: 800, fontSize: '0.88rem'}}>{c.name}</div>
 <div style={{ fontSize: '0.8rem', color: '#84301A', fontWeight: 700 }} dir="ltr">{c.phone}</div>
 <div style={{ fontSize: '0.76rem', color: '#7A5C44'}}>{c.area}</div>
 </div>
 <button
 type="button"
 onClick={() => {
 updateState((prev) => ({
 ...prev,
 couriers: (prev.couriers || []).filter((x) => x.id !== c.id),
 }));
 notify(`تم حذف المندوب ${c.name}`);
 }}
 style={{ background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA', borderRadius: '8px', padding: '5px 10px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer'}}
 >
 حذف 
 </button>
 </div>
 ))}
 </div>
 )}
 </div>
 )}

 {tab === 'reports'&& (
 <PharmacyReports
 report={salesReport}
 range={reportRange}
 onRange={setReportRange}
 onExport={() => {
 downloadReportCsv(
 ph.name,
 buildReportCsv(myOrders, ph.id, reportRange, {
 courierNames: Object.fromEntries((myCouriers || []).map((c) => [c.id, c.name])),
 })
 );
 notify(`تم تصدير تقرير ${salesReport.rangeLabel} — ${salesReport.deliveredOrders} طلب اتسلم`);
 }}
 />
 )}

 {tab === 'stock'&& (
 <div style={{ display: 'grid', gap: '14px'}}>
 <div style={{ background: 'linear-gradient(135deg, #241610 0%, #5C3420 100%)', color: '#FFFFFF', padding: '14px', borderRadius: '14px', display: 'grid', gap: '8px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <strong style={{ fontSize: '0.9rem', color: '#D97B4F'}}> استيراد مخزون الصيدلية بالكامل من شيت Excel أو CSV</strong>
 <div style={{ fontSize: '0.75rem', color: '#F3C6A5'}}>
 السيستم بيفك ملف الـ .xlsx أو .csv تلقائياً على جهازك ويطابق الباركود والأسماء مع موسوعة دوايا ويغذّي «مركز القرارات الذكي» فوراً.
 </div>
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 <button
 type="button"
 onClick={() => downloadPharmacyStockTemplateCsv('pharmacy')}
 style={{ background: 'rgba(255,255,255,0.14)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.35)', borderRadius: '9px', padding: '6px 12px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer'}}
 >
 نموذج شيت
 </button>
 <button
 type="button"
 onClick={() => {
 const exportRows = myInventoryEntries.map(([medId, st]) => {
 const meta = medNameById[medId];
 const rule = (state.unitRules && state.unitRules[ph.id]?.[medId]) || undefined;
 const tabsPerBox = Math.max(1, (rule?.stripsPerBox || 2) * (rule?.tabsPerStrip || 10));
 const boxes = Math.round((((st.shelfUnits || 0) / tabsPerBox) + (st.warehouseBoxes || 0)) * 10) / 10;
 return {
 medName: meta?.name || medId,
 boxes,
 expiryDate: st.expiryDate,
 costPrice: st.costPrice,
 publicPrice: rule?.boxPrice || meta?.price,
 minShelfBoxes: st.minShelfBoxes,
 dailyVelocity: st.dailyVelocity,
 };
 });
 exportPharmacyStockCsv(ph.name, exportRows);
 notify(`تم تصدير ${exportRows.length} صنف إلى ملف Excel/CSV بنجاح`);
 }}
 style={{ background: 'rgba(184, 74, 38, 0.2)', color: '#F3C6A5', border: '1px solid rgba(184, 74, 38, 0.45)', borderRadius: '9px', padding: '6px 12px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer'}}
 >
 تصدير المخزون الحالي
 </button>
 </div>
 </div>
 <label
 style={{
 display: 'inline-flex',
 alignItems: 'center',
 gap: '8px',
 background: '#84301A',
 color: '#052E16',
 padding: '8px 14px',
 borderRadius: '10px',
 fontWeight: 900,
 fontSize: '0.8rem',
 cursor: 'pointer',
 width: 'fit-content',
 }}
 >
 <span> اختر ملف Excel (.xlsx) أو CSV للاستيراد التلقائي</span>
 <input
 type="file"
 accept=".xlsx,.csv,.tsv,.txt"
 style={{ display: 'none'}}
 onChange={(e) => {
 const f = e.target.files?.[0];
 if (f) void handleBulkStockSheetImport(f);
 e.target.value = '';
 }}
 />
 </label>
 </div>

 {/* Quick Barcode Stock & POS Scanner (USB Scanner + Camera) */}
 <div style={{ background: '#FFFFFF', border: '1.5px solid #F3C6A5', borderRadius: '14px', padding: '12px', display: 'grid', gap: '8px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <strong style={{ fontSize: '0.86rem', color: '#3A2113'}}> مسح الباركود السريع (سكانر USB أو كاميرا الموبايل)</strong>
 <div style={{ display: 'flex', gap: '6px'}}>
 <button
 type="button"
 onClick={() => setBarcodeMode('sell')}
 style={{ padding: '4px 10px', borderRadius: '8px', border: 'none', background: barcodeMode === 'sell'? '#DC2626': '#FBF3E9', color: barcodeMode === 'sell'? '#FFFFFF': '#6B4E36', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer'}}
 >
 − بيع سريع (كاشير)
 </button>
 <button
 type="button"
 onClick={() => setBarcodeMode('receive')}
 style={{ padding: '4px 10px', borderRadius: '8px', border: 'none', background: barcodeMode === 'receive'? '#84301A': '#FBF3E9', color: barcodeMode === 'receive'? '#FFFFFF': '#6B4E36', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer'}}
 >
 + إضافة للمخزون
 </button>
 </div>
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 <input
 type="text"
 dir="ltr"
 value={barcodeInput}
 onChange={(e) => setBarcodeInput(e.target.value)}
 onKeyDown={(e) => {
 if (e.key === 'Enter') applyBarcodeAction(barcodeInput);
 }}
 placeholder="امسح الباركود بسكانر الكمبيوتر أو اكتبه واضغط Enter..."
 style={{ flex: 1, minWidth: '180px', border: '1.5px solid #F3C6A5', borderRadius: '9px', padding: '8px 10px', fontSize: '0.82rem', fontWeight: 700 }}
 />
 <button
 type="button"
 onClick={() => applyBarcodeAction(barcodeInput)}
 style={{ background: '#3A2113', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '8px 14px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer'}}
 >
 تنفيذ
 </button>
 <button
 type="button"
 onClick={() => void toggleCameraBarcodeScanner()}
 style={{ background: cameraScanActive ? '#DC2626': '#FBF3E9', color: cameraScanActive ? '#FFFFFF': '#3A2113', border: '1px solid #84301A', borderRadius: '9px', padding: '8px 12px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer'}}
 >
 {cameraScanActive ? 'إغلاق الكاميرا ': 'فتح الكاميرا'}
 </button>
 </div>
 {cameraScanActive && (
 <div id="dawaya-stock-barcode-reader"style={{ width: '100%', maxWidth: '340px', marginInline: 'auto', borderRadius: '10px', overflow: 'hidden'}} />
 )}
 </div>
 <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #F3C6A5', display: 'grid', gap: '10px'}}>
 <strong style={{ fontSize: '0.86rem'}}>اختيار الدواء للتوريد أو الخصم الأوفلاين</strong>
 {renderRealMedPicker()}
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px'}}>
 <div style={{ display: 'flex', gap: '8px', alignItems: 'center'}}>
 <input type="number"min={1} value={receiveQty} onChange={(e) => setReceiveQty(e.target.value)} style={{ width: '76px', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px', fontWeight: 800 }} />
 <SmartChoiceSelect value={receiveDest} onChange={(v) => setReceiveDest(v as 'shelf'| 'warehouse')} options={[{ value: 'shelf', label: 'للرف'}, { value: 'warehouse', label: 'للمخزن'}]} />
 <button
 type="button"
 disabled={!selectedMedId}
 onClick={() => {
 if (!selectedMedId) return;
 const qty = Number(receiveQty);
 if (!Number.isFinite(qty) || qty <= 0) { notifyError('اكتب كمية توريد أكبر من صفر — ما اتسجلش حاجة.'); return; }
 updateState((prev) => {
 const c = computeUnitPricing(prev, ph.id, selectedMedId, selectedMedPrice);
 const cur = prev.inventories[ph.id]?.[selectedMedId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
 // App-managed entries balance in boxes wherever the receipt lands;
 // main entries keep shelf (tablets) and warehouse (boxes) separate.
 const isApp = 'boxPrice' in cur || 'medName' in cur || 'barcode' in cur || 'rxOnly' in cur;
 const updated = isApp
 ? applyManualStockDeltaTabs(cur as unknown as Record<string, unknown>, qty * c.totalTabs, c.totalTabs)
 : receiveDest === 'shelf'
 ? applyManualStockDeltaTabs(cur as unknown as Record<string, unknown>, qty * c.totalTabs, c.totalTabs)
 : { ...cur, warehouseBoxes: (cur.warehouseBoxes || 0) + qty, outOfStock: false };
 if (!updated) return prev;
 return {
 ...prev,
 inventories: { ...prev.inventories, [ph.id]: { ...(prev.inventories[ph.id] || {}), [selectedMedId]: updated as unknown as typeof cur } },
 stockLedger: {
 ...prev.stockLedger,
 [ph.id]: [{ id: `mv-in-${Date.now()}`, type: 'receive', medName: selectedMedName, delta: `+${qty} علبة`, note: 'توريد جديد', time: 'الآن'}, ...(prev.stockLedger[ph.id] || [])],
 },
 };
 });
 notify(`تم تسجيل توريد +${qty} علبة`);
 }}
 style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.78rem', cursor: selectedMedId ? 'pointer': 'not-allowed', opacity: selectedMedId ? 1 : 0.5 }}
 >
 توريد
 </button>
 </div>

 <div style={{ display: 'flex', gap: '8px', alignItems: 'center'}}>
 <input type="number"min={1} value={offlineQty} onChange={(e) => setOfflineQty(e.target.value)} style={{ width: '76px', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px', fontWeight: 800 }} />
 <button
 type="button"
 disabled={!selectedMedId}
 onClick={() => {
 if (!selectedMedId) return;
 const qty = Number(offlineQty);
 if (!Number.isFinite(qty) || qty <= 0) { notifyError('اكتب كمية بيع أكبر من صفر — ما اتخصمش حاجة.'); return; }
 let applied = false;
 updateState((prev) => {
 const tabs = unitsToBaseTablets(prev, ph.id, selectedMedId, 'strip', qty);
 const boxTabs = unitsToBaseTablets(prev, ph.id, selectedMedId, 'box', 1);
 const cur = prev.inventories[ph.id]?.[selectedMedId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
 // No clamp: selling more strips than the shelf holds is blocked with
 // no ledger row, instead of silently landing on zero.
 const updated = applyManualStockDeltaTabs(cur as unknown as Record<string, unknown>, -tabs, boxTabs, Date.now());
 if (!updated) return prev;
 applied = true;
 return {
 ...prev,
 inventories: { ...prev.inventories, [ph.id]: { ...(prev.inventories[ph.id] || {}), [selectedMedId]: updated as unknown as typeof cur } },
 stockLedger: {
 ...prev.stockLedger,
 [ph.id]: [{ id: `mv-off-${Date.now()}`, type: 'offline', medName: selectedMedName, delta: `-${qty} شريط`, note: 'بيع أوفلاين (كاشير)', time: 'الآن'}, ...(prev.stockLedger[ph.id] || [])],
 },
 };
 });
 if (!applied) { notifyError(`المخزون مش كافي لبيع ${qty} شريط من ${selectedMedName} — ما اتخصمش حاجة.`); return; }
 notify(`تم خصم ${qty} شريط (بيع أوفلاين)`);
 }}
 style={{ flex: 1, background: '#3A2113', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px', fontWeight: 800, fontSize: '0.78rem', cursor: selectedMedId ? 'pointer': 'not-allowed', opacity: selectedMedId ? 1 : 0.5 }}
 >
 خصم بيع أوفلاين (شريط)
 </button>
 </div>
 </div>
 </div>

 {myInventoryEntries.length === 0 ? (
 <div style={{ padding: '20px', textAlign: 'center', color: '#7A5C44', fontWeight: 700, background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F9E4D8'}}>
 لا توجد أصناف مسجلة في جرد صيدليتك بعد — ابحث عن أي دواء بالأعلى وسجّل كميته الواردة.
 </div>
 ) : (
 <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F9E4D8', overflowX: 'auto'}}>
 <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'right'}}>
 <thead>
 <tr style={{ background: '#FBF3E9', borderBottom: '1px solid #F9E4D8'}}>
 <th style={{ padding: '10px'}}>الدواء</th>
 <th style={{ padding: '10px'}}>رصيد الرف الدقيق</th>
 <th style={{ padding: '10px'}}>سعر العلبة للعميل</th>
 <th style={{ padding: '10px'}}>الحالة للعملاء</th>
 </tr>
 </thead>
 <tbody>
 {myInventoryEntries.map(([medId, inv]) => (
 <tr key={medId} style={{ borderBottom: '1px solid #FBF3E9'}}>
 <td style={{ padding: '10px', fontWeight: 800 }}>{medNameById[medId]?.name || medId}</td>
 <td style={{ padding: '10px', fontWeight: 700, color: '#84301A'}}>{formatShelfBreakdown(state, ph.id, medId)}</td>
 <td style={{ padding: '10px', fontWeight: 800 }}>{computeUnitPricing(state, ph.id, medId, medNameById[medId]?.price).boxPrice || 'غير متاح'} ج.م{unifiedPrices && <small style={{ display: 'block', color: '#5C3420'}}>موحّد من الموسوعة</small>}</td>
 <td style={{ padding: '10px'}}>
 <button
 type="button"
 onClick={() =>
 updateState((prev) => {
 const curInv = prev.inventories[ph.id]?.[medId] || inv;
 return {
 ...prev,
 inventories: {
 ...prev.inventories,
 [ph.id]: { ...(prev.inventories[ph.id] || {}), [medId]: { ...curInv, outOfStock: !curInv.outOfStock } },
 },
 };
 })
 }
 style={{ border: 'none', borderRadius: '8px', padding: '5px 10px', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer', background: inv.outOfStock ? '#FFE4E6': '#FBF3E9', color: inv.outOfStock ? '#9F1239': '#3A2113'}}
 >
 {inv.outOfStock ? 'غير متوفر (نقص)': 'متوفر للطلب'}
 </button>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 )}

 {myLedger.length > 0 && (
 <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F9E4D8', padding: '12px', display: 'grid', gap: '6px'}}>
 <strong style={{ fontSize: '0.82rem'}}>آخر حركات المخزون</strong>
 {myLedger.slice(0, 8).map((mv) => (
 <div key={mv.id} style={{ fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '8px', background: '#FBF3E9'}}>
 <span><strong>{mv.medName}</strong> — {mv.note}</span>
 <strong style={{ color: mv.type === 'receive'|| mv.type === 'return'? '#84301A': '#3A2113'}}>{mv.delta}</strong>
 </div>
 ))}
 </div>
 )}
 </div>
 )}

 {tab === 'formula'&& (
 <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F3C6A5', padding: '16px', display: 'grid', gap: '12px'}}>
 {unifiedPrices && <div style={{ padding: '12px', background: '#FBF3E9', color: '#3A2113', borderRadius: '10px', fontWeight: 800 }}>السعر الموحّد شغال: الأسعار من الموسوعة ومقفولة هنا. أسعار صيدليتك القديمة محفوظة.</div>}
 <strong style={{ fontSize: '0.9rem'}}>معادلة التجزئة وزيادة الفرط (الحد الأقصى من الأدمن +{state.maxMarkupCapPct}%)</strong>
 {renderRealMedPicker()}
 {calc && (
 <>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px'}}>
 <div>
 <label style={{ fontSize: '0.74rem', fontWeight: 700 }}>سعر العلبة (ج.م)</label>
 <input
 type="number"
 value={calc.boxPrice}
 disabled={unifiedPrices}
 onChange={(e) => {
 if (unifiedPrices) return;
 const val = Math.max(1, Number(e.target.value) || 1);
 updateState((prev) => ({
 ...prev,
 unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, boxPrice: val } } },
 }));
 }}
 style={{ width: '100%', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px', fontWeight: 800 }}
 />
 </div>
 <div>
 <label style={{ fontSize: '0.74rem', fontWeight: 700, color: calc.markupActive ? '#B45309': '#A98A6D'}}>
 أساس سعر الفرط (حد أقصى {calc.maxAllowedBase})
 </label>
 <input
 type="number"
 disabled={!calc.markupActive}
 value={calc.looseBoxBase}
 onChange={(e) => {
 const val = Math.max(calc.boxPrice, Number(e.target.value) || calc.boxPrice);
 updateState((prev) => ({
 ...prev,
 unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, looseBoxBase: val } } },
 }));
 }}
 style={{ width: '100%', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px', fontWeight: 800, background: calc.markupActive ? '#FFFBEB': '#FBF3E9'}}
 />
 </div>
 <div>
 <label style={{ fontSize: '0.74rem', fontWeight: 700 }}>عدد الشرائط</label>
 <input
 type="number"
 value={calc.stripsPerBox}
 onChange={(e) => {
 const val = Math.max(1, Number(e.target.value) || 1);
 updateState((prev) => ({
 ...prev,
 unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, stripsPerBox: val } } },
 }));
 }}
 style={{ width: '100%', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px', fontWeight: 800 }}
 />
 </div>
 <div>
 <label style={{ fontSize: '0.74rem', fontWeight: 700 }}>حبوب في الشريط</label>
 <input
 type="number"
 value={calc.tabsPerStrip}
 onChange={(e) => {
 const val = Math.max(1, Number(e.target.value) || 1);
 updateState((prev) => ({
 ...prev,
 unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, tabsPerStrip: val } } },
 }));
 }}
 style={{ width: '100%', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px', fontWeight: 800 }}
 />
 </div>
 </div>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', background: '#3A2113', color: '#FFFFFF', padding: '14px', borderRadius: '14px', textAlign: 'center'}}>
 <div><div style={{ fontSize: '0.72rem', color: '#F3C6A5'}}>العلبة</div><strong>{calc.boxPrice} ج.م</strong></div>
 <div><div style={{ fontSize: '0.72rem', color: '#F3C6A5'}}>الشريط</div><strong style={{ color: '#D97B4F'}}>{calc.stripPrice} ج.م</strong></div>
 <div><div style={{ fontSize: '0.72rem', color: '#F3C6A5'}}>الحباية</div><strong style={{ color: '#D97B4F'}}>{calc.tabletPrice} ج.م</strong></div>
 </div>
 </>
 )}
 </div>
 )}

 {tab === 'coupons'&& (
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px'}}>
 <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #F9E4D8', display: 'grid', gap: '8px'}}>
 <strong style={{ fontSize: '0.86rem'}}>إنشاء كود خصم خاص بصيدليتك</strong>
 <div style={{ display: 'grid', gridTemplateColumns: '1fr 70px 70px', gap: '6px'}}>
 <input type="text"value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder="الكود"style={{ border: '1px solid #F3C6A5', borderRadius: '8px', padding: '7px', fontWeight: 800 }} />
 <input type="number"value={promoPct} onChange={(e) => setPromoPct(e.target.value)} placeholder="%"style={{ border: '1px solid #F3C6A5', borderRadius: '8px', padding: '7px', fontWeight: 800 }} />
 <input type="number"value={promoMax} onChange={(e) => setPromoMax(e.target.value)} placeholder="حد"style={{ border: '1px solid #F3C6A5', borderRadius: '8px', padding: '7px', fontWeight: 800 }} />
 </div>
 <button
 type="button"
 onClick={() => {
 if (!promoCode.trim()) return;
 updateState((prev) => ({
 ...prev,
 promoCodes: [...prev.promoCodes, { code: promoCode.trim(), scope: ph.id, ownerLabel: ph.name, discountPct: Math.max(1, Number(promoPct) || 10), maxUsesPerUser: Math.max(1, Number(promoMax) || 1), usedCount: 0, active: true }],
 }));
 setPromoCode('');
 notify('تم إنشاء كود الخصم الخاص بصيدليتك');
 }}
 style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer'}}
 >
 إنشاء الكود
 </button>
 {myPromos.map((p) => (
 <div key={p.code} style={{ fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: '#FBF3E9', borderRadius: '8px'}}>
 <strong>{p.code} ({p.discountPct}%)</strong>
 <span>حد {p.maxUsesPerUser} مرة/عميل</span>
 </div>
 ))}
 </div>

 <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #F9E4D8', display: 'grid', gap: '8px', alignContent: 'start'}}>
 <strong style={{ fontSize: '0.86rem'}}>إرسال رسالة كود خصم للعملاء الدائمين (VIP)</strong>
 <button
 type="button"
 disabled={myPromos.length === 0}
 onClick={() => {
 const code = myPromos[0]?.code;
 if (!code) return;
 updateState((prev) => ({
 ...prev,
 customerInbox: [{ id: `msg-${Date.now()}`, from: ph.name, title: 'هدية خاصة لعميلنا الدائم', body: `استخدم الكود ${code} في طلبك القادم من ${ph.name}.`, code, time: 'الآن', read: false }, ...prev.customerInbox],
 }));
 notify(`تم إرسال رسالة الكود ${code} إلى صندوق رسائل العملاء`);
 }}
 style={{ background: myPromos.length > 0 ? '#3A2113': '#F3C6A5', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.8rem', cursor: myPromos.length > 0 ? 'pointer': 'not-allowed'}}
 >
 {myPromos.length > 0 ? `إرسال الكود (${myPromos[0].code}) للعميل الدائم`: 'أنشئ كود خصم أولاً للإرسال'}
 </button>
 </div>
 </div>
 )}

 {tab === 'rx_chat'&& (
 <div style={{ display: 'grid', gap: '12px'}}>
 {myRxThreads.length === 0 ? (
 <div style={{ padding: '24px', textAlign: 'center', color: '#7A5C44', fontWeight: 700, background: '#FFFFFF', borderRadius: '14px', border: '1px solid #F9E4D8'}}>
 لا توجد روشتات أو رسائل واردة من العملاء لصيدليتك حالياً.
 </div>
 ) : (
 myRxThreads.map((th) => {
 const replyVal = rxReplyDrafts[th.id] || '';
 const quoteVal = rxQuoteDrafts[th.id] || (th.quotedTotalEgp ? String(th.quotedTotalEgp) : '');
 return (
 <div key={th.id} style={{ background: '#FFFFFF', padding: '16px', borderRadius: '14px', border: '1px solid #F3C6A5', display: 'grid', gap: '10px'}}>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid #F9E4D8', paddingBottom: '8px'}}>
 <div>
 <strong style={{ color: '#3A2113'}}>{th.patientName} — محادثة ({th.id})</strong>
 {typeof th.quotedTotalEgp === 'number'&& th.quotedTotalEgp > 0 && (
 <div style={{ fontSize: '0.82rem', color: '#5C3420', fontWeight: 800 }}>التسعيرة المرسلة: {th.quotedTotalEgp.toLocaleString()} ج.م</div>
 )}
 </div>
 <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, background: th.status === 'quoted'? '#FBF3E9': '#FEF3C7', color: th.status === 'quoted'? '#3A2113': '#92400E'}}>
 {th.status === 'quoted'? 'تم إرسال التسعيرة': th.status === 'approved'? 'مؤكد': 'بانتظار رد الصيدلي'}
 </span>
 </div>

 {th.prescriptionImageUrl && (
 <div>
 <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#6B4E36', marginBottom: '4px'}}>صورة الروشتة المرفقة:</div>
 <a href={th.prescriptionImageUrl} target="_blank"rel="noopener noreferrer">
 <img src={th.prescriptionImageUrl} alt="روشتة العميل"style={{ maxWidth: '280px', width: '100%', borderRadius: '10px', border: '1px solid #F3C6A5', display: 'block'}} />
 </a>
 </div>
 )}

 <div style={{ display: 'grid', gap: '6px', background: '#FBF3E9', padding: '10px', borderRadius: '10px', border: '1px solid #F9E4D8'}}>
 {th.messages.map((m, idx) => (
 <div key={idx} style={{ fontSize: '0.82rem', color: '#3A2113'}}>
 <strong>{m.sender === 'patient'? `${th.patientName}:`: 'الصيدلية:'}</strong> {m.text}
 {m.imageDataUrl && m.imageDataUrl !== th.prescriptionImageUrl && (
 <img src={m.imageDataUrl} alt="مرفق"style={{ maxWidth: '200px', borderRadius: '8px', display: 'block', marginTop: '4px'}} />
 )}
 </div>
 ))}
 </div>

 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center'}}>
 <input
 type="text"
 value={replyVal}
 onChange={(e) => setRxReplyDrafts((prev) => ({ ...prev, [th.id]: e.target.value }))}
 placeholder="اكتب رد الصيدلي للعميل (التوفر / البديل / التعليمات)..."
 style={{ flex: 2, minWidth: '200px', border: '1px solid #F3C6A5', borderRadius: '8px', padding: '8px 10px', fontSize: '0.82rem'}}
 />
 <input
 type="number"
 min={0}
 value={quoteVal}
 onChange={(e) => setRxQuoteDrafts((prev) => ({ ...prev, [th.id]: e.target.value }))}
 placeholder="التسعيرة (ج.م)"
 style={{ width: '120px', border: '1px solid #F3C6A5', borderRadius: '8px', padding: '8px 10px', fontSize: '0.82rem', fontWeight: 700 }}
 />
 <button
 type="button"
 onClick={() => {
 const txt = replyVal.trim();
 const qNum = Number(quoteVal) || 0;
 if (!txt && qNum <= 0) return;
 const finalMsg =
 txt || `تمت مراجعة الروشتة والأصناف متوفرة بإجمالي تسعيرة ${qNum.toLocaleString()} ج.م.`;
 updateState((prev) => ({
 ...prev,
 rxThreads: prev.rxThreads.map((item) =>
 item.id === th.id
 ? {
 ...item,
 status: qNum > 0 ? 'quoted': item.status,
 quotedTotalEgp: qNum > 0 ? qNum : item.quotedTotalEgp,
 updatedAt: Date.now(),
 messages: [...item.messages, { sender: 'pharmacist', text: finalMsg, time: 'الآن', sentAt: Date.now()}],
 }
 : item
 ),
 }));
 setRxReplyDrafts((prev) => ({ ...prev, [th.id]: ''}));
 notify(`تم إرسال الرد${qNum > 0 ? `والتسعيرة (${qNum} ج.م)`: ''} إلى ${th.patientName}`);
 }}
 style={{ background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '8px 14px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer'}}
 >
 إرسال الرد / التسعيرة
 </button>
 </div>
 </div>
 );
 })
 )}
 </div>
 )}

 {tab === 'settings'&& (
 <div style={{ display: 'grid', gap: '14px', maxWidth: '560px' }}>
 <PharmacyPaymentSettings
 pharmacyId={ph.id}
 notify={(msg, isError) => { if (isError) notifyError(msg); else notify(msg); }}
 />
 <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '14px', border: '1px solid #F9E4D8', maxWidth: '420px', display: 'grid', gap: '10px'}}>
 <strong style={{ fontSize: '0.88rem'}}>سعر التوصيل الخاص بـ {ph.name}</strong>
 <input type="number"min={0} value={deliveryDraft} onChange={(e) => setDeliveryDraft(e.target.value)} style={{ border: '1px solid #F3C6A5', borderRadius: '10px', padding: '9px', fontWeight: 800 }} />
 <button
 type="button"
 onClick={() => {
 const fee = Math.max(0, Number(deliveryDraft) || 0);
 updateState((prev) => ({
 ...prev,
 pharmacies: prev.pharmacies.map((x) => (x.id === ph.id ? { ...x, deliveryFee: fee } : x)),
 }));
 notify(`تم تحديث سعر التوصيل إلى ${fee === 0 ? 'مجاني': `${fee} ج.م`}`);
 }}
 style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer'}}
 >
 حفظ سعر التوصيل
 </button>
 </div>
 </div>
 )}
 </section>
 );
}

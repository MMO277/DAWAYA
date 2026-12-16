import { getCataloguePrice } from './commerceCataloguePrices';
import { detectOrderStatusAlerts } from './dawayaNotifications';
import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  Unsubscribe,
  where,
} from 'firebase/firestore';
import { auth, db, configured } from './firebase';
import { DeltaDoc, pullCommerceDeltas } from './commerceDeltaSync';
import {
  loadDeliveryProfileFromAccount,
  readLocalDeliveryProfile,
  saveDeliveryProfileToAccount,
  writeLocalDeliveryProfile,
} from './customerDeliveryProfile';

export type RetailUnit = 'box'| 'strip'| 'tablet';
export type OrderStatus =
  | 'pending'
  | 'awaiting_customer'
  | 'ready'
  | 'partial_ready'
  | 'rejected'
  | 'picked_up'
  | 'delivered'
  | 'partial_return'
  | 'returned'
  | 'customer_declined'
  | 'cancelled';

/**
 * Statuses that still belong to a pharmacy's working list.
 * `awaiting_customer`stays here: the pharmacy still has stock set aside for it
 * until the customer answers.
 */
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'awaiting_customer',
  'ready',
  'partial_ready',
  'picked_up',
];

/** The customer's answer to a reduced order (missing lines or a substitute). */
export type CustomerApproval = 'pending'| 'approved'| 'declined';

export type StockMovementType = 'receive'| 'online'| 'offline'| 'return';

export interface DawayaFeatureFlags {
  unifiedPharmacyPrices: boolean;
  shoppingAndCartEnabled: boolean;
  mandatoryContactAutoReveal: boolean;
  unitRetailEnabled: boolean;
  retailMarkupEnabled: boolean;
  autoRoundCashEnabled: boolean;
  deliveryAndCourierEnabled: boolean;
  rxChatEnabled: boolean;
  promoCodesEnabled: boolean;
}

export interface CommercePharmacy {
  id: string;
  name: string;
  ownerName: string;
  city: string;
  deliveryFee: number;
  allowLooseMarkup: boolean;
  chainId?: string;
  chainName?: string;
}

export interface PharmacyCourier {
  id: string;
  pharmacyId: string;
  name: string;
  phone: string;
  area: string;
  active: boolean;
  /** Auth uid of the courier's own login, when the pharmacy linked one. */
  uid?: string;
  email?: string;
}

export interface UnitPricingRule {
  boxPrice: number;
  looseBoxBase: number;
  stripsPerBox: number;
  tabsPerStrip: number;
  allowStrip: boolean;
  allowTablet: boolean;
}

export interface PharmacyMedStock {
  shelfUnits: number; // stored in base tablets/units for exact box/strip/tablet deduction
  warehouseBoxes: number;
  outOfStock: boolean;
  expiryDate?: string; // ISO YYYY-MM-DD for FEFO Expiry Rescue
  costPrice?: number; // Net pharmacy purchase cost per box (EGP)
  minShelfBoxes?: number; // Reorder safety threshold
  dailyVelocity?: number; // Average boxes sold per day
  lastSoldAt?: number; // Epoch ms for dead-stock detection
}

export interface WarehouseCatalogItem {
  medId: string;
  medName: string;
  publicPriceEgp: number;
  discountPct: number;
  availableBoxes: number;
}

export interface DrugWarehouse {
  id: string;
  name: string;
  city: string;
  phone: string;
  defaultDiscountPct: number;
  deliveryHours: number;
  minOrderEgp: number;
  active: boolean;
  catalog: WarehouseCatalogItem[];
}

export interface WarehousePurchaseOrderLine {
  medId: string;
  medName: string;
  boxes: number;
  netUnitCostEgp: number;
  discountPct: number;
}

export interface WarehousePurchaseOrder {
  id: string;
  pharmacyId: string;
  pharmacyName: string;
  warehouseId: string;
  warehouseName: string;
  items: WarehousePurchaseOrderLine[];
  totalNetEgp: number;
  status: 'sent'| 'confirmed'| 'dispatched'| 'received'| 'rejected';
  note?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface LostDemandEntry {
  id: string;
  pharmacyId: string;
  medId: string;
  medName: string;
  qty: number;
  timestamp: number;
}

export interface StockMovementEntry {
  id: string;
  type: StockMovementType;
  medName: string;
  delta: string;
  note: string;
  time: string;
}

export interface UnifiedCartItem {
  cartKey: string;
  medId: string;
  medName: string;
  unit: RetailUnit;
  qty: number;
  customBoxPrice?: number;
}

export type OrderItemAvailability = 'available'| 'unavailable'| 'alternative';

export interface OrderLineItem {
  medId: string;
  medName: string;
  unit: RetailUnit;
  qty: number;
  unitPrice: number;
  returnedQty: number;
  availability?: OrderItemAvailability;
  alternativeName?: string;
}

export interface OrderLineSummary {
  /** Value of every line at its full requested quantity. */
  gross: number;
  /** What the customer is actually charged: everything except unavailable lines. */
  chargeable: number;
  /** gross - chargeable, i.e. the amount dropped for unavailable lines. */
  deduction: number;
  unavailableCount: number;
  alternativeCount: number;
}

/**
 * One place that turns order lines into money, so the pharmacy screen, the
 * confirm action and the courier screen can never disagree about the total.
 * Alternative lines are still sold (the substitute is handed over), so only
 * `unavailable`lines are dropped from the charge.
 */
export function summarizeOrderLines(items: OrderLineItem[]): OrderLineSummary {
  let gross = 0;
  let chargeable = 0;
  let unavailableCount = 0;
  let alternativeCount = 0;
  (items || []).forEach((it) => {
    const lineTotal = Number(it.unitPrice || 0) * Number(it.qty || 0);
    gross += lineTotal;
    if (it.availability === 'unavailable') {
      unavailableCount += 1;
    } else {
      chargeable += lineTotal;
      if (it.availability === 'alternative') alternativeCount += 1;
    }
  });
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    gross: round(gross),
    chargeable: round(chargeable),
    deduction: round(gross - chargeable),
    unavailableCount,
    alternativeCount,
  };
}

export interface OrderChatMessage {
  id?: string;
  sender: 'patient'| 'pharmacist';
  text: string;
  time: string;
  sentAt?: number;
  encrypted?: boolean;
  imageDataUrl?: string;
}

export interface DawayaCommerceOrder {
  id: string;
  patientName: string;
  patientUid?: string;
  pharmacyId: string;
  pharmacyName: string;
  chainId?: string;
  courierId: string;
  /** Auth uid of the assigned courier's login (used by the courier rules). */
  courierUid?: string;
  /** Copied from the pharmacy's courier record when it assigns the order, so the
   *  customer sees who is coming without reading the pharmacy's courier list. */
  courierName?: string;
  courierPhone?: string;
  /** Set when a pharmacist explicitly picked the courier for this order. */
  courierAssignedAt?: number;
  /** The customer's answer to a reduced order: بانتظار / وافق / رفض. */
  customerApproval?: CustomerApproval;
  customerDecidedAt?: number;
  /** Set by the pharmacy client once a courier return has been written to its stock. */
  stockReturnAppliedAt?: number;
  /** Set by the pharmacy client once a customer decline has been written to its stock. */
  stockRestoreAppliedAt?: number;
  /**
   * Set by the pharmacy client when the server restore could not run, so the on-open hook
   * may apply it. Absent means the server owns the restore and the hook must not touch it.
   */
  stockRestoreFailedAt?: number;
  /** Order lifecycle stamps the screens already write. */
  seenAt?: number;
  pickedUpAt?: number;
  deliveredAt?: number;
  deliveredBy?: 'pharmacy'| 'courier'| string;
  cancelledAt?: number;
  cancelledBy?: 'patient'| 'pharmacy'| string;
  /** The customer's one-tap rating after delivery, shown in the pharmacy's report. */
  rating?: { stars: number; note?: string; at: number };
  items: OrderLineItem[];
  /** Sum of the lines before discount. New orders always carry it; older ones may not. */
  subtotal?: number;
  /** Promo discount applied at checkout. */
  discount?: number;
  /** Delivery fee charged on this order (the server checks it against the pharmacy/config). */
  deliveryFee?: number;
  total: number;
  collectedCash: number;
  status: OrderStatus;
  deducted: boolean;
  /**
   * Legacy contact fields. New orders never carry them: phone, address and GPS live in
   * commerceOrderContacts/{orderId}, which the server reveals to the pharmacy only after
   * it accepts the order. Optional so orders created before this change still render.
   */
  savedAddress?: string;
  savedPhone?: string;
  savedGps?: string;
  locationRevealed: boolean;
  returnNote: string;
  rejectionReason?: string;
  chatExpiresAt?: number;
  chatClearedAt?: number;
  time: string;
  createdAt?: number;
  updatedAt?: number;
  /** Set when the order reaches a terminal status and leaves the working list. */
  archivedAt?: number;
  chat: OrderChatMessage[];
}

export interface RxQuoteLine {
  lineId: string;
  medId: string;
  qty: number;
  included: boolean;
}

export interface RxQuoteThread {
  id: string;
  patientUid?: string;
  patientName: string;
  pharmacyId: string;
  pharmacyName: string;
  chainId?: string;
  prescriptionImageUrl?: string;
  quotedTotalEgp?: number;
  status: 'waiting_pharmacist'| 'quoted'| 'approved';
  createdAt?: number;
  updatedAt?: number;
  messages: OrderChatMessage[];
  items: RxQuoteLine[];
}

export interface PromoCodeRule {
  code: string;
  scope: 'all'| string;
  ownerLabel: string;
  discountPct: number;
  maxUsesPerUser: number;
  usedCount: number;
  active: boolean;
}

export interface CustomerInboxMessage {
  id: string;
  from: string;
  pharmacyId?: string;
  chainId?: string;
  targetPatientUid?: string;
  targetPatientName?: string;
  title: string;
  body: string;
  code?: string;
  time: string;
  read: boolean;
  createdAt?: number;
}

export interface PharmacyRoleBinding {
  id: string;
  name: string;
  email: string;
  role: 'chain_owner'| 'pharmacy_owner'| 'courier'| 'customer';
  pharmacyId: string;
  chainId?: string;
  chainName?: string;
}

export const COMMERCE_UNIT_LABELS: Record<RetailUnit, string> = {
  box: 'علبة',
  strip: 'شريط',
  tablet: 'حباية',
};

export interface CommerceSalesSettings {
  acceptingOrders: boolean;
  cashOnDeliveryEnabled: boolean;
  minimumOrderEgp: number;
  deliveryFeeOverrideEgp: number | null;
  checkoutNotice: string;
}
export const DEFAULT_SALES_SETTINGS: CommerceSalesSettings = {
  acceptingOrders: true, cashOnDeliveryEnabled: true,
  minimumOrderEgp: 0, deliveryFeeOverrideEgp: null, checkoutNotice: '',
};
/** The customer's phone/address for one order, as far as this device is allowed to see it. */
export interface OrderContact {
  phone: string;
  address: string;
  gps?: string;
}

export interface DawayaCommerceState {
  salesSettings: CommerceSalesSettings;
  featureFlags: DawayaFeatureFlags;
  maxMarkupCapPct: number;
  pharmacies: CommercePharmacy[];
  roleBindings: PharmacyRoleBinding[];
  couriers: PharmacyCourier[];
  unitRules: Record<string, Record<string, UnitPricingRule>>;
  inventories: Record<string, Record<string, PharmacyMedStock>>;
  stockLedger: Record<string, StockMovementEntry[]>;
  /**
   * Pharmacist decisions made while reviewing a stock-sheet import, kept per pharmacy:
   * sheet row key (barcode:<code> or name:<normalised name>) -> medicine id.
   * Saved so re-importing the same sheet binds the same item instead of creating duplicates.
   */
  sheetMappings: Record<string, Record<string, string>>;
  cart: UnifiedCartItem[];
  selectedPharmacyId: string;
  customerAddress: string;
  customerPhone: string;
  promoCodes: PromoCodeRule[];
  customerInbox: CustomerInboxMessage[];
  orders: DawayaCommerceOrder[];
  /** Contact details this device was allowed to read, keyed by order id. */
  orderContacts: Record<string, OrderContact>;
  rxThreads: RxQuoteThread[];
  warehouses: DrugWarehouse[];
  warehouseOrders: WarehousePurchaseOrder[];
  lostDemands: LostDemandEntry[];
}

const STORAGE_KEY = 'dawaya_unified_commerce_state_v6';
const LEGACY_DEMO_COURIER_PHONES = new Set(['01099887766', '01122334455']);
const LEGACY_DEMO_COURIER_NAMES = new Set(['كابتن محمد علي', 'كابتن إسلام طارق']);

// Real-Time Firestore Collection Paths (cross-device live sync)
const COL_CONFIG = 'commerceConfig';
const DOC_CONFIG_GLOBAL = 'global';
const COL_PHARMACIES = 'commercePharmacies';
// Cost prices, courier phone numbers, the stock ledger and the sheet mappings live here,
// readable only by that pharmacy's own people. The public pharmacy document keeps the
// profile and the retail price rules a customer needs to buy.
const COL_PHARMACY_PRIVATE = 'commercePharmacyPrivate';
// One staff binding per person, readable only by that person and an admin.
const COL_STAFF_ROLES = 'commerceStaffRoles';
const COL_ORDERS = 'commerceOrders';
const COL_ORDER_CONTACTS = 'commerceOrderContacts';
const COL_RX = 'commerceRxThreads';
const COL_PROMOS = 'commercePromos';
const COL_INBOX = 'commerceInbox';
const COL_WAREHOUSES = 'commerceWarehouses';
const COL_WAREHOUSE_ORDERS = 'commerceWarehouseOrders';

/**
 * An order leaves the working list as soon as it reaches a terminal status
 * (delivered, rejected, returned) and moves to the archive.
 */
export function isOrderArchived(order: DawayaCommerceOrder): boolean {
  if (!order) return false;
  return Boolean(order.archivedAt) || !ACTIVE_ORDER_STATUSES.includes(order.status);
}

export function splitOrdersByArchive(orders: DawayaCommerceOrder[]): {
  active: DawayaCommerceOrder[];
  archived: DawayaCommerceOrder[];
} {
  const active: DawayaCommerceOrder[] = [];
  const archived: DawayaCommerceOrder[] = [];
  (orders || []).forEach((o) => {
    if (!o) return;
    if (isOrderArchived(o)) archived.push(o);
    else active.push(o);
  });
  return { active, archived };
}

/** Stamps archivedAt the first time an order reaches a terminal status. */
function stampArchivedOrders(next: DawayaCommerceState): DawayaCommerceState {
  const orders = next.orders || [];
  const now = Date.now();
  let changed = false;
  const stamped = orders.map((o) => {
    if (!o) return o;
    if (!ACTIVE_ORDER_STATUSES.includes(o.status) && !o.archivedAt) {
      changed = true;
      return { ...o, archivedAt: now };
    }
    return o;
  });
  return changed ? { ...next, orders: stamped } : next;
}

export function createInitialCommerceState(): DawayaCommerceState {
  return {
    featureFlags: {
      unifiedPharmacyPrices: false,
      // Guests cannot read commerceConfig/global (rules: signed-in only), so this
      // default is what the public sees. Keep it in step with the stored switch.
      shoppingAndCartEnabled: false,
      mandatoryContactAutoReveal: true,
      unitRetailEnabled: true,
      retailMarkupEnabled: true,
      autoRoundCashEnabled: true,
      deliveryAndCourierEnabled: true,
      rxChatEnabled: true,
      promoCodesEnabled: true,
    },
    salesSettings: { ...DEFAULT_SALES_SETTINGS },
    maxMarkupCapPct: 15,
    pharmacies: [],
    roleBindings: [],
    couriers: [],
    unitRules: {},
    inventories: {},
    stockLedger: {},
    sheetMappings: {},
    cart: [],
    selectedPharmacyId: '',
    customerAddress: '',
    customerPhone: '',
    promoCodes: [],
    customerInbox: [],
    orders: [],
    orderContacts: {},
    rxThreads: [],
    warehouses: [],
    warehouseOrders: [],
    lostDemands: [],
  };
}

let memoryState: DawayaCommerceState | null = null;
const listeners = new Set<() => void>();
let realtimeUnsubscribers: Unsubscribe[] = [];
let realtimeStarted = false;

function persistLocalCache(st: DawayaCommerceState) {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch {
      /* ignore quota errors */
    }
  }
}

function applyRemotePatch(patcher: (prev: DawayaCommerceState) => DawayaCommerceState) {
  const prev = getCommerceState();
  const next = patcher(prev);
  memoryState = next;
  persistLocalCache(next);
  listeners.forEach((fn) => fn());
}

export function getCommerceState(): DawayaCommerceState {
  if (memoryState) return memoryState;
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DawayaCommerceState>;
        const base = createInitialCommerceState();
        memoryState = {
          ...base,
          ...parsed,
          // Feature flags never come from this device's cache. An old cache keeps a
          // switch on forever for a guest, who cannot read commerceConfig/global and
          // so never sees the stored value. They always start from the built-in
          // defaults; startCommerceRealtimeSync sets the stored values for a
          // signed-in user.
          featureFlags: base.featureFlags,
          salesSettings: { ...DEFAULT_SALES_SETTINGS, ...(parsed.salesSettings || {}) },
        };
        // An empty or missing collection is a valid state: never leave a list as
        // undefined/null, or the screens that render it throw on .map/.length.
        const listKeys = [
          'orders', 'pharmacies', 'couriers', 'roleBindings', 'cart', 'rxThreads',
          'warehouses', 'promos', 'employees', 'applications', 'vipInbox', 'notifications',
        ] as const;
        for (const key of listKeys) {
          if (!Array.isArray((memoryState as any)[key])) (memoryState as any)[key] = [];
        }
        const objectKeys = ['unitRules', 'inventories', 'stockLedger', 'sheetMappings', 'orderContacts'] as const;
        for (const key of objectKeys) {
          const val = (memoryState as any)[key];
          if (!val || typeof val !== 'object'|| Array.isArray(val)) (memoryState as any)[key] = {};
        }
        return memoryState;
      }
    } catch {
      /* fallback to seed */
    }
  }
  memoryState = createInitialCommerceState();
  return memoryState;
}

/**
 * Automatically pushes every changed domain slice (Flags, Pharmacy Prices/Stock/Couriers,
 * Orders + Status + Chat, Rx Quotes, Promo Codes, VIP Inbox) to Firestore in real time
 * so every connected Customer, Pharmacy PC, Courier, and Admin sees updates immediately.
 */
function cleanDoc<T>(v: T): T {
  if (Array.isArray(v)) return v.map((item) => cleanDoc(item)) as unknown as T;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val !== undefined) out[k] = cleanDoc(val);
    }
    return out as T;
  }
  return v;
}

/**
 * The order document never carries the customer's phone, address or GPS: those live in
 * commerceOrderContacts/{orderId}, which the server only reveals once the order is
 * accepted. Stripping happens at this single write choke point, so no screen can leak
 * them back onto the order document by accident.
 */
export function orderDocPayload(order: DawayaCommerceOrder, now = Date.now()): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...(order as unknown as Record<string, unknown>) };
  delete payload.savedAddress;
  delete payload.savedPhone;
  delete payload.savedGps;
  payload.updatedAt = now;
  return cleanDoc(payload);
}

/**
 * Writes one order to Firestore and resolves only when the write is acknowledged.
 * Throws on any failure so the caller can tell the patient instead of showing a false success.
 */
export async function submitCommerceOrder(order: DawayaCommerceOrder): Promise<void> {
  if (!configured || !db) throw new Error('commerce store is not configured');
  await setDoc(doc(db, COL_ORDERS, order.id), orderDocPayload(order), { merge: true });
}

/**
 * Saves the customer's contact details for one order in their own document. The order
 * document the pharmacy can read never carries them, and the server refuses this
 * document to the pharmacy until it accepts the order.
 */
export async function saveOrderContact(
  orderId: string,
  contact: { patientUid?: string; pharmacyId: string; phone: string; address: string; gps?: string }
): Promise<void> {
  if (!configured || !db) throw new Error('commerce store is not configured');
  const now = Date.now();
  await setDoc(
    doc(db, COL_ORDER_CONTACTS, orderId),
    cleanDoc({
      orderId,
      patientUid: contact.patientUid || '',
      pharmacyId: contact.pharmacyId,
      phone: contact.phone,
      address: contact.address,
      gps: contact.gps || '',
      createdAt: now,
      updatedAt: now,
    }),
    { merge: true }
  );
}

/** The contact details this device is allowed to see for one order, or null. */
export function getOrderContact(state: DawayaCommerceState, orderId: string): OrderContact | null {
  const c = state.orderContacts ? state.orderContacts[orderId] : undefined;
  if (!c || (!c.phone && !c.address)) return null;
  return c;
}

const contactFetchInFlight = new Set<string>();

/**
 * Loads the contact document for each order this device has not seen yet. A refusal is
 * the normal answer before the pharmacy accepts the order, so it stays silent here and
 * is retried the next time the screen asks.
 */
export async function ensureOrderContacts(orderIds: string[]): Promise<void> {
  if (!configured || !db) return;
  const known = getCommerceState().orderContacts || {};
  const wanted = Array.from(
    new Set((orderIds || []).filter((id) => id && !known[id] && !contactFetchInFlight.has(id)))
  );
  if (wanted.length === 0) return;

  const remember = (id: string, d: Record<string, unknown>) => {
    applyRemotePatch((prev) => ({
      ...prev,
      orderContacts: {
        ...(prev.orderContacts || {}),
        [id]: {
          phone: String(d.phone || ''),
          address: String(d.address || ''),
          gps: d.gps ? String(d.gps) : undefined,
        },
      },
    }));
  };

  // One query per ten orders instead of one read per order. Firestore answers a
  // documentId `in`query in a single round trip and bills one read per document
  // returned, not per order asked about.
  const CHUNK = 10;
  for (let i = 0; i < wanted.length; i += CHUNK) {
    const chunk = wanted.slice(i, i + CHUNK);
    chunk.forEach((id) => contactFetchInFlight.add(id));
    try {
      const snap = await getDocs(
        query(collection(db, COL_ORDER_CONTACTS), where(documentId(), 'in', chunk))
      );
      snap.forEach((d) => remember(d.id, d.data() as Record<string, unknown>));
    } catch {
      // Either the account's rules still require a per-document read (a pharmacy or a
      // courier before the new rules are published) or we are offline: fall back to the
      // old one-read-per-order path so nothing regresses.
      await Promise.all(
        chunk.map(async (id) => {
          try {
            const snap = await getDoc(doc(db, COL_ORDER_CONTACTS, id));
            if (snap.exists()) remember(id, snap.data() as Record<string, unknown>);
          } catch {
            /* not revealed yet (the order is not accepted) or offline: retry later */
          }
        })
      );
    } finally {
      chunk.forEach((id) => contactFetchInFlight.delete(id));
    }
  }
}

export interface CommerceWriteFailure {
  id: string;
  at: number;
  scope: string;
  target: string;
  message: string;
}

const writeFailures: CommerceWriteFailure[] = [];
const writeFailureListeners = new Set<() => void>();
const MAX_WRITE_FAILURES = 6;

/** Turns a Firestore rejection into something a pharmacist or patient can act on. */
export function describeCommerceWriteError(error: unknown): string {
  const code = String((error as { code?: string })?.code || '');
  const raw = String((error as { message?: string })?.message || error || '');
  if (code.includes('permission-denied') || raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'السيرفر رفض التغيير (صلاحيات). لازم قواعد Firebase المنشورة تتحدّث، أو الحساب مش مربوط بالصيدلية.';
  }
  if (code.includes('unavailable') || raw.includes('unavailable') || raw.includes('offline')) {
    return 'مفيش اتصال بالسيرفر — التغيير محفوظ على الجهاز وهيتزامن أول ما النت يرجع.';
  }
  if (code.includes('failed-precondition')) {
    return 'السيرفر رفض التغيير لأن شرط من شروط الطلب مش متحقق.';
  }
  if (code.includes('invalid-argument')) {
    return 'بيانات التغيير غير صحيحة والسيرفر رفضها.';
  }
  return 'تعذر حفظ التغيير على السيرفر. جرّب تاني، ولو المشكلة فضلت اتصل بالدعم.';
}

/** Records a rejected write so a screen can show it instead of a false success. */
export function reportCommerceWriteFailure(scope: string, target: string, error: unknown): void {
  console.error('DAWAYA: write rejected', scope, target, error);
  writeFailures.unshift({
    id: `wf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: Date.now(),
    scope,
    target: String(target || ''),
    message: describeCommerceWriteError(error),
  });
  if (writeFailures.length > MAX_WRITE_FAILURES) writeFailures.length = MAX_WRITE_FAILURES;
  writeFailureListeners.forEach((fn) => fn());
}

export function getCommerceWriteFailures(): CommerceWriteFailure[] {
  return [...writeFailures];
}

export function subscribeCommerceWriteFailures(fn: () => void): () => void {
  writeFailureListeners.add(fn);
  return () => {
    writeFailureListeners.delete(fn);
  };
}

export function clearCommerceWriteFailures(): void {
  writeFailures.length = 0;
  writeFailureListeners.forEach((fn) => fn());
}

/**
 * Order-independent signature of a document's content (volatile write stamps ignored).
 * Used to tell a document this browser actually changed from one it merely still
 * holds in memory, so a server-side delete can never be re-created by a stale client.
 */
function docSignature(v: unknown): string {
  const seen = new WeakSet<object>();
  const walk = (val: unknown): unknown => {
    if (val === null || typeof val !== 'object') return val;
    if (seen.has(val as object)) return undefined;
    seen.add(val as object);
    if (Array.isArray(val)) return val.map(walk);
    const src = val as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    Object.keys(src)
      .sort()
      .forEach((k) => {
        if (k === 'updatedAt') return;
        const w = walk(src[k]);
        if (w !== undefined) out[k] = w;
      });
    return out;
  };
  try {
    return JSON.stringify(walk(v));
  } catch {
    return '';
  }
}

// Pharmacy ids this browser wrote in the current session, with the write time, so a
// removal event that races our own write is not applied on top of it.
const lastLocalPharmacyWrite = new Map<string, number>();
const LOCAL_WRITE_GRACE_MS = 120000;

function syncDiffToFirestore(prev: DawayaCommerceState, next: DawayaCommerceState) {
  if (!configured || !db) return;
  const now = Date.now();

  // 1. Global Admin Feature Flags, Markup Cap & Role Bindings
  if (
    prev.salesSettings !== next.salesSettings ||
    prev.featureFlags !== next.featureFlags ||
    prev.maxMarkupCapPct !== next.maxMarkupCapPct ||
    prev.roleBindings !== next.roleBindings
  ) {
    void setDoc(
      doc(db, COL_CONFIG, DOC_CONFIG_GLOBAL),
      {
        featureFlags: next.featureFlags,
        salesSettings: next.salesSettings,
        maxMarkupCapPct: next.maxMarkupCapPct,
        updatedAt: now,
      },
      { merge: true }
    ).catch((e: unknown) => reportCommerceWriteFailure('config', DOC_CONFIG_GLOBAL, e));

    // Staff bindings are written per person, never back into the readable config.
    if (prev.roleBindings !== next.roleBindings) {
      next.roleBindings.forEach((rb) => {
        const emailKey = String(rb.email || '').trim().toLowerCase();
        if (!emailKey) return;
        void setDoc(
          doc(db, COL_STAFF_ROLES, emailKey),
          { email: emailKey, pharmacyId: rb.pharmacyId || '', role: rb.role || '', updatedAt: now },
          { merge: true }
        ).catch((e: unknown) => reportCommerceWriteFailure('staff-role', emailKey, e));
      });
    }
  }

  // 2. Per-Pharmacy Prices (unitRules), Stock (inventories + ledger), Delivery Fee, Couriers
  const phChanged =
    prev.pharmacies !== next.pharmacies ||
    prev.unitRules !== next.unitRules ||
    prev.inventories !== next.inventories ||
    prev.stockLedger !== next.stockLedger ||
    prev.sheetMappings !== next.sheetMappings ||
    prev.couriers !== next.couriers;

  if (phChanged) {
    next.pharmacies.forEach((ph) => {
      const prevPh = prev.pharmacies.find((x) => x.id === ph.id);
      const prevCouriers = prev.couriers.filter((c) => c.pharmacyId === ph.id);
      const nextCouriers = next.couriers.filter((c) => c.pharmacyId === ph.id);
      const nextPayload = {
        ...ph,
        unitRules: next.unitRules[ph.id] || {},
        inventories: next.inventories[ph.id] || {},
        stockLedger: (next.stockLedger[ph.id] || []).slice(0, 60),
        sheetMappings: next.sheetMappings[ph.id] || {},
        couriers: nextCouriers,
      };
      const prevPayload = prevPh
        ? {
            ...prevPh,
            unitRules: prev.unitRules[ph.id] || {},
            inventories: prev.inventories[ph.id] || {},
            stockLedger: (prev.stockLedger[ph.id] || []).slice(0, 60),
            sheetMappings: prev.sheetMappings[ph.id] || {},
            couriers: prevCouriers,
          }
        : null;
      // Only a document whose content this browser actually changed is pushed.
      const dirty = !prevPayload || docSignature(prevPayload) !== docSignature(nextPayload);

      const stripUndef = <T,>(v: T): T => {
        if (Array.isArray(v)) return v.map((item) => stripUndef(item)) as unknown as T;
        if (v && typeof v === 'object') {
          const out: Record<string, unknown> = {};
          for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
            if (val !== undefined) out[k] = stripUndef(val);
          }
          return out as T;
        }
        return v;
      };

      if (dirty) {
        lastLocalPharmacyWrite.set(ph.id, now);
        const publicPayload: Record<string, unknown> = { ...nextPayload, updatedAt: now };
        delete publicPayload.inventories;
        delete publicPayload.stockLedger;
        delete publicPayload.sheetMappings;
        delete publicPayload.couriers;
        void setDoc(doc(db, COL_PHARMACIES, ph.id), stripUndef(publicPayload), { merge: true }).catch(
          (e: unknown) => reportCommerceWriteFailure('pharmacy', ph.id, e)
        );
        // Only a browser that actually loaded this pharmacy's private document may write
        // it back, so a customer's empty maps can never wipe a pharmacy's stock.
        if (privateLoadedPharmacyIds.has(ph.id)) {
          void setDoc(
            doc(db, COL_PHARMACY_PRIVATE, ph.id),
            stripUndef({
              pharmacyId: ph.id,
              inventories: nextPayload.inventories,
              stockLedger: nextPayload.stockLedger,
              sheetMappings: nextPayload.sheetMappings,
              couriers: nextPayload.couriers,
              courierEmails: nextCouriers.map((c) => String(c.email || '').trim().toLowerCase()).filter(Boolean),
              courierUids: nextCouriers.map((c) => String(c.uid || '')).filter(Boolean),
              updatedAt: now,
            }),
            { merge: true }
          ).catch((e: unknown) => reportCommerceWriteFailure('pharmacy-private', ph.id, e));
        }
      }
    });
  }

  // 3. Orders (New order, Pharmacy approval + auto-reveal address, Courier pickup/delivered/return, Chat)
  if (prev.orders !== next.orders) {
    next.orders.forEach((ord) => {
      const prevOrd = prev.orders.find((x) => x.id === ord.id);
      if (!prevOrd || docSignature(cleanDoc(prevOrd)) !== docSignature(cleanDoc(ord))) {
        void setDoc(doc(db, COL_ORDERS, ord.id), orderDocPayload(ord, now), { merge: true }).catch(
          (e: unknown) => reportCommerceWriteFailure('order', ord.id, e)
        );
      }
    });
  }

  // 4. Itemized Prescription Quote Threads & Chat
  if (prev.rxThreads !== next.rxThreads) {
    next.rxThreads.forEach((rx) => {
      const prevRx = prev.rxThreads.find((x) => x.id === rx.id);
      if (!prevRx || docSignature(cleanDoc(prevRx)) !== docSignature(cleanDoc(rx))) {
        void setDoc(doc(db, COL_RX, rx.id), cleanDoc({ ...rx, updatedAt: now }), { merge: true }).catch((e: unknown) => reportCommerceWriteFailure('rx', rx.id, e));
      }
    });
  }

  // 5. Promo Codes (Admin global & Per-Pharmacy)
  if (prev.promoCodes !== next.promoCodes) {
    next.promoCodes.forEach((pr) => {
      const prevPr = prev.promoCodes.find((x) => x.code === pr.code);
      if (!prevPr || docSignature(cleanDoc(prevPr)) !== docSignature(cleanDoc(pr))) {
        void setDoc(doc(db, COL_PROMOS, pr.code), cleanDoc({ ...pr, updatedAt: now }), { merge: true }).catch((e: unknown) => reportCommerceWriteFailure('promo', pr.code, e));
      }
    });
  }

  // 5b. Contracted Drug Warehouses (B2B)
  if (prev.warehouses !== next.warehouses) {
    (next.warehouses || []).forEach((wh) => {
      const prevWh = (prev.warehouses || []).find((x) => x.id === wh.id);
      if (!prevWh || docSignature(cleanDoc(prevWh)) !== docSignature(cleanDoc(wh))) {
        void setDoc(doc(db, COL_WAREHOUSES, wh.id), cleanDoc({ ...wh, updatedAt: now }), { merge: true }).catch((e: unknown) => reportCommerceWriteFailure('warehouse', wh.id, e));
      }
    });
  }

  // 5c. Pharmacy -> Drug Warehouse Purchase Orders (B2B)
  if (prev.warehouseOrders !== next.warehouseOrders) {
    (next.warehouseOrders || []).forEach((po) => {
      const prevPo = (prev.warehouseOrders || []).find((x) => x.id === po.id);
      if (!prevPo || docSignature(cleanDoc(prevPo)) !== docSignature(cleanDoc(po))) {
        void setDoc(doc(db, COL_WAREHOUSE_ORDERS, po.id), cleanDoc({ ...po, updatedAt: now }), { merge: true }).catch((e: unknown) => reportCommerceWriteFailure('warehouse-order', po.id, e));
      }
    });
  }

  // 6. VIP Customer Inbox Messages
  if (prev.customerInbox !== next.customerInbox) {
    next.customerInbox.forEach((msg) => {
      const prevMsg = prev.customerInbox.find((x) => x.id === msg.id);
      if (!prevMsg || docSignature(cleanDoc(prevMsg)) !== docSignature(cleanDoc(msg))) {
        void setDoc(
          doc(db, COL_INBOX, msg.id),
          cleanDoc({ ...msg, createdAt: msg.createdAt || now }),
          { merge: true }
        ).catch((e: unknown) => reportCommerceWriteFailure('inbox', msg.id, e));
      }
    });
  }
}

export function updateCommerceState(
  updater: (prev: DawayaCommerceState) => DawayaCommerceState,
  _syncFlagsToCloud = true
): DawayaCommerceState {
  const prev = getCommerceState();
  const next = stampArchivedOrders(updater(prev));
  memoryState = next;
  persistLocalCache(next);
  syncDiffToFirestore(prev, next);
  listeners.forEach((fn) => fn());
  return next;
}

// ── Delivery details on the account ─────────────────────────────────────────
// The phone number and the delivery address are kept on `users/{uid}`, not only in
// this device's cache, so removing the account and adding it back brings them with it
// and the cart fills them in by itself.
let deliveryProfileSyncStarted = false;

function applyDeliveryProfileToState(
  profile: { phone: string; address: string },
  onlyWhenEmpty: boolean
): void {
  const phone = String(profile?.phone || '').trim();
  const address = String(profile?.address || '').trim();
  if (!phone && !address) return;
  const prev = getCommerceState();
  if (onlyWhenEmpty && (prev.customerPhone.trim() || prev.customerAddress.trim())) return;
  if (prev.customerPhone === phone && prev.customerAddress === address) return;
  const next: DawayaCommerceState = { ...prev, customerPhone: phone, customerAddress: address };
  memoryState = next;
  persistLocalCache(next);
  listeners.forEach((fn) => fn());
}

/**
 * Brings this account's saved phone and address back into the cart. The device cache
 * shows first, then the account copy wins, because the account is the source of truth.
 */
export async function hydrateCustomerDeliveryProfile(uid: string | null | undefined): Promise<void> {
  if (!uid) return;
  const cached = readLocalDeliveryProfile(uid);
  if (cached) applyDeliveryProfileToState(cached, true);
  const fromAccount = await loadDeliveryProfileFromAccount(uid);
  if (!fromAccount) return;
  writeLocalDeliveryProfile(uid, fromAccount);
  applyDeliveryProfileToState(fromAccount, false);
}

/** Follows sign-in and sign-out so the saved details come back on any device. */
export function startCustomerDeliveryProfileSync(): void {
  if (deliveryProfileSyncStarted || !configured || !auth) return;
  deliveryProfileSyncStarted = true;
  try {
    auth.onAuthStateChanged((user) => {
      void hydrateCustomerDeliveryProfile(user?.uid);
    });
  } catch {
    /* no auth available: the device copy stays in use */
  }
}

/**
 * Saves the details the customer just confirmed (account page or checkout) onto the
 * account. Returns false when the account write failed.
 */
export async function saveCustomerDeliveryToAccount(
  uid: string | null | undefined,
  phone: string,
  address: string
): Promise<boolean> {
  if (!uid) return false;
  const profile = { phone: String(phone || '').trim(), address: String(address || '').trim() };
  writeLocalDeliveryProfile(uid, profile);
  return saveDeliveryProfileToAccount(uid, profile);
}

/**
 * Starts live Firestore onSnapshot listeners across all commerce collections.
 * Any price update, stock/out-of-stock change, new order, courier delivery/return,
 * chat message, or Admin switch propagates in real time to every connected device.
 */
// ── Delta sync ───────────────────────────────────────────────────────────────
// Each device keeps the moment it last synced. A pull asks only for documents whose
// updatedAt is newer, merges them by id, and costs zero reads when nothing changed.
const DELTA_LAST_SYNC_KEY = 'dawaya_commerce_delta_v1';
const DELTA_INTERVAL_MS = 90 * 1000;
let deltaTimer: ReturnType<typeof setInterval> | null = null;
let deltaInFlight = false;

function readDeltaLastSync(): number {
  try {
    return Number(localStorage.getItem(DELTA_LAST_SYNC_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

function writeDeltaLastSync(at: number): void {
  try {
    localStorage.setItem(DELTA_LAST_SYNC_KEY, String(at));
  } catch {
    /* private mode: the pull still works, it just re-reads more next time */
  }
}

function mergePharmacyRows(rows: DeltaDoc[]): void {
  if (rows.length === 0) return;
  applyRemotePatch((prev) => {
    const phMap = new Map(prev.pharmacies.map((p) => [p.id, p]));
    const nextRules = { ...prev.unitRules };
    const nextInv = { ...prev.inventories };
    const nextLedger = { ...prev.stockLedger };
    const nextMappings = { ...prev.sheetMappings };
    const couriersByPh = new Map<string, PharmacyCourier[]>();
    prev.couriers.forEach((c) => {
      const arr = couriersByPh.get(c.pharmacyId) || [];
      arr.push(c);
      couriersByPh.set(c.pharmacyId, arr);
    });

    rows.forEach((row) => {
      const d = row.data as unknown as CommercePharmacy & {
        unitRules?: Record<string, UnitPricingRule>;
        inventories?: Record<string, PharmacyMedStock>;
        stockLedger?: StockMovementEntry[];
        sheetMappings?: Record<string, string>;
        couriers?: PharmacyCourier[];
      };
      const id = d.id || row.id;
      phMap.set(id, {
        id,
        name: d.name || id,
        ownerName: d.ownerName || '',
        city: d.city || '',
        deliveryFee: typeof d.deliveryFee === 'number'? d.deliveryFee : 0,
        allowLooseMarkup: Boolean(d.allowLooseMarkup),
      });
      if (d.unitRules) nextRules[id] = d.unitRules;
      if (d.inventories) nextInv[id] = d.inventories;
      if (Array.isArray(d.stockLedger)) nextLedger[id] = d.stockLedger;
      if (d.sheetMappings && typeof d.sheetMappings === 'object') nextMappings[id] = d.sheetMappings;
      if (Array.isArray(d.couriers)) {
        const cleanedCouriers = d.couriers.filter(
          (c) =>
            c &&
            !LEGACY_DEMO_COURIER_PHONES.has(String(c.phone || '').trim()) &&
            !LEGACY_DEMO_COURIER_NAMES.has(String(c.name || '').trim())
        );
        couriersByPh.set(id, cleanedCouriers);
      }
    });

    const mergedCouriers: PharmacyCourier[] = [];
    couriersByPh.forEach((list) => mergedCouriers.push(...list));

    return {
      ...prev,
      pharmacies: Array.from(phMap.values()),
      unitRules: nextRules,
      inventories: nextInv,
      stockLedger: nextLedger,
      sheetMappings: nextMappings,
      couriers: mergedCouriers,
    };
  });
}

function applyCommerceDelta(collectionName: string, docs: DeltaDoc[]): void {
  if (docs.length === 0) return;
  if (collectionName === COL_PHARMACIES) {
    mergePharmacyRows(docs);
    return;
  }
  if (collectionName === COL_PROMOS) {
    applyRemotePatch((prev) => {
      const byCode = new Map(prev.promoCodes.map((p) => [String(p.code), p]));
      docs.forEach((d) => {
        const rule = d.data as unknown as PromoCodeRule;
        byCode.set(String(rule.code || d.id), rule);
      });
      return { ...prev, promoCodes: Array.from(byCode.values()) };
    });
    return;
  }
  if (collectionName === COL_WAREHOUSES) {
    applyRemotePatch((prev) => {
      const byId = new Map(prev.warehouses.map((w) => [String(w.id), w]));
      docs.forEach((d) => {
        const wh = d.data as unknown as DrugWarehouse;
        byId.set(String(wh.id || d.id), wh);
      });
      return { ...prev, warehouses: Array.from(byId.values()) };
    });
    return;
  }
  if (collectionName === COL_WAREHOUSE_ORDERS) {
    applyRemotePatch((prev) => {
      const byId = new Map(prev.warehouseOrders.map((o) => [String(o.id), o]));
      docs.forEach((d) => {
        const po = d.data as unknown as WarehousePurchaseOrder;
        byId.set(String(po.id || d.id), po);
      });
      return {
        ...prev,
        warehouseOrders: Array.from(byId.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      };
    });
  }
}

async function fetchDeltaSince(collectionName: string, sinceMs: number): Promise<DeltaDoc[]> {
  const ref =
    sinceMs > 0
      ? query(collection(db, collectionName), where('updatedAt', '>', sinceMs))
      : collection(db, collectionName);
  const snap = await getDocs(ref);
  const rows: DeltaDoc[] = [];
  snap.forEach((d) => rows.push({ id: d.id, data: d.data() as Record<string, unknown> }));
  return rows;
}

/** Pulls everything that changed since this device last synced. */
export async function pullCommerceDeltaNow(): Promise<void> {
  if (!configured || !db || deltaInFlight) return;
  deltaInFlight = true;
  try {
    await pullCommerceDeltas([COL_PHARMACIES, COL_PROMOS, COL_WAREHOUSES, COL_WAREHOUSE_ORDERS], {
      fetchSince: fetchDeltaSince,
      apply: applyCommerceDelta,
      getLastSync: readDeltaLastSync,
      setLastSync: writeDeltaLastSync,
      now: () => Date.now(),
    });
  } catch {
    /* offline: the cached state stays on screen and the next pull retries */
  } finally {
    deltaInFlight = false;
  }
}

function scheduleCommerceDeltaPull(delayMs: number): void {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    void pullCommerceDeltaNow();
  }, delayMs);
  if (!deltaTimer) {
    deltaTimer = setInterval(() => {
      void pullCommerceDeltaNow();
    }, DELTA_INTERVAL_MS);
    try {
      window.addEventListener('focus', () => {
        void pullCommerceDeltaNow();
      });
    } catch {
      /* ignore */
    }
  }
}

export function startCommerceRealtimeSync(): void {
  startCustomerDeliveryProfileSync();
  if (realtimeStarted || !configured || !db) return;
  realtimeStarted = true;

  // Staff bindings: one document per person, readable only by that person and an admin.
  // The old array inside the global config is still read as a fallback, but never written.
  try {
    let unsubMine: Unsubscribe | null = null;
    auth?.onAuthStateChanged?.((user) => {
      unsubMine?.();
      unsubMine = null;
      const emailKey = String(user?.email || '').trim().toLowerCase();
      if (!emailKey) return;
      unsubMine = onSnapshot(
        doc(db, COL_STAFF_ROLES, emailKey),
        (snap) => {
          if (!snap.exists()) return;
          const b = snap.data() as { pharmacyId?: string; role?: string };
          if (!b?.pharmacyId) return;
          applyRemotePatch((prev) => ({
            ...prev,
            roleBindings: [
              ...prev.roleBindings.filter((r) => String(r.email || '').toLowerCase() !== emailKey),
              { email: emailKey, pharmacyId: b.pharmacyId, role: b.role },
            ] as PharmacyRoleBinding[],
          }));
        },
        () => {}
      );
    });
  } catch {}

  try {
    // 1. Live Admin Flags & Role Bindings
    const u1 = onSnapshot(
      doc(db, COL_CONFIG, DOC_CONFIG_GLOBAL),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as {
          featureFlags?: Partial<DawayaFeatureFlags>;
          salesSettings?: Partial<CommerceSalesSettings>;
          maxMarkupCapPct?: number;
          roleBindings?: PharmacyRoleBinding[];
        };
        applyRemotePatch((prev) => ({
          ...prev,
          featureFlags: d.featureFlags ? { ...prev.featureFlags, ...d.featureFlags } : prev.featureFlags,
          salesSettings: d.salesSettings ? { ...DEFAULT_SALES_SETTINGS, ...d.salesSettings } : prev.salesSettings,
          maxMarkupCapPct: typeof d.maxMarkupCapPct === 'number'? d.maxMarkupCapPct : prev.maxMarkupCapPct,
          roleBindings: Array.isArray(d.roleBindings) && d.roleBindings.length > 0 ? d.roleBindings : prev.roleBindings,
        }));
      },
      () => {}
    );

    // 2. Commerce data, pulled as deltas instead of listening to whole collections.
    // Firestore bills per document returned, so a pull that finds nothing is free.
    scheduleCommerceDeltaPull(0);

    realtimeUnsubscribers = [u1];
  } catch {
    /* keep local state if Firestore is offline */
  }
}

export function stopCommerceRealtimeSync(): void {
  realtimeUnsubscribers.forEach((u) => {
    try {
      u();
    } catch {
      /* ignore */
    }
  });
  realtimeUnsubscribers = [];
  realtimeStarted = false;
}

export async function hydrateCommerceFlagsFromCloud(): Promise<void> {
  startCommerceRealtimeSync();
}

export const ORDER_CHAT_TTL_MS = 24 * 60 * 60 * 1000;
const E2E_PREFIX = 'dw_e2e:v1:';

function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
  return new Uint8Array(out);
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function xorWithKey(bytes: Uint8Array, seed: string): Uint8Array {
  const key = utf8ToBytes(seed || 'DAWAYA_PRIVATE_KEY');
  const res = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    res[i] = bytes[i] ^ key[i % key.length] ^ ((i * 31) & 0xff);
  }
  return res;
}

export function encodePrivateOrderMsg(plainText: string, orderId: string, pharmacyId: string): string {
  const clean = String(plainText || '');
  if (!clean || clean.startsWith(E2E_PREFIX)) return clean;
  try {
    const xored = xorWithKey(utf8ToBytes(clean), `${orderId}::${pharmacyId}::DAWAYA_E2E_V1`);
    let bin = '';
    for (let i = 0; i < xored.length; i++) bin += String.fromCharCode(xored[i]);
    return E2E_PREFIX + btoa(bin);
  } catch {
    return clean;
  }
}

export function decodePrivateOrderMsg(rawText: string, orderId: string, pharmacyId: string): string {
  const raw = String(rawText || '');
  if (!raw.startsWith(E2E_PREFIX)) return raw;
  try {
    const bin = atob(raw.slice(E2E_PREFIX.length));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytesToUtf8(xorWithKey(bytes, `${orderId}::${pharmacyId}::DAWAYA_E2E_V1`));
  } catch {
    return raw;
  }
}

export function getVisibleOrderChat(order: DawayaCommerceOrder, now = Date.now()): OrderChatMessage[] {
  const list = Array.isArray(order?.chat) ? order.chat : [];
  if (order?.chatExpiresAt && now > order.chatExpiresAt) return [];
  const clearedAt = order?.chatClearedAt || 0;
  return list
    .filter((m) => {
      if (!m) return false;
      if (clearedAt && m.sentAt && m.sentAt <= clearedAt) return false;
      if (m.sentAt && now - m.sentAt > ORDER_CHAT_TTL_MS) return false;
      return true;
    })
    .map((m) => ({
      ...m,
      text: decodePrivateOrderMsg(m.text, order.id, order.pharmacyId),
    }));
}

export function getRemainingChatHours(order: DawayaCommerceOrder, now = Date.now()): number {
  const exp = order?.chatExpiresAt || ((order?.updatedAt || order?.createdAt || now) + ORDER_CHAT_TTL_MS);
  const diff = exp - now;
  if (diff <= 0) return 0;
  return Math.max(1, Math.ceil(diff / (60 * 60 * 1000)));
}

/**
 * Defaults to zero-Firestore local mode (syncCloud = false) so Home & Drug Search
 * never consume Firebase Spark reads. Pass { syncCloud: true } only on active
 * Cart/Orders, Pharmacy Portal, Courier, or Admin screens.
 */
export function useDawayaCommerce(options?: { syncCloud?: boolean }) {
  const syncCloud = Boolean(options?.syncCloud);
  const [state, setState] = useState<DawayaCommerceState>(() => getCommerceState());

  useEffect(() => {
    if (syncCloud) {
      startCommerceRealtimeSync();
    }
    const onChange = () => setState(getCommerceState());
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, [syncCloud]);

  return { state, updateState: updateCommerceState };
}

export function computeUnitPricing(
  state: DawayaCommerceState,
  pharmacyId: string,
  medId: string,
  fallbackBoxPrice = 50
) {
  const ph = state.pharmacies.find((p) => p.id === pharmacyId);
  const rule = state.unitRules[pharmacyId]?.[medId] || {
    boxPrice: fallbackBoxPrice,
    looseBoxBase: fallbackBoxPrice,
    stripsPerBox: 2,
    tabsPerStrip: 10,
    allowStrip: true,
    allowTablet: false,
  };
  const strips = Math.max(1, Number(rule.stripsPerBox) || 1);
  const tabsPerStrip = Math.max(1, Number(rule.tabsPerStrip) || 1);
  const totalTabs = strips * tabsPerStrip;
  const unified = Boolean(state.featureFlags.unifiedPharmacyPrices);
  const cataloguePrice = getCataloguePrice(medId);
  const priceUnavailable = unified && !cataloguePrice;
  const boxPrice = unified ? (cataloguePrice || 0) : Math.max(1, Number(rule.boxPrice) || 1);
  const markupActive = Boolean(!unified && state.featureFlags.retailMarkupEnabled && ph?.allowLooseMarkup);
  const maxAllowedBase = Math.round(boxPrice * (1 + state.maxMarkupCapPct / 100));
  const effectiveLooseBase = markupActive
    ? Math.min(maxAllowedBase, Math.max(boxPrice, Number(rule.looseBoxBase) || boxPrice))
    : boxPrice;

  const round = (v: number) =>
    state.featureFlags.autoRoundCashEnabled ? Math.ceil(v * 2) / 2 : Math.round(v * 100) / 100;

  return {
    ...rule,
    unified,
    priceUnavailable,
    stripsPerBox: strips,
    tabsPerStrip,
    totalTabs,
    boxPrice,
    markupActive,
    maxAllowedBase,
    effectiveLooseBase,
    stripPrice: round(effectiveLooseBase / strips),
    tabletPrice: round(effectiveLooseBase / totalTabs),
  };
}

/**
 * Asks the server to put returned or cancelled units back on the pharmacy's shelf.
 * Used where the pharmacy app may not be open at all: the courier after a return, and
 * the customer after declining. Best effort on purpose: if the endpoint is down or not
 * configured yet, the on-open catch-up hook still applies the same movement.
 */
/** Pharmacy ids whose private document this browser has loaded (and may write back). */
const privateLoadedPharmacyIds = new Set<string>();

/**
 * Live subscription to one pharmacy's private document: cost prices, couriers with
 * their phones, the stock ledger and the sheet mappings. Only a member of that
 * pharmacy can read it, so only the screens that work for that pharmacy call this.
 */
export function subscribePharmacyPrivate(pharmacyId: string): Unsubscribe {
  if (!pharmacyId || !configured || !db) return () => {};
  privateLoadedPharmacyIds.add(pharmacyId);
  return onSnapshot(
    doc(db, COL_PHARMACY_PRIVATE, pharmacyId),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() as {
        inventories?: Record<string, PharmacyMedStock>;
        stockLedger?: StockMovementEntry[];
        sheetMappings?: Record<string, string>;
        couriers?: PharmacyCourier[];
      };
      applyRemotePatch((prev) => {
        const nextCouriers = Array.isArray(d.couriers) ? d.couriers : null;
        return {
          ...prev,
          inventories: d.inventories ? { ...prev.inventories, [pharmacyId]: d.inventories } : prev.inventories,
          stockLedger: Array.isArray(d.stockLedger) ? { ...prev.stockLedger, [pharmacyId]: d.stockLedger } : prev.stockLedger,
          sheetMappings: d.sheetMappings ? { ...prev.sheetMappings, [pharmacyId]: d.sheetMappings } : prev.sheetMappings,
          couriers: nextCouriers
            ? [...prev.couriers.filter((c) => c.pharmacyId !== pharmacyId), ...nextCouriers]
            : prev.couriers,
        };
      });
    },
    () => {}
  );
}

export interface ServerStockReturnResult {
  /** The endpoint answered 2xx. */
  ok: boolean;
  /** Units actually went back on the shelf in this call. */
  applied: boolean;
  /** Another caller had already applied this order's restore. */
  already: boolean;
  /** Why nothing was applied: NOT_CANCELLED, NOT_DEDUCTED, NO_LINES, NO_PHARMACY. */
  reason?: string;
}

/**
 * Same call as requestServerStockReturn, but keeps the endpoint's answer so the caller can
 * tell "the shelf was restored"from "the order was not cancelled yet when the server looked".
 */
export async function requestServerStockReturnDetailed(
  orderId: string,
  kind: 'return'| 'cancel'
): Promise<ServerStockReturnResult> {
  const failed: ServerStockReturnResult = { ok: false, applied: false, already: false };
  try {
    const user = auth?.currentUser;
    if (!user) return failed;
    const token = await user.getIdToken();
    const resp = await fetch('/api/stock-return', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
      body: JSON.stringify({ orderId, kind }),
    });
    let body: { applied?: unknown; already?: unknown; reason?: unknown } | null = null;
    try {
      body = (await resp.json()) as { applied?: unknown; already?: unknown; reason?: unknown };
    } catch {
      body = null;
    }
    return {
      ok: resp.ok,
      applied: body?.applied === true,
      already: body?.already === true,
      reason: typeof body?.reason === 'string'? body.reason : undefined,
    };
  } catch {
    return failed;
  }
}

export async function requestServerStockReturn(
  orderId: string,
  kind: 'return'| 'cancel'
): Promise<boolean> {
  const result = await requestServerStockReturnDetailed(orderId, kind);
  return result.ok;
}

export function unitsToBaseTablets(
  state: DawayaCommerceState,
  pharmacyId: string,
  medId: string,
  unit: RetailUnit,
  qty: number
): number {
  const c = computeUnitPricing(state, pharmacyId, medId);
  if (unit === 'box') return qty * c.totalTabs;
  if (unit === 'strip') return qty * c.tabsPerStrip;
  return qty;
}

export function formatShelfBreakdown(
  state: DawayaCommerceState,
  pharmacyId: string,
  medId: string
): string {
  const inv = state.inventories[pharmacyId]?.[medId];
  if (!inv) return '0 علبة';
  const c = computeUnitPricing(state, pharmacyId, medId);
  const total = Math.max(0, Math.round(inv.shelfUnits));
  const boxes = Math.floor(total / c.totalTabs);
  const rem = total % c.totalTabs;
  const strips = Math.floor(rem / c.tabsPerStrip);
  const tabs = rem % c.tabsPerStrip;
  return [
    `${boxes} علبة`,
    strips > 0 ? `${strips} شريط`: '',
    tabs > 0 ? `${tabs} حباية`: '',
  ]
    .filter(Boolean)
    .join('+ ');
}

export function isValidEgyptianMobile(phone: string): boolean {
  return /^01[0125][0-9]{8}$/.test((phone || '').trim());
}


/**
 * Subscribes to commerceOrders & commerceRxThreads using Firestore-rule-compliant queries
 * so both Pharmacy Owners (filtered by pharmacyId) and Customers (filtered by patientUid)
 * receive real-time orders and Rx threads without hitting permission-denied.
 */
export function subscribeScopedCommerceOrdersAndRx(opts: {
  uid?: string | null;
  role?: string | null;
  pharmacyId?: string | null;
}): () => void {
  if (!configured || !db) return () => {};
  const { uid, role, pharmacyId } = opts;
  if (!uid) return () => {};

  const isAdmin = role === 'owner'|| role === 'super_admin'|| role === 'admin';
  const unsubs: Unsubscribe[] = [];

  const mergeOrders = (incoming: DawayaCommerceOrder[], removedIds: string[] = []) => {
    applyRemotePatch((prev) => {
      const byId = new Map(prev.orders.map((o) => [o.id, o]));
      // A document deleted on the server must disappear locally too. Only ids that
      // Firestore itself reported as removed in a non-cached snapshot are dropped,
      // so a partial or failed read can never wipe the cache.
      for (const rid of removedIds) {
        if (rid) byId.delete(rid);
      }
      for (const ord of incoming) {
        if (ord && ord.id) byId.set(ord.id, ord);
      }
      const merged = Array.from(byId.values()).sort(
        (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
      );
      return { ...prev, orders: merged };
    });
    // Raise the customer's alert for every status change this device just received.
    detectOrderStatusAlerts(getCommerceState().orders, uid);
  };

  const mergeRx = (incoming: RxQuoteThread[]) => {
    applyRemotePatch((prev) => {
      const byId = new Map(prev.rxThreads.map((r) => [r.id, r]));
      for (const th of incoming) {
        if (th && th.id) byId.set(th.id, th);
      }
      const merged = Array.from(byId.values()).sort(
        (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
      );
      return { ...prev, rxThreads: merged };
    });
  };

  const attachOrderQuery = (qRef: any) => {
    try {
      const u = onSnapshot(
        qRef,
        (snap: any) => {
          const list: DawayaCommerceOrder[] = [];
          snap.forEach((dSnap: any) => {
            const d = dSnap.data() as DawayaCommerceOrder;
            if (d) list.push({ ...d, id: d.id || dSnap.id });
          });
          const removedIds: string[] = [];
          try {
            const fromCache = Boolean(snap?.metadata?.fromCache);
            if (!fromCache && typeof snap.docChanges === 'function') {
              for (const ch of snap.docChanges()) {
                if (ch && ch.type === 'removed'&& ch.doc?.id) removedIds.push(ch.doc.id);
              }
            }
          } catch {
            /* ignore change metadata errors */
          }
          mergeOrders(list, removedIds);
        },
        () => {}
      );
      unsubs.push(u);
    } catch {}
  };

  const attachRxQuery = (qRef: any) => {
    try {
      const u = onSnapshot(
        qRef,
        (snap: any) => {
          const list: RxQuoteThread[] = [];
          snap.forEach((dSnap: any) => {
            const d = dSnap.data() as RxQuoteThread;
            if (d) list.push({ ...d, id: d.id || dSnap.id });
          });
          mergeRx(list);
        },
        () => {}
      );
      unsubs.push(u);
    } catch {}
  };

  if (isAdmin) {
    attachOrderQuery(collection(db, COL_ORDERS));
    attachRxQuery(collection(db, COL_RX));
  } else {
    // 1. Always subscribe to orders/Rx placed by this user as a patient
    attachOrderQuery(query(collection(db, COL_ORDERS), where('patientUid', '==', uid)));
    attachRxQuery(query(collection(db, COL_RX), where('patientUid', '==', uid)));

    // 2. If bound to a pharmacy, subscribe to ALL orders/Rx directed to that pharmacyId!
    if (pharmacyId) {
      attachOrderQuery(query(collection(db, COL_ORDERS), where('pharmacyId', '==', pharmacyId)));
      attachRxQuery(query(collection(db, COL_RX), where('pharmacyId', '==', pharmacyId)));
    }

    // 3. If courier, subscribe to orders assigned to this courier. The rules scope a
    // courier to `courierUid`(the courier's own login), while `courierId`is the
    // pharmacy's internal record id, so filtering on it returned nothing.
    if (role === 'courier') {
      attachOrderQuery(query(collection(db, COL_ORDERS), where('courierUid', '==', uid)));
    }
  }

  return () => {
    unsubs.forEach((u) => {
      try { u(); } catch {}
    });
  };
}

/**
 * Anti-spam limits shared by order chat and prescription threads.
 * One message every 5 seconds, at most 20 messages per hour per conversation.
 * Client-side guard only: it never logs message content, and the server rules
 * remain the authority on who may read or write a conversation.
 */
export const MESSAGE_MIN_INTERVAL_MS = 5 * 1000;
export const MESSAGE_HOURLY_LIMIT = 20;
export const MESSAGE_HOURLY_WINDOW_MS = 60 * 60 * 1000;

export interface MessageRateLimitResult {
  allowed: boolean;
  /** Seconds the customer must wait before sending again (0 when allowed). */
  waitSeconds: number;
  reason: 'interval' | 'hourly' | null;
}

export function checkMessageRateLimit(
  ownMessageTimestamps: number[],
  now = Date.now()
): MessageRateLimitResult {
  const stamps = (Array.isArray(ownMessageTimestamps) ? ownMessageTimestamps : [])
    .filter((t) => typeof t === 'number' && Number.isFinite(t) && t <= now)
    .sort((a, b) => a - b);
  const last = stamps[stamps.length - 1];
  if (last && now - last < MESSAGE_MIN_INTERVAL_MS) {
    return {
      allowed: false,
      waitSeconds: Math.max(1, Math.ceil((MESSAGE_MIN_INTERVAL_MS - (now - last)) / 1000)),
      reason: 'interval',
    };
  }
  const inWindow = stamps.filter((t) => now - t < MESSAGE_HOURLY_WINDOW_MS);
  if (inWindow.length >= MESSAGE_HOURLY_LIMIT) {
    const oldest = inWindow[inWindow.length - MESSAGE_HOURLY_LIMIT];
    return {
      allowed: false,
      waitSeconds: Math.max(1, Math.ceil((MESSAGE_HOURLY_WINDOW_MS - (now - oldest)) / 1000)),
      reason: 'hourly',
    };
  }
  return { allowed: true, waitSeconds: 0, reason: null };
}

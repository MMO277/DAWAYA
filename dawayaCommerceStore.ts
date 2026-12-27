import { getCataloguePrice } from './commerceCataloguePrices';
import {
  OrderPayment,
  PaymentProof,
  PharmacyPaymentMethods,
  normalizePaymentMethods,
} from './paymentMethods';
export type { OrderPayment, PaymentMethod, PaymentStatus, PharmacyPaymentMethods, PaymentProof, PaymentProofStatus } from './paymentMethods';
import { resolveUnitRules, sanitizeConversionRules, unitRulesMirrorPatch } from './unitRules.ts';
import {
  COL_PHARMACY_COST_PRIVATE,
  PharmacyCosts,
  canSeePharmacyCost,
  mergeCostsIntoInventories,
  sanitizeCosts,
  splitInventoriesCost,
} from './pharmacyCostPrivate';
import { detectOrderStatusAlerts } from './dawayaNotifications';
import {
  ORDER_CHAT_COLLECTION,
  ORDER_CHAT_FIELDS,
  OrderChatDoc,
  mergeOrderChatMessages,
  newOrderChatMessages,
  orderChatMessageKey,
} from './orderChatDoc';
import { buildRxQuoteApprovalPatch } from './rxChatPatient';
import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
  Unsubscribe,
  where,
} from './firestoreLazy';
import { auth, db, configured } from './firestoreLazy';
import { DeltaDoc, pullCommerceDeltas } from './commerceDeltaSync';
import { coalesceRequest, coalescedRequestIfInFlight } from './requestCoalescing';
import {
  ACTIVE_RX_STATUSES,
  ORDER_ACTIVE_LISTENER_LIMIT,
  ORDER_RECENT_LISTENER_LIMIT,
  RX_ACTIVE_LISTENER_LIMIT,
  RX_RECENT_LISTENER_LIMIT,
  isMissingIndexError,
  listenerWindowCutoff,
  shouldRunPeriodicSync,
  unionListenerDocs,
} from './listenerBounds';
import {
  AcceptanceLineDecision,
  AcceptanceMode,
  ExpectedOrderLine,
  OrderAcceptanceError,
  OrderAcceptancePlan,
  planPharmacyOrderAcceptance,
} from './pharmacyOrderAcceptance';
import {
  acceptOrderViaTrustedWorker,
  trustedAcceptEnabled,
  customerDecisionViaTrustedWorker,
  notReceivedViaTrustedWorker,
  pharmacyReturnViaTrustedWorker,
  pharmacyCancelViaTrustedWorker,
  paymentInstructionsViaTrustedWorker,
  paymentSentViaTrustedWorker,
  paymentProofDecisionViaTrustedWorker,
  paymentConfirmViaTrustedWorker,
  courierReturnViaTrustedWorker,
  prescriptionVerifyViaTrustedWorker,
  patientCancelViaTrustedWorker,
  cancellationDecisionViaTrustedWorker,
  addressEditViaTrustedWorker,
  failedDeliveryViaTrustedWorker,
  disputeDeliveryViaTrustedWorker,
  expirePendingViaTrustedWorker,
  refundConfirmViaTrustedWorker,
  trustedAcceptBaseUrl,
  PaymentInstructionsResult,
  TrustedOrderFlowResult,
} from './trustedOrderAcceptClient';
import {
  loadDeliveryProfileFromAccount,
  readLocalDeliveryProfile,
  saveDeliveryProfileToAccount,
  writeLocalDeliveryProfile,
} from './customerDeliveryProfile';

export type RetailUnit = 'box'| 'strip'| 'tablet';
export type OrderStatus =
  | 'pending'
  | 'seen'
  | 'expired'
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
  'seen',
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
  /** P1 registry: canonical id shared by partners/pharmacies/commerce docs. */
  canonicalPharmacyId?: string;
  sourceApplicationId?: string;
  verificationStatus?: string;
  partnershipStatus?: string;
  /** Synced from Dawaya Pharmacies; patient app must respect closed/busy. */
  operatingStatus?: 'open' | 'busy' | 'closed';
  prepMinutes?: number;
  /** On/off flags only — account identifiers live in the private payment doc. */
  paymentMethods?: PharmacyPaymentMethods;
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

export interface OrderLineAlternative {
  medId: string;
  name: string;
  unitPrice: number;
  qty: number;
  unit: RetailUnit;
  /** True only after the customer approved and the server deducted it. */
  deducted?: boolean;
}

export interface OrderLineItem {
  medId: string;
  medName: string;
  unit: RetailUnit;
  qty: number;
  unitPrice: number;
  returnedQty: number;
  /** Quantity already restocked by a return (cumulative-delta guard). */
  restockedQty?: number;
  availability?: OrderItemAvailability;
  alternativeName?: string;
  /** Server snapshot of the proposed alternative (catalogue-priced). */
  alternative?: OrderLineAlternative;
  /** True when this line's original medicine was deducted from stock. */
  deducted?: boolean;
  /** Server flag at creation: Rx/controlled line, prescription review required. */
  rxRequired?: boolean;
}

/** Special (non-catalogue) line from the order assistant: unpriced
 * until the assigned pharmacy prices or rejects it at accept time;
 * the patient then approves the final total before payment. */
export interface OrderCustomItem {
  customId: string;
  name: string;
  qty: number;
  note?: string;
  unitPrice: number | null;
  pricingStatus: 'pending_pharmacy' | 'priced' | 'rejected';
  availability: 'pending' | 'available' | 'unavailable';
  pricedAt?: number;
}

export interface OrderReturnRequest {
  by: 'customer';
  reason: string;
  at: number;
  state: 'pending' | 'confirmed';
  confirmedAt?: number;
}

export interface OrderLineSummary {
  /** Value of every line at its full requested quantity (original prices). */
  gross: number;
  /**
   * Provisional charge if the customer approves: available lines at their
   * price + alternative lines at the alternative's price. Unavailable
   * lines are dropped. Alternatives are not charged before approval.
   */
  chargeable: number;
  /** gross - chargeable, i.e. the amount dropped for unavailable lines. */
  deduction: number;
  unavailableCount: number;
  alternativeCount: number;
  /** Available-lines subtotal (already deducted at accept). */
  availableSubtotal: number;
  /** Alternative-lines subtotal at alternative prices (pending approval). */
  alternativeSubtotal: number;
}

/**
 * One place that turns order lines into money, so the pharmacy screen, the
 * confirm action and the courier screen can never disagree about the total.
 * Alternative lines are still sold (the substitute is handed over), so only
 * `unavailable`lines are dropped from the charge.
 */
export function summarizeOrderLines(items: OrderLineItem[]): OrderLineSummary {
  let gross = 0;
  let availableSubtotal = 0;
  let alternativeSubtotal = 0;
  let unavailableCount = 0;
  let alternativeCount = 0;
  (items || []).forEach((it) => {
    const lineTotal = Number(it.unitPrice || 0) * Number(it.qty || 0);
    gross += lineTotal;
    if (it.availability === 'unavailable') {
      unavailableCount += 1;
    } else if (it.availability === 'alternative') {
      alternativeCount += 1;
      const alt = it.alternative;
      alternativeSubtotal += alt
        ? Number(alt.unitPrice || 0) * Number(alt.qty || it.qty || 0)
        : lineTotal;
    } else {
      availableSubtotal += lineTotal;
    }
  });
  const round = (n: number) => Math.round(n * 100) / 100;
  const chargeable = availableSubtotal + alternativeSubtotal;
  return {
    gross: round(gross),
    chargeable: round(chargeable),
    deduction: round(gross - chargeable),
    unavailableCount,
    alternativeCount,
    availableSubtotal: round(availableSubtotal),
    alternativeSubtotal: round(alternativeSubtotal),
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
  cancelledBy?: 'patient'| 'pharmacy'| 'system'| string;
  cancelledByUid?: string;
  cancelStage?: string;
  cancellationRequest?: {
    state: 'pending' | 'approved' | 'declined' | 'approved_returning';
    stage?: string; reason?: string; at?: number; decidedAt?: number;
    decisionReason?: string;
  };
  deliveryFailure?: {
    reasonCode: string; labelAr?: string; fault?: string;
    action?: string; state?: string; at?: number; finalizedAt?: number;
    disputed?: boolean; pointsApplied?: number;
  };
  deliveryAttempts?: number;
  deliveryFeeOwed?: number;
  deliveryFeeResponsibility?: string;
  contactStatus?: 'saved' | 'missing';
  contactPhoneVerified?: boolean;
  addressVersion?: number;
  expiresAt?: number;
  expiredAt?: number;
  /** The customer's one-tap rating after delivery, shown in the pharmacy's report. */
  rating?: { stars: number; note?: string; at: number };
  items: OrderLineItem[];
  /** Order-assistant special lines (server-written; absent on normal orders). */
  customItems?: OrderCustomItem[];
  hasCustomItems?: boolean;
  customSubtotal?: number;
  orderSource?: string;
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
  /** Pharmacy cancel reason (awaiting_customer cancel), customer-visible. */
  cancelReason?: string;
  /** Return reason confirmed by the pharmacy, customer-visible. */
  returnReason?: string;
  returnedAt?: number;
  returnRestockedAt?: number;
  /** Customer «لم يصلني الطلب» report awaiting pharmacy confirmation. */
  returnRequest?: OrderReturnRequest;
  /** True while totals await the customer's decision on alternatives. */
  /** Chosen at checkout; server-owned after creation (see paymentMethods.ts). */
  payment?: OrderPayment;
  totalsProvisional?: boolean;
  provisionalTotal?: number | null;
  availableSubtotal?: number;
  alternativeSubtotal?: number;
  /** Mirrored in memory from commerceOrderChats/{id}; never stored on the order doc. */
  chatExpiresAt?: number;
  /** Local view filter only; never synced. */
  chatClearedAt?: number;
  chatContentPurgedAt?: number;
  /** Server-set at creation when any line is Rx/controlled. */
  prescriptionReviewRequired?: boolean;
  prescriptionVerifiedAt?: number;
  prescriptionThreadId?: string;
  promoCode?: string;
  time: string;
  createdAt?: number;
  updatedAt?: number;
  /** Set when the order reaches a terminal status and leaves the working list. */
  archivedAt?: number;
  /**
   * In-memory only: overlaid by the store from commerceOrderChats/{id}
   * (legacy order.chat is a read fallback until retention migrates it).
   * orderDocPayload strips it, so it is never written to commerceOrders.
   */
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
  /** Server-stamped: content (messages + image) is purged 24h after last activity. */
  retentionExpiresAt?: number;
  contentPurgedAt?: number;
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
  acceptingOrders: false, cashOnDeliveryEnabled: true, // fail closed until real config loads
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
// Purchase costs: owner/manager of that pharmacy only (see
// pharmacyCostPrivate.ts). Never merged into staff state or cache.
const COL_PHARMACY_COST = COL_PHARMACY_COST_PRIVATE;
// One staff binding per person, readable only by that person and an admin.
const COL_STAFF_ROLES = 'commerceStaffRoles';
const COL_ORDERS = 'commerceOrders';
const COL_ORDER_CONTACTS = 'commerceOrderContacts';
// Patient–pharmacy order chat: its own document per order, readable only
// by the patient + assigned pharmacy. Never on the order document, which
// the assigned courier reads whole (2026-12-27 separation).
const COL_ORDER_CHATS = ORDER_CHAT_COLLECTION;
/** Order-chat content is deleted server-side 24h after the last message. */
export const ORDER_CHAT_TTL_MS = 24 * 60 * 60 * 1000;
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
/** Screens currently holding realtime sync; the last one out tears it down. */
let realtimeRefCount = 0;

function persistLocalCache(st: DawayaCommerceState) {
  if (typeof window !== 'undefined') {
    try {
      // P0-2: staff bindings (names/emails/pharmacy ids) never persist in the
      // device cache. They are re-read from commerceStaffRoles after sign-in,
      // scoped by Firestore rules to the person themselves or an admin.
      // Orders, Rx threads and order contacts are private conversations
      // (chat, prescription, phone/address): same rule, never persisted.
      // The bounded scoped listeners repopulate them after sign-in.
      // Costs never persist on the device: an owner/manager reloads
      // them from the cost document, staff must never hold them at all
      // (shared-device cache included).
      const cacheInventories: Record<string, Record<string, PharmacyMedStock>> = {};
      for (const [phId, inv] of Object.entries(st.inventories || {})) {
        cacheInventories[phId] = splitInventoriesCost(
          inv as unknown as Record<string, Record<string, unknown>>,
        ).inventories as unknown as Record<string, PharmacyMedStock>;
      }
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...st,
          roleBindings: [], orders: [], rxThreads: [], orderContacts: {}, promoCodes: [],
          inventories: cacheInventories,
        })
      );
      window.dispatchEvent(
        new CustomEvent('dawaya:commerce-shell-changed', {
          detail: {
            shoppingAndCartEnabled: Boolean(st.featureFlags?.shoppingAndCartEnabled),
            deliveryAndCourierEnabled: st.featureFlags?.deliveryAndCourierEnabled !== false,
            cartCount: (st.cart || []).reduce((sum, item) => sum + (Number(item?.qty) || 0), 0),
          },
        }),
      );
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

export function subscribeCommerceState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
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
          // P0-2: never resurrect staff bindings from an old device cache
          // (it may hold the full legacy list). Secure listeners repopulate.
          roleBindings: [],
          // Same for private orders/Rx/contacts an older build persisted.
          orders: [],
          rxThreads: [],
          orderContacts: {},
          // Promo codes are never resurrected from the device cache: an
          // older build cached the full enumerated list. A customer
          // re-fetches only the code they type; managers/admin re-pull
          // their scoped list after sign-in.
          promoCodes: [],
          // Sales settings likewise never come from this device's cache: a stale
          // acceptingOrders:true must not reopen checkout UI after commerce closes.
          salesSettings: { ...DEFAULT_SALES_SETTINGS },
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
        // Legacy device caches may still carry cost prices inside
        // inventories: strip them on load, always.
        if (memoryState.inventories && typeof memoryState.inventories === 'object') {
          const cleaned: Record<string, Record<string, PharmacyMedStock>> = {};
          for (const [phId, inv] of Object.entries(memoryState.inventories)) {
            cleaned[phId] = splitInventoriesCost(
              (inv || {}) as unknown as Record<string, Record<string, unknown>>,
            ).inventories as unknown as Record<string, PharmacyMedStock>;
          }
          memoryState.inventories = cleaned;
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
const ORDER_SERVER_BORN_FIELDS = [
  'deducted', 'stockDeductedAt', 'stockDeductionSkipped',
  'stockRestoreAppliedAt', 'stockReturnAppliedAt', 'stockRestoreFailedAt',
  'returnRestockedAt', 'returnedAt', 'returnReason', 'cancelReason',
  'locationRevealed', 'customerApproval', 'customerDecidedAt',
  'acceptedVia', 'totalsProvisional', 'provisionalTotal',
  'availableSubtotal', 'alternativeSubtotal', 'customItems', 'hasCustomItems',
  'customSubtotal', 'orderSource', 'courierId', 'courierUid',
  'courierName', 'courierPhone', 'courierAssignedAt', 'rating',
  'archivedAt', 'seenAt', 'pickedUpAt', 'deliveredAt', 'deliveredBy',
  'cancelledAt', 'cancelledBy', 'chatExpiresAt', 'chatClearedAt',
  'returnRequest', 'rejectionReason',
];

export function orderDocPayload(
  order: DawayaCommerceOrder,
  now = Date.now(),
  opts: { forCreate?: boolean } = {}
): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...(order as unknown as Record<string, unknown>) };
  delete payload.savedAddress;
  delete payload.savedPhone;
  delete payload.savedGps;
  // Chat never rides on the order document (the assigned courier reads
  // it whole): messages live in commerceOrderChats/{orderId}, written by
  // appendOrderChatMessages. Stripping at this single choke point means
  // no screen can leak them back onto commerceOrders by accident, and
  // the rules deny any client write that tries.
  for (const f of ORDER_CHAT_FIELDS) delete payload[f];
  if (opts.forCreate) {
    // A client-created order is born pending with only the patient's own
    // choices (lines, money quote, payment method). Every server-owned
    // stamp is stripped here — the rules reject an order born with any
    // of them, even a false/empty one.
    for (const f of ORDER_SERVER_BORN_FIELDS) delete payload[f];
    payload.returnNote = '';
  } else {
    // Payment state is server-owned after creation: a stale client must
    // never revert a confirmed receipt by re-writing the whole order.
    delete payload.payment;
  }
  payload.updatedAt = now;
  return cleanDoc(payload);
}

export interface SubmitOrderInput {
  pharmacyId: string;
  items: Array<{ medId: string; unit: RetailUnit; qty: number }>;
  /** Confirmed special lines from the order assistant (unpriced). */
  customItems?: Array<{ name: string; qty: number; note?: string }>;
  paymentMethod: string;
  promoCode?: string;
  patientName?: string;
  prescriptionThreadId?: string;
  /** Validated server-side and stored atomically with the order. */
  contact?: { phone: string; address: string; gps?: string };
  /** Same key on retry = same order, never a duplicate. */
  idempotencyKey?: string;
  /** Patient confirmation that Rx/controlled lines are intended. */
  rxConfirmed?: boolean;
}

async function postTrustedCreate<T>(path: string, body: Record<string, unknown>, pick: (data: any) => T | null): Promise<T> {
  const user = auth?.currentUser;
  if (!user) throw new Error('لازم تسجل دخولك الأول، ومفيش حاجة اتبعتت.');
  const idToken = await user.getIdToken();
  const base = trustedAcceptBaseUrl().replace(/\/+$/, '');
  let resp: Response;
  try {
    resp = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('مفيش اتصال بخدمة الطلبات، ومفيش حاجة اتبعتت. جرّب تاني.');
  }
  const data = await resp.json().catch(() => ({}));
  const picked = resp.ok && data?.ok === true ? pick(data) : null;
  if (!picked) throw new Error(String(data?.message || 'الإرسال ما كملش، ومفيش حاجة اتبعتت.'));
  return picked;
}

/**
 * Creates one order ONLY through the trusted endpoint, which validates
 * the medicines, quantities, approved pharmacy, promo discount and
 * payment method server-side and returns the order as stored (server
 * prices/totals). Direct Firestore creation is denied in the rules.
 * Throws on any failure so the caller never shows a false success.
 */
export async function submitCommerceOrder(input: SubmitOrderInput): Promise<DawayaCommerceOrder> {
  return postTrustedCreate('/api/orders', {
    pharmacyId: input.pharmacyId,
    items: input.items.map((it) => ({ medId: it.medId, unit: it.unit, qty: it.qty })),
    ...(input.customItems?.length
      ? { customItems: input.customItems.map((it) => ({ name: it.name, qty: it.qty, ...(it.note ? { note: it.note } : {}) })) }
      : {}),
    paymentMethod: input.paymentMethod,
    ...(input.promoCode ? { promoCode: input.promoCode } : {}),
    ...(input.patientName ? { patientName: input.patientName } : {}),
    ...(input.prescriptionThreadId ? { prescriptionThreadId: input.prescriptionThreadId } : {}),
    ...(input.contact ? { contact: input.contact } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(input.rxConfirmed !== undefined ? { rxConfirmed: input.rxConfirmed } : {}),
  }, (data) => (data?.order?.id
    ? ({ ...data.order, contactSaved: data.contactSaved === true } as DawayaCommerceOrder & { contactSaved?: boolean })
    : null));
}

/** Creates one prescription thread ONLY through the trusted endpoint. */
export async function submitRxThread(input: {
  pharmacyId: string;
  patientName?: string;
  text?: string;
  imageDataUrl?: string;
}): Promise<RxQuoteThread> {
  return postTrustedCreate('/api/rx-threads', {
    pharmacyId: input.pharmacyId,
    ...(input.patientName ? { patientName: input.patientName } : {}),
    ...(input.text ? { text: input.text } : {}),
    ...(input.imageDataUrl ? { imageDataUrl: input.imageDataUrl } : {}),
  }, (data) => (data?.thread?.id ? (data.thread as RxQuoteThread) : null));
}

/**
 * Patient approves a pharmacy Rx quote (quoted -> approved) WITHOUT an
 * order or payment. Writes only the fields firestore.rules allows the
 * patient (messages/status/updatedAt/retentionExpiresAt) and only after
 * Firestore accepts does the local thread flip — no fake success.
 */
export async function approveRxQuote(
  thread: RxQuoteThread,
  patientUid: string,
): Promise<boolean> {
  if (!configured || !db) throw new Error('commerce store is not configured');
  const patch = buildRxQuoteApprovalPatch(thread, patientUid, Date.now());
  if (!patch) return false;
  await updateDoc(doc(db, COL_RX, thread.id), patch);
  applyRemotePatch((prev) => ({
    ...prev,
    rxThreads: prev.rxThreads.map((t) =>
      t.id === thread.id ? { ...t, ...patch } : t),
  }));
  return true;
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

/**
 * Phase 3.4: keep the private conversion mirror in step with the canonical
 * public unitRules. Only {stripsPerBox, tabsPerStrip} is mirrored — prices
 * stay on the public document, inventories/cost stay private. mergeFields
 * replaces the whole unitRules map so a deleted medicine cannot linger in
 * the mirror (a plain merge:true would merge nested maps and keep it).
 */
async function writeUnitRulesMirror(pharmacyId: string, mirror: Record<string, unknown>): Promise<void> {
  if (!configured || !db || !pharmacyId) return;
  await setDoc(
    doc(db, COL_PHARMACY_PRIVATE, pharmacyId),
    { pharmacyId, unitRules: mirror },
    { mergeFields: ['pharmacyId', 'unitRules'] }
  );
}


/* ── Cost-price separation ──────────────────────────────────────────
 * Costs live in commercePharmacyCostPrivate/{pharmacyId} (owner/
 * manager strict only). This browser only ever requests that document
 * after proving, from the same sources the rules trust (roles/{uid},
 * verified-email staff binding, pharmacy ownerUid), that the signed-in
 * user is that pharmacy's owner/manager. Pharmacist, employee,
 * courier, patient and platform-admin sessions never request it, and
 * any cost values already in local state for that pharmacy are purged
 * as soon as a non-manager resolution lands. */
const pharmacyCostsCache = new Map<string, PharmacyCosts>();
const pharmacyCostLoaded = new Set<string>();
const costAccessCache = new Map<string, { uid: string; promise: Promise<boolean> }>();

async function currentAuthUser(): Promise<any | null> {
  if (auth?.currentUser) return auth.currentUser;
  return new Promise((resolve) => {
    let done = false;
    const finish = (u: any) => { if (!done) { done = true; resolve(u || null); } };
    try {
      const unsub = auth?.onAuthStateChanged?.((u: any) => { try { unsub?.(); } catch {} finish(u); });
      setTimeout(() => finish(auth?.currentUser || null), 5000);
    } catch { finish(null); }
  });
}

export function resolvePharmacyCostAccess(pharmacyId: string): Promise<boolean> {
  if (!configured || !db || !pharmacyId) return Promise.resolve(false);
  const uidNow = String(auth?.currentUser?.uid || '');
  const hit = costAccessCache.get(pharmacyId);
  if (hit && uidNow && hit.uid === uidNow) return hit.promise;
  const promise = (async (): Promise<boolean> => {
    const user = await currentAuthUser();
    if (!user?.uid) throw new Error('no-user');
    const email = String(user.email || '').trim().toLowerCase();
    const reads = await Promise.allSettled([
      getDoc(doc(db, 'roles', user.uid)),
      email && user.emailVerified ? getDoc(doc(db, COL_STAFF_ROLES, email)) : Promise.resolve(null),
      getDoc(doc(db, 'pharmacies', pharmacyId)),
      getDoc(doc(db, 'partners', pharmacyId)),
    ]);
    const [roleR, staffR, pharmR, partnerR] = reads;
    const dataOf = (r: PromiseSettledResult<any>) =>
      r.status === 'fulfilled' && r.value?.exists?.() ? r.value.data() : null;
    const roleDoc = dataOf(roleR);
    const staffDoc = dataOf(staffR);
    const ownerUidHit = [dataOf(pharmR), dataOf(partnerR)]
      .some((d) => d && String(d.ownerUid || '') === String(user.uid));
    let allowed = ownerUidHit;
    if (!allowed && roleDoc && roleDoc.active !== false
        && String(roleDoc.pharmacyId || '') === pharmacyId
        && canSeePharmacyCost(roleDoc.role)) allowed = true;
    if (!allowed && staffDoc && staffDoc.active !== false
        && String(staffDoc.pharmacyId || '') === pharmacyId
        && canSeePharmacyCost(staffDoc.role)
        && (!staffDoc.uid || String(staffDoc.uid) === String(user.uid))
        && !(roleDoc && ['pharmacy_owner', 'pharmacy_manager', 'pharmacist',
              'employee', 'pharmacy_employee'].includes(String(roleDoc.role || ''))
             && String(roleDoc.pharmacyId || '') !== pharmacyId)) allowed = true;
    if (!allowed) {
      // A read failure is not proof of staff status: do not purge or
      // cache a negative we cannot stand behind (offline manager).
      if (reads.some((r) => r.status === 'rejected')) throw new Error('cost-access-unresolved');
      // Definitive non-manager: purge any cost this device still holds
      // for the pharmacy (legacy cache/state, warehouse net costs).
      pharmacyCostsCache.delete(pharmacyId);
      pharmacyCostLoaded.delete(pharmacyId);
      applyRemotePatch((prev) => ({
        ...prev,
        inventories: prev.inventories[pharmacyId]
          ? { ...prev.inventories, [pharmacyId]: splitInventoriesCost(
              prev.inventories[pharmacyId] as unknown as Record<string, Record<string, unknown>>,
            ).inventories as unknown as Record<string, PharmacyMedStock> }
          : prev.inventories,
        warehouseOrders: (prev.warehouseOrders || []).filter((po) => po.pharmacyId !== pharmacyId),
      }));
    }
    return allowed;
  })();
  // Only cache once we know whose answer it is; failures retry.
  void promise.then(
    () => {
      const uid = String(auth?.currentUser?.uid || uidNow);
      if (uid) costAccessCache.set(pharmacyId, { uid, promise });
    },
    () => { if (costAccessCache.get(pharmacyId)?.promise === promise) costAccessCache.delete(pharmacyId); },
  );
  if (uidNow) costAccessCache.set(pharmacyId, { uid: uidNow, promise });
  return promise;
}

/** Load (once) the cost document for a proven owner/manager. */
async function ensurePharmacyCostsLoaded(pharmacyId: string): Promise<PharmacyCosts> {
  if (pharmacyCostLoaded.has(pharmacyId)) return pharmacyCostsCache.get(pharmacyId) || {};
  const snap = await getDoc(doc(db, COL_PHARMACY_COST, pharmacyId));
  const costs = sanitizeCosts(snap?.exists?.() ? snap.data()?.costs : null);
  pharmacyCostsCache.set(pharmacyId, costs);
  pharmacyCostLoaded.add(pharmacyId);
  return costs;
}

/**
 * Write the private document with costs split out. Owner/manager:
 * stripped inventories + costs commit in ONE batch, so the two can
 * never diverge. Anyone else: stripped inventories only — a staff
 * write can never (re)introduce a cost key into the shared document.
 * mergeFields replaces the inventories map whole; a deep merge would
 * keep legacy cost keys alive inside merged entries.
 */
async function writePharmacyPrivateSplit(
  pharmacyId: string,
  payload: Record<string, unknown>,
  now: number,
): Promise<void> {
  const { inventories, costs: extracted } = splitInventoriesCost(
    (payload.inventories || {}) as Record<string, Record<string, unknown>>,
  );
  const privatePayload: Record<string, unknown> = { ...payload, inventories, updatedAt: now };
  const mergeFields = Object.keys(privatePayload);
  let canCost = false;
  try { canCost = await resolvePharmacyCostAccess(pharmacyId); } catch { canCost = false; }
  if (!canCost) {
    await setDoc(doc(db, COL_PHARMACY_PRIVATE, pharmacyId), privatePayload, { mergeFields });
    return;
  }
  // Never overwrite the cost document from a state that has not seen
  // it yet: merge the loaded costs under the extracted ones, keeping
  // only medicines still in inventory. A failed load aborts the whole
  // write rather than risk wiping costs.
  const loaded = await ensurePharmacyCostsLoaded(pharmacyId);
  const finalCosts: PharmacyCosts = {};
  for (const medId of Object.keys(inventories)) {
    if (extracted[medId]) finalCosts[medId] = extracted[medId];
    else if (loaded[medId]) finalCosts[medId] = loaded[medId];
  }
  const batch = writeBatch(db);
  batch.set(doc(db, COL_PHARMACY_PRIVATE, pharmacyId), privatePayload, { mergeFields });
  batch.set(
    doc(db, COL_PHARMACY_COST, pharmacyId),
    { pharmacyId, costs: finalCosts, updatedAt: now },
    { mergeFields: ['pharmacyId', 'costs', 'updatedAt'] },
  );
  await batch.commit();
  pharmacyCostsCache.set(pharmacyId, finalCosts);
  pharmacyCostLoaded.add(pharmacyId);
}

/**
 * One-time legacy migration, run by the pharmacy's own owner/manager
 * when the shared private document still carries cost keys: move them
 * to the cost document (existing cost-doc values win) and scrub the
 * shared document, in one transaction over fresh reads.
 */
const legacyCostMigrationInFlight = new Set<string>();
async function migrateLegacyCosts(pharmacyId: string): Promise<void> {
  if (legacyCostMigrationInFlight.has(pharmacyId)) return;
  legacyCostMigrationInFlight.add(pharmacyId);
  try {
    await runTransaction(db, async (tx: any) => {
      const privateRef = doc(db, COL_PHARMACY_PRIVATE, pharmacyId);
      const costRef = doc(db, COL_PHARMACY_COST, pharmacyId);
      const [privateSnap, costSnap] = await Promise.all([tx.get(privateRef), tx.get(costRef)]);
      if (!privateSnap.exists()) return;
      const split = splitInventoriesCost(privateSnap.data()?.inventories || {});
      if (!split.hadLegacyCost) return;
      const existing = sanitizeCosts(costSnap.exists() ? costSnap.data()?.costs : null);
      const merged: PharmacyCosts = { ...split.costs, ...existing };
      const now = Date.now();
      tx.set(privateRef,
        { pharmacyId, inventories: split.inventories, updatedAt: now },
        { mergeFields: ['pharmacyId', 'inventories', 'updatedAt'] });
      tx.set(costRef,
        { pharmacyId, costs: merged, updatedAt: now },
        { mergeFields: ['pharmacyId', 'costs', 'updatedAt'] });
      pharmacyCostsCache.set(pharmacyId, merged);
      pharmacyCostLoaded.add(pharmacyId);
    });
  } catch {
    /* rules/offline: legacy stays until a manager session can move it */
  } finally {
    legacyCostMigrationInFlight.delete(pharmacyId);
  }
}

/**
 * Persist locally authored order-chat messages to
 * commerceOrderChats/{orderId} — never to the order document.
 * One transaction per message because the rules allow exactly one
 * sender-bound append at a time; the transaction re-reads the chat
 * document so a message from the other side landing in between is
 * preserved, and an already-present message (retry/echo) is a no-op.
 * A missing chat document (legacy pre-split order) is created bound to
 * the order with exactly that one message, as the rules require.
 */
async function appendOrderChatMessages(
  order: DawayaCommerceOrder,
  messages: OrderChatMessage[],
  now: number,
): Promise<void> {
  for (const message of messages) {
    await runTransaction(db, async (tx: any) => {
      const chatRef = doc(db, COL_ORDER_CHATS, order.id);
      const snap = await tx.get(chatRef);
      const chatExpiresAt = Math.max(
        Number(order.chatExpiresAt) || 0,
        now + ORDER_CHAT_TTL_MS,
      );
      if (!snap.exists()) {
        tx.set(chatRef, cleanDoc({
          orderId: order.id,
          patientUid: order.patientUid || '',
          pharmacyId: order.pharmacyId,
          messages: [message],
          chatExpiresAt,
          createdAt: now,
          updatedAt: now,
        }));
        return;
      }
      const existing = (snap.data() || {}) as OrderChatDoc;
      const existingMessages = Array.isArray(existing.messages) ? existing.messages : [];
      if (existingMessages.some((m) => orderChatMessageKey(m) === orderChatMessageKey(message)))
        return;
      tx.update(chatRef, cleanDoc({
        messages: [...existingMessages, message],
        chatExpiresAt: Math.max(Number(existing.chatExpiresAt) || 0, chatExpiresAt),
        updatedAt: now,
      }));
    });
  }
}

function syncDiffToFirestore(prev: DawayaCommerceState, next: DawayaCommerceState) {
  if (!configured || !db) return;
  const now = Date.now();

  // 1. Global Admin Feature Flags & Markup Cap (never staff bindings)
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
        // P0-2: purge the legacy staff-binding array from this
        // signed-in-readable document on the next admin config write.
        // Rules reject any config write that still carries the field.
        roleBindings: deleteField(),
        updatedAt: now,
      },
      { merge: true }
    ).catch((e: unknown) => reportCommerceWriteFailure('config', DOC_CONFIG_GLOBAL, e));

    // Staff bindings are written per person, never back into the readable config.
    if (prev.roleBindings !== next.roleBindings) {
      const nextEmails = new Set(
        next.roleBindings.map((rb) => String(rb.email || '').trim().toLowerCase()).filter(Boolean)
      );
      next.roleBindings.forEach((rb) => {
        const emailKey = String(rb.email || '').trim().toLowerCase();
        // Explicit staff roles only (Batch D): a binding without a
        // known role is never written — rules reject it and no
        // default (least of all pharmacy_owner) may be invented.
        const explicitRole = ['chain_owner', 'pharmacy_owner',
          'pharmacy_manager', 'pharmacist', 'employee',
          'pharmacy_employee', 'courier', 'customer'].includes(rb.role)
          ? rb.role : '';
        if (!emailKey || !explicitRole) return;
        void setDoc(
          doc(db, COL_STAFF_ROLES, emailKey),
          {
            id: rb.id || `rb-${emailKey}`,
            name: rb.name || '',
            email: emailKey,
            pharmacyId: rb.pharmacyId || '',
            role: explicitRole,
            active: true,
            updatedAt: now,
          },
          { merge: true }
        ).catch((e: unknown) => reportCommerceWriteFailure('staff-role', emailKey, e));
      });
      // Revocation must reach the cloud too: a binding removed from state
      // deletes that person's staff document, otherwise they keep access.
      prev.roleBindings.forEach((rb) => {
        const emailKey = String(rb.email || '').trim().toLowerCase();
        if (!emailKey || nextEmails.has(emailKey)) return;
        void deleteDoc(doc(db, COL_STAFF_ROLES, emailKey)).catch((e: unknown) =>
          reportCommerceWriteFailure('staff-role-delete', emailKey, e)
        );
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
          // Costs split into the owner/manager-only cost document in
          // the same batch; staff writes carry stripped inventories.
          void writePharmacyPrivateSplit(
            ph.id,
            stripUndef({
              pharmacyId: ph.id,
              inventories: nextPayload.inventories,
              stockLedger: nextPayload.stockLedger,
              sheetMappings: nextPayload.sheetMappings,
              couriers: nextPayload.couriers,
              courierEmails: nextCouriers.map((c) => String(c.email || '').trim().toLowerCase()).filter(Boolean),
              courierUids: nextCouriers.map((c) => String(c.uid || '')).filter(Boolean),
              updatedAt: now,
            }) as Record<string, unknown>,
            now,
          ).catch((e: unknown) => reportCommerceWriteFailure('pharmacy-private', ph.id, e));
          // Dual-write the conversion mirror whenever this pharmacy's rules
          // changed, so the pharmacy app + firestore.rules (which read the
          // private doc) convert box/strip/tablet exactly as authored here.
          const prevRules = prev.unitRules[ph.id] || {};
          const nextRules = next.unitRules[ph.id] || {};
          if (docSignature(prevRules) !== docSignature(nextRules)) {
            void writeUnitRulesMirror(ph.id, sanitizeConversionRules(nextRules)).catch((e: unknown) =>
              reportCommerceWriteFailure('pharmacy-private-unit-rules', ph.id, e)
            );
          }
        }
      }
    });
  }

  // 3. Orders (status/progress) + order chat (separate document).
  // The order write is judged on the non-chat signature, so sending a
  // message never rewrites commerceOrders; locally authored messages
  // append to commerceOrderChats/{id} instead (courier-blind).
  if (prev.orders !== next.orders) {
    const orderSyncSignature = (o: DawayaCommerceOrder) => {
      const copy: Record<string, unknown> = { ...(o as unknown as Record<string, unknown>) };
      for (const f of ORDER_CHAT_FIELDS) delete copy[f];
      return docSignature(cleanDoc(copy));
    };
    next.orders.forEach((ord) => {
      const prevOrd = prev.orders.find((x) => x.id === ord.id);
      // A brand-new local order was just created by the trusted endpoint
      // and inserted for display; writing it back directly is denied by
      // the rules and must never be attempted.
      if (!prevOrd) return;
      const authored = newOrderChatMessages(prevOrd.chat, ord.chat) as OrderChatMessage[];
      const orderChanged = orderSyncSignature(prevOrd) !== orderSyncSignature(ord);
      if (!orderChanged && !authored.length) return;
      void (async () => {
        // Order first, chat second: a system message riding a status
        // change (e.g. rejection reason) must never reach the patient
        // if the status write itself was denied.
        if (orderChanged)
          await setDoc(doc(db, COL_ORDERS, ord.id), orderDocPayload(ord, now), { merge: true });
        if (authored.length)
          await appendOrderChatMessages(ord, authored, now);
      })().catch((e: unknown) =>
        reportCommerceWriteFailure(orderChanged ? 'order' : 'order-chat', ord.id, e));
    });
  }

  // 4. Itemized Prescription Quote Threads & Chat
  if (prev.rxThreads !== next.rxThreads) {
    next.rxThreads.forEach((rx) => {
      const prevRx = prev.rxThreads.find((x) => x.id === rx.id);
      // Same as orders: new threads are server-created, never client-written.
      if (prevRx && docSignature(cleanDoc(prevRx)) !== docSignature(cleanDoc(rx))) {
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
let deltaSyncWanted = false;

function tabIsVisible(): boolean {
  return typeof document === 'undefined' || shouldRunPeriodicSync(document.visibilityState);
}

function onDeltaFocusOrVisible(): void {
  // Coming back to the tab is the moment a catch-up pull is worth its reads;
  // while hidden, periodic sync stays completely stopped (no timer, no pull).
  if (deltaSyncWanted && tabIsVisible()) {
    startDeltaTimer();
    void pullCommerceDeltaNow();
  }
}

function onDeltaVisibilityChange(): void {
  if (!tabIsVisible()) {
    stopDeltaTimer();
    return;
  }
  onDeltaFocusOrVisible();
}

function startDeltaTimer(): void {
  if (deltaTimer || typeof window === 'undefined' || !tabIsVisible()) return;
  deltaTimer = setInterval(() => {
    if (tabIsVisible()) void pullCommerceDeltaNow();
  }, DELTA_INTERVAL_MS);
}

function stopDeltaTimer(): void {
  if (deltaTimer) clearInterval(deltaTimer);
  deltaTimer = null;
}

/** Stops the periodic commerce delta sync and removes its tab listeners. */
function stopCommerceDeltaSync(): void {
  deltaSyncWanted = false;
  stopDeltaTimer();
  if (typeof window !== 'undefined') {
    window.removeEventListener('focus', onDeltaFocusOrVisible);
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onDeltaVisibilityChange);
  }
}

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
        canonicalPharmacyId: d.canonicalPharmacyId,
        sourceApplicationId: d.sourceApplicationId,
        verificationStatus: d.verificationStatus,
        partnershipStatus: d.partnershipStatus,
        operatingStatus: d.operatingStatus,
        prepMinutes: d.prepMinutes,
        paymentMethods: normalizePaymentMethods(d.paymentMethods),
      });
      if (d.unitRules) nextRules[id] = d.unitRules;
      // Public rows must never carry costs into state (legacy docs).
      if (d.inventories) nextInv[id] = splitInventoriesCost(
        d.inventories as unknown as Record<string, Record<string, unknown>>,
      ).inventories as unknown as Record<string, PharmacyMedStock>;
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

/**
 * Fetch exactly one promo code by the code the customer typed (doc id =
 * code). Rules allow this single get for any signed-in user but deny
 * listing the collection, so codes can no longer be enumerated. Returns
 * the rule (merged into state for the cart preview) or null. The server
 * re-validates everything at order creation; this is preview only.
 */
export async function fetchPromoCodeRule(rawCode: string): Promise<PromoCodeRule | null> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!configured || !db || !code || code.length > 64 || code.includes('/')) return null;
  try {
    const snap = await getDoc(doc(db, COL_PROMOS, code));
    if (!snap.exists()) return null;
    const rule = snap.data() as PromoCodeRule;
    if (!rule || typeof rule.discountPct !== 'number') return null;
    const normalized: PromoCodeRule = { ...rule, code: String(rule.code || code) };
    applyRemotePatch((prev) => ({
      ...prev,
      promoCodes: [...prev.promoCodes.filter((p) => p.code !== normalized.code), normalized],
    }));
    return normalized;
  } catch {
    return null;
  }
}

/**
 * A pharmacy owner/manager re-pulls only their own pharmacy's codes
 * (query constrained to their scope, which is what the rules allow to
 * list). Admins keep receiving every code through the delta pull.
 */
export async function pullPromoCodesForPharmacy(pharmacyId: string): Promise<void> {
  if (!configured || !db || !pharmacyId) return;
  try {
    const snap = await getDocs(query(collection(db, COL_PROMOS), where('scope', '==', pharmacyId)));
    const rows: DeltaDoc[] = [];
    snap.forEach((d) => rows.push({ id: d.id, data: d.data() as Record<string, unknown> }));
    if (rows.length > 0) applyCommerceDelta(COL_PROMOS, rows);
  } catch {
    /* not owner/manager of this pharmacy, or offline: keep current state */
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
const DELTA_PULL_SCOPE = 'pharmacy-list:commerce-delta';
const DELTA_PULL_KEY = 'pharmacies+promos+warehouses';

export function pullCommerceDeltaNow(): Promise<void> {
  if (!configured || !db) return Promise.resolve();
  // Timer, focus and visibility triggers can fire together: they all share
  // the one in-flight pharmacy-list pull instead of each starting a read,
  // and a caller that arrives mid-pull awaits that same pull.
  const inFlightPull = coalescedRequestIfInFlight<void>(DELTA_PULL_SCOPE, DELTA_PULL_KEY);
  if (inFlightPull) return inFlightPull;
  // A hidden tab must not spend Firestore reads; the visibilitychange
  // handler pulls once when the user actually returns to the tab.
  if (!tabIsVisible()) return Promise.resolve();
  return coalesceRequest(DELTA_PULL_SCOPE, DELTA_PULL_KEY, async () => {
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
    }
  });
}

function scheduleCommerceDeltaPull(delayMs: number): void {
  if (typeof window === 'undefined') return;
  const firstStart = !deltaSyncWanted;
  deltaSyncWanted = true;
  if (firstStart) {
    try {
      window.addEventListener('focus', onDeltaFocusOrVisible);
      document.addEventListener('visibilitychange', onDeltaVisibilityChange);
    } catch {
      /* ignore */
    }
  }
  window.setTimeout(() => {
    if (deltaSyncWanted) void pullCommerceDeltaNow();
  }, delayMs);
  startDeltaTimer();
}

export function startCommerceRealtimeSync(): void {
  startCustomerDeliveryProfileSync();
  if (!configured || !db) return;
  // Refcounted: every start must be balanced by a stop (useDawayaCommerce
  // does this on unmount), so leaving the last commerce screen stops the
  // listeners and the periodic delta sync instead of running them forever.
  realtimeRefCount += 1;
  if (realtimeStarted) return;
  realtimeStarted = true;

  // Staff bindings (P0-2): one document per person in commerceStaffRoles,
  // readable only by that person and an admin. The legacy array inside
  // commerceConfig/global is never read again; rules also refuse to serve
  // that document to non-admins while the legacy field is still present.
  try {
    let unsubMine: Unsubscribe | null = null;
    let unsubAll: Unsubscribe | null = null;
    let adminListActive = false;
    const toBinding = (emailKey: string, b: any): PharmacyRoleBinding | null => {
      // Explicit role only (Batch D): a binding with no known role
      // grants nothing — it used to default to pharmacy_owner here,
      // handing payment/linking powers to anyone bound by email.
      const knownRoles = ['chain_owner', 'pharmacy_owner',
        'pharmacy_manager', 'pharmacist', 'employee',
        'pharmacy_employee', 'courier', 'customer'];
      if (!b?.pharmacyId || b.active === false || !knownRoles.includes(b.role)) return null;
      return {
        id: String(b.id || `rb-${emailKey}`),
        name: String(b.name || ''),
        email: emailKey,
        pharmacyId: String(b.pharmacyId),
        role: b.role as PharmacyRoleBinding['role'],
      };
    };
    const unsubAuth = auth?.onAuthStateChanged?.((user) => {
      unsubMine?.();
      unsubAll?.();
      unsubMine = null;
      unsubAll = null;
      adminListActive = false;
      const emailKey = String(user?.email || '').trim().toLowerCase();
      if (!user || !emailKey) {
        applyRemotePatch((prev) => ({ ...prev, roleBindings: [] }));
        return;
      }
      unsubMine = onSnapshot(
        doc(db, COL_STAFF_ROLES, emailKey),
        (snap) => {
          if (adminListActive) return; // the admin list below is authoritative
          const binding = snap.exists() ? toBinding(emailKey, snap.data()) : null;
          applyRemotePatch((prev) => ({
            ...prev,
            roleBindings: binding ? [binding] : [],
          }));
        },
        () => {}
      );
      // Admins (claim or roles/{uid}, same sources the rules trust) also get
      // the full staff list for the admin screens; rules allow list only to
      // admins, so ordinary users never even attempt it.
      void (async () => {
        try {
          const token = await user.getIdTokenResult().catch(() => null);
          const claimRole = String((token?.claims as any)?.role || '').trim().toLowerCase();
          let isAdminUser = ['admin', 'super_admin', 'owner'].includes(claimRole);
          if (!isAdminUser) {
            const roleSnap = await getDoc(doc(db, 'roles', user.uid)).catch(() => null);
            const docRole = String((roleSnap?.data() as any)?.role || '').trim().toLowerCase();
            isAdminUser = ['admin', 'super_admin', 'owner'].includes(docRole);
          }
          if (!isAdminUser || auth?.currentUser?.uid !== user.uid || !realtimeStarted) return;
          adminListActive = true;
          unsubAll = onSnapshot(
            // Safety cap only: staff bindings are one doc per person, and an
            // unbounded list listener would re-read every binding on change.
            query(collection(db, COL_STAFF_ROLES), limit(1000)),
            (snap) => {
              const bindings: PharmacyRoleBinding[] = [];
              snap.forEach((d) => {
                const binding = toBinding(d.id, d.data());
                if (binding) bindings.push(binding);
              });
              applyRemotePatch((prev) => ({ ...prev, roleBindings: bindings }));
            },
            () => { adminListActive = false; }
          );
        } catch { /* own-binding listener above still applies */ }
      })();
    });
    realtimeUnsubscribers.push(() => {
      try { unsubAuth?.(); } catch { /* ignore */ }
      try { unsubMine?.(); } catch { /* ignore */ }
      try { unsubAll?.(); } catch { /* ignore */ }
      unsubMine = null;
      unsubAll = null;
      adminListActive = false;
    });
  } catch {}

  try {
    // 1. Live Admin Flags (non-sensitive config only; no staff bindings)
    const u1 = onSnapshot(
      doc(db, COL_CONFIG, DOC_CONFIG_GLOBAL),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as {
          featureFlags?: Partial<DawayaFeatureFlags>;
          salesSettings?: Partial<CommerceSalesSettings>;
          maxMarkupCapPct?: number;
        };
        applyRemotePatch((prev) => ({
          ...prev,
          featureFlags: d.featureFlags ? { ...prev.featureFlags, ...d.featureFlags } : prev.featureFlags,
          salesSettings: d.salesSettings ? { ...DEFAULT_SALES_SETTINGS, ...d.salesSettings } : { ...DEFAULT_SALES_SETTINGS },
          maxMarkupCapPct: typeof d.maxMarkupCapPct === 'number'? d.maxMarkupCapPct : prev.maxMarkupCapPct,
        }));
      },
      () => {}
    );

    // 2. Commerce data, pulled as deltas instead of listening to whole collections.
    // Firestore bills per document returned, so a pull that finds nothing is free.
    scheduleCommerceDeltaPull(0);

    realtimeUnsubscribers.push(u1);
  } catch {
    /* keep local state if Firestore is offline */
  }
}

export function stopCommerceRealtimeSync(): void {
  realtimeRefCount = Math.max(0, realtimeRefCount - 1);
  if (realtimeRefCount > 0) return; // another commerce screen is still open
  realtimeStarted = false;
  stopCommerceDeltaSync();
  realtimeUnsubscribers.forEach((u) => {
    try {
      u();
    } catch {
      /* ignore */
    }
  });
  realtimeUnsubscribers = [];
}

export async function hydrateCommerceFlagsFromCloud(): Promise<void> {
  startCommerceRealtimeSync();
}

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
      // Unmounting the last cloud-synced screen stops the periodic delta
      // sync and the config/staff listeners (refcounted in the store).
      if (syncCloud) stopCommerceRealtimeSync();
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
const unitRulesRepairChecked = new Map<string, string>();

async function repairUnitRulesMirror(pharmacyId: string, privateRules: unknown): Promise<void> {
  if (!configured || !db || !pharmacyId) return;
  try {
    const publicSnap = await getDoc(doc(db, COL_PHARMACIES, pharmacyId));
    if (!publicSnap.exists()) return;
    const publicRules = (publicSnap.data() as Record<string, unknown>).unitRules;
    const signature = `${docSignature(publicRules ?? null)}|${docSignature(privateRules ?? null)}`;
    if (unitRulesRepairChecked.get(pharmacyId) === signature) return;
    unitRulesRepairChecked.set(pharmacyId, signature);
    const patch = unitRulesMirrorPatch(publicRules, privateRules);
    if (patch) await writeUnitRulesMirror(pharmacyId, patch);
  } catch (e: unknown) {
    reportCommerceWriteFailure('pharmacy-private-unit-rules-repair', pharmacyId, e);
  }
}

export function subscribePharmacyPrivate(pharmacyId: string): Unsubscribe {
  if (!pharmacyId || !configured || !db) return () => {};
  privateLoadedPharmacyIds.add(pharmacyId);
  let disposed = false;
  const unsubs: Unsubscribe[] = [];
  let canCost = false;
  let legacyCostSeen = false;
  const maybeMigrate = () => {
    if (canCost && legacyCostSeen && pharmacyCostLoaded.has(pharmacyId)) {
      void migrateLegacyCosts(pharmacyId);
    }
  };
  unsubs.push(onSnapshot(
    doc(db, COL_PHARMACY_PRIVATE, pharmacyId),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() as {
        unitRules?: Record<string, unknown>;
        inventories?: Record<string, PharmacyMedStock>;
        stockLedger?: StockMovementEntry[];
        sheetMappings?: Record<string, string>;
        couriers?: PharmacyCourier[];
      };
      // Legacy repair (Phase 3.4): rules authored before the mirror existed
      // live only on the public doc. Compare against the authoritative
      // public document (never local cache, which may be stale) once per
      // distinct public/private pair and backfill the private mirror.
      void repairUnitRulesMirror(pharmacyId, d.unitRules);
      // Costs never enter state from the shared document. A proven
      // owner/manager gets them merged back from the cost document;
      // staff state is stripped even while a legacy doc still has them.
      const split = d.inventories
        ? splitInventoriesCost(d.inventories as unknown as Record<string, Record<string, unknown>>)
        : null;
      if (split?.hadLegacyCost) { legacyCostSeen = true; maybeMigrate(); }
      const mergedInventories = split
        ? (canCost
            ? mergeCostsIntoInventories(split.inventories, pharmacyCostsCache.get(pharmacyId))
            : split.inventories) as unknown as Record<string, PharmacyMedStock>
        : null;
      applyRemotePatch((prev) => {
        const nextCouriers = Array.isArray(d.couriers) ? d.couriers : null;
        return {
          ...prev,
          inventories: mergedInventories ? { ...prev.inventories, [pharmacyId]: mergedInventories } : prev.inventories,
          stockLedger: Array.isArray(d.stockLedger) ? { ...prev.stockLedger, [pharmacyId]: d.stockLedger } : prev.stockLedger,
          sheetMappings: d.sheetMappings ? { ...prev.sheetMappings, [pharmacyId]: d.sheetMappings } : prev.sheetMappings,
          couriers: nextCouriers
            ? [...prev.couriers.filter((c) => c.pharmacyId !== pharmacyId), ...nextCouriers]
            : prev.couriers,
        };
      });
    },
    () => {}
  ));
  // The cost document is requested ONLY after owner/manager access is
  // proven from role sources. Staff/admin sessions never request it.
  void resolvePharmacyCostAccess(pharmacyId)
    .then((allowed) => {
      if (disposed || !allowed) return;
      canCost = true;
      unsubs.push(onSnapshot(
        doc(db, COL_PHARMACY_COST, pharmacyId),
        (snap) => {
          const costs = sanitizeCosts(snap.exists() ? snap.data()?.costs : null);
          pharmacyCostsCache.set(pharmacyId, costs);
          pharmacyCostLoaded.add(pharmacyId);
          applyRemotePatch((prev) => prev.inventories[pharmacyId]
            ? {
                ...prev,
                inventories: {
                  ...prev.inventories,
                  [pharmacyId]: mergeCostsIntoInventories(
                    splitInventoriesCost(
                      prev.inventories[pharmacyId] as unknown as Record<string, Record<string, unknown>>,
                    ).inventories,
                    costs,
                  ) as unknown as Record<string, PharmacyMedStock>,
                },
              }
            : prev);
          maybeMigrate();
        },
        () => {}
      ));
    })
    .catch(() => { /* unresolved (offline/no user): staff-safe default */ });
  return () => {
    disposed = true;
    unsubs.forEach((u) => { try { u(); } catch { /* ignore */ } });
  };
}

// The legacy /api/stock-return endpoint is retired (410): courier returns
// go through courierReturnOrder below, pharmacy returns/cancels and
// customer decline through their trusted endpoints. No client code may
// call the legacy path again.

/**
 * Trusted order-flow actions. Each one goes ONLY through its server
 * endpoint with the signed-in user's ID token — never a direct Firestore
 * status write, and never a silent fallback (the rules deny those
 * transitions, and a fallback could double-move stock). The Firestore
 * listeners bring the committed state back into the screens.
 */
async function withIdToken(
  run: (idToken: string) => Promise<TrustedOrderFlowResult>
): Promise<TrustedOrderFlowResult> {
  const user = auth?.currentUser;
  if (!user) return { ok: false, error: 'NO_ID_TOKEN', message: 'لازم تسجل دخولك الأول، ومفيش حاجة اتغيرت.' };
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch {
    return { ok: false, error: 'TOKEN', message: 'تعذر تجهيز جلسة تسجيل الدخول، ومفيش حاجة اتغيرت. جرّب تاني.' };
  }
  return run(idToken);
}

export function customerDecisionOrder(
  orderId: string,
  decision: 'approve' | 'decline'
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => customerDecisionViaTrustedWorker({ orderId, idToken, decision }));
}

export function reportOrderNotReceived(
  orderId: string,
  reason: string
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => notReceivedViaTrustedWorker({ orderId, idToken, reason }));
}

export function patientCancelOrder(
  orderId: string,
  reason?: string
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => patientCancelViaTrustedWorker({ orderId, idToken, reason }));
}

export function cancellationDecisionOrder(
  orderId: string,
  decision: 'approve' | 'decline',
  reason?: string
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => cancellationDecisionViaTrustedWorker({ orderId, idToken, decision, reason }));
}

export function editOrderAddress(
  orderId: string,
  contact: { phone: string; address: string; gps?: string }
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => addressEditViaTrustedWorker({ orderId, idToken, contact }));
}

export function failedDeliveryOrder(
  orderId: string,
  input: { reasonCode: string; action: 'retry' | 'return'; note?: string; callAttempts?: number; waitedMinutes?: number }
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => failedDeliveryViaTrustedWorker({ orderId, idToken, ...input }));
}

export function disputeDeliveryOrder(
  orderId: string,
  note: string
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => disputeDeliveryViaTrustedWorker({ orderId, idToken, note }));
}

export function expirePendingOrder(orderId: string): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => expirePendingViaTrustedWorker({ orderId, idToken }));
}

export function refundConfirmOrder(orderId: string): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => refundConfirmViaTrustedWorker({ orderId, idToken }));
}

export function pharmacyReturnOrder(
  orderId: string,
  reason: string
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => pharmacyReturnViaTrustedWorker({ orderId, idToken, reason }));
}

export type { PaymentInstructionsResult };

export function fetchPaymentInstructions(orderId: string): Promise<PaymentInstructionsResult> {
  return withIdToken((idToken) => paymentInstructionsViaTrustedWorker({ orderId, idToken }));
}

export function reportPaymentSent(
  orderId: string,
  reference: string | undefined,
  imageDataUrl: string
): Promise<PaymentInstructionsResult> {
  return withIdToken((idToken) => paymentSentViaTrustedWorker({ orderId, idToken, reference, imageDataUrl }));
}

export function decidePaymentProof(
  orderId: string,
  decision: 'reject' | 'needs_clearer',
  reason: string
): Promise<PaymentInstructionsResult> {
  return withIdToken((idToken) => paymentProofDecisionViaTrustedWorker({ orderId, idToken, decision, reason }));
}

/**
 * Read the proof doc by id (rules: own patient or assigned pharmacy
 * owner/manager only; no list). The image lives only in memory on the
 * reviewing screen — never in the commerce store, localStorage or the
 * offline cache.
 */
export async function fetchPaymentProof(orderId: string): Promise<PaymentProof | null> {
  if (!configured || !orderId) return null;
  try {
    const snap = await getDoc(doc(db, 'commerceOrderPaymentProofs', orderId));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    if (String(d.orderId || '') !== orderId) return null;
    return d as unknown as PaymentProof;
  } catch {
    return null;
  }
}

export function confirmPaymentReceipt(orderId: string): Promise<PaymentInstructionsResult> {
  return withIdToken((idToken) => paymentConfirmViaTrustedWorker({ orderId, idToken }));
}

export function pharmacyCancelAwaitingOrder(
  orderId: string,
  reason: string
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => pharmacyCancelViaTrustedWorker({ orderId, idToken, reason }));
}

/** Assigned courier records a partial/full return; server restocks exactly once. */
export function courierReturnOrder(
  orderId: string,
  reason: string,
  lines: Array<{ index: number; returnedQty: number }>
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => courierReturnViaTrustedWorker({ orderId, idToken, reason, lines }));
}

/** Assigned pharmacy stamps prescription review for an Rx/controlled order. */
export function pharmacyVerifyPrescriptionOrder(
  orderId: string,
  reason: string
): Promise<TrustedOrderFlowResult> {
  return withIdToken((idToken) => prescriptionVerifyViaTrustedWorker({ orderId, idToken, reason }));
}

/**
 * Phase 3.3 Priority 1 — transactional pharmacy acceptance.
 *
 * Executes planPharmacyOrderAcceptance inside one Firestore transaction over
 * commerceOrders/{orderId} + commercePharmacyPrivate/{pharmacyId} (plus a
 * read of commercePharmacies/{pharmacyId}, where the main app stores
 * unitRules). The plan is computed from the cloud documents read inside the
 * transaction — never stale React state — and recomputed on every Firestore
 * retry, so concurrent accepts cannot oversell, insufficient stock rejects
 * the whole acceptance (no clamp, no partial write), and a duplicate accept
 * is a no-op. Repricing uses the cloud unitRules read in the same
 * transaction; feature flags come from the already-synced local state.
 *
 * Nothing changes locally before the transaction commits: on success the
 * committed plan is reflected into local state with applyRemotePatch (which
 * does not re-push whole documents through syncDiffToFirestore), and any
 * failure is thrown with an Arabic message for the screen to show.
 */
export async function acceptPharmacyOrderTransactionally(args: {
  orderId: string;
  pharmacyId: string;
  mode: AcceptanceMode;
  decisions: AcceptanceLineDecision[];
  expectedItems: ExpectedOrderLine[];
  customDecisions?: Array<{ customId: string; availability: 'available' | 'unavailable'; unitPrice?: number }>;
}): Promise<OrderAcceptancePlan> {
  // Phase 3.6 flag: VITE_TRUSTED_ACCEPT_BASE_URL set => acceptance goes
  // ONLY through the trusted Worker with the current user's ID token.
  // Fail closed on any trusted-path error: never fall back to the direct
  // transaction below, or a lost response after a Worker commit could
  // deduct twice. Flag unset => existing behavior, byte for byte.
  if (trustedAcceptEnabled()) {
    const user = auth?.currentUser;
    if (!user) {
      throw new OrderAcceptanceError(
        'trusted-no-user',
        'لازم تسجل دخولك الأول عشان تقبل الطلب، فالطلب ما اتقبلش ومفيش حاجة اتخصمت.'
      );
    }
    let idToken: string;
    try {
      idToken = await user.getIdToken();
    } catch {
      throw new OrderAcceptanceError(
        'trusted-token',
        'تعذر تجهيز جلسة تسجيل الدخول لقبول الطلب، فالطلب ما اتقبلش ومفيش حاجة اتخصمت. جرّب تاني.'
      );
    }
    const result = await acceptOrderViaTrustedWorker({
      orderId: args.orderId,
      idToken,
      mode: args.mode,
      decisions: args.decisions,
      expectedItems: args.expectedItems,
      customDecisions: args.customDecisions,
    });
    if (!result.ok || !result.status) {
      throw new OrderAcceptanceError(
        result.error || 'trusted-accept-failed',
        result.ok
          ? 'خدمة قبول الطلبات ردت من غير حالة واضحة، فمش هنأكد القبول من هنا. حدّث الصفحة وراجع حالة الطلب قبل أي محاولة تانية.'
          : result.message
      );
    }
    // The Worker committed order + inventory atomically; the Firestore
    // listeners bring the repriced lines and deducted stock back, so no
    // local patch is fabricated here (lost-demand local entries are not
    // recorded on this path). Duplicate accept => noop, no second deduction.
    return {
      noop: Boolean(result.already),
      remoteStatus: result.status,
      orderPatch: {},
      chatMessage: null,
      chatExpiresAt: null,
      inventoryEntries: {},
      stockLedger: null,
      lostDemandEntries: [],
      message: result.message,
    };
  }
  if (args.customDecisions?.length) {
    // Special lines are priced only by the trusted endpoint (flag-gated
    // server-side); the direct transaction must never price them.
    throw new OrderAcceptanceError(
      'trusted-required',
      'تسعير البنود الخاصة بيتم من خدمة القبول الموثوقة بس، وهي مش مهيأة على الجهاز ده، فالطلب ما اتقبلش ومفيش حاجة اتغيرت.'
    );
  }
  if (!configured || !db) {
    throw new OrderAcceptanceError(
      'not-configured',
      'الاتصال بالسحابة مش مهيأ على الجهاز ده، فالطلب ما اتقبلش ومفيش حاجة اتخصمت.'
    );
  }
  // Phase 3.4 pre-sync: firestore.rules validate the deduction against the
  // private mirror as it was BEFORE this transaction, so a legacy/stale
  // mirror must be repaired from the canonical public rules first —
  // otherwise a custom pack (e.g. 3x10) is judged as the 2x10 default and
  // the accept is denied. Fail closed if the repair cannot be written.
  try {
    const [publicSnap, privateSnap] = await Promise.all([
      getDoc(doc(db, COL_PHARMACIES, args.pharmacyId)),
      getDoc(doc(db, COL_PHARMACY_PRIVATE, args.pharmacyId)),
    ]);
    const patch = unitRulesMirrorPatch(
      publicSnap.exists() ? (publicSnap.data() as Record<string, unknown>).unitRules : undefined,
      privateSnap.exists() ? (privateSnap.data() as Record<string, unknown>).unitRules : undefined
    );
    if (patch) await writeUnitRulesMirror(args.pharmacyId, patch);
  } catch (e: unknown) {
    if (e instanceof OrderAcceptanceError) throw e;
    throw new OrderAcceptanceError(
      'unit-rules-sync',
      'تعذر مزامنة قواعد التجزئة (عدد الشرائط والحبوب) قبل قبول الطلب، فالطلب ما اتقبلش ومفيش حاجة اتخصمت. جرّب تاني.'
    );
  }
  let plan: OrderAcceptancePlan;
  try {
    plan = await runTransaction(db, async (tx) => {
      const orderRef = doc(db, COL_ORDERS, args.orderId);
      const orderSnap = await tx.get(orderRef);
      const order = orderSnap.exists() ? { id: orderSnap.id, ...orderSnap.data() } : null;
      const pharmacyId = String((order as { pharmacyId?: unknown } | null)?.pharmacyId || args.pharmacyId || '');
      const chatRef = doc(db, COL_ORDER_CHATS, args.orderId);
      const chatSnap = await tx.get(chatRef);
      let privateData: Record<string, unknown> | null = null;
      let publicPharmacy: Record<string, unknown> | null = null;
      let privateRef: ReturnType<typeof doc> | null = null;
      if (pharmacyId) {
        privateRef = doc(db, COL_PHARMACY_PRIVATE, pharmacyId);
        const privateSnap = await tx.get(privateRef);
        privateData = privateSnap.exists() ? privateSnap.data() : null;
        const publicSnap = await tx.get(doc(db, COL_PHARMACIES, pharmacyId));
        publicPharmacy = publicSnap.exists() ? publicSnap.data() : null;
      }

      const now = Date.now();
      const baseState = getCommerceState();
      const cloudUnitRules = resolveUnitRules(
        publicPharmacy?.unitRules,
        privateData?.unitRules
      ) as Record<string, UnitPricingRule>;
      const pricingState: DawayaCommerceState = Object.keys(cloudUnitRules).length
        ? {
            ...baseState,
            unitRules: { ...baseState.unitRules, [pharmacyId]: cloudUnitRules },
            pharmacies: baseState.pharmacies.map((p) =>
              p.id === pharmacyId && publicPharmacy
                ? {
                    ...p,
                    allowLooseMarkup:
                      typeof publicPharmacy.allowLooseMarkup === 'boolean'
                        ? publicPharmacy.allowLooseMarkup
                        : p.allowLooseMarkup,
                  }
                : p
            ),
          }
        : baseState;

      const nextPlan = planPharmacyOrderAcceptance({
        order,
        privateData,
        publicPharmacy,
        expectedPharmacyId: args.pharmacyId,
        mode: args.mode,
        decisions: args.decisions,
        expectedItems: args.expectedItems,
        priceForLine: (medId, unit, quotedUnitPrice) => {
          const calc = computeUnitPricing(pricingState, pharmacyId, medId, quotedUnitPrice || 50);
          return unit === 'box' ? calc.boxPrice : unit === 'strip' ? calc.stripPrice : calc.tabletPrice;
        },
        encodeChat: (plainText) => encodePrivateOrderMsg(plainText, args.orderId, pharmacyId),
        chatTtlMs: ORDER_CHAT_TTL_MS,
        now,
      });
      if (nextPlan.noop) return nextPlan;

      (tx.update as any)(orderRef, cleanDoc(nextPlan.orderPatch));
      // Acceptance message -> commerceOrderChats/{id} in the SAME
      // transaction; the order document never carries chat (courier).
      if (nextPlan.chatMessage) {
        if (!chatSnap.exists()) {
          tx.set(chatRef, cleanDoc({
            orderId: args.orderId,
            patientUid: String((order as { patientUid?: unknown } | null)?.patientUid || ''),
            pharmacyId,
            messages: [nextPlan.chatMessage],
            chatExpiresAt: nextPlan.chatExpiresAt,
            createdAt: now,
            updatedAt: now,
          }));
        } else {
          const existing = (chatSnap.data() || {}) as OrderChatDoc;
          const existingMessages = Array.isArray(existing.messages) ? existing.messages : [];
          if (!existingMessages.some(
            (m) => orderChatMessageKey(m) === orderChatMessageKey(nextPlan.chatMessage as never))) {
            tx.update(chatRef, cleanDoc({
              messages: [...existingMessages, nextPlan.chatMessage],
              chatExpiresAt: Math.max(
                Number(existing.chatExpiresAt) || 0, Number(nextPlan.chatExpiresAt) || 0),
              updatedAt: now,
            }));
          }
        }
      }
      const medIds = Object.keys(nextPlan.inventoryEntries);
      if (medIds.length || nextPlan.stockLedger) {
        if (!privateRef) {
          throw new OrderAcceptanceError('no-pharmacy', 'مش عارفين صيدلية الطلب، فالمخزون ما اتعدلش والطلب ما اتقبلش.');
        }
        // Merge-set touches only the deducted entries (nested map merge);
        // every other inventory entry and private-doc field stays as it is.
        tx.set(
          privateRef,
          cleanDoc({
            pharmacyId,
            inventories: nextPlan.inventoryEntries,
            ...(nextPlan.stockLedger ? { stockLedger: nextPlan.stockLedger } : {}),
            updatedAt: now,
          }),
          { merge: true }
        );
      }
      return nextPlan;
    });
  } catch (e: unknown) {
    if (e instanceof OrderAcceptanceError) throw e;
    const code = String((e as { code?: string })?.code || '');
    if (code.includes('permission-denied')) {
      throw new OrderAcceptanceError(
        code,
        'السيرفر رفض قبول الطلب (صلاحيات). مفيش حاجة اتغيرت لا في الطلب ولا في المخزون. لو المشكلة بتتكرر، راجع ربط حسابك بالصيدلية.'
      );
    }
    if (code.includes('unavailable') || code.includes('offline')) {
      throw new OrderAcceptanceError(
        code || 'unavailable',
        'مفيش اتصال بالسيرفر، فالطلب ما اتقبلش ومفيش حاجة اتخصمت. جرّب تاني أول ما النت يرجع.'
      );
    }
    throw new OrderAcceptanceError(
      code || 'firestore-error',
      `قبول الطلب ما كملش في السحابة ومفيش حاجة اتغيرت. جرّب تاني.${code ? ` (${code})` : ''}`
    );
  }

  if (!plan.noop) {
    // Reflect the committed plan locally without re-pushing whole documents:
    // the Firestore listeners will confirm the same values from the cloud.
    const pharmacyId = args.pharmacyId;
    applyRemotePatch((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === args.orderId
          ? ({
              ...o,
              ...plan.orderPatch,
              chat: plan.chatMessage
                ? mergeOrderChatMessages({
                    local: [...(o.chat || []), plan.chatMessage as unknown as OrderChatMessage],
                  }) as OrderChatMessage[]
                : o.chat,
              chatExpiresAt: plan.chatExpiresAt || o.chatExpiresAt,
            } as DawayaCommerceOrder)
          : o
      ),
      inventories:
        Object.keys(plan.inventoryEntries).length && pharmacyId
          ? {
              ...prev.inventories,
              [pharmacyId]: mergeCostsIntoInventories(
                {
                  ...(splitInventoriesCost(
                    (prev.inventories[pharmacyId] || {}) as unknown as Record<string, Record<string, unknown>>,
                  ).inventories as unknown as Record<string, PharmacyMedStock>),
                  ...(plan.inventoryEntries as unknown as Record<string, PharmacyMedStock>),
                } as unknown as Record<string, Record<string, unknown>>,
                pharmacyCostsCache.get(pharmacyId),
              ) as unknown as Record<string, PharmacyMedStock>,
            }
          : prev.inventories,
      stockLedger:
        plan.stockLedger && pharmacyId
          ? { ...prev.stockLedger, [pharmacyId]: plan.stockLedger as unknown as StockMovementEntry[] }
          : prev.stockLedger,
      lostDemands: plan.lostDemandEntries.length
        ? [...(plan.lostDemandEntries as unknown as LostDemandEntry[]), ...(prev.lostDemands || [])].slice(0, 120)
        : prev.lostDemands,
    }));
  }
  return plan;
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
 * Subscribes to commerceOrders & commerceRxThreads using Firestore-rule-compliant,
 * bounded queries so Pharmacy Owners (filtered by pharmacyId) and Customers
 * (filtered by patientUid) receive real-time orders and Rx threads without
 * hitting permission-denied — and without reading their whole history.
 *
 * Bounds (see listenerBounds.ts): per scope, one listener for everything
 * still active (status in ACTIVE_*, capped) plus one for the recent
 * 180-day window (updatedAt >= cutoff, newest first, capped). The recent
 * query needs the composite indexes in firestore.indexes.json; until they
 * are deployed it falls back once to a capped scope-only query so screens
 * never go blank, and the window bound applies once the index exists.
 *
 * Privacy: owner/admin deliberately get NO whole-collection listener. The
 * order chat (commerceOrderChats) and the Rx thread carry the private
 * messages; rules deny admin reads of both, and the client must not even
 * ask. A courier gets NO chat listener at all and any legacy chat still
 * sitting on an order document is stripped before it reaches state. An
 * admin who is also a patient or is bound to a pharmacy receives exactly
 * those scoped listeners, nothing wider. A platform-wide admin view
 * needs a server-side redacted summary, not this.
 */
export function subscribeScopedCommerceOrdersAndRx(opts: {
  uid?: string | null;
  role?: string | null;
  pharmacyId?: string | null;
}): () => void {
  if (!configured || !db) return () => {};
  const { uid, role, pharmacyId } = opts;
  if (!uid) return () => {};

  const unsubs: Unsubscribe[] = [];
  let disposed = false;
  const cutoff = listenerWindowCutoff(Date.now());

  type Scope = { field: 'patientUid' | 'pharmacyId' | 'courierUid'; value: string };
  const orderScopes: Scope[] = [{ field: 'patientUid', value: uid }];
  const rxScopes: Scope[] = [{ field: 'patientUid', value: uid }];
  // Order chat scopes mirror Rx (patient + assigned pharmacy). A courier
  // scope is deliberately absent: couriers never read the conversation.
  const chatScopes: Scope[] = [{ field: 'patientUid', value: uid }];
  if (pharmacyId) {
    orderScopes.push({ field: 'pharmacyId', value: pharmacyId });
    rxScopes.push({ field: 'pharmacyId', value: pharmacyId });
    chatScopes.push({ field: 'pharmacyId', value: pharmacyId });
  }
  // Courier: rules scope a courier to `courierUid` (the courier's own login),
  // while `courierId` is the pharmacy's internal record id.
  if (role === 'courier') orderScopes.push({ field: 'courierUid', value: uid });

  // Per-query membership sets. A doc leaving one query (delivered -> leaves
  // the active set) must survive while another query still holds it, so
  // removal is decided by the union, never by one query's docChanges.
  const orderSets = new Map<string, Map<string, DawayaCommerceOrder>>();
  const rxSets = new Map<string, Map<string, RxQuoteThread>>();
  const chatSets = new Map<string, Map<string, OrderChatDoc & { id: string }>>();

  const chatDocByOrderId = () => {
    const byOrderId = new Map<string, OrderChatDoc>();
    for (const chatDoc of unionListenerDocs(chatSets.values()))
      byOrderId.set(String(chatDoc.orderId || chatDoc.id), chatDoc);
    return byOrderId;
  };

  // Overlay the chat document onto the in-memory order (screens keep
  // reading order.chat). Legacy order.chat is a read fallback until the
  // retention migration strips it; a courier session never sees either.
  const withOrderChat = (
    ord: DawayaCommerceOrder,
    chatByOrderId: Map<string, OrderChatDoc>,
    local?: DawayaCommerceOrder,
  ): DawayaCommerceOrder => {
    if (role === 'courier' && ord.patientUid !== uid)
      return { ...ord, chat: [], chatExpiresAt: undefined };
    const chatDoc = chatByOrderId.get(ord.id);
    return {
      ...ord,
      chat: mergeOrderChatMessages({
        chatDoc,
        legacy: Array.isArray(ord.chat) ? ord.chat : [],
        local: local?.chat,
      }) as OrderChatMessage[],
      chatExpiresAt: chatDoc?.chatExpiresAt ?? ord.chatExpiresAt,
      chatContentPurgedAt: chatDoc?.chatContentPurgedAt ?? ord.chatContentPurgedAt,
      chatClearedAt: local?.chatClearedAt ?? ord.chatClearedAt,
    };
  };
  let prevOrderIds = new Set<string>();
  let prevRxIds = new Set<string>();

  const publishOrders = () => {
    const union = unionListenerDocs(orderSets.values());
    const unionIds = new Set(union.map((o) => o.id));
    const departed = [...prevOrderIds].filter((id) => !unionIds.has(id));
    prevOrderIds = unionIds;
    const chatByOrderId = chatDocByOrderId();
    applyRemotePatch((prev) => {
      const byId = new Map(prev.orders.map((o) => [o.id, o]));
      for (const id of departed) byId.delete(id);
      for (const ord of union) byId.set(ord.id, withOrderChat(ord, chatByOrderId, byId.get(ord.id)));
      const merged = Array.from(byId.values()).sort(
        (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
      );
      return { ...prev, orders: merged };
    });
    detectOrderStatusAlerts(getCommerceState().orders, uid);
  };

  const publishRx = () => {
    const union = unionListenerDocs(rxSets.values());
    const unionIds = new Set(union.map((r) => r.id));
    const departed = [...prevRxIds].filter((id) => !unionIds.has(id));
    prevRxIds = unionIds;
    applyRemotePatch((prev) => {
      const byId = new Map(prev.rxThreads.map((r) => [r.id, r]));
      for (const id of departed) byId.delete(id);
      for (const th of union) byId.set(th.id, th);
      const merged = Array.from(byId.values()).sort(
        (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
      );
      return { ...prev, rxThreads: merged };
    });
  };

  const publishChats = () => {
    const chatByOrderId = chatDocByOrderId();
    if (!chatByOrderId.size) return;
    applyRemotePatch((prev) => ({
      ...prev,
      orders: prev.orders.map((ord) =>
        chatByOrderId.has(ord.id) ? withOrderChat(ord, chatByOrderId, ord) : ord),
    }));
  };

  const attach = <T extends { id: string }>(
    key: string,
    qRef: any,
    sets: Map<string, Map<string, T>>,
    publish: () => void,
    fallbackQuery?: () => any
  ) => {
    if (disposed) return;
    try {
      const u = onSnapshot(
        qRef,
        (snap: any) => {
          if (disposed) return;
          const set = new Map<string, T>();
          snap.forEach((dSnap: any) => {
            const d = dSnap.data() as T;
            if (d) set.set(d.id || dSnap.id, { ...d, id: d.id || dSnap.id });
          });
          sets.set(key, set);
          publish();
        },
        (error: unknown) => {
          // Only the not-yet-deployed composite index may fall back, and
          // only to a capped query in the SAME scope. Permission errors
          // stay denied: privacy is never widened to make a screen work.
          if (!disposed && fallbackQuery && isMissingIndexError(error)) {
            attach(key, fallbackQuery(), sets, publish);
          }
        }
      );
      unsubs.push(u);
    } catch {}
  };

  for (const scope of orderScopes) {
    const col = collection(db, COL_ORDERS);
    attach<DawayaCommerceOrder>(
      `orders:active:${scope.field}:${scope.value}`,
      query(
        col,
        where(scope.field, '==', scope.value),
        where('status', 'in', [...ACTIVE_ORDER_STATUSES]),
        limit(ORDER_ACTIVE_LISTENER_LIMIT)
      ),
      orderSets,
      publishOrders
    );
    attach<DawayaCommerceOrder>(
      `orders:recent:${scope.field}:${scope.value}`,
      query(
        col,
        where(scope.field, '==', scope.value),
        where('updatedAt', '>=', cutoff),
        orderBy('updatedAt', 'desc'),
        limit(ORDER_RECENT_LISTENER_LIMIT)
      ),
      orderSets,
      publishOrders,
      () =>
        query(
          collection(db, COL_ORDERS),
          where(scope.field, '==', scope.value),
          limit(ORDER_ACTIVE_LISTENER_LIMIT + ORDER_RECENT_LISTENER_LIMIT)
        )
    );
  }

  for (const scope of rxScopes) {
    const col = collection(db, COL_RX);
    attach<RxQuoteThread>(
      `rx:active:${scope.field}:${scope.value}`,
      query(
        col,
        where(scope.field, '==', scope.value),
        where('status', 'in', [...ACTIVE_RX_STATUSES]),
        limit(RX_ACTIVE_LISTENER_LIMIT)
      ),
      rxSets,
      publishRx
    );
    attach<RxQuoteThread>(
      `rx:recent:${scope.field}:${scope.value}`,
      query(
        col,
        where(scope.field, '==', scope.value),
        where('updatedAt', '>=', cutoff),
        orderBy('updatedAt', 'desc'),
        limit(RX_RECENT_LISTENER_LIMIT)
      ),
      rxSets,
      publishRx,
      () =>
        query(
          collection(db, COL_RX),
          where(scope.field, '==', scope.value),
          limit(RX_ACTIVE_LISTENER_LIMIT + RX_RECENT_LISTENER_LIMIT)
        )
    );
  }

  for (const scope of chatScopes) {
    // Recent-window only: chat content is purged 24h after the last
    // message, so an active-status listener would only re-read empty
    // documents. Same bound + missing-index fallback as orders/Rx.
    attach<OrderChatDoc & { id: string }>(
      `order-chats:recent:${scope.field}:${scope.value}`,
      query(
        collection(db, COL_ORDER_CHATS),
        where(scope.field, '==', scope.value),
        where('updatedAt', '>=', cutoff),
        orderBy('updatedAt', 'desc'),
        limit(ORDER_RECENT_LISTENER_LIMIT)
      ),
      chatSets,
      publishChats,
      () =>
        query(
          collection(db, COL_ORDER_CHATS),
          where(scope.field, '==', scope.value),
          limit(ORDER_RECENT_LISTENER_LIMIT)
        )
    );
  }

  return () => {
    disposed = true;
    unsubs.forEach((u) => {
      try { u(); } catch {}
    });
    unsubs.length = 0;
    orderSets.clear();
    rxSets.clear();
    chatSets.clear();
  };
}

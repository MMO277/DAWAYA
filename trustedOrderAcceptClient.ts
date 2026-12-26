/*
 * Phase 3.5/3.6 — client for the trusted order-acceptance endpoint, wired
 * behind a flag in both apps (main Dawaya + Dawaya Pharmacies).
 * Flagged OFF by default: only used when VITE_TRUSTED_ACCEPT_BASE_URL is
 * set (staging first). Flag unset = the existing transactional acceptance
 * runs unchanged. Flag set = acceptance goes ONLY through this client;
 * callers fail closed on any error here and never fall back to a direct
 * Firestore write (a fallback could double-deduct if the Worker actually
 * committed but the response was lost).
 */
export interface TrustedAcceptResult { ok: boolean; status?: string; already?: boolean; message: string; error?: string }

export type TrustedAcceptAvailability = 'available' | 'unavailable' | 'alternative';
export interface TrustedAcceptDecision {
  medId?: string;
  availability: TrustedAcceptAvailability;
  /** Catalogue id of the proposed alternative; required for 'alternative'. */
  alternativeMedId?: string;
  alternativeName?: string;
}
export interface TrustedAcceptExpectedItem { medId: string; unit: string; qty: number }
/** Pharmacy pricing decision for one special (non-catalogue) line. */
export interface TrustedCustomDecision {
  customId: string;
  availability: 'available' | 'unavailable';
  unitPrice?: number;
}
export function mapTrustedCustomDecisions(
  decisions?: Array<{ customId?: unknown; availability?: string; unitPrice?: unknown }> | null,
): TrustedCustomDecision[] | undefined {
  if (!decisions?.length) return undefined;
  return decisions.map((d) => d?.availability === 'unavailable'
    ? { customId: String(d.customId || ''), availability: 'unavailable' as const }
    : { customId: String(d?.customId || ''), availability: 'available' as const, unitPrice: Number(d?.unitPrice) });
}

export function trustedAcceptBaseUrl(): string {
  // No optional chain on import.meta itself: Vite only inlines
  // import.meta.env.VITE_* at build time, and (import.meta as any)?.env?.X
  // survives into the bundle unresolved (flag would never turn on).
  // Verified in the built bundle with the flag set and unset.
  const v = (import.meta as any).env?.VITE_TRUSTED_ACCEPT_BASE_URL;
  return typeof v === 'string' ? v.trim().replace(/\/+$/, '') : '';
}

export function trustedAcceptEnabled(): boolean {
  return trustedAcceptBaseUrl().length > 0;
}

/**
 * Map caller decisions to exactly what the endpoint accepts — nothing else
 * is sent (the endpoint rejects smuggled fields). Full mode forces every
 * line available, matching both apps' existing full-accept semantics and
 * the endpoint planner. Alternative names ride only on alternative lines.
 */
export function mapTrustedAcceptDecisions(
  mode: 'full' | 'partial',
  decisions?: Array<{ medId?: string; availability?: string; alternativeMedId?: string; alternativeName?: string }> | null,
): TrustedAcceptDecision[] | undefined {
  if (!decisions) return undefined;
  return decisions.map((d) => {
    const medId = typeof d?.medId === 'string' && d.medId.trim() ? { medId: d.medId.trim() } : {};
    if (mode === 'full') return { ...medId, availability: 'available' as const };
    const availability: TrustedAcceptAvailability =
      d?.availability === 'unavailable' || d?.availability === 'alternative' ? d.availability : 'available';
    if (availability !== 'alternative') return { ...medId, availability };
    const alternativeMedId = typeof d?.alternativeMedId === 'string' ? d.alternativeMedId.trim() : '';
    const alt = typeof d?.alternativeName === 'string' ? d.alternativeName.trim() : '';
    return {
      ...medId, availability,
      ...(alternativeMedId ? { alternativeMedId } : {}),
      ...(alt ? { alternativeName: alt } : {}),
    };
  });
}

/** Snapshot of the lines the pharmacist reviewed, stripped to the 3 fields. */
export function mapTrustedAcceptExpectedItems(
  items?: Array<{ medId?: unknown; unit?: unknown; qty?: unknown }> | null,
): TrustedAcceptExpectedItem[] | undefined {
  if (!items) return undefined;
  return items.map((it) => ({
    medId: String(it?.medId || ''),
    unit: String(it?.unit || 'box'),
    qty: Number(it?.qty),
  }));
}

export async function acceptOrderViaTrustedWorker(args: {
  orderId: string;
  idToken: string;
  mode: 'full' | 'partial';
  decisions?: TrustedAcceptDecision[];
  expectedItems?: TrustedAcceptExpectedItem[];
  customDecisions?: TrustedCustomDecision[];
  /** Test seams only; production callers omit both. */
  baseUrl?: string;
  fetchFn?: typeof fetch;
}): Promise<TrustedAcceptResult> {
  const base = (args.baseUrl ?? trustedAcceptBaseUrl()).replace(/\/+$/, '');
  if (!base) return { ok: false, error: 'NOT_CONFIGURED', message: 'خدمة القبول الموثوقة لسه مش مهيأة، فالطلب ما اتقبلش ومفيش حاجة اتغيرت.' };
  if (!args.idToken) return { ok: false, error: 'NO_ID_TOKEN', message: 'لازم تسجل دخولك الأول عشان تقبل الطلب، ومفيش حاجة اتغيرت.' };
  let resp: Response;
  try {
    resp = await (args.fetchFn ?? fetch)(`${base}/api/pharmacy/orders/${encodeURIComponent(args.orderId)}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${args.idToken}` },
      body: JSON.stringify({
        mode: args.mode,
        decisions: mapTrustedAcceptDecisions(args.mode, args.decisions),
        expectedItems: mapTrustedAcceptExpectedItems(args.expectedItems),
        ...(args.customDecisions?.length
          ? { customDecisions: mapTrustedCustomDecisions(args.customDecisions) } : {}),
      }),
    });
  } catch {
    return { ok: false, error: 'NETWORK', message: 'مفيش اتصال بخدمة قبول الطلبات، ومفيش حاجة اتغيرت. جرّب تاني.' };
  }
  const data = await resp.json().catch(() => ({}));
  // Fail closed: success needs BOTH an HTTP success and the endpoint's own
  // ok flag; either one alone is not proof the acceptance committed.
  const ok = resp.ok && data?.ok === true;
  return {
    ok,
    status: typeof data?.status === 'string' ? data.status : undefined,
    already: Boolean(data?.already),
    error: ok ? undefined : String(data?.error || `HTTP_${resp.status}`),
    message: String(data?.message || (ok ? 'تم قبول الطلب.' : 'قبول الطلب ما كملش، ومفيش حاجة اتغيرت.')),
  };
}

/* ---------- trusted order-flow endpoints (decision / return / cancel) ---------- */

export interface TrustedOrderFlowResult {
  ok: boolean;
  status?: string;
  already?: boolean;
  message: string;
  error?: string;
}

/**
 * One POST to a trusted order-flow endpoint. Fail closed exactly like
 * acceptance: success needs HTTP success AND the endpoint's ok flag, and
 * callers must never fall back to a direct Firestore status write (the
 * rules deny those transitions; a fallback would also risk double stock
 * movement if the endpoint committed but the response was lost).
 * Base URL: VITE_TRUSTED_ACCEPT_BASE_URL when set (pharmacy app /
 * staging), otherwise same-origin — the endpoints ship with this site.
 */
async function postOrderFlow(args: {
  path: string;
  idToken: string;
  body: Record<string, unknown>;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  if (!args.idToken)
    return { ok: false, error: 'NO_ID_TOKEN', message: 'لازم تسجل دخولك الأول، ومفيش حاجة اتغيرت.' };
  const base = (args.baseUrl ?? trustedAcceptBaseUrl()).replace(/\/+$/, '');
  let resp: Response;
  try {
    resp = await (args.fetchFn ?? fetch)(`${base}${args.path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${args.idToken}` },
      body: JSON.stringify(args.body),
    });
  } catch {
    return { ok: false, error: 'NETWORK', message: 'مفيش اتصال بخدمة الطلبات، ومفيش حاجة اتغيرت. جرّب تاني.' };
  }
  const data = await resp.json().catch(() => ({}));
  const ok = resp.ok && data?.ok === true;
  return {
    ok,
    status: typeof data?.status === 'string' ? data.status : undefined,
    already: Boolean(data?.already),
    error: ok ? undefined : String(data?.error || `HTTP_${resp.status}`),
    message: String(data?.message || (ok ? 'تم.' : 'الإجراء ما كملش، ومفيش حاجة اتغيرت.')),
  };
}

/** Customer approves/declines a partial offer (deducts alternatives / restores). */
export function customerDecisionViaTrustedWorker(args: {
  orderId: string; idToken: string; decision: 'approve' | 'decline';
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/customer-decision`,
    idToken: args.idToken, body: { decision: args.decision },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Customer reports the order never arrived (no stock change). */
export function notReceivedViaTrustedWorker(args: {
  orderId: string; idToken: string; reason: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/not-received`,
    idToken: args.idToken, body: { reason: String(args.reason || '').trim().slice(0, 300) },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Pharmacy confirms a return / not-received and restocks exactly once. */
export function pharmacyReturnViaTrustedWorker(args: {
  orderId: string; idToken: string; reason: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/pharmacy/orders/${encodeURIComponent(args.orderId)}/return`,
    idToken: args.idToken, body: { reason: String(args.reason || '').trim().slice(0, 300) },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Pharmacy cancels an awaiting_customer offer with a reason; stock restores. */
export function pharmacyCancelViaTrustedWorker(args: {
  orderId: string; idToken: string; reason: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/pharmacy/orders/${encodeURIComponent(args.orderId)}/cancel`,
    idToken: args.idToken, body: { reason: String(args.reason || '').trim().slice(0, 300) },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/* ---------- manual payment endpoints (cash / Vodafone Cash / InstaPay) ---------- */

export interface PaymentInstructionsResult extends TrustedOrderFlowResult {
  method?: string;
  /** Account identifier — present only for the order's own patient. */
  identifier?: string;
  accountName?: string;
  amountDue?: number;
  paymentStatus?: string;
  proofStatus?: string;
}

async function postPayment(args: {
  path: string;
  idToken: string;
  body: Record<string, unknown>;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}): Promise<PaymentInstructionsResult> {
  const base = (args.baseUrl ?? trustedAcceptBaseUrl()).replace(/\/+$/, '');
  if (!args.idToken)
    return { ok: false, error: 'NO_ID_TOKEN', message: 'لازم تسجل دخولك الأول، ومفيش حاجة اتغيرت.' };
  let resp: Response;
  try {
    resp = await (args.fetchFn ?? fetch)(`${base}${args.path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${args.idToken}` },
      body: JSON.stringify(args.body),
    });
  } catch {
    return { ok: false, error: 'NETWORK', message: 'مفيش اتصال بخدمة الدفع، ومفيش حاجة اتغيرت. جرّب تاني.' };
  }
  const data = await resp.json().catch(() => ({}));
  const ok = resp.ok && data?.ok === true;
  return {
    ok,
    already: Boolean(data?.already),
    error: ok ? undefined : String(data?.error || `HTTP_${resp.status}`),
    message: String(data?.message || (ok ? 'تم.' : 'الإجراء ما كملش، ومفيش حاجة اتغيرت.')),
    method: typeof data?.method === 'string' ? data.method : undefined,
    identifier: typeof data?.identifier === 'string' ? data.identifier : undefined,
    accountName: typeof data?.accountName === 'string' ? data.accountName : undefined,
    amountDue: typeof data?.amountDue === 'number' ? data.amountDue : undefined,
    paymentStatus: typeof data?.paymentStatus === 'string' ? data.paymentStatus : undefined,
    proofStatus: typeof data?.proofStatus === 'string' ? data.proofStatus : undefined,
  };
}

/** Patient-only: reveal the transfer identifier for their accepted order. */
export function paymentInstructionsViaTrustedWorker(args: {
  orderId: string; idToken: string; baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<PaymentInstructionsResult> {
  return postPayment({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/payment-instructions`,
    idToken: args.idToken, body: {}, baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/**
 * Patient reports the transfer with the mandatory proof screenshot
 * (JPEG data URL, client-compressed). Optional reference tail only.
 */
export function paymentSentViaTrustedWorker(args: {
  orderId: string; idToken: string; reference?: string; imageDataUrl: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<PaymentInstructionsResult> {
  return postPayment({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/payment-sent`,
    idToken: args.idToken,
    body: {
      ...(args.reference ? { reference: String(args.reference).slice(0, 40) } : {}),
      imageDataUrl: String(args.imageDataUrl || ''),
    },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/**
 * Assigned pharmacy owner/manager rejects the proof screenshot or asks
 * for a clearer one, with a reason the patient sees. The server
 * deletes the image in the same commit.
 */
export function paymentProofDecisionViaTrustedWorker(args: {
  orderId: string; idToken: string;
  decision: 'reject' | 'needs_clearer'; reason: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<PaymentInstructionsResult> {
  return postPayment({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/payment-proof-decision`,
    idToken: args.idToken,
    body: { decision: args.decision, reason: String(args.reason || '').trim().slice(0, 300) },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Assigned pharmacy or assigned courier confirms receipt. */
export function paymentConfirmViaTrustedWorker(args: {
  orderId: string; idToken: string; baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<PaymentInstructionsResult> {
  return postPayment({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/payment-confirm`,
    idToken: args.idToken, body: {}, baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Assigned courier records a partial/full return at the door (restocks server-side). */
export function courierReturnViaTrustedWorker(args: {
  orderId: string; idToken: string; reason: string;
  lines: Array<{ index: number; returnedQty: number }>;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/courier-return`,
    idToken: args.idToken,
    body: {
      reason: String(args.reason || '').trim().slice(0, 300),
      lines: (args.lines || []).map((l) => ({ index: l.index, returnedQty: l.returnedQty })),
    },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Assigned pharmacy stamps that it reviewed a valid prescription. */
export function prescriptionVerifyViaTrustedWorker(args: {
  orderId: string; idToken: string; reason: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/pharmacy/orders/${encodeURIComponent(args.orderId)}/prescription-verify`,
    idToken: args.idToken, body: { reason: String(args.reason || '').trim().slice(0, 300) },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/* ---------- fake-order policy endpoints ---------- */

/** Patient cancel by stage (free pre-preparation; request after). */
export function patientCancelViaTrustedWorker(args: {
  orderId: string; idToken: string; reason?: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/cancel`,
    idToken: args.idToken,
    body: args.reason ? { reason: String(args.reason).slice(0, 300) } : {},
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Pharmacy decides a post-preparation cancellation request. */
export function cancellationDecisionViaTrustedWorker(args: {
  orderId: string; idToken: string; decision: 'approve' | 'decline'; reason?: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/pharmacy/orders/${encodeURIComponent(args.orderId)}/cancellation-decision`,
    idToken: args.idToken,
    body: { decision: args.decision, ...(args.reason ? { reason: String(args.reason).slice(0, 300) } : {}) },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Patient edits phone/address before dispatch (frozen after). */
export function addressEditViaTrustedWorker(args: {
  orderId: string; idToken: string;
  contact: { phone: string; address: string; gps?: string };
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/address`,
    idToken: args.idToken,
    body: {
      phone: args.contact.phone, address: args.contact.address,
      ...(args.contact.gps ? { gps: args.contact.gps } : {}),
    },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Assigned pharmacy/courier records structured failed delivery. */
export function failedDeliveryViaTrustedWorker(args: {
  orderId: string; idToken: string; reasonCode: string;
  action: 'retry' | 'return'; note?: string;
  callAttempts?: number; waitedMinutes?: number;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/pharmacy/orders/${encodeURIComponent(args.orderId)}/failed-delivery`,
    idToken: args.idToken,
    body: {
      reasonCode: args.reasonCode, action: args.action,
      ...(args.note ? { note: String(args.note).slice(0, 300) } : {}),
      ...(args.callAttempts !== undefined ? { callAttempts: args.callAttempts } : {}),
      ...(args.waitedMinutes !== undefined ? { waitedMinutes: args.waitedMinutes } : {}),
    },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Patient disputes a failed delivery (points held pending review). */
export function disputeDeliveryViaTrustedWorker(args: {
  orderId: string; idToken: string; note: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/dispute-delivery`,
    idToken: args.idToken, body: { note: String(args.note || '').slice(0, 500) },
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Lazy expiry of an unanswered pending order. */
export function expirePendingViaTrustedWorker(args: {
  orderId: string; idToken: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/orders/${encodeURIComponent(args.orderId)}/expire-pending`,
    idToken: args.idToken, body: {},
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

/** Pharmacy confirms it manually refunded a prepaid transfer. */
export function refundConfirmViaTrustedWorker(args: {
  orderId: string; idToken: string;
  baseUrl?: string; fetchFn?: typeof fetch;
}): Promise<TrustedOrderFlowResult> {
  return postOrderFlow({
    path: `/api/pharmacy/orders/${encodeURIComponent(args.orderId)}/refund-confirm`,
    idToken: args.idToken, body: {},
    baseUrl: args.baseUrl, fetchFn: args.fetchFn,
  });
}

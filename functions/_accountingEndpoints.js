/**
 * Dawaya accounting/inventory endpoints (staging feature branch).
 *
 *   POST /api/pharmacy/inventory/movement        supply/damage/expiry/manual
 *   POST /api/pharmacy/inventory/count           create stock-count session
 *   POST /api/pharmacy/inventory/count/:id/approve|reject
 *   GET  /api/pharmacy/inventory/counts?pharmacyId
 *   GET  /api/pharmacy/inventory/movements?pharmacyId&from&to&medId&cursor&format=csv
 *   GET  /api/pharmacy/inventory/alerts?pharmacyId
 *   GET  /api/pharmacy/reports/sales?pharmacyId&from&to
 *
 * Same trust model as trusted accept: fail-closed env allow-list,
 * caller identity from their Firebase ID token, authorization from
 * Firestore data read with the service account. Writes and money
 * reports are pharmacy owner/manager only; alerts are strict staff.
 * Platform admin/owner alone is denied everywhere here, and nothing
 * in this file reads chat or prescription content. All accounting
 * collections are server-written only (see firestore.rules).
 */
import {
  OrderFlowError, verifyIdToken, checkNotRevoked, googleAccessToken,
  decodeFields, encodeFields, enforceRateLimit, isAllowedOrigin,
  ALLOWED_PROJECTS, resolveRules,
} from './_orderFlowCore.js';
import {
  buildMovement, movementId, normalizeAccountingFields, inventoryAlerts,
  planStockCount, planCountApproval, mergeSalesBuckets, movementsToCsv,
  validDateOrNull, movementWrite, AccountingError,
} from './_accountingCore.js';

const err = (code, status, msg) => new OrderFlowError(code, status, msg);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const round3 = (n) => Math.round(Number(n) * 1000) / 1000;
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const MANAGER_ROLES = new Set(['pharmacy_owner', 'pharmacy_manager']);
const STAFF_ROLES = new Set([
  'pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'pharmacy_employee',
]);
export const MANUAL_MOVEMENT_TYPES = new Set([
  'supply', 'damage', 'expiry_writeoff', 'manual_adjust', 'transfer_in', 'transfer_out',
]);
const LEDGER_CAP = 60;
const MAX_BODY = 32768;

/* ---------- validation (strict: unknown fields reject) ---------- */
function strictKeys(body, allowed) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  for (const k of Object.keys(body))
    if (!allowed.includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
}
const cleanId = (v, label) => {
  const s = String(v || '').trim();
  if (!s || s.length > 200 || s.includes('/'))
    throw err('INVALID_INPUT', 400, `${label} غير صالح.`);
  return s;
};
const cleanText = (v, max) => String(v ?? '').trim().slice(0, max);
function reasonOf(v) {
  const reason = cleanText(v, 300);
  if (reason.length < 3) throw err('REASON_REQUIRED', 400, 'اكتب سبب الحركة الأول.');
  return reason;
}
const optNum = (v, label, { min = null, max = 1000000 } = {}) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n > max || (min !== null && n < min))
    throw err('INVALID_INPUT', 400, `${label} غير صالح.`);
  return round2(n);
};

export function validateMovementBody(body) {
  strictKeys(body, ['pharmacyId', 'medId', 'medName', 'type', 'deltaBoxes', 'reason',
    'idempotencyKey', 'batchNo', 'expiryDate', 'costPrice', 'unitPrice', 'boxPrice',
    'supplier', 'reorderPoint', 'reorderQty']);
  const type = String(body.type || '');
  if (!MANUAL_MOVEMENT_TYPES.has(type))
    throw err('BAD_MOVEMENT_TYPE', 400, 'نوع حركة المخزون ده مش متاح من هنا.');
  const deltaBoxes = round3(body.deltaBoxes);
  if (!Number.isFinite(deltaBoxes) || deltaBoxes === 0 || Math.abs(deltaBoxes) > 100000)
    throw err('BAD_DELTA', 400, 'كمية الحركة بالعلب لازم تكون رقم غير صفر.');
  if (['supply', 'transfer_in'].includes(type) && deltaBoxes < 0)
    throw err('BAD_DELTA', 400, 'التوريد لازم يكون كمية موجبة.');
  if (['damage', 'expiry_writeoff', 'transfer_out'].includes(type) && deltaBoxes > 0)
    throw err('BAD_DELTA', 400, 'التلف/الانتهاء/التحويل الخارج لازم يكون كمية سالبة.');
  const expiryDate = body.expiryDate ? validDateOrNull(body.expiryDate) : null;
  if (body.expiryDate && !expiryDate)
    throw err('INVALID_INPUT', 400, 'تاريخ الانتهاء غير صالح (YYYY-MM-DD).');
  return {
    pharmacyId: cleanId(body.pharmacyId, 'كود الصيدلية'),
    medId: cleanId(body.medId, 'كود الدواء'),
    medName: cleanText(body.medName, 200),
    type, deltaBoxes, reason: reasonOf(body.reason),
    idempotencyKey: cleanId(body.idempotencyKey, 'مفتاح عدم التكرار'),
    batchNo: cleanText(body.batchNo, 60) || null,
    expiryDate,
    costPrice: optNum(body.costPrice, 'سعر التكلفة', { min: 0 }),
    unitPrice: optNum(body.unitPrice, 'سعر البيع', { min: 0 }),
    boxPrice: optNum(body.boxPrice, 'سعر العلبة', { min: 0 }),
    supplier: cleanText(body.supplier, 120) || null,
    reorderPoint: optNum(body.reorderPoint, 'حد إعادة الطلب', { min: 0 }),
    reorderQty: optNum(body.reorderQty, 'كمية إعادة الطلب', { min: 0 }),
  };
}

export function validateCountBody(body) {
  strictKeys(body, ['pharmacyId', 'idempotencyKey', 'counted', 'note']);
  if (!Array.isArray(body.counted) || !body.counted.length || body.counted.length > 500)
    throw err('EMPTY_COUNT', 400, 'الجرد لازم يكون فيه صنف واحد على الأقل ولحد 500 صنف.');
  const counted = body.counted.map((row) => {
    strictKeys(row, ['medId', 'medName', 'actualBoxes']);
    const actualBoxes = round3(row.actualBoxes);
    if (!Number.isFinite(actualBoxes) || actualBoxes < 0 || actualBoxes > 1000000)
      throw err('BAD_COUNT', 400, 'كمية جرد غير صالحة.');
    return { medId: cleanId(row.medId, 'كود الدواء'),
      medName: cleanText(row.medName, 200), actualBoxes };
  });
  return {
    pharmacyId: cleanId(body.pharmacyId, 'كود الصيدلية'),
    idempotencyKey: cleanId(body.idempotencyKey, 'مفتاح عدم التكرار'),
    counted, note: cleanText(body.note, 300),
  };
}

export function validateCountDecisionBody(body, decision) {
  strictKeys(body, ['pharmacyId', 'reason']);
  return {
    pharmacyId: cleanId(body.pharmacyId, 'كود الصيدلية'),
    reason: decision === 'reject' ? reasonOf(body.reason) : cleanText(body.reason, 300),
  };
}

/* ---------- pure planners ---------- */
const isAppManaged = (e) => isMap(e)
  && ('boxPrice' in e || 'medName' in e || 'barcode' in e || 'rxOnly' in e);
function conversion(rule) {
  const strips = Math.max(1, Number(rule?.stripsPerBox) || 2);
  const tabsPerStrip = Math.max(1, Number(rule?.tabsPerStrip) || 10);
  return { strips, tabsPerStrip, totalTabs: strips * tabsPerStrip };
}
export function boxesOf(entry, rule) {
  if (!isMap(entry)) return 0;
  if (isAppManaged(entry)) return Math.max(0, round3(entry.warehouseBoxes ?? entry.qty ?? 0) || 0);
  return round3((Number(entry.shelfUnits) || 0) / conversion(rule).totalTabs);
}
function consumeBatches(batches, needBoxes) {
  const sorted = [...batches].sort((a, b) =>
    String(a.expiryDate || '9999').localeCompare(String(b.expiryDate || '9999')));
  let remaining = round3(needBoxes);
  const allocations = [], next = [];
  for (const b of sorted) {
    const take = Math.min(Math.max(0, b.qtyBoxes), Math.max(0, remaining));
    if (take > 0) {
      allocations.push({ batchNo: b.batchNo || null, expiryDate: b.expiryDate || null,
        qtyBoxes: take, costPrice: b.costPrice ?? null });
      remaining = round3(remaining - take);
    }
    if (round3(b.qtyBoxes - take) > 0) next.push({ ...b, qtyBoxes: round3(b.qtyBoxes - take) });
  }
  return { allocations, batches: next, shortfall: Math.max(0, remaining) };
}
function addBatch(batches, { batchNo, expiryDate, qtyBoxes, costPrice, at }) {
  const next = batches.map((b) => ({ ...b }));
  const found = next.find((b) => (b.batchNo || '') === (batchNo || '')
    && (b.expiryDate || null) === (expiryDate || null));
  if (found) {
    found.qtyBoxes = round3(found.qtyBoxes + qtyBoxes);
    if (costPrice !== null && costPrice !== undefined) found.costPrice = costPrice;
  } else {
    next.push({ batchNo: batchNo || '', expiryDate: expiryDate || null,
      qtyBoxes: round3(qtyBoxes), costPrice: costPrice ?? null, receivedAt: at });
  }
  return next.slice(0, 50);
}
const legacyLedger = (privateData, movement, label) => {
  const cloud = Array.isArray(privateData?.stockLedger) ? privateData.stockLedger : [];
  const entry = {
    id: movement.id, type: movement.type === 'supply' ? 'supply' : 'manual',
    medName: movement.medName,
    delta: `${movement.deltaBoxes > 0 ? '+' : ''}${movement.deltaBoxes} علبة`,
    note: label, time: 'الآن',
  };
  return [entry, ...cloud.filter((e) => e?.id !== entry.id)].slice(0, LEDGER_CAP);
};

export function planManualMovement({ privateData, publicPharmacy, input, actorUid, actorRole, now }) {
  const inventories = isMap(privateData?.inventories) ? privateData.inventories : {};
  const existing = isMap(inventories[input.medId]) ? inventories[input.medId] : null;
  if (!existing && input.type !== 'supply' && input.type !== 'manual_adjust')
    throw err('MED_NOT_IN_INVENTORY', 409, 'الصنف ده مش موجود في جرد صيدليتك، فمفيش حركة هتتسجل عليه.');
  if (!existing && !(input.boxPrice > 0))
    throw err('BOX_PRICE_REQUIRED', 422, 'صنف جديد على الجرد: اكتب سعر العلبة الأول عشان يتربط صح.');
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const rule = unitRules[input.medId];
  const beforeBoxes = boxesOf(existing, rule);
  if (round3(beforeBoxes + input.deltaBoxes) < 0)
    throw err('NEGATIVE_STOCK', 409, 'الحركة دي هتخلي المخزون بالسالب، فاترفضت.');
  const acct = normalizeAccountingFields(existing || {});
  let batches = acct.batches;
  let allocations = [];
  if (input.deltaBoxes > 0 && (input.batchNo || input.expiryDate)) {
    batches = addBatch(batches, {
      batchNo: input.batchNo, expiryDate: input.expiryDate,
      qtyBoxes: input.deltaBoxes, costPrice: input.costPrice ?? acct.costPrice, at: now,
    });
  } else if (input.deltaBoxes < 0 && batches.length) {
    const consumed = consumeBatches(batches, -input.deltaBoxes);
    const tracked = batches.reduce((sum, b) => sum + b.qtyBoxes, 0);
    if (consumed.shortfall > 0 && tracked >= beforeBoxes - 0.001)
      throw err('INSUFFICIENT_STOCK', 409, 'كمية التشغيلات المسجلة أقل من الحركة المطلوبة، فما اتسجلتش.');
    allocations = consumed.allocations;
    batches = consumed.batches;
  }
  const movement = {
    ...buildMovement({
      pharmacyId: input.pharmacyId, medId: input.medId,
      medName: input.medName || existing?.medName || input.medId,
      type: input.type, deltaBoxes: input.deltaBoxes, beforeBoxes,
      actorUid, actorRole, reason: input.reason,
      source: 'manual', sourceId: input.idempotencyKey,
      batchNo: input.batchNo || allocations[0]?.batchNo || acct.batchNo,
      expiryDate: input.expiryDate || allocations[0]?.expiryDate || acct.expiryDate,
      costPrice: input.costPrice ?? acct.costPrice,
      unitPrice: input.unitPrice, at: now,
    }),
    ...(allocations.length ? { batchAllocations: allocations } : {}),
  };
  const afterBoxes = movement.afterBoxes;
  const entry = existing && !isAppManaged(existing)
    ? { ...existing,
        shelfUnits: Math.round(afterBoxes * conversion(rule).totalTabs),
        outOfStock: afterBoxes <= 0, updatedAt: now }
    : { ...(existing || {}),
        medName: input.medName || existing?.medName || input.medId,
        warehouseBoxes: afterBoxes, shelfUnits: afterBoxes,
        outOfStock: afterBoxes <= 0, updatedAt: now,
        ...(input.boxPrice !== null && input.boxPrice !== undefined
          ? { boxPrice: input.boxPrice } : {}),
        ...(existing?.boxPrice === undefined && input.boxPrice == null
          ? { boxPrice: 0 } : {}),
      };
  if (input.costPrice !== null) entry.costPrice = input.costPrice;
  if (input.batchNo) entry.batchNo = input.batchNo;
  if (input.expiryDate) entry.expiryDate = input.expiryDate;
  if (input.supplier) entry.supplier = input.supplier;
  if (input.reorderPoint !== null) entry.reorderPoint = input.reorderPoint;
  if (input.reorderQty !== null) entry.reorderQty = input.reorderQty;
  if (batches.length || acct.batches.length) entry.batches = batches;
  if (input.type === 'supply') entry.lastSupplyAt = now;
  return { movement, inventoryEntry: entry,
    stockLedger: legacyLedger(privateData, movement, input.reason) };
}

export function planCountCreate({ privateData, input, actorUid, actorRole, now }) {
  const inventories = isMap(privateData?.inventories) ? privateData.inventories : {};
  const plan = planStockCount({ inventories, counted: input.counted });
  const id = movementId({ pharmacyId: input.pharmacyId, source: 'count',
    sourceId: input.idempotencyKey, medId: 'session' });
  return {
    id, pharmacyId: input.pharmacyId, status: 'pending_approval',
    lines: plan.lines, summary: plan.summary, note: input.note || '',
    createdBy: actorUid, createdByRole: actorRole,
    createdAt: now, updatedAt: now,
  };
}

/** Approve: stale-count guard + legacy/batch-aware inventory patches. */
export function planCountApproveApply({ session, privateData, publicPharmacy, actorUid, actorRole, now }) {
  const inventories = isMap(privateData?.inventories) ? privateData.inventories : {};
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  for (const line of session.lines || []) {
    const current = boxesOf(inventories[line.medId], unitRules[line.medId]);
    if (Math.abs(current - line.systemBoxes) > 0.001)
      throw err('COUNT_STALE', 409,
        `مخزون «${line.medName}» اتغير بعد الجرد (${line.systemBoxes} ← ${current})، فالاعتماد وقف عشان ما يمسحش حركات أحدث. اعمل جرد جديد للصنف ده.`);
  }
  const approved = planCountApproval({ session, actorUid, actorRole, at: now });
  const inventoryEntries = {};
  for (const movement of approved.movements) {
    const existing = isMap(inventories[movement.medId]) ? inventories[movement.medId] : {};
    const patch = approved.inventoryPatches[movement.medId];
    let entry;
    if (isMap(existing) && Object.keys(existing).length && !isAppManaged(existing)) {
      entry = { ...existing,
        shelfUnits: Math.round(patch.warehouseBoxes * conversion(unitRules[movement.medId]).totalTabs),
        outOfStock: patch.outOfStock, updatedAt: now };
    } else {
      entry = { ...existing, medName: existing.medName || movement.medName,
        warehouseBoxes: patch.warehouseBoxes, shelfUnits: patch.shelfUnits,
        outOfStock: patch.outOfStock, updatedAt: now };
    }
    const acct = normalizeAccountingFields(existing);
    if (acct.batches.length && movement.deltaBoxes < 0)
      entry.batches = consumeBatches(acct.batches, -movement.deltaBoxes).batches;
    else if (acct.batches.length && movement.deltaBoxes > 0) {
      const latest = [...acct.batches].sort((a, b) =>
        String(b.expiryDate || '').localeCompare(String(a.expiryDate || '')))[0];
      entry.batches = addBatch(acct.batches, {
        batchNo: latest.batchNo, expiryDate: latest.expiryDate,
        qtyBoxes: movement.deltaBoxes, costPrice: latest.costPrice, at: now });
    }
    inventoryEntries[movement.medId] = entry;
  }
  return { movements: approved.movements, inventoryEntries };
}

/* ---------- HTTP ---------- */
function cors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store', Vary: 'Origin',
  };
  if (isAllowedOrigin(origin, env)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
const reply = (body, status, headers) => new Response(JSON.stringify(body), { status, headers });

const KINDS = {
  movement: { method: 'POST', roles: MANAGER_ROLES, validate: validateMovementBody },
  'count-create': { method: 'POST', roles: MANAGER_ROLES, validate: validateCountBody },
  'count-approve': { method: 'POST', roles: MANAGER_ROLES,
    validate: (b) => validateCountDecisionBody(b, 'approve') },
  'count-reject': { method: 'POST', roles: MANAGER_ROLES,
    validate: (b) => validateCountDecisionBody(b, 'reject') },
  counts: { method: 'GET', roles: MANAGER_ROLES },
  movements: { method: 'GET', roles: MANAGER_ROLES },
  alerts: { method: 'GET', roles: STAFF_ROLES },
  sales: { method: 'GET', roles: MANAGER_ROLES },
};

async function authedContext(kind, context, fetchFn) {
  const spec = KINDS[kind];
  const { request, env = {}, params = {} } = context;
  if (!spec) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  if (request.method !== spec.method)
    throw err('METHOD_NOT_ALLOWED', 405, 'طريقة الطلب غير مسموحة هنا.');
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId))
    throw err('ACCOUNTING_NOT_CONFIGURED', 503, 'خدمة المحاسبة والمخزون لسه مش مهيأة.');
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
    throw err('ACCOUNTING_NOT_CONFIGURED', 503, 'خدمة المحاسبة والمخزون لسه مش مهيأة.');
  enforceRateLimit(`acct-ip:${request.headers.get('CF-Connecting-IP') || 'unknown'}`, 300);
  const auth = request.headers.get('Authorization') || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
  let input;
  const url = new URL(request.url);
  if (spec.method === 'POST') {
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
    let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
    input = spec.validate(body);
  } else {
    input = { pharmacyId: cleanId(url.searchParams.get('pharmacyId'), 'كود الصيدلية') };
  }
  const claims = await verifyIdToken(idToken, projectId, fetchFn);
  if (!claims) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  enforceRateLimit(`acct-uid:${claims.uid}`, 120);
  const revokedP = checkNotRevoked(idToken, claims, env, fetchFn);
  revokedP.catch(() => {});
  const accessTokenP = googleAccessToken(sa, fetchFn);
  accessTokenP.catch(() => {});
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const fsGet = async (path) => {
    const resp = await fetchFn(`${base}/${path}`,
      { headers: { Authorization: `Bearer ${await accessTokenP}` } });
    if (resp.status === 404) return null;
    if (!resp.ok) throw err('ACCOUNTING_UNAVAILABLE', 503, 'خدمة المحاسبة والمخزون مش متاحة دلوقتي.');
    return resp.json();
  };
  const fsBatchGet = async (paths) => {
    const accessToken = await accessTokenP;
    try {
      const documents = paths.map((path) =>
        `projects/${projectId}/databases/(default)/documents/${path}`);
      const resp = await fetchFn(`${base}:batchGet`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ documents }),
      });
      if (resp.ok) {
        const rows = await resp.json();
        const byName = new Map((Array.isArray(rows) ? rows : [])
          .map((r) => [r.found?.name || r.missing, r.found || null]));
        return documents.map((name) => byName.get(name) || null);
      }
    } catch { /* fall through to parallel gets */ }
    return Promise.all(paths.map((path) => fsGet(path)));
  };
  const runQuery = async (parentPath, structuredQuery) => {
    const resp = await fetchFn(`${base}/${parentPath}:runQuery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessTokenP}`,
        'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!resp.ok) throw err('ACCOUNTING_UNAVAILABLE', 503, 'خدمة المحاسبة والمخزون مش متاحة دلوقتي.');
    const rows = await resp.json();
    return (Array.isArray(rows) ? rows : []).filter((r) => r.document).map((r) => ({
      id: String(r.document.name || '').split('/').pop(),
      name: r.document.name, updateTime: r.document.updateTime,
      data: decodeFields(r.document.fields),
    }));
  };
  const commit = async (writes) => {
    await revokedP;
    return fetchFn(`${base}:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessTokenP}`,
        'Content-Type': 'application/json' },
      body: JSON.stringify({ writes }),
    });
  };
  return { spec, projectId, input, claims, params, url, revokedP,
    fsGet, fsBatchGet, runQuery, commit };
}

/** Strict tenant authorization. Admin/owner platform roles never pass. */
async function requireStaff(ctx, pharmacyId, allowedRoles) {
  const roleDoc = await ctx.fsGet(`roles/${encodeURIComponent(ctx.claims.uid)}`);
  const role = decodeFields(roleDoc?.fields);
  if (role.active === false)
    throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على مخزون الصيدلية دي.');
  if (allowedRoles.has(String(role.role || ''))
      && String(role.pharmacyId || '') === pharmacyId)
    return String(role.role);
  if (allowedRoles.has('pharmacy_owner')) {
    const ownerDocs = await ctx.fsBatchGet([
      `pharmacies/${encodeURIComponent(pharmacyId)}`,
      `partners/${encodeURIComponent(pharmacyId)}`,
    ]);
    if (ownerDocs.some((d) => String(decodeFields(d?.fields).ownerUid || '') === ctx.claims.uid))
      return 'pharmacy_owner';
  }
  const boundElsewhere = STAFF_ROLES.has(String(role.role || ''))
    && String(role.pharmacyId || '') !== pharmacyId;
  if (!boundElsewhere && ctx.claims.emailVerified && ctx.claims.email) {
    const staffDoc = await ctx.fsGet(
      `commerceStaffRoles/${encodeURIComponent(ctx.claims.email)}`);
    const staff = decodeFields(staffDoc?.fields);
    if (staff.active !== false && allowedRoles.has(String(staff.role || ''))
        && String(staff.pharmacyId || '') === pharmacyId
        && (!staff.uid || String(staff.uid) === ctx.claims.uid))
      return String(staff.role);
  }
  throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على مخزون الصيدلية دي.');
}

function privateWrite(ctx, pharmacyId, privateDoc, inventoryEntries, stockLedger, now) {
  if (!privateDoc) {
    const doc = { pharmacyId, inventories: inventoryEntries,
      stockLedger: stockLedger || [], updatedAt: now };
    return {
      update: { name: `projects/${ctx.projectId}/databases/(default)/documents/commercePharmacyPrivate/${encodeURIComponent(pharmacyId)}`,
        fields: encodeFields(doc) },
      currentDocument: { exists: false },
    };
  }
  const patch = { updatedAt: now };
  if (stockLedger) patch.stockLedger = stockLedger;
  const fields = encodeFields(patch);
  const fieldPaths = Object.keys(patch);
  for (const [medId, entry] of Object.entries(inventoryEntries)) {
    fields.inventories = fields.inventories || { mapValue: { fields: {} } };
    fields.inventories.mapValue.fields[medId] = encodeFields({ v: entry }).v;
    fieldPaths.push(`inventories.\`${medId.replace(/`/g, '')}\``);
  }
  return {
    update: { name: privateDoc.name, fields },
    updateMask: { fieldPaths },
    currentDocument: { updateTime: privateDoc.updateTime },
  };
}

async function handleMovement(ctx, headers) {
  const { input } = ctx;
  const actorRole = await requireStaff(ctx, input.pharmacyId, ctx.spec.roles);
  const movementIdValue = movementId({ pharmacyId: input.pharmacyId, source: 'manual',
    sourceId: input.idempotencyKey, medId: input.medId });
  for (let attempt = 0; attempt < 3; attempt++) {
    const existingRaw = await ctx.fsGet(
      `commerceStockMovements/${encodeURIComponent(input.pharmacyId)}/entries/${encodeURIComponent(movementIdValue)}`);
    if (existingRaw) {
      const existing = decodeFields(existingRaw.fields);
      if (existing.medId !== input.medId || existing.type !== input.type
          || Math.abs(Number(existing.deltaBoxes) - input.deltaBoxes) > 0.001)
        throw err('IDEMPOTENCY_CONFLICT', 409, 'مفتاح عدم التكرار ده اتستخدم لحركة مختلفة قبل كده.');
      await ctx.revokedP;
      return reply({ ok: true, already: true, movement: existing,
        message: 'الحركة دي متسجلة قبل كده، ومفيش حركة تانية حصلت.' }, 200, headers);
    }
    const [privateDoc, publicDoc] = await Promise.all([
      ctx.fsGet(`commercePharmacyPrivate/${encodeURIComponent(input.pharmacyId)}`),
      ctx.fsGet(`commercePharmacies/${encodeURIComponent(input.pharmacyId)}`),
    ]);
    const now = Date.now();
    const plan = planManualMovement({
      privateData: privateDoc ? decodeFields(privateDoc.fields) : null,
      publicPharmacy: publicDoc ? decodeFields(publicDoc.fields) : null,
      input, actorUid: ctx.claims.uid, actorRole, now,
    });
    const writes = [
      privateWrite(ctx, input.pharmacyId, privateDoc,
        { [input.medId]: plan.inventoryEntry }, plan.stockLedger, now),
      movementWrite(plan.movement, ctx.projectId, encodeFields),
    ];
    const commit = await ctx.commit(writes);
    if (commit.ok) {
      return reply({ ok: true, movement: plan.movement,
        message: 'اتسجلت الحركة في دفتر المخزون الدائم واتحدث الرصيد.' }, 200, headers);
    }
    if (![400, 409].includes(commit.status))
      throw err('ACCOUNTING_UNAVAILABLE', 503, 'خدمة المحاسبة والمخزون مش متاحة دلوقتي، ومفيش حاجة اتغيرت.');
  }
  throw err('CONFLICT', 409, 'المخزون اتغير أثناء تسجيل الحركة، حدّث وجرب تاني. مفيش حركة مكررة حصلت.');
}

async function handleCountCreate(ctx, headers) {
  const { input } = ctx;
  const actorRole = await requireStaff(ctx, input.pharmacyId, ctx.spec.roles);
  const privateDoc = await ctx.fsGet(
    `commercePharmacyPrivate/${encodeURIComponent(input.pharmacyId)}`);
  const session = planCountCreate({
    privateData: privateDoc ? decodeFields(privateDoc.fields) : null,
    input, actorUid: ctx.claims.uid, actorRole, now: Date.now(),
  });
  const path = `commerceStockCounts/${encodeURIComponent(input.pharmacyId)}/sessions/${encodeURIComponent(session.id)}`;
  const existingRaw = await ctx.fsGet(path);
  if (existingRaw) {
    await ctx.revokedP;
    return reply({ ok: true, already: true,
      session: { id: session.id, ...decodeFields(existingRaw.fields) },
      message: 'جلسة الجرد دي متسجلة قبل كده.' }, 200, headers);
  }
  const commit = await ctx.commit([{
    update: { name: `projects/${ctx.projectId}/databases/(default)/documents/${path}`,
      fields: encodeFields(session) },
    currentDocument: { exists: false },
  }]);
  if (!commit.ok)
    throw err('ACCOUNTING_UNAVAILABLE', 503, 'خدمة المحاسبة والمخزون مش متاحة دلوقتي، ومفيش حاجة اتغيرت.');
  return reply({ ok: true, session,
    message: 'اتعملت جلسة الجرد. المخزون مش هيتغير غير لما المالك أو المدير يعتمد الفروق.' },
  200, headers);
}

async function handleCountDecision(ctx, headers, decision) {
  const { input } = ctx;
  const actorRole = await requireStaff(ctx, input.pharmacyId, ctx.spec.roles);
  const sessionId = cleanId(ctx.params.countId, 'كود جلسة الجرد');
  const path = `commerceStockCounts/${encodeURIComponent(input.pharmacyId)}/sessions/${encodeURIComponent(sessionId)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const sessionRaw = await ctx.fsGet(path);
    if (!sessionRaw) throw err('NO_SESSION', 404, 'جلسة الجرد مش موجودة.');
    const session = { id: sessionId, ...decodeFields(sessionRaw.fields) };
    if (String(session.pharmacyId || '') !== input.pharmacyId)
      throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على جلسة الجرد دي.');
    const now = Date.now();
    const decided = {
      status: decision === 'approve' ? 'approved' : 'rejected',
      decidedBy: ctx.claims.uid, decidedByRole: actorRole, decidedAt: now,
      decisionReason: input.reason || '', updatedAt: now,
    };
    const sessionWrite = {
      update: { name: sessionRaw.name, fields: encodeFields(decided) },
      updateMask: { fieldPaths: Object.keys(decided) },
      currentDocument: { updateTime: sessionRaw.updateTime },
    };
    if (decision === 'reject') {
      if (session.status !== 'pending_approval')
        throw err('ALREADY_DECIDED', 409, 'جلسة الجرد دي اتحسمت قبل كده، ومفيش تعديل تاني هيحصل.');
      const commit = await ctx.commit([sessionWrite]);
      if (commit.ok)
        return reply({ ok: true, session: { ...session, ...decided },
          message: 'اترفضت فروق الجرد، والمخزون ما اتغيرش.' }, 200, headers);
    } else {
      const [privateDoc, publicDoc] = await Promise.all([
        ctx.fsGet(`commercePharmacyPrivate/${encodeURIComponent(input.pharmacyId)}`),
        ctx.fsGet(`commercePharmacies/${encodeURIComponent(input.pharmacyId)}`),
      ]);
      const privateData = privateDoc ? decodeFields(privateDoc.fields) : null;
      const plan = planCountApproveApply({
        session, privateData,
        publicPharmacy: publicDoc ? decodeFields(publicDoc.fields) : null,
        actorUid: ctx.claims.uid, actorRole, now,
      });
      let stockLedger = null;
      for (const movement of plan.movements)
        stockLedger = legacyLedger(
          { stockLedger: stockLedger || privateData?.stockLedger },
          movement, movement.reason);
      const writes = [sessionWrite];
      if (plan.movements.length)
        writes.push(privateWrite(ctx, input.pharmacyId, privateDoc,
          plan.inventoryEntries, stockLedger, now));
      for (const movement of plan.movements)
        writes.push(movementWrite(movement, ctx.projectId, encodeFields));
      const commit = await ctx.commit(writes);
      if (commit.ok)
        return reply({ ok: true, session: { ...session, ...decided },
          movements: plan.movements,
          message: plan.movements.length
            ? 'اتعتمدت فروق الجرد واتسجلت حركاتها في الدفتر الدائم مرة واحدة.'
            : 'اتعتمد الجرد: مفيش فروق، فمفيش حركات مخزون.' }, 200, headers);
    }
    // commit conflict: re-read and re-decide from fresh state
  }
  throw err('CONFLICT', 409, 'جلسة الجرد أو المخزون اتغير أثناء الاعتماد، حدّث وجرب تاني.');
}

const dayMs = (v, endOfDay) => {
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v);
  const day = validDateOrNull(v);
  if (!day) throw err('INVALID_INPUT', 400, 'تاريخ غير صالح (YYYY-MM-DD).');
  return Date.parse(`${day}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+02:00`);
};

async function handleMovements(ctx, headers) {
  const pharmacyId = ctx.input.pharmacyId;
  await requireStaff(ctx, pharmacyId, ctx.spec.roles);
  const q = ctx.url.searchParams;
  const format = q.get('format') || 'json';
  if (!['json', 'csv'].includes(format))
    throw err('INVALID_INPUT', 400, 'صيغة التصدير غير صالحة.');
  const fromMs = dayMs(q.get('from'), false);
  const toMs = dayMs(q.get('to'), true);
  const medId = q.get('medId') ? cleanId(q.get('medId'), 'كود الدواء') : null;
  const limitRaw = Number(q.get('limit') || (format === 'csv' ? 5000 : 100));
  const limit = Math.max(1, Math.min(format === 'csv' ? 5000 : 500,
    Number.isInteger(limitRaw) ? limitRaw : 100));
  let cursor = null;
  if (q.get('cursor')) {
    try {
      const b64 = q.get('cursor').replace(/-/g, '+').replace(/_/g, '/');
      cursor = JSON.parse(new TextDecoder().decode(
        Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
    } catch { throw err('INVALID_INPUT', 400, 'مؤشر الصفحة غير صالح.'); }
    if (!Number.isFinite(Number(cursor?.createdAt)) || !cursor?.name)
      throw err('INVALID_INPUT', 400, 'مؤشر الصفحة غير صالح.');
  }
  const filters = [];
  if (fromMs !== null) filters.push({ fieldFilter: {
    field: { fieldPath: 'createdAt' }, op: 'GREATER_THAN_OR_EQUAL',
    value: { integerValue: String(fromMs) } } });
  if (toMs !== null) filters.push({ fieldFilter: {
    field: { fieldPath: 'createdAt' }, op: 'LESS_THAN_OR_EQUAL',
    value: { integerValue: String(toMs) } } });
  const collected = [];
  let scanCursor = cursor;
  let exhausted = false;
  // Scan in createdAt order, filtering medId server-side here so no
  // composite index is required; bounded scan per request.
  for (let page = 0; page < 20 && collected.length <= limit && !exhausted; page++) {
    const structuredQuery = {
      from: [{ collectionId: 'entries' }],
      orderBy: [
        { field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' },
        { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
      ],
      limit: 500,
      ...(filters.length ? { where: filters.length === 1 ? filters[0]
        : { compositeFilter: { op: 'AND', filters } } } : {}),
      ...(scanCursor ? { startAt: { before: false, values: [
        { integerValue: String(scanCursor.createdAt) },
        { referenceValue: scanCursor.name },
      ] } } : {}),
    };
    const rows = await ctx.runQuery(
      `commerceStockMovements/${encodeURIComponent(pharmacyId)}`, structuredQuery);
    if (!rows.length) { exhausted = true; break; }
    for (const row of rows) {
      scanCursor = { createdAt: Number(row.data.createdAt) || 0, name: row.name };
      if (medId && row.data.medId !== medId) continue;
      collected.push({ id: row.id, ...row.data, _name: row.name });
      if (collected.length > limit) break;
    }
    if (rows.length < 500) exhausted = true;
  }
  await ctx.revokedP;
  const hasMore = collected.length > limit;
  const movements = collected.slice(0, limit).map(({ _name, ...m }) => m);
  if (format === 'csv') {
    const csvHeaders = { ...headers,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="dawaya-stock-movements.csv"' };
    return new Response(`\uFEFF${movementsToCsv(movements)}`,
      { status: 200, headers: csvHeaders });
  }
  const last = collected[Math.min(limit, collected.length) - 1];
  const nextCursor = hasMore && last
    ? btoa(String.fromCharCode(...new TextEncoder().encode(
        JSON.stringify({ createdAt: Number(last.createdAt) || 0, name: last._name }))))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    : null;
  return reply({ ok: true, movements, nextCursor }, 200, headers);
}

async function handleCounts(ctx, headers) {
  const pharmacyId = ctx.input.pharmacyId;
  await requireStaff(ctx, pharmacyId, ctx.spec.roles);
  const status = ctx.url.searchParams.get('status') || '';
  if (status && !['pending_approval', 'approved', 'rejected'].includes(status))
    throw err('INVALID_INPUT', 400, 'حالة جلسة الجرد غير صالحة.');
  const rows = await ctx.runQuery(
    `commerceStockCounts/${encodeURIComponent(pharmacyId)}`, {
      from: [{ collectionId: 'sessions' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 100,
    });
  await ctx.revokedP;
  const sessions = rows.map((r) => ({ id: r.id, ...r.data }))
    .filter((s) => !status || s.status === status);
  return reply({ ok: true, sessions }, 200, headers);
}

async function handleAlerts(ctx, headers) {
  const pharmacyId = ctx.input.pharmacyId;
  await requireStaff(ctx, pharmacyId, ctx.spec.roles);
  const windowRaw = Number(ctx.url.searchParams.get('windowDays') || 90);
  const expiryWindowDays = Math.max(1, Math.min(365,
    Number.isInteger(windowRaw) ? windowRaw : 90));
  const privateDoc = await ctx.fsGet(
    `commercePharmacyPrivate/${encodeURIComponent(pharmacyId)}`);
  await ctx.revokedP;
  const inventories = privateDoc ? decodeFields(privateDoc.fields).inventories : {};
  return reply({ ok: true, alerts: inventoryAlerts(inventories, { expiryWindowDays }) },
    200, headers);
}

async function handleSales(ctx, headers) {
  const pharmacyId = ctx.input.pharmacyId;
  await requireStaff(ctx, pharmacyId, ctx.spec.roles);
  const q = ctx.url.searchParams;
  const from = q.get('from') ? validDateOrNull(q.get('from')) : null;
  const to = q.get('to') ? validDateOrNull(q.get('to')) : null;
  if ((q.get('from') && !from) || (q.get('to') && !to) || (from && to && from > to))
    throw err('INVALID_INPUT', 400, 'فترة التقرير غير صالحة.');
  const filters = [];
  if (from) filters.push({ fieldFilter: { field: { fieldPath: 'day' },
    op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: from } } });
  if (to) filters.push({ fieldFilter: { field: { fieldPath: 'day' },
    op: 'LESS_THAN_OR_EQUAL', value: { stringValue: to } } });
  const rows = await ctx.runQuery(
    `commerceSalesDaily/${encodeURIComponent(pharmacyId)}`, {
      from: [{ collectionId: 'days' }],
      orderBy: [{ field: { fieldPath: 'day' }, direction: 'ASCENDING' }],
      limit: 2000,
      ...(filters.length ? { where: filters.length === 1 ? filters[0]
        : { compositeFilter: { op: 'AND', filters } } } : {}),
    });
  await ctx.revokedP;
  const days = rows.map((r) => ({ id: r.id, ...r.data }));
  return reply({ ok: true, days, totals: mergeSalesBuckets(days),
    truncated: rows.length >= 2000 }, 200, headers);
}

export async function handleAccounting(kind, context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(kind, context, fetchFn);
    revokedP = ctx.revokedP;
    if (kind === 'movement') return await handleMovement(ctx, headers);
    if (kind === 'count-create') return await handleCountCreate(ctx, headers);
    if (kind === 'count-approve') return await handleCountDecision(ctx, headers, 'approve');
    if (kind === 'count-reject') return await handleCountDecision(ctx, headers, 'reject');
    if (kind === 'counts') return await handleCounts(ctx, headers);
    if (kind === 'movements') return await handleMovements(ctx, headers);
    if (kind === 'alerts') return await handleAlerts(ctx, headers);
    if (kind === 'sales') return await handleSales(ctx, headers);
    throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  } catch (e) {
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || e instanceof AccountingError
        || (e?.code && e?.status && e?.message)) {
      const h = e.retryAfterSec ? { ...headers, 'Retry-After': String(e.retryAfterSec) } : headers;
      return reply({ ok: false, error: e.code, message: e.message }, e.status, h);
    }
    return reply({ ok: false, error: 'ACCOUNTING_UNAVAILABLE',
      message: 'خدمة المحاسبة والمخزون مش متاحة دلوقتي، ومفيش حاجة اتغيرت.' }, 503, headers);
  }
}
export const makeAccountingHandlers = (kind) => ({
  onRequestOptions: ({ request, env }) =>
    new Response(null, { status: 204, headers: cors(request, env) }),
  onRequest: (context) => handleAccounting(kind, context),
});

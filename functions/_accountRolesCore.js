/**
 * Dawaya short account code + role assignment.
 *
 *   POST /api/account/code        {}                         (own account)
 *   POST /api/admin/account-roles { action: 'lookup', code }
 *   POST /api/admin/account-roles { action: 'list' }
 *   POST /api/admin/account-roles { action: 'assign', code, role, ... }
 *   POST /api/admin/account-roles { action: 'set-active', code, active }
 *   POST /api/admin/account-roles { action: 'remove', code }
 *   POST /api/admin/account-roles { action: 'legacy-set-active'|'legacy-remove', email, active? }
 *
 * The short code (DW-123456) is a lookup identifier only. It is not a
 * password and grants nothing by itself. The real uid never leaves the
 * server in these responses: accountCodes/{code} and
 * accountCodeByUid/{uid} are server-only collections, role changes are
 * written atomically with the staff binding, the pharmacy/warehouse
 * link and an audit record, and chat/Rx content is never read here.
 */
import {
  OrderFlowError, verifyIdToken, checkNotRevoked, googleAccessToken,
  decodeFields, encodeFields, enforceRateLimit, isAllowedOrigin,
  ALLOWED_PROJECTS,
} from './_orderFlowCore.js';

const err = (code, status, msg) => new OrderFlowError(code, status, msg);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const ADMIN_ROLES = new Set(['admin', 'super_admin', 'owner']);
const PLATFORM_OWNER_ROLES = new Set(['super_admin', 'owner']);
const PROTECTED_ROLES = new Set(['super_admin', 'owner']);
export const ASSIGNABLE_ROLES = [
  'customer', 'pharmacy_owner', 'pharmacy_manager', 'pharmacist',
  'employee', 'courier', 'warehouse_owner', 'admin',
];
const PHARMACY_ROLES = new Set([
  'pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'courier',
]);
const CODE_RE = /^DW-\d{6}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;

export function normalizeAccountCode(raw) {
  const text = String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim().toUpperCase().replace(/\s+/g, '');
  const code = /^\d{6}$/.test(text) ? `DW-${text}` : text;
  return CODE_RE.test(code) ? code : '';
}

function strictBody(body, allowed) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  for (const key of Object.keys(body))
    if (!allowed.includes(key))
      throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${key}`);
  return body;
}

function cleanText(raw, max = 120) {
  return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function cleanId(raw, label) {
  const id = String(raw || '').trim();
  if (!id) return '';
  if (!ID_RE.test(id)) throw err('INVALID_INPUT', 400, `${label} غير صالح.`);
  return id;
}

function cleanEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!email) return '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw err('INVALID_INPUT', 400, 'الإيميل غير صالح.');
  return email;
}

function cleanEgyptianMobile(raw) {
  let phone = String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s()-]/g, '');
  if (!phone) return '';
  if (phone.startsWith('+20')) phone = `0${phone.slice(3)}`;
  else if (phone.startsWith('0020')) phone = `0${phone.slice(4)}`;
  else if (/^1[0125]\d{8}$/.test(phone)) phone = `0${phone}`;
  if (!/^01[0125]\d{8}$/.test(phone))
    throw err('PHONE_INVALID', 400, 'رقم موبايل عامل التوصيل غير صالح.');
  return phone;
}

export function validateOwnCodeBody(body) {
  strictBody(body, []);
  return {};
}

export function validateAdminAccountRolesBody(body) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  const action = String(body.action || '');
  if (action === 'list') {
    strictBody(body, ['action']);
    return { action };
  }
  if (action === 'lookup' || action === 'remove') {
    strictBody(body, ['action', 'code']);
    const code = normalizeAccountCode(body.code);
    if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-123456.');
    return { action, code };
  }
  if (action === 'set-active') {
    strictBody(body, ['action', 'code', 'active']);
    const code = normalizeAccountCode(body.code);
    if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-123456.');
    if (typeof body.active !== 'boolean')
      throw err('INVALID_INPUT', 400, 'حدد تفعيل الدور أو إيقافه.');
    return { action, code, active: body.active };
  }
  if (action === 'legacy-set-active' || action === 'legacy-remove') {
    strictBody(body, ['action', 'email', 'active']);
    const email = cleanEmail(body.email);
    if (!email) throw err('INVALID_INPUT', 400, 'الإيميل مطلوب للربط القديم.');
    if (action === 'legacy-set-active' && typeof body.active !== 'boolean')
      throw err('INVALID_INPUT', 400, 'حدد تفعيل الربط أو إيقافه.');
    return { action, email, active: body.active === true };
  }
  if (action !== 'assign')
    throw err('INVALID_INPUT', 400, 'إجراء غير صالح.');

  strictBody(body, [
    'action', 'code', 'role', 'pharmacyId', 'warehouseId',
    'newPharmacy', 'newWarehouse', 'courierPhone', 'courierArea',
    'confirm', 'confirmTransfer',
  ]);
  const code = normalizeAccountCode(body.code);
  if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-123456.');
  const role = String(body.role || '').trim();
  if (!ASSIGNABLE_ROLES.includes(role))
    throw err('ROLE_INVALID', 400, 'الدور المختار غير متاح للتعيين من هنا.');
  if (body.confirm !== true)
    throw err('CONFIRMATION_REQUIRED', 400, 'راجع الاسم والدور والمكان وأكد التعيين الأول.');

  const pharmacyId = cleanId(body.pharmacyId, 'معرّف الصيدلية');
  const warehouseId = cleanId(body.warehouseId, 'معرّف المخزن');
  let newPharmacy = null;
  let newWarehouse = null;
  if (body.newPharmacy !== undefined) {
    if (!isMap(body.newPharmacy))
      throw err('INVALID_INPUT', 400, 'بيانات الصيدلية الجديدة غير صالحة.');
    strictBody(body.newPharmacy, ['name', 'city']);
    newPharmacy = {
      name: cleanText(body.newPharmacy.name, 120),
      city: cleanText(body.newPharmacy.city, 80),
    };
    if (newPharmacy.name.length < 2)
      throw err('INVALID_INPUT', 400, 'اكتب اسم الصيدلية الجديدة.');
  }
  if (body.newWarehouse !== undefined) {
    if (!isMap(body.newWarehouse))
      throw err('INVALID_INPUT', 400, 'بيانات المخزن الجديد غير صالحة.');
    strictBody(body.newWarehouse, ['name', 'city']);
    newWarehouse = {
      name: cleanText(body.newWarehouse.name, 120),
      city: cleanText(body.newWarehouse.city, 80),
    };
    if (newWarehouse.name.length < 2)
      throw err('INVALID_INPUT', 400, 'اكتب اسم المخزن الجديد.');
  }

  if (PHARMACY_ROLES.has(role)) {
    if (warehouseId || newWarehouse)
      throw err('INVALID_INPUT', 400, 'دور الصيدلية لا يرتبط بمخزن.');
    if (role === 'pharmacy_owner') {
      if (Boolean(pharmacyId) === Boolean(newPharmacy))
        throw err('PHARMACY_REQUIRED', 400, 'اختار صيدلية موجودة أو أنشئ صيدلية جديدة.');
    } else if (!pharmacyId || newPharmacy) {
      throw err('PHARMACY_REQUIRED', 400, 'اختار الصيدلية اللي هيشتغل فيها الحساب.');
    }
  } else if (role === 'warehouse_owner') {
    if (pharmacyId || newPharmacy)
      throw err('INVALID_INPUT', 400, 'دور المخزن لا يرتبط بصيدلية.');
    if (Boolean(warehouseId) === Boolean(newWarehouse))
      throw err('WAREHOUSE_REQUIRED', 400, 'اختار مخزن موجود أو أنشئ مخزن جديد.');
  } else if (pharmacyId || warehouseId || newPharmacy || newWarehouse) {
    throw err('INVALID_INPUT', 400, 'الدور ده لا يحتاج صيدلية أو مخزن.');
  }

  return {
    action, code, role, pharmacyId, warehouseId, newPharmacy, newWarehouse,
    courierPhone: role === 'courier' ? cleanEgyptianMobile(body.courierPhone) : '',
    courierArea: role === 'courier' ? cleanText(body.courierArea, 100) : '',
    confirmTransfer: body.confirmTransfer === true,
  };
}

export function generateAccountCode(randomValues = null) {
  const values = new Uint32Array(1);
  if (randomValues) randomValues(values);
  else crypto.getRandomValues(values);
  return `DW-${String(values[0] % 1000000).padStart(6, '0')}`;
}

function randomId(prefix) {
  const values = new Uint32Array(2);
  crypto.getRandomValues(values);
  return `${prefix}-${Date.now().toString(36)}-${values[0].toString(36)}${values[1].toString(36)}`;
}

/* ---------- HTTP / Firestore context ---------- */
function cors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (isAllowedOrigin(origin, env)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
const reply = (body, status, headers) =>
  new Response(JSON.stringify(body), { status, headers });

export const accountRolesOptions = ({ request, env }) =>
  new Response(null, { status: 204, headers: cors(request, env || {}) });

async function authedContext(context, fetchFn = fetch, rateKey, rateLimit) {
  const { request, env = {} } = context;
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId))
    throw err('ACCOUNT_ROLES_NOT_CONFIGURED', 503, 'خدمة الحسابات والأدوار لسه مش مهيأة.');
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
    throw err('ACCOUNT_ROLES_NOT_CONFIGURED', 503, 'خدمة الحسابات والأدوار لسه مش مهيأة.');

  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  enforceRateLimit(`${rateKey}-ip:${clientIp}`, Math.max(rateLimit * 4, 120));
  const auth = request.headers.get('Authorization') || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
  const raw = await request.text();
  if (raw.length > 8192) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
  let body;
  try { body = JSON.parse(raw || '{}'); } catch {
    throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  }
  const claims = await verifyIdToken(idToken, projectId, fetchFn);
  if (!claims?.uid) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  enforceRateLimit(`${rateKey}-uid:${claims.uid}`, rateLimit);
  const revokedP = checkNotRevoked(idToken, claims, env, fetchFn);
  revokedP.catch(() => {});
  const accessTokenP = googleAccessToken(sa, fetchFn);
  accessTokenP.catch(() => {});
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const docName = (path) =>
    `projects/${projectId}/databases/(default)/documents/${path}`;

  const fsGet = async (path) => {
    const accessToken = await accessTokenP;
    const resp = await fetchFn(`${base}/${path}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (resp.status === 404) return null;
    if (!resp.ok) {
      console.error('account-roles fsGet upstream', resp.status);
      throw err(`ACCOUNT_ROLES_UNAVAILABLE_${resp.status}`, 503, 'خدمة الحسابات والأدوار مش متاحة دلوقتي.');
    }
    return resp.json();
  };
  const fsList = async (collection, pageSize = 500) => {
    const accessToken = await accessTokenP;
    const resp = await fetchFn(
      `${base}/${collection}?pageSize=${Math.min(Math.max(pageSize, 1), 1000)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!resp.ok) {
      console.error('account-roles fsList upstream', resp.status);
      throw err(`ACCOUNT_ROLES_UNAVAILABLE_${resp.status}`, 503, 'خدمة الحسابات والأدوار مش متاحة دلوقتي.');
    }
    const data = await resp.json();
    return Array.isArray(data.documents) ? data.documents : [];
  };
  const fsQueryEquals = async (collection, field, value, limit = 20) => {
    const accessToken = await accessTokenP;
    const resp = await fetchFn(`${base}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collection }],
          where: {
            fieldFilter: {
              field: { fieldPath: field },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          limit,
        },
      }),
    });
    if (!resp.ok) {
      console.error('account-roles fsQuery upstream', resp.status);
      throw err(`ACCOUNT_ROLES_UNAVAILABLE_${resp.status}`, 503, 'خدمة الحسابات والأدوار مش متاحة دلوقتي.');
    }
    const rows = await resp.json();
    return (Array.isArray(rows) ? rows : [])
      .map((row) => row.document)
      .filter(Boolean);
  };
  const commit = async (writes) => {
    await revokedP;
    const accessToken = await accessTokenP;
    return fetchFn(`${base}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });
  };
  return {
    projectId, body, claims, revokedP, fsGet, fsList, fsQueryEquals,
    commit, docName,
  };
}

const docId = (doc) => String(doc?.name || '').split('/').pop() || '';
const docData = (doc) => (doc ? decodeFields(doc.fields) : null);

function writeUpdate(ctx, path, fields, existingRaw, fieldPaths = null) {
  return {
    update: { name: ctx.docName(path), fields: encodeFields(fields) },
    updateMask: { fieldPaths: fieldPaths || Object.keys(fields) },
    ...(existingRaw
      ? { currentDocument: { updateTime: existingRaw.updateTime } }
      : { currentDocument: { exists: false } }),
  };
}

function writeDelete(ctx, path, existingRaw) {
  return {
    delete: ctx.docName(path),
    ...(existingRaw
      ? { currentDocument: { updateTime: existingRaw.updateTime } }
      : {}),
  };
}

async function commitOrConflict(ctx, writes) {
  const resp = await ctx.commit(writes);
  if (resp.ok) return true;
  if (resp.status === 409) return false;
  let detail = '';
  try { detail = JSON.stringify(await resp.json()); } catch { detail = ''; }
  if (resp.status === 400 && detail.includes('FAILED_PRECONDITION'))
    return false;
  console.error('account-roles commit upstream', resp.status,
    detail.slice(0, 300));
  throw err(`ACCOUNT_ROLES_UNAVAILABLE_${resp.status}`, 503,
    'خدمة الحسابات والأدوار مش متاحة دلوقتي، ومفيش حاجة اتغيرت.');
}

async function ensureAccountCode(ctx, uid, profileHint = {}) {
  for (let attempt = 0; attempt < 16; attempt++) {
    const byUidRaw = await ctx.fsGet(`accountCodeByUid/${encodeURIComponent(uid)}`);
    const byUid = docData(byUidRaw);
    if (byUid?.code) {
      const code = normalizeAccountCode(byUid.code);
      if (!code)
        throw err('ACCOUNT_CODE_CONFLICT', 409, 'كود الحساب محتاج مراجعة من الإدارة.');
      const codeRaw = await ctx.fsGet(`accountCodes/${code}`);
      const codeDoc = docData(codeRaw);
      if (!codeDoc || String(codeDoc.uid || '') !== uid)
        throw err('ACCOUNT_CODE_CONFLICT', 409, 'كود الحساب محتاج مراجعة من الإدارة.');
      return code;
    }
    const code = generateAccountCode();
    const now = Date.now();
    const writes = [
      writeUpdate(ctx, `accountCodes/${code}`, {
        code, uid, active: true, createdAt: now, updatedAt: now,
      }, null),
      writeUpdate(ctx, `accountCodeByUid/${encodeURIComponent(uid)}`, {
        code, uid, active: true, createdAt: now, updatedAt: now,
      }, null),
    ];
    if (profileHint.email || profileHint.displayName || profileHint.photoURL) {
      const profileRaw = await ctx.fsGet(`customerProfiles/${encodeURIComponent(uid)}`);
      const profile = docData(profileRaw) || {};
      const fields = {
        uid,
        email: cleanEmail(profileHint.email || profile.email),
        displayName: cleanText(profileHint.displayName || profile.displayName, 120),
        photoURL: String(profileHint.photoURL || profile.photoURL || '').slice(0, 500),
        lastSeenAt: now,
        updatedAt: now,
      };
      writes.push(writeUpdate(
        ctx, `customerProfiles/${encodeURIComponent(uid)}`, fields, profileRaw,
      ));
    }
    if (await commitOrConflict(ctx, writes)) return code;
    // A concurrent first-open may have won; the next loop reads it back.
  }
  throw err('ACCOUNT_CODE_UNAVAILABLE', 503,
    'مقدرناش نجهز كود الحساب دلوقتي، جرّب تاني.');
}

async function codeForUid(ctx, uid) {
  const raw = await ctx.fsGet(`accountCodeByUid/${encodeURIComponent(uid)}`);
  const code = normalizeAccountCode(docData(raw)?.code);
  return code || '';
}

function effectiveRole(roleDoc, staffDoc) {
  if (roleDoc?.role) {
    return {
      role: String(roleDoc.role),
      pharmacyId: String(roleDoc.pharmacyId || ''),
      warehouseId: String(roleDoc.warehouseId || ''),
      active: roleDoc.active !== false,
      source: 'roles',
    };
  }
  if (staffDoc?.role) {
    return {
      role: String(staffDoc.role),
      pharmacyId: String(staffDoc.pharmacyId || ''),
      warehouseId: String(staffDoc.warehouseId || ''),
      active: staffDoc.active !== false,
      source: 'staff-binding',
    };
  }
  return { role: 'customer', pharmacyId: '', warehouseId: '', active: true, source: 'none' };
}

async function scopeNames(ctx, pharmacyId, warehouseId) {
  const [pharmacyRaw, warehouseRaw] = await Promise.all([
    pharmacyId ? ctx.fsGet(`commercePharmacies/${encodeURIComponent(pharmacyId)}`) : null,
    warehouseId ? ctx.fsGet(`commerceWarehouses/${encodeURIComponent(warehouseId)}`) : null,
  ]);
  return {
    pharmacyName: cleanText(docData(pharmacyRaw)?.name, 120),
    warehouseName: cleanText(docData(warehouseRaw)?.name, 120),
  };
}

function accountSummary({ code, profile, roleDoc, staffDoc, pharmacyName, warehouseName }) {
  const eff = effectiveRole(roleDoc, staffDoc);
  return {
    code: code || '',
    name: cleanText(profile?.displayName || roleDoc?.displayName || staffDoc?.name, 120),
    email: cleanEmail(profile?.email || roleDoc?.email || staffDoc?.email),
    photoURL: String(profile?.photoURL || '').slice(0, 500),
    role: eff.role,
    pharmacyId: eff.pharmacyId,
    pharmacyName: pharmacyName || '',
    warehouseId: eff.warehouseId,
    warehouseName: warehouseName || '',
    active: eff.active,
    lastSeenAt: Number(profile?.lastSeenAt || 0) || String(profile?.lastLoginAt || ''),
    legacyBinding: !code,
  };
}

async function loadAccountByCode(ctx, code) {
  const codeRaw = await ctx.fsGet(`accountCodes/${code}`);
  const uid = String(docData(codeRaw)?.uid || '');
  if (!uid) throw err('ACCOUNT_NOT_FOUND', 404, 'الكود ده مش مربوط بحساب معروف.');
  const [profileRaw, roleRaw] = await Promise.all([
    ctx.fsGet(`customerProfiles/${encodeURIComponent(uid)}`),
    ctx.fsGet(`roles/${encodeURIComponent(uid)}`),
  ]);
  const profile = docData(profileRaw) || {};
  const roleDoc = docData(roleRaw) || null;
  const email = cleanEmail(profile.email || roleDoc?.email);
  const staffRaw = email
    ? await ctx.fsGet(`commerceStaffRoles/${encodeURIComponent(email)}`)
    : null;
  const staffDoc = docData(staffRaw) || null;
  const eff = effectiveRole(roleDoc, staffDoc);
  const names = await scopeNames(ctx, eff.pharmacyId, eff.warehouseId);
  return {
    uid, code, profile, profileRaw, roleDoc, roleRaw,
    staffDoc, staffRaw, email,
    summary: accountSummary({
      code, profile, roleDoc, staffDoc, ...names,
    }),
  };
}

async function requireAdmin(ctx) {
  const roleRaw = await ctx.fsGet(`roles/${encodeURIComponent(ctx.claims.uid)}`);
  const roleDoc = docData(roleRaw) || {};
  if (roleDoc.active === false)
    throw err('FORBIDDEN', 403, 'إدارة الحسابات والأدوار للإدارة بس.');
  const role = String(roleDoc.role || ctx.claims.role || '').trim();
  if (!ADMIN_ROLES.has(role))
    throw err('FORBIDDEN', 403, 'إدارة الحسابات والأدوار للإدارة بس.');
  const actorCode = await ensureAccountCode(ctx, ctx.claims.uid, {
    email: ctx.claims.email,
    displayName: ctx.claims.name,
    photoURL: ctx.claims.picture,
  });
  return { role, actorCode };
}

function auditWrite(ctx, fields) {
  const id = randomId('role');
  return writeUpdate(ctx, `accountRoleAuditLogs/${id}`, {
    ...fields, createdAt: Date.now(),
  }, null);
}

async function handleOwnCode(context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(context, fetchFn, 'account-code', 30);
    revokedP = ctx.revokedP;
    validateOwnCodeBody(ctx.body);
    const code = await ensureAccountCode(ctx, ctx.claims.uid, {
      email: ctx.claims.email,
      displayName: ctx.claims.name,
      photoURL: ctx.claims.picture,
    });
    const account = await loadAccountByCode(ctx, code);
    await ctx.revokedP;
    return reply({ ok: true, account: account.summary }, 200, headers);
  } catch (e) {
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message))
      return reply({ ok: false, error: e.code, message: e.message }, e.status, headers);
    return reply({ ok: false, error: 'ACCOUNT_ROLES_UNAVAILABLE', message: 'خدمة الحسابات والأدوار مش متاحة دلوقتي.' }, 503, headers);
  }
}

async function listAccounts(ctx) {
  const [
    profileDocs, roleDocs, staffDocs, codeDocs,
    pharmacyDocs, warehouseDocs, partnerDocs, auditDocs,
  ] = await Promise.all([
    ctx.fsList('customerProfiles', 500),
    ctx.fsList('roles', 500),
    ctx.fsList('commerceStaffRoles', 500),
    ctx.fsList('accountCodeByUid', 1000),
    ctx.fsList('commercePharmacies', 500),
    ctx.fsList('commerceWarehouses', 200),
    ctx.fsList('partners', 500),
    ctx.fsList('accountRoleAuditLogs', 200),
  ]);

  const pharmacies = new Map();
  for (const raw of pharmacyDocs) {
    const d = docData(raw) || {};
    const id = String(d.id || docId(raw));
    if (id) pharmacies.set(id, {
      id,
      name: cleanText(d.name || d.nameAr, 120),
      city: cleanText(d.city, 80),
      verificationStatus: String(d.verificationStatus || ''),
      partnershipStatus: String(d.partnershipStatus || ''),
      operatingStatus: String(d.operatingStatus || ''),
    });
  }
  for (const raw of partnerDocs) {
    const d = docData(raw) || {};
    const id = docId(raw);
    if (!id || pharmacies.has(id)) continue;
    pharmacies.set(id, {
      id,
      name: cleanText(d.nameAr || d.name, 120),
      city: cleanText(Array.isArray(d.supportedCities) ? d.supportedCities[0] : '', 80),
      verificationStatus: String(d.verificationStatus || ''),
      partnershipStatus: String(d.partnershipStatus || ''),
      operatingStatus: '',
    });
  }
  const warehouses = new Map();
  for (const raw of warehouseDocs) {
    const d = docData(raw) || {};
    const id = String(d.id || docId(raw));
    if (id) warehouses.set(id, {
      id,
      name: cleanText(d.name, 120),
      city: cleanText(d.city, 80),
      active: d.active !== false,
    });
  }

  const codesByUid = new Map();
  for (const raw of codeDocs) {
    const uid = docId(raw);
    const code = normalizeAccountCode(docData(raw)?.code);
    if (uid && code) codesByUid.set(uid, code);
  }

  const accounts = new Map();
  const ensureRow = (uid) => {
    if (!accounts.has(uid)) accounts.set(uid, { uid, profile: {}, roleDoc: null });
    return accounts.get(uid);
  };
  for (const raw of profileDocs) {
    const uid = docId(raw);
    if (uid) ensureRow(uid).profile = docData(raw) || {};
  }
  for (const raw of roleDocs) {
    const uid = docId(raw);
    if (uid) ensureRow(uid).roleDoc = docData(raw) || {};
  }

  // Backfill short codes for known accounts in bounded batches. The
  // code index is the authority; a forged profile/role field is ignored.
  let pendingBackfill = 0;
  let backfilled = 0;
  for (const row of accounts.values()) {
    if (codesByUid.has(row.uid)) continue;
    if (backfilled >= 200) { pendingBackfill += 1; continue; }
    try {
      const code = await ensureAccountCode(ctx, row.uid, {
        email: row.profile.email || row.roleDoc?.email,
        displayName: row.profile.displayName || row.roleDoc?.displayName,
        photoURL: row.profile.photoURL,
      });
      codesByUid.set(row.uid, code);
      backfilled += 1;
    } catch {
      pendingBackfill += 1;
    }
  }

  const staffByEmail = new Map();
  for (const raw of staffDocs) {
    const email = cleanEmail(docId(raw));
    if (email) staffByEmail.set(email, docData(raw) || {});
  }
  const matchedStaffEmails = new Set();
  const summaries = [];
  for (const row of accounts.values()) {
    const email = cleanEmail(row.profile.email || row.roleDoc?.email);
    const staffDoc = email ? staffByEmail.get(email) : null;
    if (email && staffDoc) matchedStaffEmails.add(email);
    const eff = effectiveRole(row.roleDoc, staffDoc);
    summaries.push(accountSummary({
      code: codesByUid.get(row.uid) || '',
      profile: row.profile,
      roleDoc: row.roleDoc,
      staffDoc,
      pharmacyName: pharmacies.get(eff.pharmacyId)?.name || '',
      warehouseName: warehouses.get(eff.warehouseId)?.name || '',
    }));
  }
  for (const [email, staffDoc] of staffByEmail.entries()) {
    if (matchedStaffEmails.has(email)) continue;
    const eff = effectiveRole(null, staffDoc);
    summaries.push({
      ...accountSummary({
        code: '',
        profile: {},
        roleDoc: null,
        staffDoc,
        pharmacyName: pharmacies.get(eff.pharmacyId)?.name || '',
        warehouseName: warehouses.get(eff.warehouseId)?.name || '',
      }),
      email,
      legacyBinding: true,
    });
  }

  summaries.sort((a, b) =>
    String(a.name || a.email || a.code).localeCompare(String(b.name || b.email || b.code), 'ar'));
  const audit = auditDocs
    .map((raw) => docData(raw) || {})
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 50)
    .map((d) => ({
      action: String(d.action || ''),
      actorCode: String(d.actorCode || ''),
      targetCode: String(d.targetCode || ''),
      targetName: cleanText(d.targetName, 120),
      previousRole: String(d.previousRole || ''),
      newRole: String(d.newRole || ''),
      pharmacyId: String(d.pharmacyId || ''),
      warehouseId: String(d.warehouseId || ''),
      createdAt: Number(d.createdAt || 0),
    }));

  return {
    accounts: summaries,
    pharmacies: [...pharmacies.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    warehouses: [...warehouses.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    audit,
    pendingBackfill,
  };
}

async function ownerConflict(ctx, input, targetUid) {
  if (input.role !== 'pharmacy_owner' && input.role !== 'warehouse_owner')
    return null;
  const scopeField = input.role === 'pharmacy_owner' ? 'pharmacyId' : 'warehouseId';
  const scopeId = input.role === 'pharmacy_owner' ? input.pharmacyId : input.warehouseId;
  if (!scopeId) return null; // newly created place has no previous owner
  const docs = await ctx.fsQueryEquals('roles', scopeField, scopeId, 50);
  for (const raw of docs) {
    const uid = docId(raw);
    const d = docData(raw) || {};
    if (!uid || uid === targetUid) continue;
    if (d.role === input.role && d.active !== false) {
      return {
        uid,
        name: cleanText(d.displayName, 120),
        code: await codeForUid(ctx, uid),
      };
    }
  }
  return null;
}

function courierPrivateWrite(ctx, {
  pharmacyId, privateRaw, target, active, phone, area, now,
}) {
  const privateDoc = docData(privateRaw) || {};
  const couriers = Array.isArray(privateDoc.couriers)
    ? privateDoc.couriers.map((c) => ({ ...c }))
    : [];
  const index = couriers.findIndex((c) =>
    String(c.uid || '') === target.uid ||
    (target.email && String(c.email || '').toLowerCase() === target.email));
  const existing = index >= 0 ? couriers[index] : {};
  const entry = {
    ...existing,
    id: String(existing.id || `courier-${target.code.toLowerCase()}`),
    pharmacyId,
    name: target.summary.name || existing.name || 'عامل توصيل',
    phone: phone || existing.phone || '',
    area: area || existing.area || '',
    active,
    uid: target.uid,
    email: target.email,
    accountCode: target.code,
    updatedAt: now,
  };
  if (index >= 0) couriers[index] = entry;
  else couriers.push(entry);
  const activeCouriers = couriers.filter((c) => c.active !== false);
  const fields = {
    pharmacyId,
    couriers,
    courierUids: [...new Set(activeCouriers.map((c) => String(c.uid || '')).filter(Boolean))],
    courierEmails: [...new Set(activeCouriers.map((c) => String(c.email || '').toLowerCase()).filter(Boolean))],
    updatedAt: now,
  };
  if (!privateRaw) {
    fields.inventories = {};
    fields.stockLedger = [];
    fields.sheetMappings = {};
    fields.unitRules = {};
  }
  return writeUpdate(
    ctx, `commercePharmacyPrivate/${encodeURIComponent(pharmacyId)}`,
    fields, privateRaw,
  );
}

async function assignRole(ctx, actor, input) {
  if (input.role === 'admin' && !PLATFORM_OWNER_ROLES.has(actor.role))
    throw err('FORBIDDEN', 403, 'تعيين أدمن دوايا لمالك المنصة بس.');

  for (let attempt = 0; attempt < 3; attempt++) {
    const target = await loadAccountByCode(ctx, input.code);
    if (target.uid === ctx.claims.uid)
      throw err('SELF_ROLE_CHANGE', 403, 'ما تقدرش تغيّر دور حسابك بنفسك.');
    if (PROTECTED_ROLES.has(target.summary.role))
      throw err('PROTECTED_ACCOUNT', 403, 'حساب مالك المنصة محمي وما يتغيرش من هنا.');

    const now = Date.now();
    const writes = [];
    let pharmacyId = input.pharmacyId;
    let warehouseId = input.warehouseId;
    let pharmacyName = '';
    let warehouseName = '';

    const conflict = await ownerConflict(ctx, input, target.uid);
    if (conflict && !input.confirmTransfer) {
      const e = err('OWNER_CONFLICT', 409,
        `المكان ده له صاحب حالي${conflict.name ? `: ${conflict.name}` : ''}. أكد نقل الملكية لو ده مقصود.`);
      e.conflict = { name: conflict.name, code: conflict.code };
      throw e;
    }

    if (input.newPharmacy) {
      pharmacyId = randomId('ph');
      pharmacyName = input.newPharmacy.name;
      const city = input.newPharmacy.city;
      writes.push(writeUpdate(ctx, `commercePharmacies/${pharmacyId}`, {
        id: pharmacyId,
        name: pharmacyName,
        ownerName: target.summary.name,
        city,
        deliveryFee: 0,
        allowLooseMarkup: true,
        operatingStatus: 'closed',
        prepMinutes: 30,
        paymentMethods: { cash: true, vodafone_cash: false, instapay: false },
        unitRules: {},
        verificationStatus: 'pending_review',
        partnershipStatus: 'trial',
        createdAt: now,
        updatedAt: now,
      }, null));
      writes.push(writeUpdate(ctx, `pharmacies/${pharmacyId}`, {
        id: pharmacyId,
        ownerUid: target.uid,
        nameAr: pharmacyName,
        nameEn: pharmacyName,
        licenseNumber: '',
        cityCenter: city,
        status: 'pending_review',
        createdAt: now,
        updatedAt: now,
      }, null));
      writes.push(writeUpdate(ctx, `partners/${pharmacyId}`, {
        id: pharmacyId,
        ownerUid: target.uid,
        name: pharmacyName,
        nameAr: pharmacyName,
        nameEn: pharmacyName,
        categoryId: 'cat_independent_pharmacies',
        partnerType: 'independent_pharmacy',
        supportedCities: city ? [city] : [],
        partnershipStatus: 'trial',
        verificationStatus: 'pending_review',
        publicationStatus: 'draft',
        visibilityStatus: 'hidden',
        createdAt: now,
        updatedAt: now,
      }, null));
      writes.push(writeUpdate(ctx, `commercePharmacyPrivate/${pharmacyId}`, {
        pharmacyId,
        inventories: {},
        stockLedger: [],
        sheetMappings: {},
        couriers: [],
        courierUids: [],
        courierEmails: [],
        unitRules: {},
        createdAt: now,
        updatedAt: now,
      }, null));
    } else if (pharmacyId) {
      const [commerceRaw, pharmacyRaw, partnerRaw] = await Promise.all([
        ctx.fsGet(`commercePharmacies/${encodeURIComponent(pharmacyId)}`),
        ctx.fsGet(`pharmacies/${encodeURIComponent(pharmacyId)}`),
        ctx.fsGet(`partners/${encodeURIComponent(pharmacyId)}`),
      ]);
      if (!commerceRaw && !pharmacyRaw && !partnerRaw)
        throw err('PHARMACY_NOT_FOUND', 404, 'الصيدلية المختارة مش موجودة.');
      const commerce = docData(commerceRaw) || {};
      const pharmacy = docData(pharmacyRaw) || {};
      const partner = docData(partnerRaw) || {};
      pharmacyName = cleanText(commerce.name || pharmacy.nameAr || partner.nameAr || partner.name, 120);
      if (input.role === 'pharmacy_owner') {
        if (commerceRaw) {
          writes.push(writeUpdate(
            ctx, `commercePharmacies/${encodeURIComponent(pharmacyId)}`,
            { ownerName: target.summary.name, updatedAt: now }, commerceRaw,
          ));
        }
        if (pharmacyRaw) {
          writes.push(writeUpdate(
            ctx, `pharmacies/${encodeURIComponent(pharmacyId)}`,
            { ownerUid: target.uid, updatedAt: now }, pharmacyRaw,
          ));
        } else {
          writes.push(writeUpdate(ctx, `pharmacies/${pharmacyId}`, {
            id: pharmacyId, ownerUid: target.uid,
            nameAr: pharmacyName, nameEn: pharmacyName,
            licenseNumber: '', cityCenter: cleanText(commerce.city, 80),
            status: 'pending_review', createdAt: now, updatedAt: now,
          }, null));
        }
        if (partnerRaw) {
          writes.push(writeUpdate(
            ctx, `partners/${encodeURIComponent(pharmacyId)}`,
            { ownerUid: target.uid, updatedAt: now }, partnerRaw,
          ));
        } else {
          writes.push(writeUpdate(ctx, `partners/${pharmacyId}`, {
            id: pharmacyId, ownerUid: target.uid,
            name: pharmacyName, nameAr: pharmacyName, nameEn: pharmacyName,
            categoryId: 'cat_independent_pharmacies',
            partnerType: 'independent_pharmacy',
            supportedCities: commerce.city ? [String(commerce.city)] : [],
            partnershipStatus: 'trial',
            verificationStatus: 'pending_review',
            publicationStatus: 'draft',
            visibilityStatus: 'hidden',
            createdAt: now, updatedAt: now,
          }, null));
        }
      }
    }

    if (input.newWarehouse) {
      warehouseId = randomId('wh');
      warehouseName = input.newWarehouse.name;
      writes.push(writeUpdate(ctx, `commerceWarehouses/${warehouseId}`, {
        id: warehouseId,
        name: warehouseName,
        city: input.newWarehouse.city,
        phone: '',
        defaultDiscountPct: 0,
        deliveryHours: 24,
        minOrderEgp: 0,
        active: false,
        catalog: [],
        ownerName: target.summary.name,
        ownerCode: target.code,
        verificationStatus: 'pending_review',
        createdAt: now,
        updatedAt: now,
      }, null));
    } else if (warehouseId) {
      const warehouseRaw = await ctx.fsGet(
        `commerceWarehouses/${encodeURIComponent(warehouseId)}`);
      if (!warehouseRaw)
        throw err('WAREHOUSE_NOT_FOUND', 404, 'المخزن المختار مش موجود.');
      warehouseName = cleanText(docData(warehouseRaw)?.name, 120);
      writes.push(writeUpdate(
        ctx, `commerceWarehouses/${encodeURIComponent(warehouseId)}`,
        { ownerName: target.summary.name, ownerCode: target.code, updatedAt: now },
        warehouseRaw,
      ));
    }

    const roleFields = {
      role: input.role,
      pharmacyId: PHARMACY_ROLES.has(input.role) ? pharmacyId : '',
      warehouseId: input.role === 'warehouse_owner' ? warehouseId : '',
      email: target.email,
      displayName: target.summary.name,
      shortCode: target.code,
      active: true,
      assignmentSource: 'short-code-admin',
      updatedAt: now,
      updatedByCode: actor.actorCode,
    };
    writes.push(writeUpdate(
      ctx, `roles/${encodeURIComponent(target.uid)}`, roleFields, target.roleRaw,
    ));
    const userRoleRaw = await ctx.fsGet(`userRoles/${encodeURIComponent(target.uid)}`);
    writes.push(writeUpdate(
      ctx, `userRoles/${encodeURIComponent(target.uid)}`, roleFields, userRoleRaw,
    ));

    if (target.email) {
      const staffFields = PHARMACY_ROLES.has(input.role) || input.role === 'warehouse_owner'
        ? {
            id: `rb-${target.code.toLowerCase()}`,
            name: target.summary.name,
            email: target.email,
            uid: target.uid,
            shortCode: target.code,
            role: input.role,
            pharmacyId: PHARMACY_ROLES.has(input.role) ? pharmacyId : '',
            warehouseId: input.role === 'warehouse_owner' ? warehouseId : '',
            active: true,
            updatedAt: now,
            updatedByCode: actor.actorCode,
          }
        : {
            id: `rb-${target.code.toLowerCase()}`,
            name: target.summary.name,
            email: target.email,
            uid: target.uid,
            shortCode: target.code,
            role: 'customer',
            pharmacyId: '',
            warehouseId: '',
            active: false,
            updatedAt: now,
            updatedByCode: actor.actorCode,
          };
      writes.push(writeUpdate(
        ctx, `commerceStaffRoles/${target.email}`,
        staffFields, target.staffRaw,
      ));
    }

    const previousPharmacyId = target.summary.pharmacyId;
    if (input.role === 'courier') {
      const privateRaw = await ctx.fsGet(
        `commercePharmacyPrivate/${encodeURIComponent(pharmacyId)}`);
      writes.push(courierPrivateWrite(ctx, {
        pharmacyId, privateRaw, target, active: true,
        phone: input.courierPhone, area: input.courierArea, now,
      }));
    }
    if (target.summary.role === 'courier' && previousPharmacyId &&
        (input.role !== 'courier' || previousPharmacyId !== pharmacyId)) {
      const privateRaw = await ctx.fsGet(
        `commercePharmacyPrivate/${encodeURIComponent(previousPharmacyId)}`);
      if (privateRaw) {
        writes.push(courierPrivateWrite(ctx, {
          pharmacyId: previousPharmacyId, privateRaw, target,
          active: false, phone: '', area: '', now,
        }));
      }
    }

    writes.push(auditWrite(ctx, {
      action: 'assign',
      actorCode: actor.actorCode,
      targetCode: target.code,
      targetName: target.summary.name,
      previousRole: target.summary.role,
      newRole: input.role,
      pharmacyId: PHARMACY_ROLES.has(input.role) ? pharmacyId : '',
      warehouseId: input.role === 'warehouse_owner' ? warehouseId : '',
      transferFromCode: conflict?.code || '',
    }));

    if (await commitOrConflict(ctx, writes)) {
      const updated = await loadAccountByCode(ctx, target.code);
      return {
        account: updated.summary,
        createdPharmacyId: input.newPharmacy ? pharmacyId : '',
        createdWarehouseId: input.newWarehouse ? warehouseId : '',
        pharmacyName,
        warehouseName,
      };
    }
  }
  throw err('CONFLICT', 409, 'الحساب أو المكان اتغير أثناء التعيين، جرّب تاني.');
}

async function setRoleActive(ctx, actor, input, remove = false) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const target = await loadAccountByCode(ctx, input.code);
    if (target.uid === ctx.claims.uid)
      throw err('SELF_ROLE_CHANGE', 403, 'ما تقدرش تغيّر دور حسابك بنفسك.');
    if (PROTECTED_ROLES.has(target.summary.role))
      throw err('PROTECTED_ACCOUNT', 403, 'حساب مالك المنصة محمي وما يتغيرش من هنا.');
    if (!remove && input.active && target.summary.role === 'customer')
      throw err('NO_ROLE_TO_ACTIVATE', 409, 'الحساب ده ما عندوش دور شغل عشان يتفعّل.');

    const now = Date.now();
    const writes = [];
    const roleFields = remove
      ? {
          role: 'customer', pharmacyId: '', warehouseId: '',
          email: target.email, displayName: target.summary.name,
          shortCode: target.code, active: true,
          assignmentSource: 'short-code-admin-remove',
          updatedAt: now, updatedByCode: actor.actorCode,
        }
      : {
          role: target.summary.role,
          pharmacyId: target.summary.pharmacyId,
          warehouseId: target.summary.warehouseId,
          email: target.email, displayName: target.summary.name,
          shortCode: target.code, active: input.active,
          assignmentSource: 'short-code-admin-active',
          updatedAt: now, updatedByCode: actor.actorCode,
        };
    writes.push(writeUpdate(
      ctx, `roles/${encodeURIComponent(target.uid)}`, roleFields, target.roleRaw,
    ));
    const userRoleRaw = await ctx.fsGet(`userRoles/${encodeURIComponent(target.uid)}`);
    writes.push(writeUpdate(
      ctx, `userRoles/${encodeURIComponent(target.uid)}`, roleFields, userRoleRaw,
    ));
    if (target.email && target.staffRaw) {
      writes.push(writeUpdate(
        ctx, `commerceStaffRoles/${target.email}`,
        {
          ...roleFields,
          id: `rb-${target.code.toLowerCase()}`,
          name: target.summary.name,
          uid: target.uid,
          active: remove ? false : input.active,
        },
        target.staffRaw,
      ));
    }
    if (target.summary.role === 'courier' && target.summary.pharmacyId) {
      const privateRaw = await ctx.fsGet(
        `commercePharmacyPrivate/${encodeURIComponent(target.summary.pharmacyId)}`);
      if (privateRaw) {
        writes.push(courierPrivateWrite(ctx, {
          pharmacyId: target.summary.pharmacyId, privateRaw, target,
          active: !remove && input.active, phone: '', area: '', now,
        }));
      }
    }
    writes.push(auditWrite(ctx, {
      action: remove ? 'remove' : (input.active ? 'activate' : 'suspend'),
      actorCode: actor.actorCode,
      targetCode: target.code,
      targetName: target.summary.name,
      previousRole: target.summary.role,
      newRole: remove ? 'customer' : target.summary.role,
      pharmacyId: target.summary.pharmacyId,
      warehouseId: target.summary.warehouseId,
    }));
    if (await commitOrConflict(ctx, writes)) {
      const updated = await loadAccountByCode(ctx, target.code);
      return { account: updated.summary };
    }
  }
  throw err('CONFLICT', 409, 'الحساب اتغير أثناء التعديل، جرّب تاني.');
}

async function legacyBindingChange(ctx, actor, input) {
  const staffRaw = await ctx.fsGet(
    `commerceStaffRoles/${input.email}`);
  if (!staffRaw)
    throw err('ACCOUNT_NOT_FOUND', 404, 'الربط القديم ده مش موجود.');
  const staff = docData(staffRaw) || {};
  const writes = [];
  if (input.action === 'legacy-remove') {
    writes.push(writeDelete(
      ctx, `commerceStaffRoles/${input.email}`, staffRaw,
    ));
  } else {
    writes.push(writeUpdate(
      ctx, `commerceStaffRoles/${input.email}`,
      { active: input.active, updatedAt: Date.now(), updatedByCode: actor.actorCode },
      staffRaw,
    ));
  }
  writes.push(auditWrite(ctx, {
    action: input.action,
    actorCode: actor.actorCode,
    targetCode: '',
    targetName: cleanText(staff.name, 120),
    previousRole: String(staff.role || ''),
    newRole: input.action === 'legacy-remove' ? 'customer' : String(staff.role || ''),
    pharmacyId: String(staff.pharmacyId || ''),
    warehouseId: String(staff.warehouseId || ''),
  }));
  if (!await commitOrConflict(ctx, writes))
    throw err('CONFLICT', 409, 'الربط اتغير أثناء التعديل، جرّب تاني.');
  return { ok: true };
}

async function handleAdmin(context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(context, fetchFn, 'account-roles-admin', 60);
    revokedP = ctx.revokedP;
    const input = validateAdminAccountRolesBody(ctx.body);
    if (input.action === 'lookup') enforceRateLimit(`account-code-lookup:${ctx.claims.uid}`, 20);
    const actor = await requireAdmin(ctx);
    let result;
    if (input.action === 'list') result = await listAccounts(ctx);
    else if (input.action === 'lookup') {
      result = { account: (await loadAccountByCode(ctx, input.code)).summary };
    } else if (input.action === 'assign') result = await assignRole(ctx, actor, input);
    else if (input.action === 'set-active') result = await setRoleActive(ctx, actor, input, false);
    else if (input.action === 'remove') result = await setRoleActive(ctx, actor, input, true);
    else result = await legacyBindingChange(ctx, actor, input);
    await ctx.revokedP;
    return reply({ ok: true, ...result }, 200, headers);
  } catch (e) {
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message)) {
      return reply({
        ok: false, error: e.code, message: e.message,
        ...(e.conflict ? { conflict: e.conflict } : {}),
      }, e.status, headers);
    }
    return reply({ ok: false, error: 'ACCOUNT_ROLES_UNAVAILABLE', message: 'خدمة الحسابات والأدوار مش متاحة دلوقتي.' }, 503, headers);
  }
}

export const handleOwnAccountCode = handleOwnCode;
export const handleAdminAccountRoles = handleAdmin;

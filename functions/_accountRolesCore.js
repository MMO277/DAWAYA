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
 * The short code (DW-ABCDE-FGHJK; legacy DW-123456 still accepted) is a lookup identifier only. It is not a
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
const LEGACY_CODE_RE = /^DW-\d{6}$/;
// Crockford-style alphabet: 32 unambiguous symbols, 10 symbols =
// 32^10 = 1,125,899,906,842,624 possible codes. That keeps random
// allocation collision-free in practice far beyond millions of users,
// while the grouped form stays copyable. Legacy six-digit codes remain
// valid lookup keys; only newly allocated codes use the expanded form.
export const ACCOUNT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const ACCOUNT_CODE_CAPACITY = 32 ** 10;
const EXPANDED_CODE_RE = new RegExp(`^DW-[${ACCOUNT_CODE_ALPHABET}]{5}-[${ACCOUNT_CODE_ALPHABET}]{5}$`);
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;

export function normalizeAccountCode(raw) {
  const text = String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim().toUpperCase().replace(/[\s_-]+/g, '');
  if (/^\d{6}$/.test(text)) return `DW-${text}`;
  if (/^DW\d{6}$/.test(text)) return `DW-${text.slice(2)}`;
  const body = (text.startsWith('DW') ? text.slice(2) : text)
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!new RegExp(`^[${ACCOUNT_CODE_ALPHABET}]{10}$`).test(body)) return '';
  const code = `DW-${body.slice(0, 5)}-${body.slice(5)}`;
  return EXPANDED_CODE_RE.test(code) ? code : '';
}

export function isLegacyAccountCode(code) {
  return LEGACY_CODE_RE.test(String(code || ''));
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
    strictBody(body, ['action', 'limit', 'cursor']);
    const limit = body.limit === undefined ? 100 : Number(body.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200)
      throw err('INVALID_INPUT', 400, 'عدد الحسابات في الصفحة من 1 إلى 200.');
    const cursor = String(body.cursor || '').trim();
    if (cursor.length > 512)
      throw err('INVALID_INPUT', 400, 'مؤشر الصفحة غير صالح.');
    return { action, limit, cursor };
  }
  if (action === 'lookup' || action === 'remove') {
    strictBody(body, ['action', 'code']);
    const code = normalizeAccountCode(body.code);
    if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-ABCDE-FGHJK.');
    return { action, code };
  }
  if (action === 'set-active') {
    strictBody(body, ['action', 'code', 'active']);
    const code = normalizeAccountCode(body.code);
    if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-ABCDE-FGHJK.');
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
  if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-ABCDE-FGHJK.');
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
  // One random byte per symbol. 256 is divisible by 32, so masking the
  // low five bits is exactly uniform (no modulo bias).
  const values = new Uint8Array(10);
  if (randomValues) randomValues(values);
  else crypto.getRandomValues(values);
  const body = [...values]
    .map((value) => ACCOUNT_CODE_ALPHABET[value & 31])
    .join('');
  return `DW-${body.slice(0, 5)}-${body.slice(5)}`;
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
  const fsListPage = async (collection, pageSize = 100, pageToken = '') => {
    const accessToken = await accessTokenP;
    const params = new URLSearchParams({
      pageSize: String(Math.min(Math.max(pageSize, 1), 1000)),
    });
    if (pageToken) params.set('pageToken', pageToken);
    const resp = await fetchFn(`${base}/${collection}?${params}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      console.error('account-roles fsListPage upstream', resp.status);
      throw err(`ACCOUNT_ROLES_UNAVAILABLE_${resp.status}`, 503, 'خدمة الحسابات والأدوار مش متاحة دلوقتي.');
    }
    const data = await resp.json();
    return {
      documents: Array.isArray(data.documents) ? data.documents : [],
      nextPageToken: String(data.nextPageToken || ''),
    };
  };
  const fsBatchGet = async (paths) => {
    const unique = [...new Set(paths.filter(Boolean))];
    if (!unique.length) return new Map();
    const accessToken = await accessTokenP;
    const resp = await fetchFn(`${base}:batchGet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ documents: unique.map((path) => docName(path)) }),
    });
    if (!resp.ok) {
      console.error('account-roles fsBatchGet upstream', resp.status);
      throw err(`ACCOUNT_ROLES_UNAVAILABLE_${resp.status}`, 503, 'خدمة الحسابات والأدوار مش متاحة دلوقتي.');
    }
    const rows = await resp.json();
    const found = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!row?.found?.name) continue;
      const path = decodeURIComponent(row.found.name.split('/documents/')[1] || '');
      if (path) found.set(path, row.found);
    }
    return found;
  };
  const fsQueryLatest = async (collection, field, limit = 50) => {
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
          orderBy: [{ field: { fieldPath: field }, direction: 'DESCENDING' }],
          limit: Math.min(Math.max(limit, 1), 200),
        },
      }),
    });
    if (!resp.ok) {
      console.error('account-roles fsQueryLatest upstream', resp.status);
      throw err(`ACCOUNT_ROLES_UNAVAILABLE_${resp.status}`, 503, 'خدمة الحسابات والأدوار مش متاحة دلوقتي.');
    }
    const rows = await resp.json();
    return (Array.isArray(rows) ? rows : [])
      .map((row) => row.document)
      .filter(Boolean);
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
    projectId, body, claims, revokedP, fsGet, fsList, fsListPage, fsBatchGet,
    fsQueryEquals, fsQueryLatest,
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

async function listAccounts(ctx, input = {}) {
  const limit = Math.min(Math.max(Number(input.limit) || 100, 1), 200);
  const cursor = String(input.cursor || '');
  const firstPage = !cursor;

  // Scale contract: one bounded page of the code index, then batch reads
  // for exactly that page. Never scan profiles/roles/staff collections,
  // and never backfill/write from a list request. Accounts receive codes
  // on their own first authenticated open; exact-code lookup remains O(1).
  const [codePage, pharmacyPage, warehousePage, partnerPage, auditDocs] =
    await Promise.all([
      ctx.fsListPage('accountCodeByUid', limit, cursor),
      firstPage ? ctx.fsListPage('commercePharmacies', 200) : null,
      firstPage ? ctx.fsListPage('commerceWarehouses', 200) : null,
      firstPage ? ctx.fsListPage('partners', 200) : null,
      firstPage ? ctx.fsQueryLatest('accountRoleAuditLogs', 'createdAt', 50) : [],
    ]);

  const rows = [];
  for (const raw of codePage.documents) {
    const uid = docId(raw);
    const code = normalizeAccountCode(docData(raw)?.code);
    if (uid && code) rows.push({ uid, code });
  }
  const [profileByPath, roleByPath] = await Promise.all([
    ctx.fsBatchGet(rows.map(({ uid }) => `customerProfiles/${encodeURIComponent(uid)}`)),
    ctx.fsBatchGet(rows.map(({ uid }) => `roles/${encodeURIComponent(uid)}`)),
  ]);
  for (const row of rows) {
    row.profile = docData(profileByPath.get(
      `customerProfiles/${encodeURIComponent(row.uid)}`)) || {};
    row.roleDoc = docData(roleByPath.get(
      `roles/${encodeURIComponent(row.uid)}`)) || null;
    row.email = cleanEmail(row.profile.email || row.roleDoc?.email);
  }
  const staffByPath = await ctx.fsBatchGet(rows
    .filter((row) => row.email)
    .map((row) => `commerceStaffRoles/${encodeURIComponent(row.email)}`));

  const pharmacies = new Map();
  for (const raw of pharmacyPage?.documents || []) {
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
  for (const raw of partnerPage?.documents || []) {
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
  for (const raw of warehousePage?.documents || []) {
    const d = docData(raw) || {};
    const id = String(d.id || docId(raw));
    if (id) warehouses.set(id, {
      id,
      name: cleanText(d.name, 120),
      city: cleanText(d.city, 80),
      active: d.active !== false,
    });
  }

  const summaries = rows.map((row) => {
    const staffDoc = row.email
      ? docData(staffByPath.get(
        `commerceStaffRoles/${encodeURIComponent(row.email)}`)) || null
      : null;
    const eff = effectiveRole(row.roleDoc, staffDoc);
    return accountSummary({
      code: row.code,
      profile: row.profile,
      roleDoc: row.roleDoc,
      staffDoc,
      pharmacyName: pharmacies.get(eff.pharmacyId)?.name || '',
      warehouseName: warehouses.get(eff.warehouseId)?.name || '',
    });
  });

  const audit = auditDocs
    .map((raw) => docData(raw) || {})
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
    accountsNextCursor: codePage.nextPageToken || '',
    hasMoreAccounts: Boolean(codePage.nextPageToken),
    pharmacies: [...pharmacies.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    pharmaciesTruncated: Boolean(
      pharmacyPage?.nextPageToken || partnerPage?.nextPageToken),
    warehouses: [...warehouses.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    warehousesTruncated: Boolean(warehousePage?.nextPageToken),
    audit,
    // Compatibility: list no longer performs sequential backfill writes.
    pendingBackfill: 0,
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
    if (input.action === 'list') result = await listAccounts(ctx, input);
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

/* ---------- pharmacy team («فريق العمل») ----------
 * POST /api/pharmacy/team { action: 'list'|'lookup'|'assign'|'suspend'|'remove', ... }
 *
 * Owner-only self-service for one pharmacy's team. The pharmacy is
 * derived server-side from the caller's own owner record — a
 * client-supplied pharmacyId is only verified, never trusted.
 * Contract role names map to the internal enum:
 *   manager -> pharmacy_manager, pharmacist, employee, courier.
 * Owner/admin/warehouse can never be granted here, the caller cannot
 * modify themself, an existing owner/admin cannot be overwritten,
 * suspended or removed, and a person holding an active role in
 * another pharmacy cannot be taken over (409; platform admin handles
 * transfers through /api/admin/account-roles). Writes reuse the same
 * collections and atomic commit as admin assignment (roles +
 * userRoles + staff binding + courier private entry + audit log), so
 * no firestore.rules change is needed: clients never write these
 * collections directly. Chat/Rx content is never read here.
 */
const TEAM_ROLE_TO_INTERNAL = {
  manager: 'pharmacy_manager',
  pharmacist: 'pharmacist',
  employee: 'employee',
  courier: 'courier',
};
const INTERNAL_TO_TEAM_ROLE = {
  pharmacy_owner: 'owner',
  pharmacy_manager: 'manager',
  pharmacist: 'pharmacist',
  employee: 'employee',
  pharmacy_employee: 'employee',
  courier: 'courier',
  warehouse_owner: 'warehouse',
  admin: 'admin',
  super_admin: 'admin',
  owner: 'admin',
  customer: 'customer',
};
const TEAM_INTERNAL_ROLES = new Set([
  'pharmacy_manager', 'pharmacist', 'employee', 'pharmacy_employee', 'courier',
]);
const TEAM_PROTECTED_ROLES = new Set([
  'pharmacy_owner', 'admin', 'super_admin', 'owner',
]);

export function validatePharmacyTeamBody(body) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  const action = String(body.action || '');
  // pharmacyId may be echoed by the client; it is verified against
  // the server-derived pharmacy, never used to choose one.
  const pharmacyId = body.pharmacyId === undefined
    ? '' : cleanId(body.pharmacyId, 'معرّف الصيدلية');
  if (action === 'list') {
    strictBody(body, ['action', 'pharmacyId']);
    return { action, pharmacyId };
  }
  if (action === 'lookup') {
    strictBody(body, ['action', 'code', 'pharmacyId']);
    const code = normalizeAccountCode(body.code);
    if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-ABCDE-FGHJK.');
    return { action, code, pharmacyId };
  }
  if (action === 'assign') {
    strictBody(body, ['action', 'code', 'role', 'pharmacyId']);
    const code = normalizeAccountCode(body.code);
    if (!code) throw err('CODE_INVALID', 400, 'اكتب كود دوايا بصيغة DW-ABCDE-FGHJK.');
    const role = String(body.role || '').trim();
    if (!Object.hasOwn(TEAM_ROLE_TO_INTERNAL, role))
      throw err('ROLE_INVALID', 400, 'الدور ده مش متاح للتعيين من فريق العمل.');
    return { action, code, role, pharmacyId };
  }
  if (action === 'suspend' || action === 'remove') {
    strictBody(body, ['action', 'uid', 'pharmacyId']);
    const uid = String(body.uid || '').trim();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid))
      throw err('INVALID_INPUT', 400, 'معرّف العضو غير صالح.');
    return { action, uid, pharmacyId };
  }
  throw err('INVALID_INPUT', 400, 'إجراء غير صالح.');
}

async function requirePharmacyOwner(ctx) {
  const denied = () => err('FORBIDDEN', 403,
    'إدارة فريق العمل لصاحب الصيدلية بس.');
  const roleRaw = await ctx.fsGet(`roles/${encodeURIComponent(ctx.claims.uid)}`);
  const roleDoc = docData(roleRaw) || null;
  // A suspended/revoked role document blocks every path, ownerUid
  // fallback included (same contract as the order endpoints).
  if (roleDoc?.active === false) throw denied();

  let pharmacyId = '';
  if (roleDoc?.role === 'pharmacy_owner' && roleDoc.pharmacyId)
    pharmacyId = String(roleDoc.pharmacyId);

  if (!pharmacyId && ctx.claims.emailVerified && ctx.claims.email) {
    const staffRaw = await ctx.fsGet(
      `commerceStaffRoles/${encodeURIComponent(ctx.claims.email)}`);
    const staff = docData(staffRaw) || null;
    const blockedByRoleDoc = roleDoc
      && (PHARMACY_ROLES.has(String(roleDoc.role || ''))
        || roleDoc.role === 'pharmacy_employee')
      && roleDoc.pharmacyId
      && String(roleDoc.pharmacyId) !== String(staff?.pharmacyId || '');
    if (staff?.active !== false && staff?.role === 'pharmacy_owner'
        && staff.pharmacyId && !blockedByRoleDoc
        && (!staff.uid || String(staff.uid) === ctx.claims.uid))
      pharmacyId = String(staff.pharmacyId);
  }

  if (!pharmacyId) {
    // ownerUid on the pharmacy/partner record counts as ownership
    // (same fallback as the order endpoints). Platform admin without
    // an owned pharmacy is denied here; admin keeps its own path.
    const [pharmacyDocs, partnerDocs] = await Promise.all([
      ctx.fsQueryEquals('pharmacies', 'ownerUid', ctx.claims.uid, 20),
      ctx.fsQueryEquals('partners', 'ownerUid', ctx.claims.uid, 20),
    ]);
    const ids = [...new Set(
      [...pharmacyDocs, ...partnerDocs].map((d) => docId(d)).filter(Boolean))];
    if (ids.length > 1)
      throw err('MULTIPLE_PHARMACIES', 409,
        'حسابك صاحب أكتر من صيدلية، وإدارة الفريق من هنا لصيدلية واحدة. كلم إدارة دوايا.');
    if (ids.length === 1) pharmacyId = ids[0];
  }

  if (!pharmacyId) throw denied();
  const found = await ctx.fsBatchGet([
    `commercePharmacies/${encodeURIComponent(pharmacyId)}`,
    `pharmacies/${encodeURIComponent(pharmacyId)}`,
    `partners/${encodeURIComponent(pharmacyId)}`,
  ]);
  if (!found.size)
    throw err('PHARMACY_NOT_FOUND', 404,
      'الصيدلية المرتبطة بحسابك مش موجودة، كلم إدارة دوايا.');
  const actorCode = await ensureAccountCode(ctx, ctx.claims.uid, {
    email: ctx.claims.email,
    displayName: ctx.claims.name,
    photoURL: ctx.claims.picture,
  });
  return { pharmacyId, actorCode };
}

function bindingsOf(target) {
  const bindings = [];
  if (target.roleDoc?.role) bindings.push({
    role: String(target.roleDoc.role),
    pharmacyId: String(target.roleDoc.pharmacyId || ''),
    warehouseId: String(target.roleDoc.warehouseId || ''),
    active: target.roleDoc.active !== false,
    source: 'roles',
  });
  if (target.staffDoc?.role) bindings.push({
    role: String(target.staffDoc.role),
    pharmacyId: String(target.staffDoc.pharmacyId || ''),
    warehouseId: String(target.staffDoc.warehouseId || ''),
    active: target.staffDoc.active !== false,
    source: 'staff-binding',
  });
  return bindings;
}

// The binding that decides what this person currently is, for lookup
// display and audit previousRole: protected first, then an active
// pharmacy team role, then a suspended one, then anything else.
function displayBinding(target) {
  const bindings = bindingsOf(target);
  const rank = (b) => {
    if (TEAM_PROTECTED_ROLES.has(b.role) || b.role === 'warehouse_owner') return 0;
    if (TEAM_INTERNAL_ROLES.has(b.role) && b.active) return 1;
    if (TEAM_INTERNAL_ROLES.has(b.role)) return 2;
    return 3;
  };
  const sorted = [...bindings].sort((a, b) => rank(a) - rank(b));
  return sorted[0]
    || { role: 'customer', pharmacyId: '', warehouseId: '', active: true };
}

async function loadAccountByUid(ctx, uid) {
  const [profileRaw, roleRaw, code] = await Promise.all([
    ctx.fsGet(`customerProfiles/${encodeURIComponent(uid)}`),
    ctx.fsGet(`roles/${encodeURIComponent(uid)}`),
    codeForUid(ctx, uid),
  ]);
  const profile = docData(profileRaw) || {};
  const roleDoc = docData(roleRaw) || null;
  const email = cleanEmail(profile.email || roleDoc?.email);
  const staffRaw = email
    ? await ctx.fsGet(`commerceStaffRoles/${encodeURIComponent(email)}`)
    : null;
  const staffDoc = docData(staffRaw) || null;
  const name = cleanText(
    profile.displayName || roleDoc?.displayName || staffDoc?.name, 120);
  return {
    uid, code, profile, profileRaw, roleDoc, roleRaw,
    staffDoc, staffRaw, email, summary: { name },
  };
}

async function teamList(ctx, owner) {
  const [roleDocs, staffDocs] = await Promise.all([
    ctx.fsQueryEquals('roles', 'pharmacyId', owner.pharmacyId, 500),
    ctx.fsQueryEquals('commerceStaffRoles', 'pharmacyId', owner.pharmacyId, 500),
  ]);
  const byUid = new Map();
  for (const raw of roleDocs) {
    const uid = docId(raw);
    const d = docData(raw) || {};
    if (!uid || !(d.role === 'pharmacy_owner' || TEAM_INTERNAL_ROLES.has(String(d.role || ''))))
      continue;
    byUid.set(uid, { uid, roleDoc: d, staffDoc: null });
  }
  for (const raw of staffDocs) {
    const d = docData(raw) || {};
    const uid = String(d.uid || '');
    // Legacy staff bindings without a uid cannot be acted on by uid;
    // platform admin handles those through the legacy path.
    if (!uid || !(d.role === 'pharmacy_owner' || TEAM_INTERNAL_ROLES.has(String(d.role || ''))))
      continue;
    const row = byUid.get(uid) || { uid, roleDoc: null, staffDoc: null };
    row.staffDoc = d;
    byUid.set(uid, row);
  }
  // A roles binding to a different pharmacy blocks the staff binding
  // (same contract as firestore.rules / order endpoints): such a
  // person is not a member of this team. Their roles doc was not in
  // the pharmacyId query above, so check the staff-only rows.
  const staffOnly = [...byUid.values()].filter((r) => !r.roleDoc);
  if (staffOnly.length) {
    const roleByPath = await ctx.fsBatchGet(
      staffOnly.map((r) => `roles/${encodeURIComponent(r.uid)}`));
    for (const row of staffOnly) {
      const d = docData(roleByPath.get(`roles/${encodeURIComponent(row.uid)}`));
      if (d) row.roleDoc = d;
      if (d && (PHARMACY_ROLES.has(String(d.role || ''))
          || d.role === 'pharmacy_employee')
          && d.pharmacyId && String(d.pharmacyId) !== owner.pharmacyId)
        byUid.delete(row.uid);
    }
  }

  const rows = [...byUid.values()];
  const [profileByPath, codeByPath] = await Promise.all([
    ctx.fsBatchGet(rows.map((r) => `customerProfiles/${encodeURIComponent(r.uid)}`)),
    ctx.fsBatchGet(rows.map((r) => `accountCodeByUid/${encodeURIComponent(r.uid)}`)),
  ]);
  const roleOrder = { owner: 0, manager: 1, pharmacist: 2, employee: 3, courier: 4 };
  const members = rows.map((row) => {
    const ownRole = row.roleDoc
      && String(row.roleDoc.pharmacyId || '') === owner.pharmacyId
      && (row.roleDoc.role === 'pharmacy_owner'
        || TEAM_INTERNAL_ROLES.has(String(row.roleDoc.role || '')))
      ? row.roleDoc : null;
    const primary = ownRole || row.staffDoc;
    const profile = docData(profileByPath.get(
      `customerProfiles/${encodeURIComponent(row.uid)}`)) || {};
    const code = normalizeAccountCode(docData(codeByPath.get(
      `accountCodeByUid/${encodeURIComponent(row.uid)}`))?.code)
      || normalizeAccountCode(row.roleDoc?.shortCode || row.staffDoc?.shortCode);
    const suspended = primary.active === false || row.roleDoc?.active === false;
    return {
      uid: row.uid,
      name: cleanText(
        profile.displayName || row.roleDoc?.displayName || row.staffDoc?.name, 120),
      code: code || '',
      role: INTERNAL_TO_TEAM_ROLE[String(primary.role)] || 'employee',
      status: suspended ? 'suspended' : 'active',
    };
  }).sort((a, b) =>
    (roleOrder[a.role] ?? 9) - (roleOrder[b.role] ?? 9)
    || a.name.localeCompare(b.name, 'ar'));
  return { pharmacyId: owner.pharmacyId, members };
}

async function teamAssign(ctx, owner, input) {
  const internalRole = TEAM_ROLE_TO_INTERNAL[input.role];
  for (let attempt = 0; attempt < 3; attempt++) {
    const target = await loadAccountByCode(ctx, input.code);
    if (target.uid === ctx.claims.uid)
      throw err('SELF_ROLE_CHANGE', 403, 'ما تقدرش تغيّر دور حسابك بنفسك.');
    const bindings = bindingsOf(target);
    if (bindings.some((b) => TEAM_PROTECTED_ROLES.has(b.role)))
      throw err('PROTECTED_ACCOUNT', 403,
        'الحساب ده صاحب صيدلية أو إدارة، وما يتغيّرش من فريق العمل. كلم إدارة دوايا.');
    if (bindings.some((b) => b.role === 'warehouse_owner'))
      throw err('ROLE_CONFLICT', 409,
        'الحساب ده مرتبط بمخزن، ونقله لفريق صيدليتك عن طريق إدارة دوايا.');
    if (bindings.some((b) => TEAM_INTERNAL_ROLES.has(b.role) && b.active
        && b.pharmacyId && b.pharmacyId !== owner.pharmacyId))
      throw err('MEMBER_OF_OTHER_PHARMACY', 409,
        'الشخص ده شغال بالفعل في صيدلية تانية، ونقله عن طريق إدارة دوايا.');

    const now = Date.now();
    const previous = displayBinding(target);
    const roleFields = {
      role: internalRole,
      pharmacyId: owner.pharmacyId,
      warehouseId: '',
      email: target.email,
      displayName: target.summary.name,
      shortCode: target.code,
      active: true,
      assignmentSource: 'pharmacy-team-owner',
      updatedAt: now,
      updatedByCode: owner.actorCode,
    };
    const writes = [
      writeUpdate(ctx, `roles/${encodeURIComponent(target.uid)}`,
        roleFields, target.roleRaw),
    ];
    const userRoleRaw = await ctx.fsGet(`userRoles/${encodeURIComponent(target.uid)}`);
    writes.push(writeUpdate(ctx, `userRoles/${encodeURIComponent(target.uid)}`,
      roleFields, userRoleRaw));
    if (target.email) {
      writes.push(writeUpdate(ctx, `commerceStaffRoles/${target.email}`, {
        id: `rb-${target.code.toLowerCase()}`,
        name: target.summary.name,
        email: target.email,
        uid: target.uid,
        shortCode: target.code,
        role: internalRole,
        pharmacyId: owner.pharmacyId,
        warehouseId: '',
        active: true,
        updatedAt: now,
        updatedByCode: owner.actorCode,
      }, target.staffRaw));
    }
    const wasOwnCourier = bindings.some((b) => b.role === 'courier'
      && b.pharmacyId === owner.pharmacyId);
    if (internalRole === 'courier' || wasOwnCourier) {
      const privateRaw = await ctx.fsGet(
        `commercePharmacyPrivate/${encodeURIComponent(owner.pharmacyId)}`);
      if (internalRole === 'courier' || privateRaw) {
        writes.push(courierPrivateWrite(ctx, {
          pharmacyId: owner.pharmacyId, privateRaw, target,
          active: internalRole === 'courier', phone: '', area: '', now,
        }));
      }
    }
    writes.push(auditWrite(ctx, {
      action: 'team-assign',
      actorCode: owner.actorCode,
      targetCode: target.code,
      targetName: target.summary.name,
      previousRole: previous.role,
      newRole: internalRole,
      pharmacyId: owner.pharmacyId,
      warehouseId: '',
    }));
    if (await commitOrConflict(ctx, writes)) {
      return {
        member: {
          uid: target.uid,
          name: target.summary.name,
          code: target.code,
          role: input.role,
          status: 'active',
        },
      };
    }
  }
  throw err('CONFLICT', 409, 'الحساب اتغير أثناء التعيين، جرّب تاني.');
}

async function teamSuspendOrRemove(ctx, owner, input, remove) {
  if (input.uid === ctx.claims.uid)
    throw err('SELF_ROLE_CHANGE', 403, 'ما تقدرش تغيّر دور حسابك بنفسك.');
  for (let attempt = 0; attempt < 3; attempt++) {
    const target = await loadAccountByUid(ctx, input.uid);
    const bindings = bindingsOf(target);
    const membership = bindings.filter((b) =>
      b.pharmacyId === owner.pharmacyId
      && (b.role === 'pharmacy_owner' || TEAM_INTERNAL_ROLES.has(b.role)));
    // Not a member of the caller's pharmacy: same answer whether the
    // person belongs to another pharmacy or to none.
    if (!membership.length)
      throw err('MEMBER_NOT_FOUND', 404, 'العضو ده مش في فريق صيدليتك.');
    if (bindings.some((b) => TEAM_PROTECTED_ROLES.has(b.role)))
      throw err('PROTECTED_ACCOUNT', 403,
        'الحساب ده صاحب صيدلية أو إدارة، وما يتغيّرش من فريق العمل. كلم إدارة دوايا.');
    const memberBinding = membership.find((b) => TEAM_INTERNAL_ROLES.has(b.role));
    if (!memberBinding)
      throw err('MEMBER_NOT_FOUND', 404, 'العضو ده مش في فريق صيدليتك.');
    if (!remove && membership.every((b) => !b.active)
        && target.roleDoc?.active === false)
      return { ok: true }; // already suspended; idempotent

    const now = Date.now();
    const roleFields = remove
      ? {
          role: 'customer', pharmacyId: '', warehouseId: '',
          email: target.email, displayName: target.summary.name,
          shortCode: target.code, active: true,
          assignmentSource: 'pharmacy-team-remove',
          updatedAt: now, updatedByCode: owner.actorCode,
        }
      : {
          role: memberBinding.role, pharmacyId: owner.pharmacyId,
          warehouseId: '', email: target.email,
          displayName: target.summary.name, shortCode: target.code,
          active: false, assignmentSource: 'pharmacy-team-suspend',
          updatedAt: now, updatedByCode: owner.actorCode,
        };
    const writes = [
      writeUpdate(ctx, `roles/${encodeURIComponent(target.uid)}`,
        roleFields, target.roleRaw),
    ];
    const userRoleRaw = await ctx.fsGet(`userRoles/${encodeURIComponent(target.uid)}`);
    writes.push(writeUpdate(ctx, `userRoles/${encodeURIComponent(target.uid)}`,
      roleFields, userRoleRaw));
    if (target.email && target.staffRaw) {
      writes.push(writeUpdate(ctx, `commerceStaffRoles/${target.email}`, {
        ...roleFields,
        id: `rb-${String(target.code || target.uid).toLowerCase()}`,
        name: target.summary.name,
        uid: target.uid,
        active: false,
      }, target.staffRaw));
    }
    if (membership.some((b) => b.role === 'courier')) {
      const privateRaw = await ctx.fsGet(
        `commercePharmacyPrivate/${encodeURIComponent(owner.pharmacyId)}`);
      if (privateRaw) {
        writes.push(courierPrivateWrite(ctx, {
          pharmacyId: owner.pharmacyId, privateRaw, target,
          active: false, phone: '', area: '', now,
        }));
      }
    }
    writes.push(auditWrite(ctx, {
      action: remove ? 'team-remove' : 'team-suspend',
      actorCode: owner.actorCode,
      targetCode: target.code,
      targetName: target.summary.name,
      previousRole: memberBinding.role,
      newRole: remove ? 'customer' : memberBinding.role,
      pharmacyId: owner.pharmacyId,
      warehouseId: '',
    }));
    if (await commitOrConflict(ctx, writes)) return { ok: true };
  }
  throw err('CONFLICT', 409, 'الحساب اتغير أثناء التعديل، جرّب تاني.');
}

async function handleTeam(context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(context, fetchFn, 'pharmacy-team', 60);
    revokedP = ctx.revokedP;
    const input = validatePharmacyTeamBody(ctx.body);
    if (input.action === 'lookup')
      enforceRateLimit(`pharmacy-team-lookup:${ctx.claims.uid}`, 20);
    const owner = await requirePharmacyOwner(ctx);
    if (input.pharmacyId && input.pharmacyId !== owner.pharmacyId)
      throw err('FORBIDDEN', 403, 'إدارة فريق العمل لصيدليتك انت بس.');
    let result;
    if (input.action === 'list') result = await teamList(ctx, owner);
    else if (input.action === 'lookup') {
      const target = await loadAccountByCode(ctx, input.code);
      const binding = displayBinding(target);
      result = {
        person: {
          name: target.summary.name,
          code: target.code,
          currentRole: INTERNAL_TO_TEAM_ROLE[binding.role] || 'customer',
          currentPharmacyId: binding.pharmacyId || '',
        },
      };
    } else if (input.action === 'assign') result = await teamAssign(ctx, owner, input);
    else result = await teamSuspendOrRemove(ctx, owner, input, input.action === 'remove');
    await ctx.revokedP;
    return reply({ ok: true, ...result }, 200, headers);
  } catch (e) {
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message))
      return reply({ ok: false, error: e.message, code: e.code }, e.status, headers);
    return reply({
      ok: false,
      error: 'خدمة فريق العمل مش متاحة دلوقتي.',
      code: 'TEAM_UNAVAILABLE',
    }, 503, headers);
  }
}

export const handleOwnAccountCode = handleOwnCode;
export const handleAdminAccountRoles = handleAdmin;
export const handlePharmacyTeam = handleTeam;

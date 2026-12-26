import { auth } from './firebase';

/**
 * Short account code + admin role assignment UI gate.
 * The owner approved the before/after pictures on 2026-12-26, so the
 * UI is enabled by default in production. Kill-switch: set
 * VITE_SHORT_ID_ROLES_ENABLED=false at build time to hide it again.
 */
export const SHORT_ID_ROLES_ENABLED: boolean =
  (import.meta as any).env?.VITE_SHORT_ID_ROLES_ENABLED !== 'false';

export type AssignableRole =
  | 'customer'
  | 'pharmacy_owner'
  | 'pharmacy_manager'
  | 'pharmacist'
  | 'employee'
  | 'courier'
  | 'warehouse_owner'
  | 'admin';

export interface AccountRoleSummary {
  code: string;
  name: string;
  email: string;
  photoURL: string;
  role: string;
  pharmacyId: string;
  pharmacyName: string;
  warehouseId: string;
  warehouseName: string;
  active: boolean;
  lastSeenAt: number | string;
  legacyBinding: boolean;
}

export interface PharmacyOption {
  id: string;
  name: string;
  city: string;
  verificationStatus: string;
  partnershipStatus: string;
  operatingStatus: string;
}

export interface WarehouseOption {
  id: string;
  name: string;
  city: string;
  active: boolean;
}

export interface RoleAuditEntry {
  action: string;
  actorCode: string;
  targetCode: string;
  targetName: string;
  previousRole: string;
  newRole: string;
  pharmacyId: string;
  warehouseId: string;
  createdAt: number;
}

export interface AccountRolesList {
  accounts: AccountRoleSummary[];
  accountsNextCursor: string;
  hasMoreAccounts: boolean;
  pharmacies: PharmacyOption[];
  pharmaciesTruncated: boolean;
  warehouses: WarehouseOption[];
  warehousesTruncated: boolean;
  audit: RoleAuditEntry[];
  pendingBackfill: number;
}

export class AccountRolesError extends Error {
  code: string;
  conflict?: { name: string; code: string };
  constructor(message: string, code = '', conflict?: { name: string; code: string }) {
    super(message);
    this.code = code;
    this.conflict = conflict;
  }
}

async function postJson<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const user = auth?.currentUser;
  if (!user) throw new AccountRolesError('سجل دخول الأول.', 'UNAUTHORIZED');
  const idToken = await user.getIdToken();
  const resp = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.ok === false) {
    throw new AccountRolesError(
      String(data?.message || 'خدمة الحسابات والأدوار مش متاحة دلوقتي.'),
      String(data?.error || ''),
      data?.conflict,
    );
  }
  return data as T;
}

export async function fetchOwnAccountCode(): Promise<AccountRoleSummary> {
  const data = await postJson<{ account: AccountRoleSummary }>('/api/account/code', {});
  return data.account;
}

export async function adminAccountRoles<T = Record<string, unknown>>(
  body: Record<string, unknown>,
): Promise<T> {
  return postJson<T>('/api/admin/account-roles', body);
}

import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from './authContext';
import { useDawayaCommerce } from './dawayaCommerceStore';
import { BUILD_MARKER } from './buildMarker';

/**
 * Role gate for the staff-only portals (pharmacy ops, courier screen).
 * A signed-in patient used to reach the full pharmacy ops suite by opening
 * /pharmacy-portal directly, so the route itself now refuses anyone who is not
 * bound to a pharmacy (or to a courier account).
 */

const ADMIN_ROLES = ['owner', 'super_admin', 'admin', 'chain_owner', 'regional_manager'];
const PHARMACY_ROLES = ['pharmacy_owner', 'pharmacist', 'pharmacy_manager', 'pharmacy_employee'];
const COURIER_ROLES = ['courier', 'delivery', 'delivery_agent'];

type Props = { kind: 'pharmacy' | 'courier'; children: React.ReactNode };

export default function RoleGate({ kind, children }: Props) {
  const { user, role, pharmacyId, openAuthModal } = useAuth();
  const { state } = useDawayaCommerce({ syncCloud: true });

  const roleKey = String(role || '').toLowerCase();
  const email = (user?.email || '').trim().toLowerCase();
  const isAdmin = ADMIN_ROLES.includes(roleKey);

  const boundByRecord =
    Boolean(pharmacyId) ||
    (state.roleBindings || []).some((rb: any) => (rb?.email || '').toLowerCase() === email && rb?.pharmacyId) ||
    (state.couriers || []).some(
      (c: any) =>
        c?.active !== false &&
        ((c?.uid && c.uid === user?.uid) || (email && (c?.email || '').toLowerCase() === email))
    );

  const allowed =
    isAdmin ||
    boundByRecord ||
    (kind === 'pharmacy' ? PHARMACY_ROLES.includes(roleKey) : COURIER_ROLES.includes(roleKey));

  if (allowed) return <>{children}</>;

  const title = kind === 'pharmacy' ? 'الصفحة دي لأصحاب الصيدليات فقط' : 'الصفحة دي لحسابات المناديب فقط';
  const body =
    kind === 'pharmacy'
      ? 'لو انت صاحب صيدلية أو بتشتغل فيها، سجّل صيدليتك أو اطلب من الأدمن يربط حسابك بيها. لو انت بتشتري دوا، ارجع للعربة والطلبات من هنا.'
      : 'شاشة المندوب بتظهر بس للحسابات اللي الأدمن ربطها كحساب مندوب توصيل.';

  return (
    <main className="wrap narrow" dir="rtl" style={{ paddingBlock: '28px' }}>
      <div className="card" style={{ padding: '24px', borderRadius: '18px', display: 'grid', gap: '12px', textAlign: 'center' }}>
        <div style={{ fontSize: '1.4rem' }}>🔒</div>
        <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#0D1F38' }}>{title}</h2>
        <p className="small muted" style={{ margin: 0, lineHeight: 1.7 }}>{body}</p>
        <div style={{ display: 'grid', gap: '8px', marginTop: '4px' }}>
          {!user && (
            <button
              type="button"
              onClick={() => openAuthModal()}
              style={{ padding: '11px', borderRadius: '12px', border: 'none', background: '#138866', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
            >
              تسجيل الدخول
            </button>
          )}
          {kind === 'pharmacy' && (
            <Link
              to="/partners"
              style={{ padding: '11px', borderRadius: '12px', border: '1px solid #CBD5E1', color: '#0D1F38', fontWeight: 800, textDecoration: 'none' }}
            >
              تسجيل صيدلية جديدة / رفع التراخيص
            </Link>
          )}
          <Link
            to="/shop"
            style={{ padding: '11px', borderRadius: '12px', border: '1px solid #CBD5E1', color: '#0D1F38', fontWeight: 800, textDecoration: 'none' }}
          >
            العربة والطلبات
          </Link>
        </div>
        <div style={{ fontSize: '0.62rem', color: '#94A3B8', marginTop: '2px' }}>{BUILD_MARKER}</div>
      </div>
    </main>
  );
}

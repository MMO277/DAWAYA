import { useEffect } from 'react';
import {
  COMMERCE_UNIT_LABELS,
  DawayaCommerceOrder,
  unitsToBaseTablets,
  useDawayaCommerce,
} from './dawayaCommerceStore';

/**
 * Applies the stock movements that other accounts recorded on an order but that only the
 * pharmacy may write into its own document: a courier return and a customer decline (or a
 * cancellation of an order that had already been deducted).
 *
 * Runs on every pharmacy screen that mounts it, not just the operations tab, so the units
 * go back on the shelf as soon as the pharmacy has the app open anywhere. Every order is
 * stamped once it has been applied, so running it again never double-counts.
 */
export function usePharmacyStockCatchUp(pharmacyId: string): void {
  const { state, updateState } = useDawayaCommerce({ syncCloud: true });

  useEffect(() => {
    if (!pharmacyId) return;
    const mine = (state.orders || []).filter((o) => o && o.pharmacyId === pharmacyId);
    const now = Date.now();

    const needsReturnStock = (o: DawayaCommerceOrder) =>
      !o.stockReturnAppliedAt && (o.items || []).some((it) => (it.returnedQty || 0) > 0);

    const needsRestoreStock = (o: DawayaCommerceOrder) =>
      Boolean(o.deducted) &&
      (o.status === 'customer_declined' || o.status === 'cancelled') &&
      !o.stockRestoreAppliedAt;

    const returns = mine.filter(needsReturnStock);
    const restores = mine.filter(needsRestoreStock);
    if (returns.length === 0 && restores.length === 0) return;

    updateState((prev) => {
      const nextInvs = { ...prev.inventories };
      const phInv = { ...(nextInvs[pharmacyId] || {}) };
      const nextLedger = [...(prev.stockLedger[pharmacyId] || [])];
      let seq = 0;

      const addUnits = (
        medId: string,
        medName: string,
        unit: 'box' | 'strip' | 'tablet',
        qty: number,
        note: string,
        label: string
      ) => {
        if (qty <= 0) return;
        seq += 1;
        const existing = phInv[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
        const tabs = unitsToBaseTablets(prev, pharmacyId, medId, unit, qty);
        phInv[medId] = { ...existing, shelfUnits: existing.shelfUnits + tabs, outOfStock: false };
        nextLedger.unshift({
          id: `mv-auto-${now}-${seq}-${medId}`,
          type: 'return',
          medName,
          delta: `+${qty} ${COMMERCE_UNIT_LABELS[unit]} (${label})`,
          note,
          time: 'الآن',
        });
      };

      returns.forEach((o) => {
        (o.items || []).forEach((it) => {
          if ((it.returnedQty || 0) > 0) {
            addUnits(
              it.medId,
              it.medName,
              it.unit,
              Number(it.returnedQty),
              `مرتجع طلب ${o.id}: ${o.returnNote || 'تسليم بمرتجع'}`,
              'مرتجع'
            );
          }
        });
      });

      restores.forEach((o) => {
        (o.items || []).forEach((it) => {
          if (it.availability !== 'unavailable' && Number(it.qty) > 0) {
            addUnits(
              it.medId,
              it.medName,
              it.unit,
              Number(it.qty),
              o.status === 'cancelled'
                ? `الطلب ${o.id} اتلغى — رجع للمخزون`
                : `العميل رفض الطلب ${o.id} — رجع للمخزون`,
              o.status === 'cancelled' ? 'إلغاء' : 'رفض عميل'
            );
          }
        });
      });

      nextInvs[pharmacyId] = phInv;
      const touchedReturns = new Set(returns.map((o) => o.id));
      const touchedRestores = new Set(restores.map((o) => o.id));

      return {
        ...prev,
        inventories: nextInvs,
        stockLedger: { ...prev.stockLedger, [pharmacyId]: nextLedger },
        orders: prev.orders.map((o) => {
          if (touchedReturns.has(o.id)) return { ...o, stockReturnAppliedAt: now };
          if (touchedRestores.has(o.id)) return { ...o, stockRestoreAppliedAt: now };
          return o;
        }),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pharmacyId, (state.orders || []).map((o) => `${o.id}:${o.status}:${o.stockReturnAppliedAt || 0}:${o.stockRestoreAppliedAt || 0}`).join('|')]);
}

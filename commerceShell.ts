import { useEffect, useState } from 'react';

/**
 * Shell-sized commerce snapshot: cart count + the two flags the header
 * strip reads. The full commerce store (90KB + Firestore) loads only on
 * cart/orders/pharmacy/admin screens or staff intent — commerce stays
 * closed for anonymous visitors exactly as before (the store's built-in
 * defaults are what a guest shell always rendered, since guests never
 * synced commerceConfig). Once a commerce screen loads the real store it
 * persists state locally and dispatches 'dawaya:commerce-shell-changed',
 * and this hook re-reads the snapshot.
 */
export interface CommerceShellSnapshot {
  shoppingAndCartEnabled: boolean;
  deliveryAndCourierEnabled: boolean;
  cartCount: number;
}

const STORAGE_KEY = 'dawaya_unified_commerce_state_v6';
export const COMMERCE_SHELL_EVENT = 'dawaya:commerce-shell-changed';

export function readCommerceShellSnapshot(): CommerceShellSnapshot {
  const fallback: CommerceShellSnapshot = {
    shoppingAndCartEnabled: false,
    deliveryAndCourierEnabled: true,
    cartCount: 0,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const cart = Array.isArray(parsed?.cart) ? parsed.cart : [];
    return {
      // Feature flags deliberately never come from the device cache (see
      // dawayaCommerceStore.getCommerceState): a guest shell renders the
      // closed-commerce default until a signed-in commerce screen syncs.
      shoppingAndCartEnabled: false,
      deliveryAndCourierEnabled: true,
      cartCount: cart.reduce(
        (sum: number, item: { qty?: number }) => sum + (Number(item?.qty) || 0),
        0,
      ),
    };
  } catch {
    return fallback;
  }
}

export function useCommerceShell(): CommerceShellSnapshot {
  const [snapshot, setSnapshot] = useState<CommerceShellSnapshot>(() =>
    readCommerceShellSnapshot(),
  );
  useEffect(() => {
    const sync = (event?: Event) => {
      const detail = (event as CustomEvent<Partial<CommerceShellSnapshot>> | undefined)?.detail;
      if (detail && typeof detail.cartCount === 'number') {
        // Live flags from the real store (a commerce screen synced them);
        // they live in memory only, never in the device cache.
        setSnapshot({
          shoppingAndCartEnabled: Boolean(detail.shoppingAndCartEnabled),
          deliveryAndCourierEnabled: detail.deliveryAndCourierEnabled !== false,
          cartCount: detail.cartCount,
        });
      } else {
        setSnapshot((prev) => ({ ...readCommerceShellSnapshot(), ...prev, cartCount: readCommerceShellSnapshot().cartCount }));
      }
    };
    window.addEventListener(COMMERCE_SHELL_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(COMMERCE_SHELL_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return snapshot;
}

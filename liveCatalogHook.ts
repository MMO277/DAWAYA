import { useEffect, useState } from 'react';
import type { EgyptianCommercialProduct } from './egyptianDrugDatabase';

/**
 * Deferred live-catalog products for public pages.
 *
 * useLiveDrugCatalog() statically pulls liveCatalogSync (and the quiz
 * baseline it snapshots) into the medicine/search initial JS, although
 * the commercial packages it feeds render below the name/price/
 * alternatives. This hook loads that module at idle and returns the same
 * products array, refreshing when the catalog sync broadcasts an update.
 * Pages that edit the catalog keep using useLiveDrugCatalog directly.
 */
export function useDeferredLiveCatalogProducts(mode: 'idle' | 'immediate' = 'idle'): EgyptianCommercialProduct[] {
  const [products, setProducts] = useState<EgyptianCommercialProduct[]>([]);

  useEffect(() => {
    let active = true;
    const load = () => {
      void import('./liveCatalogSync')
        .then((mod) => {
          // Reading through a fresh hook-free snapshot: the module keeps
          // EGYPTIAN_COMMERCIAL_PRODUCTS mutated in place by sync, and
          // startLiveCatalogSync is idempotent.
          mod.startLiveCatalogSync();
          if (active) setProducts([...mod.getLiveCatalogProducts()]);
        })
        .catch(() => {});
    };
    const onUpdate = () => load();
    window.addEventListener('aa-live-catalog-updated', onUpdate);
    let timer: number | undefined;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      load();
    };
    if (mode === 'immediate') {
      start();
    } else {
      // Idle callbacks fire while the page is still waiting on the
      // network, which put this chunk back into the initial download.
      // The packages render below the fold: load on first scroll or
      // interaction, with a late timeout so they still arrive for a
      // reader who never scrolls.
      window.addEventListener('scroll', start, { passive: true, once: true });
      window.addEventListener('pointerdown', start, { once: true });
      window.addEventListener('keydown', start, { once: true });
      timer = window.setTimeout(start, 8000);
    }
    return () => {
      active = false;
      window.removeEventListener('aa-live-catalog-updated', onUpdate);
      window.removeEventListener('scroll', start);
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [mode]);

  return products;
}

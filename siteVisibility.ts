import { useEffect, useState } from 'react';
import { configured, hasAuthSessionHint } from './firebaseConfig';
import { loadFirebaseFirestore } from './firebaseClient';
import { coalesceRequest } from './requestCoalescing';

/**
 * Site visibility config only — split out of whoHealthCampaigns.ts so the
 * app shell (Layout) does not download the full WHO campaign catalogue
 * (~43KB source) just to read these flags. Campaign data stays in
 * whoHealthCampaigns.ts for the pages that render a campaign.
 */
export interface DawayaSiteVisibilityConfig {
  campaignMode: string;
  showAntibioticLegacySections: boolean;
  showSurveySection: boolean;
  showVillagePharmaciesShortcut?: boolean;
  showPharmacySubscriptions?: boolean;
  showUserSubscriptions?: boolean;
  vodafoneCashNumber?: string;
  instaPayHandle?: string;
}

const LOCAL_VISIBILITY_KEY = 'dawaya_site_visibility_config_v1';
const VISIBILITY_EVENT = 'dawaya-site-visibility-changed';

const DEFAULT_VISIBILITY: DawayaSiteVisibilityConfig = {
  campaignMode: 'auto',
  showAntibioticLegacySections: false,
  showSurveySection: false,
  showVillagePharmaciesShortcut: false,
  showPharmacySubscriptions: false,
  showUserSubscriptions: false,
  vodafoneCashNumber: '',
  instaPayHandle: '',
};

export function getLocalVisibilityConfig(): DawayaSiteVisibilityConfig {
  if (typeof window === 'undefined') return DEFAULT_VISIBILITY;
  try {
    const raw = localStorage.getItem(LOCAL_VISIBILITY_KEY);
    if (!raw) return DEFAULT_VISIBILITY;
    const parsed = JSON.parse(raw);
    return {
      campaignMode: typeof parsed.campaignMode === 'string' ? parsed.campaignMode : 'auto',
      showAntibioticLegacySections: Boolean(parsed.showAntibioticLegacySections),
      showSurveySection: Boolean(parsed.showSurveySection),
      showVillagePharmaciesShortcut: Boolean(parsed.showVillagePharmaciesShortcut),
      showPharmacySubscriptions: Boolean(parsed.showPharmacySubscriptions),
      showUserSubscriptions: Boolean(parsed.showUserSubscriptions),
      vodafoneCashNumber:
        typeof parsed.vodafoneCashNumber === 'string' ? parsed.vodafoneCashNumber.trim() : '',
      instaPayHandle: typeof parsed.instaPayHandle === 'string' ? parsed.instaPayHandle.trim() : '',
    };
  } catch {
    return DEFAULT_VISIBILITY;
  }
}

export async function saveVisibilityConfig(next: DawayaSiteVisibilityConfig): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_VISIBILITY_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(VISIBILITY_EVENT, { detail: next }));
    } catch { /* ignore */ }
  }
  if (configured) {
    try {
      const client = await loadFirebaseFirestore();
      if (client) {
        await client.firestoreMod.setDoc(
          client.firestoreMod.doc(client.db, 'settings', 'public'),
          next,
          { merge: true },
        );
      }
    } catch { /* ignore */ }
  }
}

const VIS_TTL_MS = 20 * 60 * 1000; // 20-min Smart Firestore Read Cache
const VIS_TS_KEY = 'dawaya_visibility_cached_at_v1';

/**
 * One coalesced cloud refresh of settings/public, however many hooks mount
 * in the same tick. The TTL stamp is written only after a successful read,
 * so a failed refresh is retried on the next mount instead of being
 * suppressed for the whole TTL window.
 */
function refreshVisibilityConfigFromCloud(): Promise<DawayaSiteVisibilityConfig | null> {
  return coalesceRequest('config:site-visibility', 'settings/public', async () => {
    const client = await loadFirebaseFirestore();
    if (!client) return null;
    const snap = await client.firestoreMod.getDoc(
      client.firestoreMod.doc(client.db, 'settings', 'public'),
    );
    try { localStorage.setItem(VIS_TS_KEY, String(Date.now())); } catch { /* ignore */ }
    if (!snap.exists()) return null;
    const data = snap.data();
    const merged: DawayaSiteVisibilityConfig = {
      campaignMode: typeof data.campaignMode === 'string' ? data.campaignMode : 'auto',
      showAntibioticLegacySections: Boolean(data.showAntibioticLegacySections),
      showSurveySection: Boolean(data.showSurveySection),
      showVillagePharmaciesShortcut: Boolean(data.showVillagePharmaciesShortcut),
      showPharmacySubscriptions: Boolean(data.showPharmacySubscriptions),
      showUserSubscriptions: Boolean(data.showUserSubscriptions),
      vodafoneCashNumber:
        typeof data.vodafoneCashNumber === 'string' ? data.vodafoneCashNumber.trim() : '',
      instaPayHandle: typeof data.instaPayHandle === 'string' ? data.instaPayHandle.trim() : '',
    };
    try {
      localStorage.setItem(LOCAL_VISIBILITY_KEY, JSON.stringify(merged));
    } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent(VISIBILITY_EVENT, { detail: merged }));
    return merged;
  });
}

export function useSiteVisibility(): DawayaSiteVisibilityConfig {
  const [config, setConfig] = useState<DawayaSiteVisibilityConfig>(() => getLocalVisibilityConfig());

  useEffect(() => {
    const onLocalChange = (e: Event) => {
      const detail = (e as CustomEvent<DawayaSiteVisibilityConfig>).detail;
      if (detail) setConfig(detail);
      else setConfig(getLocalVisibilityConfig());
    };
    window.addEventListener(VISIBILITY_EVENT, onLocalChange);

    let cancelled = false;
    const lastFetched = (() => {
      try { return Number(localStorage.getItem(VIS_TS_KEY) || '0'); } catch { return 0; }
    })();

    // Anonymous shell stays Firestore-free: the local cached config renders
    // immediately, and the cloud copy refreshes only for a returning session
    // (or after sign-in, when the hint exists and this hook remounts).
    if (configured && hasAuthSessionHint() && Date.now() - lastFetched > VIS_TTL_MS) {
      void refreshVisibilityConfigFromCloud()
        .then((merged) => {
          if (!cancelled && merged) setConfig(merged);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      window.removeEventListener(VISIBILITY_EVENT, onLocalChange);
    };
  }, []);

  return config;
}

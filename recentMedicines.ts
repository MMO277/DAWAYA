/**
 * Recently-viewed medicines (localStorage only), split out of
 * dawayaDrugDatabaseService for the home shell.
 */
export interface RecentlyViewedMedItem {
 id: string;
 nameAr: string;
 nameEn: string;
 priceEgp: number | null;
 activeIngredient: string;
 viewedAt: string;
}

const RECENTLY_VIEWED_MEDS_KEY = 'dawaya_recently_viewed_meds_v1';

export function getRecentlyViewedMedicines(): RecentlyViewedMedItem[] {
 if (typeof window === 'undefined') return [];
 try {
 const raw = localStorage.getItem(RECENTLY_VIEWED_MEDS_KEY);
 if (!raw) return [];
 const parsed = JSON.parse(raw);
 return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
 } catch {
 return [];
 }
}

export function recordRecentlyViewedMedicine(med: RecentlyViewedMedItem): void {
 if (typeof window === 'undefined'|| !med || !med.id) return;
 try {
 const prev = getRecentlyViewedMedicines().filter((x) => x.id !== med.id);
 const next = [med, ...prev].slice(0, 6);
 localStorage.setItem(RECENTLY_VIEWED_MEDS_KEY, JSON.stringify(next));
 } catch {
 /* ignore */
 }
}

export function clearRecentlyViewedMedicines(): void {
 if (typeof window === 'undefined') return;
 try {
 localStorage.removeItem(RECENTLY_VIEWED_MEDS_KEY);
 } catch {
 /* ignore */
 }
}


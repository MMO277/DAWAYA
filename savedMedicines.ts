/**
 * Saved medicines and their daily reminders, kept on the device.
 *
 * No account and no server: the list lives in localStorage. In the Android app each reminder time
 * is handed to the native bridge, which arms a daily alarm that survives the app being closed and
 * the phone restarting. In a browser the list still works; reminders need the app.
 */
export interface SavedMedicine {
  id: string;
  name: string;
  times: string[]; // 'HH:MM', at most MAX_TIMES
  savedAt: number;
}

export const MAX_TIMES = 2;
const KEY = 'aa_saved_medicines_v1';
const EVENT = 'aa-saved-medicines-changed';

interface ReminderBridge {
  scheduleDailyReminder?: (id: number, hour: number, minute: number, title: string, body: string, route: string) => boolean;
  cancelDailyReminder?: (id: number) => boolean;
  notificationsEnabled?: () => boolean;
  requestPermissions?: () => void;
  openAppPermissionSettings?: () => boolean;
  consumePendingRoute?: () => string;
}

function bridge(): ReminderBridge | null {
  if (typeof window === 'undefined') return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const b = (window as any).AndroidAlarmBridge;
  return b && typeof b.scheduleDailyReminder === 'function' ? (b as ReminderBridge) : null;
}

/** True when this build can arm real reminders (installed app with the new native code). */
export function remindersSupported(): boolean {
  return bridge() !== null;
}

export function notificationsAllowed(): boolean {
  const b = bridge();
  if (!b || typeof b.notificationsEnabled !== 'function') return true;
  try {
    return b.notificationsEnabled();
  } catch {
    return true;
  }
}

export function askNotificationPermission(): void {
  try {
    bridge()?.requestPermissions?.();
  } catch {
    /* ignore */
  }
}

export function openNotificationSettings(): void {
  try {
    bridge()?.openAppPermissionSettings?.();
  } catch {
    /* ignore */
  }
}

/** Stable small integer per medicine and slot, clear of the ids other alarms use. */
export function reminderId(medId: string, slot: number): number {
  let h = 7;
  for (let i = 0; i < medId.length; i++) h = (h * 31 + medId.charCodeAt(i)) % 9000000;
  return 100000000 + h * 10 + slot;
}

export function loadSaved(): SavedMedicine[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? list.filter((x) => x && typeof x.id === 'string' && Array.isArray(x.times))
      : [];
  } catch {
    return [];
  }
}

function persist(list: SavedMedicine[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage blocked: the change simply does not stick */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeSaved(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener('storage', fn);
  };
}

export function isSaved(id: string): boolean {
  return loadSaved().some((m) => m.id === id);
}

function arm(med: SavedMedicine, isAr: boolean): void {
  const b = bridge();
  if (!b) return;
  for (let slot = 0; slot < MAX_TIMES; slot++) {
    const rid = reminderId(med.id, slot);
    const t = med.times[slot];
    try {
      if (!t) {
        b.cancelDailyReminder?.(rid);
        continue;
      }
      const [hh, mm] = t.split(':').map(Number);
      b.scheduleDailyReminder?.(
        rid,
        hh,
        mm,
        isAr ? `💊 موعد دواءك: ${med.name}` : `💊 Time for ${med.name}`,
        isAr ? 'اضغط لفتح صفحة الدواء.' : 'Tap to open the medicine page.',
        `/medicine/${med.id}`,
      );
    } catch {
      /* the list is still saved; the screen shows reminders as not armed */
    }
  }
}

export function saveMedicine(id: string, name: string): void {
  const list = loadSaved();
  if (list.some((m) => m.id === id)) return;
  persist([{ id, name, times: [], savedAt: Date.now() }, ...list]);
}

export function removeMedicine(id: string): void {
  const b = bridge();
  for (let slot = 0; slot < MAX_TIMES; slot++) {
    try {
      b?.cancelDailyReminder?.(reminderId(id, slot));
    } catch {
      /* ignore */
    }
  }
  persist(loadSaved().filter((m) => m.id !== id));
}

export function setTimes(id: string, times: string[], isAr: boolean): void {
  const clean = Array.from(new Set(times.filter((t) => /^\d{2}:\d{2}$/.test(t)))).slice(0, MAX_TIMES);
  const list = loadSaved().map((m) => (m.id === id ? { ...m, times: clean } : m));
  persist(list);
  const med = list.find((m) => m.id === id);
  if (med) arm(med, isAr);
}

/** Re-arm everything, e.g. after the user turned notifications back on or the app was updated. */
export function rearmAll(isAr: boolean): void {
  loadSaved().forEach((m) => arm(m, isAr));
}

/** Tapped-notification route from the native side, once. */
export function consumeNativeRoute(): string {
  try {
    const r = bridge()?.consumePendingRoute?.() || '';
    return typeof r === 'string' && r.startsWith('/medicine/') ? r : '';
  } catch {
    return '';
  }
}

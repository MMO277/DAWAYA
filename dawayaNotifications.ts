/**
 * Customer alerts for commerce orders — no provider, no server.
 *
 * The alert is raised by whichever open screen receives the order update, kept in
 * localStorage so it survives a reload, and mirrored to a browser notification when the
 * customer has allowed them. If permission is refused everything degrades quietly to
 * the in-site alert list.
 */

export interface CommerceAlert {
  id: string;
  orderId: string;
  status: string;
  title: string;
  body: string;
  at: number;
  read: boolean;
}

const ALERTS_KEY = 'dawaya_commerce_alerts_v1';
const SEEN_KEY = 'dawaya_order_status_seen_v1';
const MAX_ALERTS = 20;

/** Statuses the customer needs to hear about, with the words they read. */
const ALERT_COPY: Record<string, { title: string; body: (orderId: string) => string }> = {
  awaiting_customer: {
    title: 'الصيدلية جاهزة — محتاج موافقتك',
    body: (id) => `الطلب ${id}: فيه أصناف متوفرة ونواقص، ومحتاج توافق أو ترفض.`,
  },
  ready: {
    title: 'طلبك اتجهّز',
    body: (id) => `الطلب ${id} جاهز ومستني الخروج من الصيدلية.`,
  },
  partial_ready: {
    title: 'طلبك اتجهّز بالمتوفر',
    body: (id) => `الطلب ${id} جاهز بالأصناف المتوفرة بعد موافقتك.`,
  },
  picked_up: {
    title: 'طلبك في الطريق',
    body: (id) => `الطلب ${id} خرج من الصيدلية ومع المندوب.`,
  },
  delivered: {
    title: 'طلبك وصل',
    body: (id) => `الطلب ${id} اتسلم. لو حابب، قيّم الصيدلية من شاشة الطلبات.`,
  },
  rejected: {
    title: 'الصيدلية اعتذرت عن الطلب',
    body: (id) => `الطلب ${id} اتقفل — تقدر تطلب من صيدلية تانية.`,
  },
  returned: {
    title: 'الطلب رجع للصيدلية',
    body: (id) => `الطلب ${id} اتسجل كمرتجع.`,
  },
};

let alertsCache: CommerceAlert[] | null = null;
const listeners = new Set<() => void>();

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota or private mode: alerts stay in memory */
  }
}

export function getCommerceAlerts(): CommerceAlert[] {
  if (!alertsCache) {
    const stored = readJson<CommerceAlert[]>(ALERTS_KEY, []);
    alertsCache = Array.isArray(stored) ? stored : [];
  }
  return [...alertsCache];
}

export function subscribeCommerceAlerts(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function commit(next: CommerceAlert[]): void {
  alertsCache = next.slice(0, MAX_ALERTS);
  writeJson(ALERTS_KEY, alertsCache);
  listeners.forEach((fn) => fn());
}

export function markCommerceAlertsRead(): void {
  const next = getCommerceAlerts().map((a) => ({ ...a, read: true }));
  commit(next);
}

export function clearCommerceAlerts(): void {
  commit([]);
}

export type NotifyPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function notificationPermission(): NotifyPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  const p = window.Notification.permission;
  return p === 'granted' || p === 'denied' ? p : 'default';
}

export async function requestNotificationPermission(): Promise<NotifyPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    const result = await window.Notification.requestPermission();
    return result === 'granted' || result === 'denied' ? result : 'default';
  } catch {
    return 'unsupported';
  }
}

function showBrowserNotification(alert: CommerceAlert): void {
  if (notificationPermission() !== 'granted') return;
  try {
    // The tag keeps one order from stacking a notification per update.
    const n = new window.Notification(alert.title, {
      body: alert.body,
      tag: `dawaya-order-${alert.orderId}`,
      dir: 'rtl',
      lang: 'ar',
    });
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        /* ignore */
      }
    };
  } catch {
    /* some browsers require a service worker: the in-site alert still shows */
  }
}

/**
 * Compares the orders this device can see with the last status it saw for each one and
 * raises an alert for the transitions that need the customer. The first sighting of an
 * order only records its status, so opening the app never fires a burst of old alerts.
 */
export function detectOrderStatusAlerts(
  orders: Array<{ id: string; status: string; patientUid?: string; uid?: string }>,
  uid?: string | null
): void {
  if (!uid || !Array.isArray(orders)) return;
  const seen = readJson<Record<string, string>>(SEEN_KEY, {});
  const nextSeen: Record<string, string> = { ...seen };
  const fresh: CommerceAlert[] = [];

  for (const order of orders) {
    if (!order || !order.id) continue;
    const mine = order.patientUid === uid || order.uid === uid;
    if (!mine) continue;
    const previous = seen[order.id];
    nextSeen[order.id] = order.status;
    if (!previous || previous === order.status) continue;
    const copy = ALERT_COPY[order.status];
    if (!copy) continue;
    fresh.push({
      id: `al-${Date.now()}-${order.id}-${order.status}`,
      orderId: order.id,
      status: order.status,
      title: copy.title,
      body: copy.body(order.id),
      at: Date.now(),
      read: false,
    });
  }

  writeJson(SEEN_KEY, nextSeen);
  if (fresh.length === 0) return;
  commit([...fresh.reverse(), ...getCommerceAlerts()]);
  fresh.forEach(showBrowserNotification);
}

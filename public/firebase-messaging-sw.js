/* Web-push service worker for Dawaya (FCM).
 * Registered only when a VAPID key is configured (see pushRegistration.ts),
 * under its own scope so it never interferes with the main /sw.js.
 * No Firebase SDK/CDN here: the push payload already carries the
 * notification, and chat content is never included by the server. */
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (e) { payload = {}; }
  const notification = payload.notification || {};
  const data = payload.data || {};
  const title = notification.title || 'دوايا';
  const options = {
    body: notification.body || '',
    tag: notification.tag || data.tag || 'dawaya-push',
    dir: 'rtl',
    lang: 'ar',
    icon: '/favicon-192.png',
    badge: '/favicon-48.png',
    data: { path: typeof data.path === 'string' && data.path.startsWith('/') ? data.path : '/orders' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.path) || '/orders';
  const url = new URL(path, self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) client.navigate(url).catch(() => {});
          return client.focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});

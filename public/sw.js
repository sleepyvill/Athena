// language: JavaScript, file: public/sw.js
// Athena service worker: Web Push display, click routing, subscription rotation log.

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = data.title || 'Athena';
  const options = {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: data.url || '/' },
  };
  if (data.tag) options.tag = data.tag;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification?.data?.url || '/';
  event.waitUntil(
    (async () => {
      const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of all) {
        if ('focus' in client) {
          try {
            if (url && 'navigate' in client) await client.navigate(url);
          } catch {
            // focus whatever window we have
          }
          await client.focus();
          return;
        }
      }
      if (clients.openWindow) await clients.openWindow(url || '/');
    })(),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      console.log('[sw] push subscription changed');
    })(),
  );
});

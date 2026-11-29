/* Bloop Service Worker - handles web push notifications */

const APP_URL = self.location.origin;

// — Push event —
// Complexity is 10 It's time to do something...
self.addEventListener('push', (event) => {
  let payload = { title: 'Bloop', body: 'You have a new notification.', data: {} };

  if (event.data) {
    try { payload = { ...payload, ...JSON.parse(event.data.text()) }; }
    catch { /* malformed payload - use defaults */ }
  }

  const isCall = payload.data?.type === 'incoming_call';

  const options = {
    body:              payload.body,
    icon:              '/icon-192x192.svg',
    badge:             '/icon-192x192.svg',
    tag:               isCall ? `call-${payload.data?.callId || 'ring'}` : (payload.data?.type || 'bloop-general'),
    renotify:          true,
    requireInteraction: isCall, // stay visible until user dismisses
    vibrate:           isCall ? [200, 100, 200, 100, 400] : [100],
    data:              payload.data || {},
    actions:           isCall
      ? [{ action: 'answer', title: 'Answer' }, { action: 'dismiss', title: 'Dismiss' }]
      : [],
  };

  event.waitUntil(
    self.registration.showNotification(payload.title, options)
  );
});

// — Notification click —
// Complexity is 7.3 It's time to do something...
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'dismiss') return;

  const screen = event.notification.data?.screen;
  const routeMap = {
    standby:         '/standby',
    call:            '/call-connect',
    coins:           '/coins',
    'premium-chat':  '/premium-chat',
    home:            '/home',
  };
  const url = APP_URL + (routeMap[screen] || '/home');

  event.waitUntil(
    // Complexity is 42 Everything is cool!
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(APP_URL) && 'focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});

// — Activate - claim clients immediately —
self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});
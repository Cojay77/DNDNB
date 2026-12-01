// web/firebase-messaging-sw.js
// Handles FCM messages when the app is in the background or closed.

// Register notificationclick BEFORE firebase.messaging() so our handler runs first
// and Firebase's internal handler does not swallow or misroute the click.
self.addEventListener('notificationclick', function (event) {
  event.stopImmediatePropagation();
  event.notification.close();

  const rawUrl =
    event.notification.data?.url ||
    event.notification.data?.FCM_MSG?.fcmOptions?.link ||
    event.notification.data?.FCM_MSG?.notification?.click_action ||
    '/';
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const clientList = await clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      const sameOriginClients = clientList.filter(
        (client) => client.url && client.url.startsWith(self.location.origin)
      );

      // Prefer a client already at the target URL or currently visible
      sameOriginClients.sort((a, b) => {
        const aExact = a.url === targetUrl ? 1 : 0;
        const bExact = b.url === targetUrl ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        const aVis = a.visibilityState === 'visible' ? 1 : 0;
        const bVis = b.visibilityState === 'visible' ? 1 : 0;
        return bVis - aVis;
      });

      for (const client of sameOriginClients) {
        try {
          if ('focus' in client) {
            const focused = await client.focus();
            if (focused) {
              if (rawUrl !== '/' && focused.url !== targetUrl && 'navigate' in focused) {
                await focused.navigate(targetUrl).catch(() => {});
              }
              return focused;
            }
          }
        } catch (err) {
          console.warn('[SW] client.focus() failed, falling back to openWindow:', err);
        }
      }

      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })()
  );
});

importScripts('https://www.gstatic.com/firebasejs/11.5.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.5.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyA2hHdz8fse7fMJP8ygu05LtPUDbAqPKVQ",
  authDomain: "dispo-des-bros.firebaseapp.com",
  projectId: "dispo-des-bros",
  messagingSenderId: "604239799472",
  appId: "1:604239799472:web:c1eb4d25703e47f6c88775",
});

const messaging = firebase.messaging();

// Background / closed app: show the notification
messaging.onBackgroundMessage((payload) => {
  console.log('[SW] Message reçu en arrière-plan :', payload);

  // FCM automatically displays a notification if the payload contains a 'notification' object.
  // If we also manually show it, the user will receive 2 duplicate notifications.
  if (payload.notification) {
    console.log('[SW] Notification payload found. FCM will display it automatically.');
    return;
  }

  const title = payload.data?.title ?? 'D&D&B';
  const body  = payload.data?.body  ?? '';

  self.registration.showNotification(title, {
    body,
    icon:             '/icons/Icon-192.png',
    badge:            '/icons/Icon-72.png',
    requireInteraction: false,   // dismiss automatically (don't stick)
    vibrate:          [200, 100, 200],
    data: {
      // Store the target URL so the click handler knows where to navigate
      url: '/',
    },
  });
});

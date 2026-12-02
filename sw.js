/* Service Worker — Noël de Mila (Kidilist × Pôle Nord)
 * Standards PWA iOS 16.4+ / iPadOS / Windows :
 * - Aucun cache sur /api/* ni sur les endpoints API externes
 * - Network-first pour la navigation, stale-while-revalidate pour les assets statiques
 * - Support Web Push VAPID (push + notificationclick) & App Badging API (setAppBadge)
 */

const CACHE_NAME = 'kidilist-mila-pwa-v4';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './tailwindcss.min.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

function isBypassCacheRequest(request) {
  if (request.method !== 'GET') return true;
  const url = new URL(request.url);
  // Jamais de cache sur les routes /api/* ni sur les API cloud Kidilist
  if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/')) return true;
  if (url.hostname.endsWith('cloudfunctions.net')) return true;
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (isBypassCacheRequest(event.request)) {
    // Réseau direct sans mise en cache pour /api/* et mutations
    event.respondWith(fetch(event.request));
    return;
  }

  // Navigation HTML : network-first avec repli hors-ligne
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Assets statiques same-origin : stale-while-revalidate
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        const networkPromise = fetch(event.request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});

// ---- Web Push VAPID (compatible iOS 16.4+ PWA installée, iPadOS, Windows/Desktop) ----
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Nouvelles du Pôle Nord 🎅',
    body: 'Les lutins avancent sur la liste de Noël de Mila !',
    tag: 'kidilist-pole-nord',
    url: './index.html#suivi',
    badgeCount: 1
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: payload.tag || 'kidilist-pole-nord',
    renotify: true,
    data: { url: payload.url || './index.html#suivi' }
  };

  const badgeTask = (async () => {
    if (self.registration && typeof self.registration.setAppBadge === 'function') {
      try {
        const count = Number(payload.badgeCount);
        if (Number.isFinite(count) && count > 0) {
          await self.registration.setAppBadge(count);
        } else {
          await self.registration.setAppBadge();
        }
      } catch {}
    }
  })();

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, options),
      badgeTask
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './index.html#suivi';

  event.waitUntil(
    (async () => {
      if (self.registration && typeof self.registration.clearAppBadge === 'function') {
        try { await self.registration.clearAppBadge(); } catch {}
      }
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({ type: 'OPEN_TAB', hash: new URL(targetUrl, self.location.origin).hash });
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});

// ---- Messages directs depuis l'application ----
self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (msg.type === 'SET_BADGE' && self.registration && typeof self.registration.setAppBadge === 'function') {
    const n = Number(msg.count || 0);
    if (n > 0) self.registration.setAppBadge(n).catch(() => {});
    else if (typeof self.registration.clearAppBadge === 'function') self.registration.clearAppBadge().catch(() => {});
  } else if (msg.type === 'SHOW_LOCAL_NOTIFICATION') {
    self.registration.showNotification(msg.title || 'Pôle Nord 🎅', {
      body: msg.body || 'La liste de Mila est bien entre les mains des lutins !',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'kidilist-local-demo',
      data: { url: './index.html#suivi' }
    }).catch(() => {});
  }
});

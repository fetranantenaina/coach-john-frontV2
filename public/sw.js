// Service worker Coach John : l'app reste ouvrable hors-ligne (coquille + derniers fichiers vus).
// Réseau d'abord (jamais de version périmée), cache en secours. L'API et le WebSocket ne sont jamais mis en cache.
// Il affiche aussi les notifications système (nouveaux messages, commentaires) envoyées par le serveur.
const C = 'coach-john-v5';
const PRE = ['/', '/manifest.json', '/logo.png', '/polices/six-caps.woff2', '/icon-192.png', '/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(PRE))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || /^\/(api|socket\.io)/.test(u.pathname)) return;
  const cle = r.mode === 'navigate' ? '/' : r; // toutes les routes de l'app servent index.html
  e.respondWith(fetch(r).then(x => { if (x.ok) { const c = x.clone(); caches.open(C).then(ch => ch.put(cle, c)); } return x; })
    .catch(() => caches.match(cle)));
});

// Notification reçue du serveur (Web Push) : { titre, corps, url, tag }
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corps: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titre || 'Coach John', {
    body: d.corps || 'Nouveau message', icon: '/icon-192.png', badge: '/icon-192.png',
    tag: d.tag || 'coach-john', renotify: true, data: { url: d.url || '/chat' },
  }));
});

// Toucher la notification ouvre (ou ramène au premier plan) l'application sur la conversation
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/chat';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(fenetres => {
    const f = fenetres.find(w => new URL(w.url).origin === location.origin);
    if (f) { f.postMessage({ type: 'ouvrir', url }); return f.focus(); }
    return self.clients.openWindow(url);
  }));
});

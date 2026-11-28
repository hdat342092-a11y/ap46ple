importScripts('db.js');
const CACHE = 'app-mau-v1';   // tăng số này mỗi khi cập nhật file
const FILES = ['./', 'index.html', 'app.js', 'db.js', 'config.js', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('app-mau-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Ưu tiên mạng, mất mạng thì dùng bản lưu.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
    }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

self.addEventListener('push', e => {
  let data = {};
  try { data = e.data.json(); } catch (_) { data = { body: e.data && e.data.text() }; }
  const msg = { title: data.title || 'App Mẫu', body: data.body || '', url: data.url || './', time: Date.now() };

  // iOS bắt buộc mỗi lần nhận push phải hiển thị thông báo.
  const show = self.registration.showNotification(msg.title, {
    body: msg.body, icon: 'icon-192.png', data: { url: msg.url }
  });
  const save = DB.add(msg).then(async () => {
    const windows = await self.clients.matchAll({ type: 'window' });
    windows.forEach(w => w.postMessage('new-message'));
  }).catch(() => {});
  const badge = self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => {}) : null;
  e.waitUntil(Promise.all([show, save, badge]));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  let target = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope);
  if (target.origin !== location.origin) target = new URL(self.registration.scope);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow(target.href);
  }));
});

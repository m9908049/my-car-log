// 알람 표시, 누르면 앱 열기
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { /* 빈 알람 */ }
  if (d.badge && self.navigator.setAppBadge) self.navigator.setAppBadge(d.badge).catch(() => {});
  e.waitUntil(self.registration.showNotification(d.title || '내 차 정비일지', { body: d.body || '', icon: 'icon-192.png?v=2', badge: 'badge.png?v=2', tag: d.tag || 'car', renotify: true, data: { url: d.url || './#alarm' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  if (self.navigator.clearAppBadge) self.navigator.clearAppBadge().catch(() => {});
  const url = new URL(e.notification.data?.url || './#alarm', self.registration.scope).href;
  e.waitUntil((async () => { for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (c.url.startsWith(self.registration.scope)) { await c.focus(); c.postMessage({ type: 'go', url }); return; } await self.clients.openWindow(url); })());
});

// Keep login, credentials, live media and signaling entirely out of Cache Storage.
const cacheName = 'pawwatch-shell-5'
const files = ['/offline.html', '/paw-camera-192.png', '/scotties.webp', '/paw-camera.svg', '/about/terrier-mark.svg']
self.addEventListener('install', e => e.waitUntil(caches.open(cacheName).then(c => c.addAll(files))))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(k => k.startsWith('pawwatch-shell-') && k !== cacheName).map(k => caches.delete(k))))))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (u.origin !== location.origin || e.request.method !== 'GET') return
  if (e.request.mode === 'navigate' && u.pathname === '/') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')))
  } else if (files.includes(u.pathname)) {
    e.respondWith(fetch(e.request).catch(() => caches.match(u.pathname)))
  }
})

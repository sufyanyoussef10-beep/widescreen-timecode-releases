// Web version only: keeps a copy of the app so it also opens without internet (at a venue).
// Always tries the network first, so a new version is picked up as soon as there is internet.
const CACHE = 'widescreen-timecode-v2';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'dial.js', 'guard.js', 'manifest.webmanifest',
  'img/logo-mark.png', 'img/icon.svg', 'img/icon-192.png', 'img/icon-512.png', 'img/icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
  );
});

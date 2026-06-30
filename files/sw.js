const CACHE = 'crew-v1';
const ASSETS = ['./', './index.html', './app.js', './config.js', './manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => self.clients.claim());

self.addEventListener('fetch', e => {
  // network-first for everything so data stays live; falls back to cache offline
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});

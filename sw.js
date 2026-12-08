const CACHE_NAME = 'documeet-v8';
const urlsToCache = [
  './',
  './index.html',
  './styles.css',
  './script.js',
  './icon-192.png',
  './libs/pdf-lib.min.js'
];

// Install Service Worker & simpan cache
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        return cache.addAll(urlsToCache);
      })
  );
});

// Bersihkan cache versi lama jika ada update
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cache => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
});

// Ambil file dari cache dulu, kalau tidak ada baru ambil dari internet
self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        if (response) {
          return response; // Gunakan versi offline
        }
        return fetch(event.request); // Download baru
      })
  );
});

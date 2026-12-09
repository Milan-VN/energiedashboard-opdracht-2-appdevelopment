// 1. Naam van de cache, MET versienummer (verhogen bij elke publicatie!)
const CACHE_NAAM = 'energiedashboard-v7';

// 2. Lijst met alle bestanden van de app shell
const BESTANDEN = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './db.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './offline.html'
];

// 3. INSTALL: alle bestanden van de app shell in de cache zetten
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAAM).then((cache) => cache.addAll(BESTANDEN))
  );
  self.skipWaiting();
});

// 4. ACTIVATE: oude caches verwijderen
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAAM) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// 5. FETCH: eerst cache, anders netwerk, anders offline-pagina
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Enkel eigen bestanden (GET) behandelen.
  // MQTT, Supabase, unpkg, esm.sh ... laten we gewoon door naar het netwerk.
  if (event.request.method !== 'GET' || url.origin !== location.origin) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      return (
        cached ||
        fetch(event.request).catch(() => caches.match('./offline.html'))
      );
    })
  );
});

/* Agenda Staff móvil: guarda la "carcasa" de la app para que abra rápido y sin conexión.
   Los datos (Supabase) siempre van por red; nunca se guardan en caché. */
const CACHE = 'agenda-staff-pwa-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Red primero (para recibir siempre la última versión) y caché si no hay conexión.
  event.respondWith(fetch(event.request)
    .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(event.request, copy)); return res; })
    .catch(() => caches.match(event.request).then(r => r || caches.match('./index.html'))));
});

/* =====================================================================
   Panel ADIS — Service Worker (PWA)
   Alcance (scope): ./admin.html — NO intercepta el sitio público.
   Regla de oro: NUNCA cachear llamadas al backend (Apps Script), traductores
   ni CDNs externos; los saldos, stock y folios siempre deben ir a la red.
   ===================================================================== */
const CACHE_VERSION = 'adis-admin-v1';
const APP_SHELL = [
  './admin.html',
  './manifest-admin.webmanifest',
  './icons/admin-192.png',
  './icons/admin-512.png',
  './icons/admin-maskable-512.png',
  './icons/apple-touch-icon.png',
  './LOGO%20ADIS%20normal.png',
  './LOGO%20ADIS%20normal.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // cache: 'reload' evita precachear una copia vieja del HTML del navegador
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('adis-admin-') && k !== CACHE_VERSION)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Solo GET del mismo origen; jamas POST/GET a script.google.com ni CDNs.
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navegacion al panel: red primero (para recibir despliegues nuevos al instante)
  // y respaldo en cache si el celular se queda sin senal.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copia = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put('./admin.html', copia));
          }
          return res;
        })
        .catch(() => caches.match('./admin.html'))
    );
    return;
  }

  // Estaticos propios del panel (iconos, logos): cache primero, actualizando en fondo.
  if (/\.(?:png|webp|webmanifest|ico)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((enCache) => {
        const red = fetch(req).then((res) => {
          if (res && res.ok) {
            const copia = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copia));
          }
          return res;
        }).catch(() => enCache);
        return enCache || red;
      })
    );
  }
});

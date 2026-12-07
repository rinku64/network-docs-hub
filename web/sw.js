/* sw.js — deja la página disponible sin conexión (modo campo).
   No lo edites a mano para añadir archivos: el servidor arma la lista y la versión al pedirlo (ver service_worker() en web.py).
   Solo guarda archivos de la propia página. Las respuestas del servidor (/api/…) NUNCA se guardan aquí: los datos viven cifrados en campo.js. */
'use strict';
const VERSION = '/*VERSION*/';
const ARCHIVOS = /*ARCHIVOS*/;
const CACHE = 'plataforma-redes-' + VERSION;
const ESPERA_RED = 4000;   // ms: si el servidor no contesta en este tiempo, se usa la copia guardada

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('plataforma-redes-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Primero la red (así siempre ves lo último); si no hay red o tarda demasiado, la copia guardada.
function redOCopia(peticion, clave) {
  return new Promise(resolver => {
    let listo = false;
    const usarCopia = () => caches.match(clave, { ignoreSearch: true }).then(r => { if (r && !listo) { listo = true; resolver(r); } return r; });
    const reloj = setTimeout(usarCopia, ESPERA_RED);
    fetch(peticion).then(r => {
      clearTimeout(reloj);
      if (r.ok && r.type === 'basic') { const copia = r.clone(); caches.open(CACHE).then(c => c.put(clave, copia)).catch(() => {}); }
      if (!listo) { listo = true; resolver(r); }
    }).catch(() => {
      clearTimeout(reloj);
      usarCopia().then(r => { if (!r && !listo) { listo = true; resolver(Response.error()); } });
    });
  });
}

self.addEventListener('fetch', ev => {
  const p = ev.request;
  if (p.method !== 'GET') return;
  const u = new URL(p.url);
  if (u.origin !== self.location.origin || u.pathname.startsWith('/api/') || u.pathname === '/sw.js') return;   // lo demás lo resuelve el navegador
  const clave = p.mode === 'navigate' ? '/' : u.pathname;
  ev.respondWith(redOCopia(p, clave));
});

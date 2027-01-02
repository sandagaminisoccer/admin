/* Service Worker — Miniso 1
   Tujuan: aplikasi cepat dibuka & tetap hidup saat sinyal lemah/offline.
   Data Firebase TIDAK disentuh di sini (itu ditangani IndexedDB + Firebase di dalam aplikasi).
   >>> Setiap kali upload versi baru index.html ke GitHub, naikkan angka VERSION di bawah. <<< */
const VERSION = 'v185';
const SHELL = 'miniso1-shell-' + VERSION;
const LIBS = 'miniso1-libs-' + VERSION;
const SHELL_FILES = ['./', 'index.html', 'tailwind.css', 'manifest.json', 'ikon.png', 'logo.png', 'ulasan.jpg'];

const LIB_HOSTS = ['cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    // cache:'reload' → selalu ambil versi terbaru dari server (bukan dari cache HTTP GitHub Pages)
    await Promise.all(SHELL_FILES.map((f) => c.add(new Request(f, { cache: 'reload' })).catch(() => {})));   // file yang tidak ada dilewati
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keep = [SHELL, LIBS];
    for (const k of await caches.keys()) if (k.startsWith('miniso1-') && !keep.includes(k)) await caches.delete(k);
    if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.disable(); } catch (_) {} }
    await self.clients.claim();
  })());
});


/* ===== PUSH NOTIFIKASI (FCM) — booking baru dari customer, tetap muncul walau aplikasi ditutup ===== */
try {
  importScripts('https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js',
                'https://www.gstatic.com/firebasejs/9.22.0/firebase-messaging-compat.js');
  firebase.initializeApp({
    apiKey: 'AIzaSyB_Fk-mCS90h0mACN9IVJ2L9PiNbOlS2Q8',
    authDomain: 'miniso1.firebaseapp.com',
    databaseURL: 'https://miniso1-default-rtdb.firebaseio.com',
    projectId: 'miniso1',
    storageBucket: 'miniso1.firebasestorage.app',
    messagingSenderId: '102176965901',
    appId: '1:102176965901:web:0f72097a34f5872fd79c44'
  });
  // Pesan dikirim sebagai "data-only" oleh Cloud Function, jadi tampilannya kita atur di sini.
  firebase.messaging().onBackgroundMessage((payload) => {
    const d = (payload && payload.data) || {};
    return self.registration.showNotification(d.title || '🔔 Booking baru', {
      body: d.body || '',
      tag: 'booking-baru',          // sama dengan tag di halaman → tidak dobel
      renotify: true,
      icon: 'ikon.png',
      badge: 'ikon.png',
      data: { url: d.url || './' }
    });
  });
} catch (err) { /* offline saat pertama install → push aktif setelah SW diperbarui online */ }

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) { if (c.url.startsWith(self.registration.scope)) { await c.focus(); return; } }
    await self.clients.openWindow(target);
  })());
});

const okToCache = (r) => r && (r.ok || r.type === 'opaque');

/* HTML: ambil versi terbaru dari server dulu; sinyal lambat/offline → pakai salinan perangkat. */
const NAV_TIMEOUT = 3500;
async function pageNetworkFirst(e) {
  const req = e.request;
  const cache = await caches.open(SHELL);
  const cached = (await cache.match(req, { ignoreSearch: true })) ||
                 (await cache.match(new URL('index.html', self.registration.scope).href));
  // cache:'no-cache' → cek ulang ke server, tidak memakai cache HTTP GitHub Pages
  const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    .then(async (res) => { if (res.ok) await cache.put(req, res.clone()); return res; })
    .catch(() => null);
  e.waitUntil(net);
  if (!cached) return (await net) || Response.error();
  const res = await Promise.race([net, new Promise((r) => setTimeout(() => r(null), NAV_TIMEOUT))]);
  return res && res.ok ? res : cached;
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: cacheName === SHELL });
  const net = fetch(req).then((res) => { if (okToCache(res)) cache.put(req, res.clone()); return res; });
  if (cached) { net.catch(() => {}); return cached; }
  return net;
}

async function cacheFirst(req) {
  const cache = await caches.open(LIBS);
  const cached = await cache.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (okToCache(res)) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.endsWith('/sw.js')) return;
    if (req.mode === 'navigate' || /\.html?$/.test(url.pathname)) { e.respondWith(pageNetworkFirst(e)); return; }
    e.respondWith(staleWhileRevalidate(req, SHELL));
    return;
  }
  if (LIB_HOSTS.includes(url.hostname)) {
    // versi terkunci (jsdelivr @x.y.z, firebasejs/9.22.0) → cache-first; sisanya (tailwind, font) → stale-while-revalidate
    const pinned = url.hostname === 'cdn.jsdelivr.net' || url.pathname.includes('/firebasejs/') || url.hostname === 'fonts.gstatic.com';
    if (url.hostname === 'www.gstatic.com' && !url.pathname.includes('/firebasejs/')) return;
    e.respondWith(pinned ? cacheFirst(req) : staleWhileRevalidate(req, LIBS));
  }
  // semua yang lain (Firebase database, dsb.) → tidak disentuh
});

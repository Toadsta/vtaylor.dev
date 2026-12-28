/* Serves the saved copy straight away (so it works offline), then refreshes it for next time. */
const SHELL = 'subs-shell-v21', LOGOS = 'subs-logos-v1';
const FILES = ['./', 'index.html', 'style.css', 'logic.js', 'app.js', 'vendor/qrcode.js', 'vendor/jsQR.js',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/banks/tesco.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const LOGO_HOSTS = ['www.google.com', 'icons.duckduckgo.com'];

self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('subs-') && k !== SHELL && k !== LOGOS).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const own = url.origin === location.origin;
  if (!own && !LOGO_HOSTS.includes(url.hostname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(own ? SHELL : LOGOS);
    const hit = await cache.match(e.request, { ignoreSearch: own });
    const fresh = fetch(own ? new Request(e.request.url, { cache: 'no-cache' }) : e.request).then(async r => {
      if ((r.ok && !r.redirected) || r.type === 'opaque') await cache.put(e.request, r.clone());
      return r;
    });
    if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
    return fresh;
  })());
});

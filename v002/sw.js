/* Immutable release: publish future versions in a new directory, never replace v002. */
const CACHE = `vc-feasibility-v002:${self.registration.scope}`;
const FILES = ['index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'sw.js',
  'package.js', 'render.js', 'storage.js', 'green-validation.js'];
const urls = FILES.map(name => new URL(name, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // addAll commits only after every required resource has loaded successfully.
    await cache.addAll(urls.map(url => new Request(url, {cache: 'reload'})));
  })());
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data !== 'CHECK_OFFLINE' || !event.ports[0]) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      const complete = (await Promise.all(urls.map(url => cache.match(url)))).every(response => response && response.ok);
      event.ports[0].postMessage({release: 'v002', complete, resources: urls.length});
    } catch (_) { event.ports[0].postMessage({release: 'v002', complete: false}); }
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const home = new URL('./', self.registration.scope).href;
  const key = event.request.mode === 'navigate' && url.href === home
    ? new URL('index.html', home).href : url.href;
  if (!urls.includes(key)) return;
  event.respondWith((async () => {
    const response = await (await caches.open(CACHE)).match(key);
    // A missing application file must never silently turn into a network dependency.
    return response || new Response('Offline resource unavailable. Reinstall this release while online.',
      {status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}});
  })());
});

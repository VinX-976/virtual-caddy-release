const RELEASE = 'phase3a-v002';
const FILES = ["index.html", "style.css", "app.js", "acquisition.js", "observations.js", "storage.js", "sw.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"]; // Filled by the copy-only release preparer.
const CACHE = `virtual-caddy-phase3a:${RELEASE}:${self.registration.scope}`;
const resources = FILES.map(name => new URL(name, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(resources.map(url => new Request(url, {cache: 'reload'})))));
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data?.type !== 'CHECK_OFFLINE' || !event.ports[0]) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const available = await Promise.all(resources.map(url => cache.match(url)));
    event.ports[0].postMessage({release: RELEASE, count: resources.length, ready: available.every(Boolean)});
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  let url = event.request.url;
  if (url === self.registration.scope) url = new URL('index.html', self.registration.scope).href;
  if (!resources.includes(url)) return;
  event.respondWith(caches.open(CACHE).then(cache => cache.match(url)).then(response => response || new Response('Offline resource unavailable', {status: 503})));
});

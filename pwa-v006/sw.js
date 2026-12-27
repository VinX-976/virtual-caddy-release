// Immutable manual release. Do not add automatic update or remote-course behaviour.
const RELEASE='pwa-v006';
const FILES = ["alignment-navigation.js", "app.js", "comparison-viewer.js", "course-viewer.js", "geo.js", "geography-measurements.js", "green-geometry.js", "hole-geometry.js", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest", "miss-width.js", "mobile-imagery.js", "package-viewer.js", "package.js", "plan-model.js", "shot-geometry.js", "storage.js", "strategy-editor.js", "strategy-model.js", "style.css", "sw.js", "units.js"]; // Filled by the local release builder.
const CACHE=`virtual-caddy-pwa:${RELEASE}:${self.registration.scope}`;
const urls=FILES.map(name=>new URL(name,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(urls.map(url=>new Request(url,{cache:'reload'})));
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
  if(event.data!=='CHECK_OFFLINE'||!event.ports[0])return;
  event.waitUntil((async()=>{
    try{
      const cache=await caches.open(CACHE);
      const complete=(await Promise.all(urls.map(url=>cache.match(url)))).every(response=>response&&response.ok);
      event.ports[0].postMessage({release:RELEASE,complete,resources:urls.length});
    }catch(_){event.ports[0].postMessage({release:RELEASE,complete:false});}
  })());
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url),home=new URL('./',self.registration.scope).href;
  // A cold navigation can retain its hash route in the service-worker URL.
  url.hash='';
  const key=event.request.mode==='navigate'&&url.href===home?new URL('index.html',home).href:url.href;
  if(!urls.includes(key))return;
  event.respondWith((async()=>await (await caches.open(CACHE)).match(key)||new Response('Offline application file unavailable. Reinstall this release while online.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}}))());
});

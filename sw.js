const C='oblivion-v2',CDN='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const FILES=['./','index.html','app.js','manifest.json','icon.svg',CDN+'pdf.min.js',CDN+'pdf.worker.min.js'];
self.oninstall=e=>e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)).then(()=>skipWaiting()));
self.onactivate=e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('oblivion')&&n!==C).map(n=>caches.delete(n)))));
self.onfetch=e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));

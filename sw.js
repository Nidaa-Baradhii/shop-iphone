// Keeps every file of the iPhone app on the phone, so it opens with no internet.
const CACHE = 'shop-iphone-542cbb2bd7';
const FILES = ["3d/OrbitControls.js", "3d/RoomEnvironment.js", "3d/RoundedBoxGeometry.js", "3d/garage.html", "3d/items3d.js", "3d/three-LICENSE.txt", "3d/three.module.min.js", "app.js", "apple-touch-icon.png", "cairo-ar.woff2", "cairo-lat.woff2", "html2canvas.min.js", "icon-192.png", "icon-512.png", "icon.svg", "index.html", "iphone.js", "iphone_glue.py", "logo.svg", "manifest.webmanifest", "pdfsave.js", "pyodide/pyodide-lock.json", "pyodide/pyodide.asm.mjs", "pyodide/pyodide.asm.wasm", "pyodide/pyodide.js", "pyodide/pyodide.mjs", "pyodide/python_stdlib.zip", "server.py", "style.css", "worker.js", "./"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request).then((resp) => {
    if (resp.ok) { const copy = resp.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return resp;
  })));
});

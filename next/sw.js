// The new Card Vault works offline once opened, and opens instantly: its own files come from the copy kept here
// (and are refreshed in the background, so a new version shows the next time). The card data is kept by version: a
// new day's prices are a new file. Card pictures come from TCGplayer and are kept by the browser itself.
const APP = "cvn-app-1", DATA = "cvn-data";
const FILES = ["./", "index.html", "app.css", "manifest.webmanifest", "js/main.js", "js/ui.js", "js/nav.js", "js/store.js", "js/data.js", "js/worker.js",
  "js/screens/cards.js", "js/screens/add.js", "js/screens/card.js", "js/screens/sets.js", "js/screens/hunt.js", "js/screens/shop.js",
  "vendor/preact.js", "vendor/hooks.js", "vendor/htm.js", "fonts/barlow-400.woff2", "fonts/barlow-500.woff2", "fonts/barlow-600.woff2",
  "fonts/barlow-condensed-700.woff2", "fonts/barlow-condensed-800.woff2", "fonts/barlow-semi-condensed-500.woff2", "fonts/barlow-semi-condensed-600.woff2",
  "icons/icon-192.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(FILES)).catch(() => null));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("cvn-app-") && k !== APP).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;                       // (TCGplayer's pictures: the browser keeps those)
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return;
  const path = url.pathname.slice(scope.length);
  if (path === "data/version.json") return;                         // (always asked fresh: is there a new day's data?)
  if (path.startsWith("data/")) { e.respondWith(dataFile(req, url)); return; }
  e.respondWith(appFile(req, e));
});
// the app's own files: the kept copy right away, refreshed in the background
function appFile(req, e) {
  return caches.open(APP).then(async c => {
    const key = req.mode === "navigate" ? "./" : req;
    const hit = await c.match(key, {ignoreSearch: true});
    const fresh = fetch(req).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    if (hit) { e.waitUntil(fresh.catch(() => null)); return hit; }
    return fresh;
  });
}
// a version of the card data never changes: kept once; older versions of the same file are let go
async function dataFile(req, url) {
  const c = await caches.open(DATA);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && url.searchParams.get("v")) {
    const name = url.pathname;
    for (const k of await c.keys()) if (new URL(k.url).pathname === name) await c.delete(k);
    await c.put(req, r.clone());
  }
  return r;
}

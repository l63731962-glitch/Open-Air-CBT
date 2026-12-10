// TOKLAK CBT service worker: keeps the app shell usable offline.
// Pages: network first, cached copy when offline. /static files: cache first. /api and account pages: never cached.
const CACHE = "toklak-cbt-v10";
const SHELL = ["/", "/exam", "/results", "/my-results"];
const NEVER = ["/api/", "/admin", "/billing", "/login", "/logout", "/pro", "/parent"];

async function precache() {
  const cache = await caches.open(CACHE);
  for (const path of SHELL) {
    try {
      const res = await fetch(path, { cache: "reload" });
      if (!res.ok || res.redirected) continue; // signed out: would be the login page, don't store it as the dashboard
      const html = await res.clone().text();
      await cache.put(path, res);
      const assets = [...new Set(html.match(/\/static\/[^"'\\\s)]+\.(?:js|css)(?:\?[^"'\\\s)]*)?/g) || [])];
      await Promise.all(assets.map((a) => cache.add(a).catch(() => {})));
    } catch { /* offline: runtime caching fills in later */ }
  }
}

self.addEventListener("install", (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (e) =>
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())),
);
self.addEventListener("message", (e) => { if (e.data === "precache") e.waitUntil(precache()); });

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || NEVER.some((p) => url.pathname.startsWith(p))) return;

  // Static files (css, js, fonts, icons): cache first
  if (url.pathname.startsWith("/static/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // Pages: network first, fall back to the saved copy when offline
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && !res.redirected && req.mode === "navigate") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(url.pathname, copy)); }
      return res;
    }).catch(async () => (await caches.match(req)) || (req.mode === "navigate" ? (await caches.match(url.pathname)) || (await caches.match("/")) : Response.error())),
  );
});

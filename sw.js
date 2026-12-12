// Network first, so a visit online always loads the newest build; the cache only answers when the
// network fails, which is what keeps the app working offline after the first visit.
const CACHE = "acolyte-v1";
// The finder's model files (see tools/models.ts) are about 190 MB, so they are cached on their own, cache first,
// and survive a new build. The finder asks for each file as name?v=<manifest version>, so a changed pin is a different
// cache key and older copies are deleted; manifest.json is never cache first, or the version could not move.
const MODELS = "acolyte-finder-models-v1";
const SHELL = ["./", "./index.html", "./manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== MODELS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("/models/") && !url.pathname.endsWith("/manifest.json")) {
    event.respondWith(
      caches.open(MODELS).then((c) => c.match(req).then((hit) => hit ?? fetch(req).then((res) => {
        // Only whole answers are kept: a partial one would poison the cache for every later visit.
        if (res.status === 200) {
          c.put(req, res.clone());
          c.keys().then((keys) => keys.forEach((k) => { const o = new URL(k.url); if (o.pathname === url.pathname && o.search !== url.search) c.delete(k); }));
        }
        return res;
      }))),
    );
    return;
  }
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      // ignoreSearch: the viewer opens as index.html?clock=... and the shell is cached without a query.
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit ?? caches.match("./index.html"))),
  );
});

// Network first, so a visit online loads the newest build; the cache answers when the network fails (which keeps the app working
// offline after the first visit) and when it answers 404 for a worker script a page of an earlier build saved (WORKERS below).
//
// A release never changes a page that is already open. A new worker installs but does not call skipWaiting, so it waits
// until every open Skenery page has closed, and the next opening uses it. A page left open from before a release still
// starts its workers (finder, coach, people, ears) because each page saves its own build's worker scripts when it opens
// (WORKERS below), and a publish replaces the public site: the old hashed files answer 404, and are answered from that copy.
const CACHE = "acolyte-v1";
// The finder's model files (see tools/models.ts) are about 270 MB, so they are cached on their own, cache first,
// and survive a new build. The finder asks for each file as name?v=<manifest version>, so a changed pin is a different
// cache key and older copies are deleted; manifest.json is never cache first, or the version could not move.
const MODELS = "acolyte-finder-models-v1";
// The worker scripts of the builds pages were opened on. The page saves its own build's (app/src/app/workersaved.ts) and prunes them
// to its last 10 builds; this worker also stores each worker script it serves, and never deletes from here, since a page of an
// earlier build may still be open.
const WORKERS = "acolyte-workers-v1";
// Worker scripts (name.worker-hash.js) go to WORKERS, not CACHE, so they stay with the saved builds a page prunes.
const WORKER_SCRIPT = /\.worker-[^/]+\.js$/;
const SHELL = ["./", "./index.html", "./manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== MODELS && k !== WORKERS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Account calls carry sign-in state and locked keys; they are never kept or replayed offline.
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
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
          // A worker script is kept in WORKERS, which a page prunes to its last 10 builds; a copy in CACHE would never be pruned.
          const copy = res.clone();
          caches.open(WORKER_SCRIPT.test(url.pathname) ? WORKERS : CACHE).then((c) => c.put(req, copy));
          return res;
        }
        // A newer publish no longer carries a file an open page still asks for: the saved copy of its own build answers.
        if (res.status === 404) return caches.open(WORKERS).then((c) => c.match(req)).then((saved) => saved ?? res);
        return res;
      })
      // ignoreSearch: the viewer opens as index.html?clock=... and the shell is cached without a query.
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit ?? caches.match("./index.html"))),
  );
});

// Hearthlist app-shell service worker (MDN: Using Service Workers; Caching guide).
const CACHE_VERSION = "shell-v1"; // bump on every release
const SHELL = ["/app/", "/app/app.css", "/app/app.js", "/app/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  // install only completes when the whole shell is cached
  event.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(SHELL)));
});

self.addEventListener("activate", (event) => {
  // delete caches from older versions
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting(); // only when the user taps "Update"
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return; // network only
  if (url.pathname.startsWith("/api/")) return; // functions: network only, never cached
  if (event.request.mode === "navigate") {
    // network first for pages, cached shell as fallback
    event.respondWith(fetch(event.request).catch(() => caches.match("/app/")));
    return;
  }
  // cache first for shell assets
  event.respondWith(caches.match(event.request).then((hit) => hit ?? fetch(event.request)));
});

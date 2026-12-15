// Hearthlist app service worker. Scope /app/. Served with Cache-Control: no-cache (netlify.toml).
// What it does: keeps the app shell (pages, CSS, JS, icons, fonts) in a versioned cache so the app opens offline.
// What it never does: cache tokens, the sign-in and password pages, /api/*, Supabase, or anything not on this origin.
// Bump VERSION on every release (it is also the "Version" line on Account). Old caches are deleted on activate.
const VERSION = "2.4.0";
const CACHE = `hl-shell-${VERSION}`;

const PRECACHE = [
  "/app/", "/app/household/", "/app/job/", "/app/job/pros/", "/app/tim/", "/app/start/", "/app/account/", "/app/offline/",
  "/app/css/tokens.css", "/app/css/app.css", "/app/css/board.css", "/app/css/pros.css", "/app/css/notify.css", "/app/css/tim.css", "/app/css/google-g.svg",
  "/app/icons/mark.svg", "/app/icons/icon.svg",
  "/app/js/pages/board.mjs", "/app/js/pages/household.mjs", "/app/js/pages/job.mjs", "/app/js/pages/pros.mjs", "/app/js/pages/tim.mjs", "/app/js/pages/start.mjs", "/app/js/pages/join.mjs", "/app/js/pages/join-carry.js", "/app/js/pages/account.mjs", "/app/js/pages/offline.mjs",
  "/app/js/pages/login.mjs", "/app/js/pages/signup.mjs", "/app/js/pages/forgot.mjs", "/app/js/pages/reset.mjs", "/app/js/pages/callback.mjs", // code only; the pages themselves are never cached
  "/app/js/core/boot.mjs", "/app/js/core/banner.mjs", "/app/js/core/cant-start.mjs", "/app/js/core/chrome.mjs", "/app/js/core/config.mjs",
  "/app/js/core/connection.mjs", "/app/js/core/dom.mjs", "/app/js/core/flash.mjs", "/app/js/core/form.mjs", "/app/js/core/install.mjs",
  "/app/js/core/push.mjs", "/app/js/core/register-sw.mjs", "/app/js/core/session.mjs", "/app/js/core/toast.mjs",
  "/app/js/auth/index.js", "/app/js/auth/client.js", "/app/js/auth/config.js", "/app/js/auth/flows.js", "/app/js/auth/mfa.js", "/app/js/auth/safe-next.js",
  "/app/js/auth/vendor/supabase-js-2.120.0.esm.min.js",
  "/app/js/components/chips.mjs", "/app/js/components/invite-sheet.mjs", "/app/js/components/job-actions.mjs", "/app/js/components/job-card.mjs", "/app/js/components/install-help.mjs", "/app/js/components/job-form.mjs", "/app/js/components/notify-card.mjs", "/app/js/components/notify-section.mjs", "/app/js/components/photo-picker.mjs", "/app/js/components/report.mjs", "/app/js/components/sheet.mjs", "/app/js/components/state-cards.mjs", "/app/js/components/pro-parts.mjs", "/app/js/components/saved-pro.mjs", "/app/js/components/zip-sheet.mjs", "/app/js/components/tim-parts.mjs", "/app/js/lib/tim-api.mjs", "/app/js/lib/tim-copy.mjs", "/app/js/lib/tim-model.mjs", "/app/js/lib/board-cache.mjs", "/app/js/lib/board-data.mjs", "/app/js/lib/board-model.mjs", "/app/js/lib/context.mjs", "/app/js/lib/copy.mjs", "/app/js/lib/guard.mjs", "/app/js/lib/notify-api.mjs", "/app/js/lib/notify-copy.mjs", "/app/js/lib/notify-prefs.mjs", "/app/js/lib/offline.mjs", "/app/js/lib/photo.mjs", "/app/js/lib/pros-api.mjs", "/app/js/lib/pros-copy.mjs", "/app/js/lib/pros-model.mjs", "/app/js/lib/push-model.mjs", "/app/js/lib/share.mjs", "/app/js/data/chores.mjs", "/app/js/data/errors.mjs", "/app/js/data/fair-share.mjs", "/app/js/data/households.mjs", "/app/js/data/index.mjs", "/app/js/data/invites.mjs", "/app/js/data/notify-prefs.mjs", "/app/js/data/photos.mjs", "/app/js/data/profile.mjs", "/app/js/data/pros.mjs",
  "/assets/fonts/inter-latin.woff2", "/assets/fonts/dm-serif-display-latin.woff2",
];

// These pages carry one-time codes in their address or handle passwords: the page itself always comes from the network, never a cache (fallback: the offline page).
const NEVER_CACHE = ["/app/login/", "/app/signup/", "/app/forgot/", "/app/reset/", "/app/auth/", "/app/join/"];
const SHELL_PAGES = new Set(["/app/", "/app/household/", "/app/job/", "/app/job/pros/", "/app/tim/", "/app/start/", "/app/account/", "/app/offline/"]);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE))); // one failure fails the install, on purpose: no half shell
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("hl-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page asks for the update only when she taps Reload, so a new worker never swaps under someone mid-form.
self.addEventListener("message", (event) => { if (event.data?.type === "SKIP_WAITING") self.skipWaiting(); });

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;        // writes and other origins (Supabase): network only
  if (url.pathname.startsWith("/api/")) return;                                   // functions (incl. /api/pros/*, Google data): network only, never cached
  const inApp = url.pathname.startsWith("/app/");
  const isFont = url.pathname.startsWith("/assets/fonts/");
  if (!inApp && !isFont) return;                                                  // the landing page and info pages are not ours
  if (url.pathname === "/app/sw.js" || url.pathname === "/app/manifest.webmanifest") return; // browser handles them; sw.js must stay fresh

  if (NEVER_CACHE.some((p) => url.pathname.startsWith(p))) {
    if (req.mode === "navigate") event.respondWith(fetch(req).catch(() => caches.match("/app/offline/")));
    return;
  }

  if (req.mode === "navigate") {
    if (!SHELL_PAGES.has(url.pathname)) { event.respondWith(fetch(req).catch(() => caches.match("/app/offline/"))); return; }
    // Shell pages come from the cache so HTML and scripts are always the same version; ?source= and other queries are ignored.
    event.respondWith(caches.match(url.pathname, { cacheName: CACHE }).then((hit) => hit ?? fetch(req).catch(() => caches.match("/app/offline/"))));
    return;
  }
  // Shell assets: cache first. Anything not precached goes to the network and is not stored.
  event.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => hit ?? fetch(req)));
});

# Service worker lifecycle and caching

Sources (fetched 2026-12-07):
- MDN, Using Service Workers: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
- MDN, Caching (PWA guide): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching
- MDN, Offline and background operation: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation

## Lifecycle (MDN, Using Service Workers)

1. The page calls `navigator.serviceWorker.register(url, { scope })`. The worker runs in a `ServiceWorkerGlobalScope`, with no DOM access.
2. **install** fires once. Pre-cache here, inside `event.waitUntil(...)`, so install does not finish until caching does.
3. **activate** fires when the worker takes over. Delete old caches here.
4. After activation the worker controls pages opened in its scope. Pages that were already open are only controlled after a reload, unless the worker calls `clients.claim()`.
5. Other events: `fetch`, `message`, `sync`, `push`.

**Scope.** By default the scope is the directory the worker file sits in. A `scope` wider than the worker's path fails to register unless the server sends a `Service-Worker-Allowed` header.

**Updates.** A changed worker installs in the background and waits. It activates only when no page still uses the old version. `self.skipWaiting()` asks it to activate without waiting. Use a new cache name per version (`v1` to `v2`) and delete old caches in `activate`.

**Must haves.** HTTPS, or `localhost` in development. `respondWith()` must be called synchronously inside the `fetch` handler. A failed `cache.addAll()` fails the whole install.

## Caching strategies (MDN, Caching)

- **Cache first.** Precache the app shell. Serve those files from cache, and fall back to the network on a miss (then cache the result).
- **Cache first with cache refresh** (stale-while-revalidate). Serve from cache right away and update the cache in the background.
- **Network first.** Try the network and update the cache; on failure, serve the cached copy. Use it where fresh data matters but stale data beats nothing (MDN's example is a message inbox).
- **Network only.** For data where a stale answer is worse than none.
- A PWA usually mixes strategies, one per kind of resource.

## What this means for Hearthlist

| Resource | Strategy |
|---|---|
| App shell: `/app/index.html`, CSS, JS modules, icons | Precache in `install`; cache first |
| Supabase REST reads (jobs list) | Network first, with a cached copy as fallback. The UI shows a "last updated" time. |
| Supabase writes, `/api/*` Netlify Functions, auth | Network only; never cache. Writes made offline go to the IndexedDB outbox. |
| Signed photo URLs | Never cache: they expire, and they are private. |

- Register at `/app/sw.js` with `scope: '/app/'`. The landing page stays uncontrolled.
- Bump `CACHE_VERSION` on every release and delete old caches in `activate`.
- The update flow: a new worker waits, the page shows "Update ready". On tap, post `{type: 'SKIP_WAITING'}` and reload. Don't `skipWaiting()` unconditionally while a user is mid-form.
- Example: `examples/02-offline-shell/` shows a cache-first shell plus a Playwright test that proves the app loads offline.

## Hearthlist registration file (ADR 0003 §7)
The app's only `navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" })` call lives in `site/app/js/core/register-sw.mjs`. The whole `site/app/js/core/**` folder is never console-writable. Worker sources in the CSP are full URLs.

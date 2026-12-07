# Example 2: an offline app shell, with a test that proves it

`app/sw.js` follows MDN's lifecycle and caching guidance:
- pre-caches the shell in `install` with `waitUntil`;
- deletes old caches in `activate`;
- cache first for shell assets;
- network first for navigations, with the cached shell as fallback;
- never touches `/api/*` or other origins;
- `skipWaiting()` only on a message from the page.

`offline.test.mjs`:
1. serves `app/` on 127.0.0.1 (loopback counts as secure);
2. loads it once in Chromium;
3. waits for `navigator.serviceWorker.ready`;
4. goes offline with `context.setOffline(true)`, reloads, and checks the shell still renders.

Run (needs the `playwright` package and its Chromium, e.g. `npm i -D playwright`):

```bash
node --test knowledge/mobile-pwa-expert/examples/02-offline-shell/*.test.mjs
```

Verified 2026-12-07 with Playwright 1.63.0 and Chromium: 1 of 1 test passes.

# Example 1: a manifest that meets the install criteria, and a checker

Shows what good looks like for `/app/manifest.webmanifest`:
- every Chromium-required member (MDN, Making PWAs installable; web.dev, install criteria);
- the `/app/` scope;
- brand colors;
- maskable icon, description and screenshots.

`check-manifest.mjs` turns those criteria into checks a test or CI step can run.

Run:

```bash
node --test knowledge/mobile-pwa-expert/examples/01-manifest-check/*.test.mjs
node knowledge/mobile-pwa-expert/examples/01-manifest-check/check-manifest.mjs knowledge/mobile-pwa-expert/examples/01-manifest-check/manifest.webmanifest
```

Verified 2026-12-07 on Node 22: 3 of 3 tests pass, and the CLI prints `"ok": true`.

# Example 3: an in-app install button (Android and desktop Chromium)

`install-button.js` is the MDN and web.dev pattern:
- hidden by default;
- `preventDefault()` and save the event on `beforeinstallprompt`;
- `prompt()` once on click, then clear the saved event;
- hide on `appinstalled`.

`isStandalone()` checks `display-mode: standalone`, and `navigator.standalone` on iOS. Use it to skip install UI inside the installed app.

The test loads the module into Chromium and dispatches a synthetic `beforeinstallprompt` with a stub `prompt()`. A real event only fires once Chrome's engagement heuristics are met, so it can't be triggered on demand. The test checks four things:
- the button stays hidden at first;
- the default is prevented;
- `prompt()` is called once;
- the button hides after use.

Run (needs `playwright`):

```bash
node --test knowledge/mobile-pwa-expert/examples/03-install-button/*.test.mjs
```

Verified 2026-12-07 with Playwright 1.63.0 and Chromium: 1 of 1 test passes.

Not covered here, because the browser can't automate it: the real Chrome install dialog, and iOS Add to Home Screen. Test those by hand on devices (see `docs/05-testing-and-accessibility.md`).

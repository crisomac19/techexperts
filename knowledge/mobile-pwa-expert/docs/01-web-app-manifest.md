# Web app manifest

Sources (fetched 2026-12-07):
- MDN, Web application manifest: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
- MDN, Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- web.dev, What does it take to be installable?: https://web.dev/articles/install-criteria

## What the docs say

- The manifest is a JSON file linked from every page of the app: `<link rel="manifest" href="manifest.json" />`. "If the PWA has more than one page, every page must reference the manifest in this way." (MDN, Making PWAs installable)
- The `.webmanifest` extension is the one named in the spec; the response should carry `Content-Type: application/manifest+json`. If fetching the manifest needs credentials, the link needs `crossorigin="use-credentials"`, even on the same origin. (MDN, Manifest)
- Chromium browsers (Chrome, Samsung Internet, Edge) require these members before they treat the app as installable (MDN, Making PWAs installable; web.dev install criteria):
  - `name` or `short_name`
  - `icons` with a **192px and a 512px** icon
  - `start_url`
  - `display` (one of `fullscreen`, `standalone`, `minimal-ui`, `window-controls-overlay`) and/or `display_override`
  - `prefer_related_applications` absent or `false`
- Chrome also needs: not already installed; served over HTTPS (or `localhost` / `127.0.0.1`); engagement heuristics: the user clicked or tapped the page at least once and spent at least 30 seconds on it, at any time. (web.dev)
- HTTPS rule is stricter than "secure context": `file://` does not count. (MDN)
- `description` and `screenshots` make Chrome on Android show a richer, store-like install dialog. (MDN; web.dev installation prompt)
- `display: "standalone"` makes the installed app look like a platform app with no browser UI; `"browser"` opens a normal tab. Unsupported modes fall back along a fixed sequence; `display_override` changes that sequence. (MDN)
- Other members MDN documents: `id`, `scope`, `theme_color`, `background_color`, `orientation`, `shortcuts`, `categories`, `share_target`, `launch_handler`, `protocol_handlers`, `file_handlers`, `related_applications`.
- On iOS 16.4+, the manifest `id` plus the name the user gives the icon identify the web app (used to sync Focus settings). `apple-touch-icon` links in `<head>` take precedence over manifest icons on iOS. (WebKit blog, see 03-install-prompts-ios-android.md)

## What this means for Hearthlist

- The app lives at `/app/`, so the manifest sets `"id": "/app/"`, `"start_url": "/app/"`, `"scope": "/app/"`, and `"display": "standalone"`. The landing page at `/` is not part of the installed app.
- Ship `icons` at 192 and 512 (plus a `maskable` 512), `description` and two `screenshots` (one `form_factor: "narrow"`), so Android shows the rich dialog.
- Serve `/app/manifest.webmanifest` with `Content-Type: application/manifest+json` (set in `netlify.toml`; the netlify-engineer owns that file).
- Add `<link rel="apple-touch-icon" href="/app/icons/apple-touch-icon-180.png">` for iOS.
- `theme_color` and `background_color` come from the design tokens (Deep Navy `#1E3A5F`, Light Gray `#F4F6F8`).
- Example: `examples/01-manifest-check/` validates a manifest against the Chromium list above.

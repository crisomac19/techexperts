# Notifications hard stop (ADR 0007, NT-SEC-10 (e))

Owner: the owner runs this. Prepared by Nico (netlify-engineer), 2026-12-09. **Status: prepared, not applied.** Nothing here is in `main` until the owner applies and commits it.

Use it for a OneSignal compromise, a misbehaving SDK, or a key that may have leaked and cannot be rotated in time. The first step is always the soft stop, because it is one variable and one redeploy. The hard stop also removes the CDN from the app, which is the only way to stop code that has already loaded or an installed worker.

## 1. Soft stop (minutes)

1. Netlify, main site, Environment variables: set `NOTIFY_ENABLED` to exactly `false` (Production context). Redeploy (`docs/deployment-netlify.md` section 15.7).
2. Check: `curl -sS https://hearthlist.netlify.app/api/public-config` returns `"onesignalAppId": null`. Both notify functions answer 503 `unavailable` for a signed-in caller, and no OneSignal call is made.

The soft stop does **not** stop a page that has already loaded the SDK, a worker already installed on a phone, or the CDN. Go on to the hard stop.

## 2. Hard stop: the prepared patch

The patch `docs/runbooks/notify-hard-stop.patch` removes the two OneSignal sources from `netlify.toml`: the CDN from `/app/*` `script-src`, and `https://api.onesignal.com` from `/app/*` `connect-src`. It also changes the `/push/onesignal/*` policy to `default-src 'none'`. It keeps the worker's URL in `worker-src` on purpose: the replacement worker below must still be allowed to run, or it cannot unregister itself.

From the repository root, in a terminal:

```bash
git apply --check docs/runbooks/notify-hard-stop.patch
git apply docs/runbooks/notify-hard-stop.patch
```

Checked on 2026-12-09 (Nico, N9-1): the patch was made against the `netlify.toml` that includes the `/app/start/` sign-in blocks. `git apply --check` passes on that file, and applying it to a copy gives the stopped file exactly (no `cdn.onesignal.com` or `api.onesignal.com` left). Run the check again if `netlify.toml` has changed since, and regenerate the patch rather than editing it by hand. If `--check` fails, stop and send the output to Nico, because the patch was made against a different file.

Then replace the worker file `site/push/onesignal/OneSignalSDKWorker.js` with this content, and nothing else:

```js
// Hard stop, Hearthlist (docs/runbooks/notify-hard-stop.md, ADR 0007 NT-SEC-10 (e)).
// Imports nothing. It replaces the OneSignal worker, then removes its own registration.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.registration.unregister()));
```

Who writes that file: `site/push/` belongs to mobile-pwa-expert (D34). The owner may paste it or ask Juno to. Nico does not write it.

Then commit `netlify.toml` and the worker file. A push to `main` publishes the site (D23).

## 3. Front end and cache (Juno)

- Juno bumps the `VERSION` in `site/app/sw.js`. Every `hl-shell-*` cache is then rebuilt from the network. This matters because Cache Storage belongs to the whole origin: a compromised worker can write to it (security review NT-SEC-1 (d), point 1).
- **Juno's unregister step (N9-6, Vera's review §10): shipped, dormant.** `retireOneSignalWorker` in `site/app/js/core/push.mjs`, called from `core/boot.mjs`, runs only after `/api/public-config` answers with `"onesignalAppId": null` (the soft stop, section 1, or any other time the server confirms the switch is off). It unregisters the registration whose scope is exactly `/push/onesignal/` and nothing else: never `/app/sw.js`, never a parent scope, and it never loads the SDK. It does not clear `hl.push.linked`. It works only on a phone that opens the app after the switch is off; a phone that never opens the app keeps the old worker until a push arrives or the browser updates it (**unverified** for this scope; the scope has no page). Before the hard stop, check that the soft stop has reached the phone: the worker is gone from the browser's service worker list (section 6). Gate for real households (N9-6): Juno's unit test passes, and the owner has seen the step remove the worker on a device.

## 4. Keys (only if a key may have leaked, otherwise at the next scheduled rotation)

- App API key: create a new one, set `ONESIGNAL_REST_API_KEY`, redeploy, then revoke the old key in OneSignal Keys & IDs. Revoking the key alone also stops sends.
- Identity Verification keys: Generate New Keys, set `ONESIGNAL_IDV_PRIVATE_KEY`, redeploy at once (`docs/deployment-netlify.md` section 15.9).

## 5. Sessions (only if the SDK or worker could have read a session)

The OneSignal SDK runs on the app's origin, and the sign-in session sits in the browser's storage there. If it may have been read, refresh tokens must be revoked. Ada's owner SQL step (ADR 0007 NT-SEC-10 (e4)) is in `docs/api/data-notify.md` section 6. It has **not yet been run on a hosted project**: run it on the dev project first, exactly as written, and do not improvise. (Pointer updated by Vera, N9 review; the step was written after this runbook.)

## 6. Checks after the hard stop

- `curl -sS -I https://hearthlist.netlify.app/app/job/` shows a `Content-Security-Policy` with no `cdn.onesignal.com`.
- `curl -sS https://hearthlist.netlify.app/push/onesignal/OneSignalSDKWorker.js` shows the new file (it contains `unregister`), and `curl -sS -I` on the same URL shows `Content-Security-Policy: default-src 'none'` and `Cache-Control: no-cache`.
- On a test phone and desktop Chrome: the old notification no longer arrives, and the worker is gone from the browser's service worker list (**unverified** where the owner finds it on iPhone).

## 7. Not verified

- Whether a browser updates the old `/push/onesignal/` worker to the replacement without a page in that scope, and how soon. Check on a device.
- Whether Ada's session step will be needed. It depends on what the SDK could read (section 5).
- The OneSignal dashboard steps to disable the app itself, if the owner wants that as well. Labels unverified.

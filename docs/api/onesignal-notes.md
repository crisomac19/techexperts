# OneSignal notes for v2.3 "Job notifications"  (owner: api-integration-expert)

Checked against the official docs on 2026-12-09 (documentation.onesignal.com, onesignal.com). Decisions: D8 (OneSignal), D33 (v2.3: assigned and done alerts, push only, opt-in after a tap, minimal payloads, test accounts only until the owner checks on their own iPhone). Nothing here is function code; no message has been sent.

Marked **UNVERIFIED** = the docs do not say, or I could only see a search excerpt. Each of those needs a real-device or dashboard check (listed in section 7).

## 0. Our knowledge note vs today's docs (`knowledge/api-integration-expert/docs/06-onesignal-web-push.md`)

Still correct: HTTPS and single origin; no incognito; iOS 16.4+ Home Screen only; worker file is one `importScripts` line; one worker per scope; dedicated `/push/onesignal/` for a PWA; `serviceWorkerPath` plus `serviceWorkerParam.scope` is the Custom Code way; permission from a tap only.

Out of date or incomplete (for `agent-builder` to fix):
1. It says the REST API "wasn't fetched". Now known: sections 2 and 5 below (`POST https://api.onesignal.com/notifications`, header `Authorization: Key <App API key>`).
2. It never says **Custom Code vs Typical Site**. Our own path means **Custom Code**: the dashboard path fields do not apply, and the path goes in `OneSignal.init()` (section 1.2).
3. iOS 26 and iPadOS 26 change the Home Screen rule: every site added opens as a web app by default (an "Open as Web App" switch, on by default). iOS 16.4 to 18 still need `display: standalone` or `fullscreen`. The note only covers 16.4 to 18.
4. New since the note: **Identity Verification (JWT) for `OneSignal.login`**, free on every app, Web SDK 160900+. Without it, any visitor who knows the (public) App ID can call `login(<someone else's uuid>)` and have that person's alerts delivered to their browser. D8's "opaque external_id" is not enough alone. See section 3.6.
5. New since the note: the Free plan has **no DPA** (paid plans only); see section 4.
6. Gotcha it lacks: Safari revokes the site's notification permission if a push arrives and the worker does not show a notification. Our worker must always display what it receives.
7. Gotcha it lacks: calling `Notification.requestPermission()` directly skips the OneSignal subscription. Use `OneSignal.Notifications.requestPermission()`.

Conflicts with our own skills or decisions (report, do not silently resolve):
- `api-integration` rule 3 says retry 429/5xx with exponential backoff, max 3. OneSignal's simple strategy waits **100 s** between retries (their API timeout is 100 s), and a scheduled Netlify function has 30 s. Resolution proposed in section 2.7: one attempt with a short timeout, a stable `idempotency_key`, and the retry left to the next tick (or a background function).
- The `notifications` skill links to `/app/jobs/<id>`; the repo's job screen directory is `site/app/job/`. The push `url` must be a path that exists. Wren/Juno to confirm.

## 1. Owner setup, click by click

Account: sign up free at https://onesignal.com/ (https://documentation.onesignal.com/docs/en/web-sdk-setup, "Requirements"). Use a login the owner controls and turn on 2FA at the organization level (https://documentation.onesignal.com/docs/en/apps-organizations, "Manage organizations").

Two apps, not one: OneSignal says to use a **separate app for localhost testing** and one app can serve only one origin (https://documentation.onesignal.com/docs/en/web-sdk-setup#local-testing). So: app "Hearthlist" for `https://hearthlist.netlify.app`, and optionally "Hearthlist local" for localhost.

### 1.1 Create the app
Dashboard > **New App/Website** (https://documentation.onesignal.com/docs/en/apps-organizations, "Manage apps"). Name it "Hearthlist". Choose **Web** as the platform. The platform settings then live at **Settings > Push & in-app setup > Web** (https://documentation.onesignal.com/docs/en/web-sdk-setup#configure-your-onesignal-app-and-platform). The exact wizard screens after "New App/Website" are not described in the docs: **UNVERIFIED**, the owner follows what the dashboard shows and stops at the integration type.

### 1.2 Typical Site or Custom Code
Choose **Custom Code**. Reasons, all from the docs:
- Typical Site "Recommended" manages prompts, welcome notification and worker path **in the dashboard**. Custom Code is "full control over prompts and init options in code" (https://documentation.onesignal.com/docs/en/web-push-setup).
- "Custom Code does not use the dashboard Customize service worker paths and filenames fields. You tell the SDK where to look in code with `serviceWorkerPath` and `serviceWorkerParam`" (https://documentation.onesignal.com/docs/en/web-push-custom-code-setup#upload-service-worker-file). With a Typical Site app you would instead set path, filename and scope in dashboard > Settings > Push & in-app setup > Web > Advanced Push Settings > "Customize service worker paths and filenames" (https://documentation.onesignal.com/docs/en/web-sdk-setup#service-workers). We do not use that route.
- Init options (`serviceWorkerPath`, `serviceWorkerParam`, `promptOptions`) "only work with Custom Code" (https://documentation.onesignal.com/docs/en/web-sdk-reference#init).
- Yes, our `/push/onesignal/OneSignalSDKWorker.js` with scope `/push/onesignal/` is the documented subdirectory pattern for a site that already has a PWA worker.

So the path is set **in our code** (`OneSignal.init`, section 3.3), not in the dashboard. The dashboard step is only: Settings > Push & in-app setup > Web > select **Custom Code**.

### 1.3 Site URL
- Site Name: "Hearthlist" (it is also the default notification title).
- Site URL: `https://hearthlist.netlify.app`. "The exact origin ... Avoid `www.` if your site isn't configured that way." No path, no trailing slash needed (https://documentation.onesignal.com/docs/en/web-push-custom-code-setup#site-setup).
- Auto Resubscribe: on (resubscribes people who cleared browser data when they return, without a new prompt). Our init also sets it in code, which overrides the dashboard.
- Localhost: yes, but only in a **separate app**. In that app set Site URL to exactly the local URL, e.g. `http://localhost:8888` is not in the doc's list of formats (the doc lists `http://localhost`, `https://localhost:3000`, `http://127.0.0.1`, `https://127.0.0.1:5000`), so a port on plain `http://localhost` is **UNVERIFIED**; tick **Treat HTTP localhost as HTTPS for testing** if the URL is HTTP; and add `allowLocalhostAsSecureOrigin: true` to `init` in that build only (https://documentation.onesignal.com/docs/en/web-sdk-setup#local-testing). Never add localhost to the production app, and never commit `localhost` into config (ADR 0003).

### 1.4 Default icon
Same Site setup form, **Default Icon URL**: upload a square 256x256 PNG, JPG or non-animated GIF. It shows in OneSignal soft prompts and in notifications on Chrome, Firefox and Edge; if unset a bell is used; **Safari and the browser's native prompt do not show it** (same page). For iOS Home Screen apps the icon comes from the web app, not this field (UNVERIFIED which icon iOS shows; check on device). Use the Hearthlist mark on the brand background; Sable supplies the 256x256 file.

### 1.5 Safari and iOS settings
- No Safari certificate: modern Safari (macOS 13+ and iOS 16.4+) uses VAPID and OneSignal handles it. The Safari Web Push `.p12` is "optional, legacy" (https://documentation.onesignal.com/docs/en/web-sdk-setup#safari-web-push-p12-certificate-optional-legacy and the `safari_web_id` row in https://documentation.onesignal.com/docs/en/web-sdk-reference#init). **Skip it.**
- No extra dashboard switch for iOS. The work is on our side (https://documentation.onesignal.com/docs/en/web-push-for-ios): iOS 16.4+; HTTPS; manifest with `display: "standalone"` (we have it; `id` and `start_url` are `/app/`, keep `id` stable forever, a new `id` is a different app with a new prompt and subscription); an `apple-touch-icon`; the user adds the site to the Home Screen and opens the icon; a subscribe button inside the app that the user taps. A Safari tab cannot prompt. "Don't Allow" is final for that Home Screen app: the user must remove the icon and add it again. Add the site from the same origin as the Site URL.
- On iOS 26+ the add sheet has "Open as Web App", on by default; tell testers to leave it on.

### 1.5a Owner checklist order (matches D33 step 6)
1. Create the app, choose Custom Code, fill Site Name, Site URL, icon. 2. Copy the App ID (1.6). 3. Create the App API key (1.7). 4. Hand the App ID to the orchestrator (public); put the key only into Netlify env `ONESIGNAL_REST_API_KEY`, Production context only (D8, D23). 5. Redeploy.

### 1.6 Where to find the App ID
Dashboard > select the app > **Settings (gear, bottom-left) > Keys & IDs**. It is a public UUID, safe in front-end code (https://documentation.onesignal.com/docs/en/keys-and-ids#app-id). It goes through `/api/public-config` as `ONESIGNAL_APP_ID`.

### 1.7 REST API key: which kind
We need an **App API key**, not an Organization API key. App key = "one specific app: sending messages, creating users, reading stats". Organization key = "creating apps and managing other API keys" (https://documentation.onesignal.com/docs/en/keys-and-ids#api-keys). A wrong key type gives 403 (https://documentation.onesignal.com/reference/rest-api-overview, FAQ).

Steps (https://documentation.onesignal.com/docs/en/keys-and-ids#app-api-key): select the app > **Settings > Keys & IDs** > **Add Key** > name it (e.g. "Hearthlist Netlify functions") > **Create** > copy the value immediately. It starts with `os_v2_app_` and is **shown once**; the "Key ID" column is not the key and returns 401. Lost it: rotate (the old value stops at once). Up to 16 App keys per app.
- **IP allowlist: leave empty.** It is "optional but strongly recommended", but Netlify Functions on the Free plan have no fixed egress IP, so a list would block our own sends.
- Legacy "REST API key" and "User Auth key" still work but can no longer be created; do not use them (same page, "Migrating from legacy API keys").
- Rotate at least yearly and on any suspicion (`secrets-management`). The key never goes in the repo, a push payload or a log.

### 1.8 Free plan limits for web push
From https://onesignal.com/pricing (fetched 2026-12-09):
- Free: $0. **Web push: "Max 10,000 subscribers per send"**. API send access: unlimited. Contacts: unlimited. Reporting history up to 30 days. 6 segments, 6 tags, 3 active Journeys, 2 A/B variants. Audit log 48 h.
- Growth (from $19/mo): $0.004 per web push subscriber.
- Free retains subscription records active in the past 18 months ("Compliant", not "Compliant w/ DPA").
- A web push subscriber = "a device that has opted in" (desktop or mobile browser); unsubscribed devices are not counted.
- API rate limit on Free: **150 requests/sec/app** for create and cancel combined (https://documentation.onesignal.com/reference/rate-limits). Our load (a few alerts per job event) is far below it.
- Safety limit that disables an app: more than 10x subscribed Subscriptions delivered in any rolling 15 minutes (same page). Retries without an idempotency key are the usual cause. With few testers, 10x is tiny (5 testers = 50 messages per 15 min); a bug loop could trip it. Keep sends idempotent and capped.
- Delivery to Hearthlist's expected scale (a few hundred households) is inside the Free cap. Not verified: whether OneSignal changes Free limits mid-year; re-check pricing before launch.

## 2. REST API for sending

### 2.1 Endpoint and auth
`POST https://api.onesignal.com/notifications` with headers `Content-Type: application/json` and `Authorization: Key <App API key>` (https://documentation.onesignal.com/reference/create-message "Submit the request"; https://documentation.onesignal.com/reference/push-notification "Authorization ... Your App API key with prefix `Key`"). It is **`Key`, not `Basic`** (Basic was the legacy REST key scheme; the current docs show only `Key`). Add `?c=push` only if wanted: the push reference page documents `POST /notifications?c=push`; the `target_channel: "push"` body field also selects the channel. HTTPS TLS 1.2+ on port 443 (https://documentation.onesignal.com/reference/rest-api-overview#requirements).

### 2.2 Target by external_id
```json
{
  "app_id": "<ONESIGNAL_APP_ID>",
  "target_channel": "push",
  "include_aliases": { "external_id": ["<supabase user uuid>"] },
  "headings": { "en": "..." },
  "contents": { "en": "..." },
  "url": "https://hearthlist.netlify.app/app/...",
  "idempotency_key": "<uuid>"
}
```
- `include_aliases`: "up to 20,000 users by their `external_id`, `onesignal_id`, or a custom alias". `target_channel` is "required when using `include_aliases`" (https://documentation.onesignal.com/reference/create-message#param-include-aliases).
- One targeting method per request; mixing aliases, segments and filters returns a validation error (same page, FAQ).
- English content is mandatory: "Message Notifications must have English language content" (400 example on the push page). Send `en` even if a user's language differs.
- Do not use `include_player_ids` or tags (legacy). Do not send names, emails or tags as targets.

### 2.3 headings, contents, link
- `headings` = title, `contents` = body, both language maps (`{"en": "..."}`) (https://documentation.onesignal.com/reference/create-message "Content and text").
- `url`: "The `https` URL that opens in the browser when a user interacts with the notification" (https://documentation.onesignal.com/reference/push-notification#body-url). `web_url`: for sites whose web and app URLs differ, https only, to be used alongside `app_url`. We have no mobile app, so **use `url`** (or `web_url`; both exist). Must be `https://hearthlist.netlify.app/app/...`, built server-side from a job id, never from user text.
- Whether a tap opens the **installed Home Screen app** or Safari on iOS, and whether the click handler lands on the right page when the app is already open (`notificationClickHandlerMatch` default `"exact"`, `notificationClickHandlerAction` default `"navigate"`): **UNVERIFIED**. G2 device test.
- `data` (custom key-values) exists; we need none. Payload rule: title (job title), short text, link. No photos, notes, addresses, other names than the actor's display name (D33(4)).

### 2.4 Idempotency
- Field: **`idempotency_key`**, an RFC 9562 UUID, "valid for 30 days". It "used to be called `external_id`"; **both names currently work**, but `idempotency_key` is the recommended one and avoids confusion with the user alias `external_id` (https://documentation.onesignal.com/reference/idempotent-notification-requests).
- Same key again: OneSignal returns the original result and sends once. Reusing one key for different messages: only the first is sent. After 30 days a key can send again. It "does not guarantee delivery", only at-most-once processing.
- Our plan: derive the key deterministically per logical alert, as a UUID v5 (or a stored UUID) of `job_id + event + recipient`, so a retry or a re-run of the tick reuses it. Store the key with the sent flag. (Our design, not OneSignal's.)
- Caution: the response body also has an `external_id` field (schema on the push page). **UNVERIFIED** what it contains; probably the echoed idempotency key. Do not confuse with the user alias.

### 2.5 TTL
`ttl`: seconds the notification stays valid if the device is offline, "between 0 and 2419200 (28 days). Defaults to 3 days" (https://documentation.onesignal.com/reference/push-notification, `ttl`). Proposal: `ttl: 86400` (1 day) for "assigned" and "done" so a phone that was off for a weekend does not buzz about stale jobs. Also exist: `collapse_id` and `web_push_topic` (replace older messages); not needed for v2.3.

### 2.6 Response shape and the no-subscription case
All on https://documentation.onesignal.com/reference/push-notification (response examples) and https://documentation.onesignal.com/reference/create-message "Handle the response":
- **200 with `id`** (UUID): created. Save the id. The example body may also contain `external_id`, `errors` and `warnings`.
- **200 without a usable `id`**: "the request was valid but no message was created", typically no valid subscriptions (all aliases unsubscribed or unknown). The official SDK comments say `response.id` is falsy (empty, null or missing) and `response.errors` is then a **string array**.
- **200 with `id` and `errors.invalid_aliases`**: the message was created but some recipients were skipped; `errors` is an **object** keyed by identifier type, e.g. `{"errors": {"invalid_aliases": {"external_id": ["<uuid>"]}, "invalid_player_ids": [...]}}`; `warnings.invalid_external_user_ids` may also appear.
- So yes, an `invalid_aliases` errors object exists, but only when at least one recipient was valid. A single unknown or unsubscribed recipient gives 200 + no id + string-array errors. **The exact text of that string is UNVERIFIED**; our code must not match on it. Treat "no id" as `not_delivered_no_subscription` and do not retry it (a retry cannot help).
- 400: `{"errors": [{...message...}]}` (invalid input: no English content, bad UUID, more than one channel). 403: `{"errors": ["This API is not available for applications on your plan."]}` or wrong key type/IP allowlist. 429: `{"errors": ["API rate limit exceeded"]}` + `Retry-After`. 503: `{"errors": ["Service temporarily unavailable"]}`. The rate-limits page also lists 401 (bad or missing key) as non-retryable. Shapes of 401 and 5xx other than 503: UNVERIFIED.
- Our function must map: 2xx with id = sent; 2xx without id = no subscription (log, mark "no device", do not alarm); 400/401/403 = config or code bug (log provider code, never retry); 429/5xx/timeout = retry later with the same key.

### 2.7 Rate limits, errors, retries
(https://documentation.onesignal.com/reference/rate-limits)
- Free: 150 requests/sec/app on create+cancel; paid 6,000. Use few requests with many recipients rather than many requests (the limit allows up to 20,000 targets per request).
- 429 carries `Retry-After`. Retry candidates: 429, 5xx, timeouts. Never retry 400, 401, 403.
- OneSignal's recommended simple strategy: wait **100 s**, up to 3 total attempts, **always the same idempotency key**. Advanced: exponential backoff with jitter, `max(Retry-After, backoff)`, at most 10 attempts over 10 to 15 minutes. Default API timeout is **100 s** (https://documentation.onesignal.com/reference/rest-api-overview, FAQ).
- Fit for Netlify: a 30 s scheduled function cannot wait 100 s. Proposal for the design (Theo/Rafa): send with an 8 to 10 s timeout and one attempt; on timeout, 429 or 5xx leave the row unsent and let the next tick or a background function retry with the same key (safe: a late success is deduplicated). Sends triggered by a job event run in a synchronous function with the same rule.

## 3. Web SDK v16

### 3.1 CDN URL
Page script: `https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js` (use `defer`). Service worker: `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");` as the only line of `OneSignalSDKWorker.js` (https://documentation.onesignal.com/docs/en/web-sdk-setup#upload-service-worker-file). The worker file "cannot be hosted via a CDN or placed on a different origin"; it must be served from our origin as `application/javascript`.

### 3.2 Self-hosting the SDK
**Not documented as supported.** Every official snippet loads the SDK and worker script from `cdn.onesignal.com`; I found no page describing a self-hosted copy. The wrappers have a `scriptSrc` option for a different script URL (https://documentation.onesignal.com/docs/en/identity-verification, "Supported SDKs"), which suggests it is technically possible, but whether it is supported, and whether a pinned copy still works as OneSignal ships changes, is **UNVERIFIED**. Also, the CDN worker is what receives pushes; the CDN is trusted code on a `/push/` worker either way. Plan on the CDN, with the CSP hosts below, and ask Vera whether she accepts a third-party script host (the committed `netlify.toml` comment says the SDK host is added "with Vera's review").

### 3.3 Init for our worker path and scope (Custom Code)
```js
window.OneSignalDeferred = window.OneSignalDeferred || [];
OneSignalDeferred.push(async function (OneSignal) {
  await OneSignal.init({
    appId: "<ONESIGNAL_APP_ID from /api/public-config>",
    serviceWorkerPath: "push/onesignal/OneSignalSDKWorker.js", // relative, NO leading slash
    serviceWorkerParam: { scope: "/push/onesignal/" },
    autoResubscribe: true,
    promptOptions: { slidedown: { prompts: [{ type: "push", autoPrompt: false }] } },
    welcomeNotification: { disable: true }
    // no notifyButton
  });
});
```
- Path and scope rows: https://documentation.onesignal.com/docs/en/web-push-custom-code-setup#add-code-to-site: `serviceWorkerPath` "relative path from site root ... Do not include a leading slash"; `serviceWorkerParam.scope` "same directory as the file". If you omit them the SDK fetches `/OneSignalSDKWorker.js` and registration fails.
- The scope "must be at or below the directory where the file is hosted" and "a path that never serves user-facing pages" (https://documentation.onesignal.com/docs/en/onesignal-service-worker). `/push/onesignal/` never serves pages: OK.
- Our `netlify.toml` already allow-lists `.../push/onesignal/OneSignalSDKWorker.js` in `worker-src`. The worker file does not exist yet (`site/push/` is absent); Juno/Nico create it. It must contain exactly the one `importScripts` line.
- The official Custom Code example shows `notifyButton: { enable: true }`. **Leave the bell out**: it is an always-visible prompt trigger (https://documentation.onesignal.com/docs/en/web-sdk-reference#init, `notifyButton`).
- Everything that has no checked default is set explicitly (below), because the Custom Code docs do not say what happens with no `promptOptions`.
- `persistNotification` default is on for Chrome/Edge desktop; irrelevant for phones.
- Each page that wants push calls `init` once, in the page head (reference). We do it only on `/app/` pages that show the push UI or need `login`.

### 3.4 login and logout
- `await OneSignal.login(externalId)` links this browser's push subscription to our user. "Call `login(external_id)` every page load once you know the user's ID" and again on account switch. If the id exists already the SDK switches to it (a `409` in the console is expected); anonymous data is discarded. The SDK retries on network failure itself (https://documentation.onesignal.com/docs/en/web-sdk-reference#loginexternal_id). Use the Supabase user UUID; **no email, phone or name** (D8).
- `await OneSignal.logout()` unlinks the user from this browser and makes it anonymous again. Call it on our sign-out so the next person on a shared device does not get the previous user's alerts (same page, `logout()`).
- Sign-out also needs `OneSignal.User.PushSubscription.optOut()` only if we want to stop the device entirely; not needed if logout is enough (UNVERIFIED whether a logged-out, still-subscribed browser can receive anything: it is only reachable by `subscription_id`, which we never use).

### 3.5 Permission prompt and avoiding auto prompts
- Call `OneSignal.Notifications.requestPermission()` (native prompt) or `OneSignal.Slidedown.promptPush()` (OneSignal soft prompt, then native) **only from the "Turn on reminders" tap handler** (https://documentation.onesignal.com/docs/en/web-sdk-reference#requestpermission, https://documentation.onesignal.com/docs/en/web-push-for-ios step 3). Never `Notification.requestPermission()` directly.
- Avoid any auto prompt: in Custom Code, set `promptOptions.slidedown.prompts[].autoPrompt = false` ("false: prompt only shown manually via Slidedown API"), and do not enable `notifyButton`. The default of `autoPrompt` when `promptOptions` is absent is **not stated** in the docs: **UNVERIFIED**, so we pass it explicitly and test that a fresh profile sees no prompt before the tap. Also `welcomeNotification: { disable: true }` so no extra "Thanks for subscribing!" push goes out (the default message text) (https://documentation.onesignal.com/docs/en/web-sdk-reference#welcomenotification-parameters).
- OneSignal may itself show its slide prompt before the native prompt on some browsers and after denials (https://documentation.onesignal.com/docs/en/permission-requests#browser-native-prompt-behavior). Back-off: after a slidedown is dismissed it reappears on a schedule only when auto-prompting is on.
- Detect iOS Home Screen: `navigator.standalone === true || matchMedia("(display-mode: standalone)").matches`. When false on iOS, show Add to Home Screen steps, not a subscribe button. In an iOS browser tab `isPushSupported()` is false, which is expected.
- Consent gating exists: `requiresUserPrivacyConsent` in `init` plus `setConsentGiven()` delays all SDK data collection until agreed. Optional; Vera/owner decide (section 4).

### 3.6 Identity Verification (recommended, new)
Without it, `login(id)` trusts the browser. With it, the server signs an ES256 JWT (`iss` = App ID, `exp` at most 1 hour ahead, `identity.external_id` = the user id) and the page calls `OneSignal.login(id, jwt)`. Free for every app, no support request needed; Web SDK 160900+ (the CDN serves it automatically) (https://documentation.onesignal.com/docs/en/identity-verification). Setup: Settings > Keys & IDs > Identity Verification > Generate New Keys; the private PEM is **a second secret** (not the App API key), used only to sign. Do not enable the dashboard toggle until our function can mint tokens. Cost to us: a new function (`/api/push-token`, user-guarded: `requireUser`, `sub` becomes the external id), a new env var (name to be chosen, secret, Production only), JWT refresh, and handling `updateUserJwt`. Decision for Theo and Vera: ship v2.3 with it, or accept the spoofing risk for test accounts only and add it before real households. My recommendation: add it before any real household uses push; the UUID is unguessable, but the public App ID plus any leaked UUID would be enough to redirect someone's alerts.

### 3.7 CSP hosts
**No OneSignal page lists CSP hosts. UNVERIFIED as a complete list.** What the official docs do show:
- `script-src`: `https://cdn.onesignal.com` (page SDK). The snippet in the docs is an **inline** script, which our `script-src 'self'` (no `'unsafe-inline'`) forbids: put init in our own module file (e.g. `/app/js/push/onesignal.js`) and load `OneSignalSDK.page.js` from the CDN via an external `<script src defer>` or a created script element.
- Worker script: the worker's `importScripts("https://cdn.onesignal.com/...")` is checked against **the worker's own response CSP**, so any CSP header rule that applies to `/push/onesignal/OneSignalSDKWorker.js` must allow `script-src https://cdn.onesignal.com` (my reading of the CSP spec, not a OneSignal statement). The current `/*` rule sets only `worker-src`, which does not restrict this. Nico/Vera to check what `/push/*` inherits.
- `connect-src`: `https://api.onesignal.com` is the documented API host and the SDK's user and subscription calls pass through OneSignal's edge (https://documentation.onesignal.com/reference/rest-api-overview#requirements). Whether the SDK also calls `https://onesignal.com` or another host: **UNVERIFIED**.
- `img-src`: none needed if we use no slidedown and no notify bell (both would show OneSignal-hosted icons); notification icons are drawn by the OS from the push, not the page. Keep `img-src 'self' data: blob:`.
- `frame-src`: **none documented** for the v16 HTTPS flow (iframes belong to legacy HTTP/subdomain setups). Keep it absent (default-src 'self' blocks frames).
- Push delivery itself (FCM, APNs, Mozilla autopush) is browser to push service and is not governed by the page CSP.
How to settle it: serve the app with a `Content-Security-Policy-Report-Only` header carrying the candidate list, exercise init, login, prompt, subscribe and a received push on desktop Chrome, Android Chrome and the iPhone, read the console, then enforce. Owner: Nico (header) and Vera (review).

### 3.8 iOS Home Screen app when the PWA worker uses a different scope
- Documented: iOS web push works from a Home Screen web app with standard Web Push (VAPID, Push API, service worker), and "the same `OneSignalSDKWorker.js` file receives iOS web push". "Only one service worker can control a scope, so a second file at `/` replaces the existing one" (https://documentation.onesignal.com/docs/en/web-push-for-ios step 2).
- **Not documented: a OneSignal worker at `/push/onesignal/` while the manifest `scope` is `/app/`.** Our manifest `scope` is `/app/` and the worker scope is outside it. The iOS page only says links outside the manifest `scope` open in the browser. Whether iOS registers a worker whose scope is outside the manifest scope and still delivers push to the installed app: **UNVERIFIED**. That is exactly D8's G2 check, and it must be done on the owner's iPhone before D33 is called done.
- Documented fallback (https://documentation.onesignal.com/docs/en/onesignal-service-worker#combining-multiple-service-workers): put `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");` into **our existing worker file** (`/app/sw.js`) and point `serviceWorkerPath`/`serviceWorkerParam.scope` at it: `serviceWorkerPath: "app/sw.js"`, `scope: "/app/"`. They say separate files with separate scopes are simpler, and combine "only if your setup requires" it. Consequences if we fall back: `/app/sw.js` imports third-party code at `/app/` scope; `worker-src` already allows it; the CDN host is needed in that worker's CSP; the OneSignal import must come so that OneSignal's `push` handler stays in charge (Safari revokes permission if a push shows no notification). Migration between layouts has a documented two-phase process (same page, "Migrating"), so choose once, before real subscribers exist.
- A `push/onesignal/` URL change later "needs a migration": pick final paths now.

## 4. Privacy (for the owner's future Privacy text)
Sources: https://documentation.onesignal.com/docs/en/data-collected-by-the-onesignal-sdk, https://documentation.onesignal.com/docs/en/handling-personal-data, https://onesignal.com/pricing (FAQ).

What OneSignal stores for a web push user:
- Identifiers: the OneSignal ID, the subscription ID, our **external id** (a Supabase user UUID), push tokens (`web_auth`, `web_p256`).
- Device data: OS/browser, device model, language, timezone, country, first/last session time, session count, total usage duration, push permission status.
- **IP address**: collected; "Not stored on OneSignal servers for EU users", and not collected from EU and UK users by default. Disable globally via support (permanent per app).
- What we choose not to send: email, phone, names, tags. "You are responsible for ensuring you have appropriate consent for any data you send" (e.g. tags). External IDs and tags are **not masked** in the dashboard or API.
- The message itself: the title, text and URL we send are stored by OneSignal; messages sent via the API "are typically deleted about 30 days after delivery"; "most remaining data is stored until your OneSignal app is deleted". Free plan keeps subscription records active in the past 18 months. Deletion: https://documentation.onesignal.com/docs/en/delete-users.
- Browser storage on our origin: IndexedDB `ONE_SIGNAL_SDK_DB`; Local Storage `os_pageViews`, `isOptedOut`, `isPushNotificationsEnabled`; Session Storage `onesignal-pageview-count`, `ONESIGNAL_HTTP_PROMPT_SHOWN`. These belong in any storage disclosure.
- Consent: `requiresUserPrivacyConsent` can delay all collection until `setConsentGiven()`. A user who revoked consent can still get pushes until `optOut()` is called first.
- OneSignal is certified under the EU-US Data Privacy Framework (https://documentation.onesignal.com/docs/en/eu-us-data-privacy-framework; I saw the title and excerpt only, not the certificate).

Data processing addendum:
- DPA: **https://onesignal.com/dpa** (OneSignal's Standard Terms point to it as "the OneSignal DPA"). The search excerpt says it "applies automatically when the Agreement incorporates it by reference, including through Section 10.1 of the OneSignal Pro Terms and does not require a signed DPA Cover Page". I saw only the excerpt, not the full page: **UNVERIFIED** details.
- **On the Free plan there is no DPA**: the docs say "If you require a Data Processing Addendum (DPA) or Standard Contractual Clauses, see our Paid Plans" and the pricing table shows GDPR "Compliant" on Free but "Compliant w/ DPA" from Growth. Whether the Free plan is covered by the DPA through the Standard Terms is **UNVERIFIED**; the owner can ask `privacy@onesignal.com` (named on the AI data practices page) or support. This matters only if the owner wants a DPA before real households use push (D33 limits v2.3 to test accounts). Wording for the Privacy page must not claim a DPA is in place until the owner confirms it.
- The Privacy text should say: we use OneSignal to deliver notifications you opt into; we send a random user id, the notification text and link; OneSignal stores device and browser data and (outside the EU and UK) the IP address; you can turn alerts off in the app; deletion on request. Owner/legal finalizes; that copy is not mine to write (`content-integrity`).

## 5. Quick reference: what the function sends (design input, not code)
- Where: provider module `netlify/lib/providers/onesignal.mjs` (later), env `ONESIGNAL_APP_ID` (public) and `ONESIGNAL_REST_API_KEY` (secret, Production only), plus the Identity Verification key if adopted.
- One request per alert, one recipient per request (assigned: one person; done: the creator, or the other members), `idempotency_key` per job+event+recipient, `ttl: 86400`, `url` built from the job id, `contents` with the job title only.
- A missing App ID or key logs the variable name and returns 500 "not configured" (never the value).
- Honour each person's alert switch before calling OneSignal; respect that no subscription is a normal outcome, not an error.
- Usage log: count sends per day; Free is generous on volume but watch the "10 x subscriptions per 15 minutes" disable rule.

## 6. Test mode
OneSignal has no sandbox: test mode means **test users**: our own devices and test accounts only (D33(5)). Create a separate app for localhost. In the production app, use the dashboard's Audience > Subscriptions page and the "test users" feature (https://documentation.onesignal.com/docs/en/web-sdk-setup#set-up-test-users) to mark the owner's devices. Never message a real household before the owner's written sign-off (D33, build-plan rule 8). The test plan, with mocks for the function tests (405, 400, 401, 500 missing env, happy path, no-subscription 200, 429 with `Retry-After`, 5xx, timeout, same idempotency key on retry), belongs to Quinn.

## 7. Unverified items and who closes them
| Item | How to close |
|---|---|
| A OneSignal worker at `/push/onesignal/` subscribes and receives push in an iOS Home Screen app with manifest scope `/app/` | Owner's iPhone, G2 (D8). Fallback is the combined worker (3.8). |
| What a notification tap opens on iOS (Home Screen app or Safari) | Same device test. |
| Default of `autoPrompt` with no `promptOptions`; no prompt before the tap | Fresh-profile test with the explicit `autoPrompt: false` build. |
| Full CSP host list; whether `onesignal.com` is also needed in `connect-src` | Report-Only run (3.7), Nico and Vera. |
| Self-hosting the SDK | Not documented; ask OneSignal support if Vera rejects the CDN. |
| Exact text of the no-subscription `errors` string; the `external_id` response field | Observe in a test send; do not code against the text. |
| `http://localhost:8888` as a Site URL in the localhost app | Try in the dashboard. |
| Whether the DPA covers Free-plan accounts | Owner asks OneSignal; read https://onesignal.com/dpa in full. |
| Dashboard screens right after "New App/Website" | Owner follows the wizard; docs do not describe it. |

## Sources (all fetched 2026-12-09)
- https://documentation.onesignal.com/docs/en/web-push-setup
- https://documentation.onesignal.com/docs/en/web-sdk-setup
- https://documentation.onesignal.com/docs/en/web-push-custom-code-setup
- https://documentation.onesignal.com/docs/en/onesignal-service-worker
- https://documentation.onesignal.com/docs/en/web-push-for-ios
- https://documentation.onesignal.com/docs/en/web-sdk-reference
- https://documentation.onesignal.com/docs/en/permission-requests
- https://documentation.onesignal.com/docs/en/keys-and-ids
- https://documentation.onesignal.com/docs/en/apps-organizations
- https://documentation.onesignal.com/docs/en/identity-verification
- https://documentation.onesignal.com/reference/create-message
- https://documentation.onesignal.com/reference/push-notification
- https://documentation.onesignal.com/reference/idempotent-notification-requests
- https://documentation.onesignal.com/reference/rate-limits
- https://documentation.onesignal.com/reference/rest-api-overview
- https://documentation.onesignal.com/docs/en/handling-personal-data
- https://documentation.onesignal.com/docs/en/data-collected-by-the-onesignal-sdk
- https://onesignal.com/pricing
- https://onesignal.com/dpa (search excerpt only)

Changed: 2026-12-09 first version.

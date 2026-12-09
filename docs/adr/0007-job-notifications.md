# 0007 v2.3 "Job notifications": two push alerts through OneSignal, decided by one `notify_begin` RPC

Status: proposed
Date: 2026-12-09, aligned the same day with Rafa's `docs/api/onesignal-notes.md`, Wren's `docs/design/flows/notifications.md` and D33 items 7 and 8. Author: software-architect (Theo). Needs: security-expert review (the RPC, both functions, the CSP lines, the keys), data-auth-engineer acceptance of the schema shape, owner acceptance. Design review done 2026-12-09: [docs/security/v2.3-review-notifications.md](../security/v2.3-review-notifications.md), approved with conditions NT-SEC-1 to NT-SEC-12. Folded in the same day: NT-SEC-1 (a), NT-SEC-3, NT-SEC-4 (b, c, e), NT-SEC-7, NT-SEC-8 (c), NT-SEC-9, NT-SEC-11. The other conditions bind the builders directly (see the review's Needs lines). Owner decision 1 (the CDN risk) recorded as D35, 2026-12-09; 03-architecture.md aligned the same day. Vera's N9 code review (§10 of the same file), folded into §5 on 2026-12-09: ruling 1 (NT-SEC-6 (g) amended), ruling 2 and N9-1 (`/app/start/`), ruling 3 (no `onesignal.com` in `connect-src`), ruling 4 and N9-6 (the dormant unregister step), N9-5 (NT-SEC-7 (a) amended), then N9-2 (path matching) and N9-7 (External ID guard, live-check point 11).

## Context

The owner gave the go-ahead for v2.3 on 2026-12-09 (D33): two push alerts, **assigned** and **done**, through OneSignal (D8), push only, each alert switchable per person, permission asked only after a tap, a minimal payload, test accounts only until the owner checks it on their own iPhone and Android. D33 (7) settles Wren's questions (a creator who has left counts as one who finished it; the switches are per account, the permission and the OneSignal link per device; no in-app banner). D33 (8) puts OneSignal Identity Verification in v2.3. Wren's flow (`docs/design/flows/notifications.md`) owns the screens and the alert text; Rafa's notes (`docs/api/onesignal-notes.md`) hold the OneSignal facts this ADR builds on.

Constraints:
- Static PWA plus Netlify Functions, no other servers (D2). Publishable key only; functions query Supabase **as the caller**; no secret key, no Edge Functions (D11, D17). Cross-household work goes through a single-purpose `security definer` RPC; the notify fan-out RPC is ADR 0002 §9 row b, accepted (D15).
- Clients only read tables; every write is an RPC with the fixed error vocabulary ([ADR 0005](0005-v2-job-board.md) §2). `chore_events` already records every transition with `actor_id` and `assignee_id` (ADR 0005 §1, §10 Q5).
- The `_begin` pattern from [ADR 0006](0006-find-pros-nearby.md) §2 and §4: the function validates, calls one RPC as the caller, and takes every server-trusted value from the RPC's result; `netlify/lib/pros-common.mjs` shows the order of checks, the `{ "error": code }` shape and the one-line log.
- Both code rate-limit rules on the main site are used (`/api/chat`, `/api/public-config`), so limits live in the database.
- Approve auto-publishes `main` (D23): migrations and keys first, then the front end. Dev overrides go only through `devBaseUrl()` (D26, D32).
- The `/app/*` CSP is `script-src 'self'` and `connect-src 'self'` plus the Supabase host. `worker-src` already allows `/push/onesignal/OneSignalSDKWorker.js` (`netlify.toml`). `/app/sw.js` passes cross-origin requests and `/api/*` straight to the network.
- No offline outbox: writes are refused offline (ADR 0005 §7).

OneSignal facts, from Rafa's notes and re-checked by me on 2026-12-09 against the live docs (via Firecrawl):
- [Create message](https://documentation.onesignal.com/reference/push-notification): `POST https://api.onesignal.com/notifications?c=push`, header `Authorization: Key <App API key>`; body `app_id`, `contents`, `headings`, `include_aliases: { "external_id": [...] }` (up to 20,000), `target_channel: "push"`, `url` (https), `ttl`, `web_push_topic`. **`idempotency_key`**: "Any RFC 9562 UUID … Valid for 30 days"; "If two requests arrive with the same key inside the 30-day window, only the first is sent". A 200 with no `id` and a string-array `errors` means no subscribed recipient; a 200 with an `id` can still list skipped recipients under `errors.invalid_aliases`. Retryable: 429, 5xx, timeouts; OneSignal's simple strategy waits **100 s** between attempts, with the same key ([rate limits](https://documentation.onesignal.com/reference/rate-limits); Rafa §2.6, §2.7). An app that delivers more than 10 times its subscribed count in 15 minutes is disabled (Rafa §1.8).
- [Custom code setup](https://documentation.onesignal.com/docs/en/web-push-custom-code-setup): the SDK is loaded from `https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js`; the worker file is `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js")`; a subdirectory worker needs `serviceWorkerPath: "push/onesignal/OneSignalSDKWorker.js"` and `serviceWorkerParam: { scope: "/push/onesignal/" }`.
- [Identity verification](https://documentation.onesignal.com/docs/en/identity-verification): generally available on Web SDK 160900+ (the CDN path serves it automatically). Free on every app. Without it, a client can call `login()` with **another** user's External ID. With it, the server signs an **ES256** JWT (`iss` = app ID, `exp` at most 1 hour ahead, `identity.external_id`) and the app passes it to `OneSignal.login(id, jwt)`. The private key is not the App API key. Create message keeps `Authorization: Key`.

## Decision

### 1. Who gets what (the rule the RPC implements)

| Alert | Source event (`chore_events`) | Recipient | Never sent when |
|---|---|---|---|
| `assigned` | `assigned`, or `created` with an `assignee_id` | the event's `assignee_id` | assignee = actor (claiming, or creating a job for yourself); the assignee is no longer the chore's assignee or no longer a member; their `push_assigned` is off |
| `done` | `done` | the chore's `created_by` | creator = actor, or the creator has left: then **every other current member** (D33 (1), D33 (7) Q1). **Never the actor** (Wren §2 row 12). Skipped for anyone with `push_done` off, and when the chore is no longer `done` (already checked or sent back) |

A one-member household auto-verifies (ADR 0005 §2), so `done` finds nobody and sends nothing.

### 2. Send path

```
Browser (after a successful create_chore with someone else as assignee, assign_chore to someone else, or complete_chore)
  └─ POST /api/notify {chore_id, event}   Bearer <user token>, fetch keepalive: true
       requireUser ─► kill switch ─► keys present ─► validate ─► db.rpc("notify_begin") as the caller
       ─► recipients from the RPC only ─► POST api.onesignal.com/notifications?c=push (Key <REST key>, idempotency_key from the RPC)
```

**`netlify/functions/notify.mjs`**, `POST /api/notify`, `export default requireUser(handler)`. In this order (as `pros-common.mjs`):
1. `POST` only (405).
2. `NOTIFY_ENABLED === "false"` → 503 `unavailable`; no RPC, no OneSignal call. Unset means on (like `PROS_ENABLED`).
3. `ONESIGNAL_APP_ID` (a UUID) and `ONESIGNAL_REST_API_KEY` set, else 500 `server_error` with `reason: "not_configured"`, logged by name only. This runs before the RPC, so no event is claimed.
4. Body: JSON object, at most 1 KB; `chore_id` lower-case UUID; `event` is `"assigned"` or `"done"`. Any other field, `recipients` or `title` included, is ignored. Else 400 `bad_input`.
5. `db.rpc("notify_begin", { p_chore_id, p_event })` with a 5 s timeout (§3).
6. Empty `recipients` → 200 `{ "result": "ok" }`, the same body as a send (NT-SEC-4 (b)); why it was skipped goes only into the log's `skip` field.
7. **One** OneSignal call, 8 s timeout, no retry inside the function: OneSignal asks for 100 s between attempts, far past a 60 s function (Rafa §2.7). A timeout, 429 or 5xx is retried only by the browser's next-load retry below, with the **same** `idempotency_key`, so a late success is deduplicated.

**Payload** (every value from the RPC, never from the request):
```json
{ "app_id": "<ONESIGNAL_APP_ID>", "target_channel": "push",
  "include_aliases": { "external_id": ["<recipient uuid>", "..."] },
  "headings": { "en": "Ana gave you a job" },
  "contents": { "en": "Clean the gutters" },
  "url": "https://hearthlist.netlify.app/app/job/?id=<chore uuid>",
  "web_push_topic": "assigned:<chore uuid>", "ttl": 86400,
  "idempotency_key": "<uuid from notify_begin>" }
```
- **Text, Wren §9, built in the function from the RPC's `title` and `actor_name` only:**

  | Alert | `headings.en` | `contents.en` |
  |---|---|---|
  | `assigned` | `{Name} gave you a job` | `{Job title}` |
  | `done` | `{Name} finished a job` | `{Job title}. Review it.` |

  `{Name}` is the actor's display name, or `Someone` when it is missing. `{Job title}` is cut at **100** Unicode code points, at a word boundary where one exists, ending with "…" when cut. Whitespace runs are collapsed. `{` and `}` are removed from the title and the name, because OneSignal supports Liquid personalisation and a title like `{{ ... }}` must not become a template (whether `contents` is rendered as Liquid is unverified; removing the braces is cheap either way). The same text goes to every recipient. The client never sends text.
- `url` is built from the site's own `URL` env value (https only) plus `/app/job/?id=`; the job page already reads `?id=` and is a precached shell page.
- **Collapse by job and kind** (Wren §3, §9): `web_push_topic` = `assigned:{chore id}` or `done:{chore id}`, so a newer alert replaces the older one on the device (it also dampens assign and unassign toggling). Replacement on iOS is unverified (live check); `collapse_id` is the documented alternative if `web_push_topic` misbehaves.
- **One request per event, every recipient in it**, with one key per event. Rafa's notes suggest one request per recipient with a key per job, event and recipient; for at most 7 recipients one request is simpler and equally idempotent, because the recipient set is fixed when the event is claimed (§3).
- No `data`, images, notes, room, household name, ZIP, email or other identifiers. External IDs are opaque Supabase UUIDs (D8).

**`netlify/functions/notify-token.mjs`**, `POST /api/notify/token` (Rafa's notes call it `/api/push-token`; this name groups it with `/api/notify`), `requireUser`. Identity Verification is in v2.3 (D33 (8)), and it is free on every OneSignal app, so nothing gates it on the plan. It returns `{ "token": "<jwt>", "expires_in": 3600 }` for **the caller's own UUID** (from the guard, never from input). ES256 signed with `node:crypto` (`crypto.sign` with `dsaEncoding: "ieee-p1363"`; no new dependency), claims `iss` = app ID, `exp` = now + 3600, `identity.external_id` = caller. Kill switch → 503; `ONESIGNAL_IDV_PRIVATE_KEY` unset or unparseable → 500 `not_configured` (fail closed: the app then does not call `login`). No RPC: identity is the guard's. One guard per file keeps T-GUARD simple.

**When the browser never calls `/api/notify`** (closed, or the network dropped right after the RPC). We will **retry once on the next load**, bounded by the same window, and accept loss after that:
- The call uses `fetch(..., { keepalive: true })`, so closing the app right after tapping Done still sends it. Nothing on screen reports the alert (D33 (7) Q8: no banner).
- Before the call, the app adds `{ chore_id, event, at }` to `localStorage` key `hl.data.notify.pending.v1` (at most 10 entries). It removes the entry on any HTTP answer except 502, 504 or a network failure. On the next app load or `online` event it re-sends entries younger than 10 minutes, once, then drops them. This is also the retry for OneSignal's 429 and 5xx (step 7). The `hl.data.` prefix means the existing sign-out cleanup clears it.
- This is safe because the server is idempotent (§3): a re-send for an already-claimed event reuses the same OneSignal key. After 10 minutes the RPC answers `no_event`; a late "assigned" alert is worse than none.
- Rejected: a server-side sweep (needs Cron and a machine hook for a two-person alert), and accepting every loss (closing the app after Done is the common case).

### 3. `notify_begin(p_chore_id uuid, p_event text) returns jsonb` (data-auth-engineer)

`security definer`, `search_path = ''`, schema-qualified names, `auth.uid()` required, execute revoked from `public` and `anon`, granted to `authenticated`. It **returns** `{ ok: false, error }` instead of raising (as `pro_search_begin`), except `bad_input` for an unknown `p_event`, which raises.

1. Find the chore; the caller must be a current member of its household, else `not_found` (one answer for "missing" and "not yours").
2. **The event:** the newest `chore_events` row for this chore whose kind maps to `p_event` (§1). It must have `actor_id = (select auth.uid())` (in SQL, never a parameter) and `created_at > now() - interval '10 minutes'`, else `no_event`. The browser never names the event, the recipients or the text. **Steps 1 and 2 take no lock** (NT-SEC-4 (e)): a member hammering `/api/notify` with no event never locks anything. Only past step 2 does the RPC lock the household row (ADR 0006 lock order), so the counts in step 4 are exact.
3. **Idempotency:** `private.notify_sends` is keyed by `event_id`. If a row exists: while `attempts < 3` and it is younger than 10 minutes, increment `attempts` and return the **same** `idempotency_key` and recipients (OneSignal then sends at most once); otherwise return `{ ok: true, recipients: [], skip: "already_sent" }`.
4. **Limits** (new claims with at least one recipient only; NT-SEC-4 (c)). The numbers may be tuned by Theo and the owner; the caps may not be removed.
   - **Per actor: 20 per rolling hour and 30 per rolling 24 hours**, so one member can't use up the household's allowance.
   - **Per household: 60 per rolling 24 hours.**
   - Over any of these → `{ ok: false, error: "rate_limited", retry_after_seconds }`.
   - **Per recipient: at most 10 alerts per rolling hour from their household.** A recipient over it is dropped **silently** (`skip: "recipient_limit"`), never a 429 that names someone.
5. **Recipients** per §1, from `household_members` and the chore as they are now, minus opt-outs in `notification_prefs` and anyone over the per-recipient cap. On a retry (step 3) the stored recipients are **intersected with current members**, never widened (NT-SEC-4 (a), Ada).
6. Insert the claim row (also when nobody is left, so the event is settled), delete the household's rows older than 2 days, and return `{ ok: true, recipients, idempotency_key, title, actor_name }`, or `{ ok: true, recipients: [], skip }` with `skip` one of `self`, `stale`, `no_recipients` (this includes everyone opted out: there is no `opted_out` reason, NT-SEC-4 (b)), `recipient_limit`, `already_sent`. `actor_name` is the actor's `household_members.display_name`.

The RPC is callable from the browser too. It reveals recipients' UUIDs, a title and a display name that the caller's household can already read, **and**, to a member calling it right after a real event of her own, whether another member has that alert switched off. That signal can't be hidden from a caller-token design, so it is kept small (Vera NT-SEC-4 (b): no `opted_out` skip reason, one 200 body from `/api/notify`).

### 4. Data (one additive migration, after `20261209110000`)

- **`public.notification_prefs`**, **per account** (D33 (7) Q2: the two switches follow the person to every device; the permission and the OneSignal link stay per device): `user_id uuid pk → auth.users on delete cascade`, `push_assigned boolean not null default true`, `push_done boolean not null default true`, `updated_at timestamptz`. RLS: select own row; `select` grant only. **No row means both on.** The device-level opt-in (the tap) is the real consent; these switch each alert off. The 03 §7 columns (email, SMS, quiet hours) come with reminders, by their own ADR.
- **`set_notification_prefs(p_push_assigned boolean, p_push_done boolean)`**: upsert of the caller's own row; nulls refused (`bad_input`).
- **`private.notify_sends`** (not exposed): `event_id bigint pk → public.chore_events(id) on delete cascade`, `household_id uuid`, `actor_id uuid`, `kind text`, `recipients uuid[]`, `idempotency_key uuid not null default gen_random_uuid()`, `attempts smallint`, `claimed_at timestamptz`. It is the idempotency record, the rate-limit counter and the "cursor" in one table. Rows live 2 days. `chore_events` stays append-only.
- `site/app/js/data/`: `getNotificationPrefs()`, `setNotificationPrefs()`.

### 5. OneSignal in the app (mobile-pwa-expert)

- **SDK source: OneSignal's CDN**, `https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js`, not vendored. Vera accepted this as a residual risk the owner must accept in writing (NT-SEC-1 (d)); **the owner accepted it on 2026-12-09 (D35)**, on her terms: the CSP source is **path-scoped** to `https://cdn.onesignal.com/sdks/web/v16/`, never the bare host, and never `'unsafe-inline'`, `'unsafe-eval'`, `'strict-dynamic'`, `https:` or `*` (NT-SEC-1 (a)). Reasons: it is the only loading OneSignal documents for custom code; the worker file imports from the same CDN anyway; identity verification needs 160900+, which the CDN path keeps current; and a vendored loader that still fetches code from the CDN would be false assurance (whether the v16 page bundle loads further chunks is **unverified**; Rafa checks). The cost: a third-party script runs on the app's origin and could read the Supabase session in `localStorage`. To narrow that, the SDK is **loaded only** when something that can ask for permission is on screen (the Account "Notifications" section, or one of Wren's two offer cards on Job detail, N1a and N1b, after its eligibility checks pass), or at boot on a device where this person has turned notifications on, or where the logout marker below is set. It **never** loads on `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/**`, `/app/join/` or `/app/start/` (NT-SEC-1 (c); `/app/start/` added by Vera's N9 ruling 2 and N9-1, because its join view takes an invite code). `push.mjs` keeps these in `NO_SDK_PATHS`, with a unit test, and checks them even on a device that carries `hl.push.linked` or an opt-in. **Path matching (N9-2, before push):** `onThisPath` lower-cases the pathname and adds a trailing `/` when it is missing before comparing, so `/app/login` and `/app/login/` both count as a sign-in page. Whether Netlify serves the no-slash form with a 200 or a 301 is unverified, so the JS and the headers must each hold on their own; Quinn's T-NT-10 requests every no-slash path and passes on a 301 to the slash form or on a CSP with no OneSignal source. People who are never offered and never opt in never load it. Self-hosting is not documented (Rafa §3.2). The CDN path is accepted (NT-SEC-1, D35); Vera still reviews the exact `netlify.toml` diff that adds it.
- **Worker: separate scope, as D8.** `site/push/onesignal/OneSignalSDKWorker.js` (one line, the CDN `importScripts`), `serviceWorkerPath: "push/onesignal/OneSignalSDKWorker.js"`, `serviceWorkerParam: { scope: "/push/onesignal/" }`. `/app/sw.js` stays ours and unchanged apart from precaching the new modules and a version bump. **Fallbacks, in this order, only if the iPhone check fails (points 1 to 4 below); no builder switches on their own** (NT-SEC-3, Vera's veto):
  1. **A nested scope inside the manifest scope:** `site/app/push/onesignal/OneSignalSDKWorker.js` (the same one line), `serviceWorkerPath: "app/push/onesignal/OneSignalSDKWorker.js"`, scope `/app/push/onesignal/`. OneSignal's code stays out of our worker, and the scope sits inside `/app/`. It needs: `worker-src` changed to that URL in both header blocks, `site/app/push/**` on the A52 never-console-writable list, the `/push/onesignal/*` header block moved to the new path, and Vera's review of the diff. Whether iOS keeps two registrations for one Home Screen app is unverified, so the iPhone check runs again.
  2. **Only if 1 fails: the combined worker** (one `importScripts` of the exact v16 `OneSignalSDK.sw.js` at the top of `/app/sw.js`, scope `/app/`). This needs a **new owner decision amending D8**, stating that every app user, not only those who opt in, would then run OneSignal's code in the worker that also serves the sign-in pages, plus Vera's review of the exact `/app/sw.js` diff. Then the `/push/onesignal/` entry leaves `worker-src`, and the old worker file is replaced by one that unregisters itself.
- **The iPhone check must confirm**, in a Home Screen app opened from its icon (iOS 16.4 or later, and the current iOS): (1) the permission prompt appears from the tap; (2) the device shows in OneSignal with the External ID; (3) an alert arrives with the app closed and the phone locked; (4) **tapping it opens `/app/job/?id=` inside the Home Screen app**, not in Safari (the click is handled by a worker whose scope is outside the manifest scope `/app/`); (5) still subscribed after the app is killed and reopened; (6) after Log out, nothing arrives. Added by Vera's N9 review (§10): (9) after **Turn off on this device** and after sign-out, look in DevTools, Application, Local Storage for a value starting `eyJ` under OneSignal's keys, and record the result in `docs/qa/` (ruling 1); (10) on a device that is still linked, `/app/start/` and `/app/login` (no slash) make no request to `cdn.onesignal.com`; (11) whether `OneSignal.User.externalId` is defined in v16 (N9-7); (12) after `NOTIFY_ENABLED=false`, the `/push/onesignal/` registration is gone (N9-6). Points 9 to 12 do not start the fallback order. Android (Chrome, installed) repeats (1) to (6). Any failure in (1) to (4) on iPhone starts the fallback order above, at step 1.
- **Init**, from our own module (the docs' inline snippet would break `script-src 'self'`): `OneSignal.init({ appId, serviceWorkerPath, serviceWorkerParam, autoResubscribe: true, promptOptions: { slidedown: { prompts: [{ type: "push", autoPrompt: false }] } }, welcomeNotification: { disable: true } })`, no `notifyButton` (Rafa §3.3; `autoPrompt`'s default is undocumented, so it is set explicitly and a fresh-profile test proves no prompt before the tap). The worker must show every push it receives: Safari revokes permission otherwise (Rafa §0.6); OneSignal's worker does, and the fallback must keep its `push` handler in charge.
- **Ask only from a tap**: the button on an offer card or in the Account "Notifications" section (Wren §4). The SDK is already initialised when the card or section is shown, so the tap handler calls `OneSignal.Notifications.requestPermission()` first, before any other `await` (never `Notification.requestPermission()`, which skips the OneSignal subscription); awaiting a script load or a token first could lose the user gesture on iOS. On iOS outside a Home Screen app, Wren's "Add to Home Screen first" variant shows instead and asks nothing.
- **Identity:** after permission, `POST /api/notify/token`, then `OneSignal.login(userId, token)`. **Our code keeps the token in memory only**: it hands it to the SDK and never writes it to our storage, logs it or wraps it in anything that copies it elsewhere. The SDK keeps its own copy in `localStorage`, keyed by External ID (OneSignal's IDV page as Nico read it on 2026-12-09; not re-checked by Vera). **That copy is accepted** (Vera's N9 ruling 1, amending NT-SEC-6 (g)) because the token's `exp` stays at most 1 hour (3540 s, test T-NT-8). Anything that can read that copy already runs on the app origin, so it can read the Supabase refresh token next to it and get a new token from `/api/notify/token`. If live-check point 9 shows the copy survives logout, nothing changes now, but the storage disclosure (NT-SEC-8 (b)) mentions it. The token is requested, and `login` called, again on `SIGNED_IN` (`auth.onAuthChange`) on an opted-in device, and on the SDK's `userJwtInvalidated` event. **Logout that survives a missing SDK (NT-SEC-7):**
  - The push module keeps a device marker **outside `hl.data.`**: `localStorage` `hl.push.linked = "1"`, holding no user id. It is set **before** `OneSignal.login()` is called and cleared only after `OneSignal.logout()` resolves (NT-SEC-7 (a) as amended by Vera's N9-5). If `login()` fails after the SDK has already stored the External ID, the device must still carry the marker so the next person's boot logs it out; a marker set when nothing got linked costs only one harmless `logout()`.
  - **Sign-out** (`auth.registerSignOutCleanup`, which also runs when another tab signs out) never relies on an `hl.data.` key or on cleanup order: if the marker is set, it loads the SDK, calls `logout()`, then clears the marker. If that fails (offline, CDN down), the marker stays.
  - **At every boot, before any `login()`:** if the marker is set and nobody is signed in, or the signed-in person has no opt-in on this device, load the SDK, `logout()`, clear the marker. If the person is opted in, compare the SDK's current External ID with `auth.getUserId()`; on a mismatch, `logout()` first, then `login(id, token)`. **If the External ID can't be read (N9-7):** `reconcile()` reads `OneSignal.User.externalId`, which is unverified in v16. When it is missing, it is treated as a mismatch: log out, then log in. That fails safe, but costs one token call and one `login` per page load. Live-check point 11 records whether it is defined; if it isn't, Juno reads the External ID through the SDK's documented API instead, before real households.
  - Wren's **Turn off on this device** uses the same path. With Identity Verification on, logout disables the device's subscription, and a later `login` with a token restores it without a new system prompt.
  - With the kill switch on (`onesignalAppId: null`) the SDK can't be initialised, so a pending logout waits. That is acceptable: nothing is sent while the switch is off.
  - **Dormant unregister step (N9-6, Vera's N9 ruling 4; before real households):** when a successful `/api/public-config` answer has `onesignalAppId: null`, the app calls `navigator.serviceWorker.getRegistrations()` and unregisters every registration whose `scope` is exactly `https://<this origin>/push/onesignal/`. It never touches the `/app/` registration and leaves `hl.push.linked` alone, so the pending logout still runs when the switch is back on. Unregistering also ends the push subscription, so nothing arrives in the meantime. Why: a worker whose scope has no page updates only when a page registers it again or when a push arrives more than 24 hours after its last check. A replacement worker file on its own could take a day or more to reach phones during an incident, so the step has to be on phones before one. Unit test with a fake `serviceWorker`; Nico adds it to the hard-stop runbook §3.
  - **No auth-module change is needed.**
- **App ID:** `GET /api/public-config` gains `onesignalAppId`: the value when `ONESIGNAL_APP_ID` is a UUID and `NOTIFY_ENABLED` is not `"false"`, else `null`. With `null`, the app shows no Notifications section and no card (Wren §2 row 8). Nothing is committed.
- Modules: **`site/app/js/core/push.mjs`** (SDK loader, init, permission, login, logout and the marker; the loader is injectable so tests can stub it). It sits in `js/core/`, which is never console-writable, because it decides which third-party script runs on the origin, and it is the **only** file under `site/app/js/` that may contain `cdn.onesignal.com` (a static test, NT-SEC-11). `site/app/js/lib/notify-api.mjs` (`/api/notify` with keepalive and the pending list) stays in `js/lib/`.

**CSP changes** (netlify-engineer, Vera reviews; NT-SEC-9 replaces my first "Report-Only first" plan, which could not work: while the enforced policy blocks the SDK, nothing runs for a Report-Only header to observe). No OneSignal page lists its hosts (Rafa §3.7), so:
1. **Ship the enforced minimal candidate** on production during the test-accounts phase (D21):
   - `/app/*`: `script-src 'self' https://cdn.onesignal.com/sdks/web/v16/`; `connect-src` adds `https://api.onesignal.com`. `img-src` unchanged. `worker-src` stays exactly the two full worker URLs, `https://hearthlist.netlify.app/app/sw.js` and `https://hearthlist.netlify.app/push/onesignal/OneSignalSDKWorker.js`, on `/*` and `/app/*`. The `/push/onesignal/*` block sets no `worker-src` of its own, so it gets both URLs through `/*` (NT-SEC-2 (d) as amended by Vera's re-check, end of review §10).
   - New block `/push/onesignal/*`: `Content-Security-Policy = "default-src 'none'; script-src https://cdn.onesignal.com/sdks/web/v16/; connect-src https://api.onesignal.com"` and `Cache-Control = "no-cache"`, so worker updates reach phones. No `Service-Worker-Allowed` header anywhere.
   - **Sign-in pages keep the CSP without OneSignal:** header blocks for `/app/login/*`, `/app/signup/*`, `/app/forgot/*`, `/app/reset/*`, `/app/auth/*`, `/app/join/`, `/app/join/*`, `/app/start/` and `/app/start/*` (N9-1) carry today's `/app/*` policy with no OneSignal source, and their `worker-src` lists **only** `https://hearthlist.netlify.app/app/sw.js` (NT-SEC-2 (d) as amended). That is narrower, so the subset rule still holds under any merge outcome, and nothing on those pages registers the push worker. `worker-src` governs only registrations made from that page, so existing registrations' push events, update checks, `getRegistrations()` and `unregister()` (logout, N9-6) are unaffected. Quinn's T-NT-10 asserts exactly this. Whatever Netlify's merge does, the stricter policy wins; a post-deploy test checks the effective headers on each path.
2. **Run it on devices:** desktop Chrome, an installed Android Chrome app and the iPhone Home Screen app. Exercise init, the token and `login`, the prompt, subscribing, a received push and a tap. Read **both** the page console and the worker console for "Refused to …" lines.
3. **Add a host or path only after Vera's review**, for the exact host and directive in the violation. A violation that doesn't break subscribing or delivery stays blocked. **`https://onesignal.com` stays out of `connect-src`**, on `/app/*` and in the worker's own policy (Vera's N9 ruling 3): no code path, OneSignal page we hold or test shows it is needed. It is added only if the device run shows a "Refused to connect" line naming that exact host **and** subscribing or delivery breaks, and then only after Vera sees that console line. Report-Only may only trial a **narrower** policy, never discover hosts. No `report-uri` or `report-to` (reports would carry job URLs).

The nested-scope fallback (step 1 above) moves the `/push/onesignal/*` block to `/app/push/onesignal/*`. The combined worker would need no extra host, since `/app/sw.js` gets the `/app/*` policy, but it needs the owner decision first.

### 6. Environment variables (main site only; never on the console site)

| Name | Secret? | Contexts | Notes |
|---|---|---|---|
| `ONESIGNAL_APP_ID` | no | Production | returned by public-config; previews get no push (Site URL and CSP name production only) |
| `ONESIGNAL_REST_API_KEY` | yes | **Production only** | read only by `notify.mjs`; never logged |
| `ONESIGNAL_IDV_PRIVATE_KEY` | yes | **Production only** | the identity-verification PEM, base64-encoded (OneSignal warns that env systems strip newlines); read only by `notify-token.mjs` |
| `NOTIFY_ENABLED` | no | optional | only `"false"` turns both functions off and hides the opt-in |
| `DEV_ONESIGNAL_URL` | no | **never set in Netlify** | fourth `devBaseUrl()` name (amends D26 after D32); the client defaults to `https://api.onesignal.com`; the mock runs on `127.0.0.1:54334` |

### 7. Errors and logging

`{ "error": code }`, plus `retry_after_seconds` and `Retry-After` on 429. Headers as `pros-common.mjs`: `no-store`, `nosniff`, `noindex`.

| Status | Code | When | Browser |
|---|---|---|---|
| 200 | `{ "result": "ok" }` (one body for every non-error outcome, NT-SEC-4 (b)) | sent; or nothing to send for any reason, including OneSignal's "no subscribed recipients" | drop the pending entry |
| 400 | `bad_input` | validation | drop (client bug) |
| 401 / 403 | `unauthorized` / `forbidden` | guard | drop |
| 404 | `not_found` | no such job, or not your household | drop |
| 409 | `no_event` | no matching event by you in the last 10 minutes | drop |
| 429 | `rate_limited` | §3 limits | drop; no retry |
| 503 | `unavailable` | kill switch | drop |
| 502 | `upstream_error` | OneSignal 429 or 5xx (retryable), another 4xx except 401/403, or an unreadable body; logged with `onesignal_http` | keep for the next-load retry (harmless for a non-retryable 4xx: the same key, and the attempt cap in §3) |
| 504 | `upstream_timeout` | the 8 s OneSignal timeout passed | keep for the next-load retry |
| 500 | `server_error` | `not_configured`; RPC error; OneSignal 401/403 (logged `onesignal_auth`: our key, not her problem) | drop |

Nothing in the UI reports a failed alert: the job change itself succeeded and is shown. One log line per request: `fn`, `rid`, `status`, `ms`, `event` (`assigned` or `done`), `recipients` (a count), `onesignal_http`, `reason` or `skip`. The `skip` value lives only in the log, never in the response. **Never** a chore id, user or household id, recipient UUIDs, the title, a name, the idempotency key, OneSignal's notification id or its `errors` content (it can list external IDs). `notify-token` logs `fn`, `rid`, `status`, `ms`, `reason` only, never the token.

### 8. Threats

| Threat | Control |
|---|---|
| **Spam by calling `/api/notify` repeatedly** | An alert needs a real event by the caller within 10 minutes; each event is claimed once and has one OneSignal key (at most 3 attempts, all deduplicated by OneSignal); new events are capped per person (20 an hour, 30 a day) and per household (60 a day), and each person receives at most 10 an hour; `web_push_topic` collapses repeats on the device. The caps also keep a bug loop far from OneSignal's "10 times the subscribers in 15 minutes" app-disable rule. Making events means real transitions, visible in History. Wasted invocations are bounded by the guard and show in Netlify usage. |
| **Notifying non-members** | Recipients come only from the RPC: current `household_members` of the chore's household, never from the request. The second door is OneSignal itself: without identity verification anyone, such as a partner who moved out and knows a UUID, can call `OneSignal.login(<uuid>)` in their own browser and receive that person's alerts. So **we will turn on Identity Verification** (`/api/notify/token`, D33 (8)). It is built in v2.3 and switched on in the OneSignal dashboard before the owner's live check. If the live check shows it can't work in v2.3, push stays on test accounts and **no real household gets push until it is on** (with D21). |
| **Titles going to OneSignal** | OneSignal receives the title (cut at 100 characters), the actor's display name, a job URL and recipient UUIDs, and keeps them in its message history. Nothing else is sent. OneSignal deletes API-sent messages about 30 days after delivery and keeps device data (and, outside the EU and UK, the IP address) (Rafa §4). **The Free plan has no DPA** (Rafa §4): the Privacy Policy must name OneSignal, say what it receives, and claim no DPA until the owner confirms one. **The owner writes that text; agents don't write legal text** (as D31 item 4). Wren's explainer (NT-04) says that a lock screen shows a name and a job title. |
| **Key leak** | REST key: someone could send any text and link to every subscriber "from Hearthlist". It is Production-only, main site only, read by one module, never logged. Stop: set `NOTIFY_ENABLED=false` and redeploy, rotate the App API key in OneSignal (Keys & IDs), set the new value, redeploy. IDV private key: someone could log into anyone's External ID. Stop: generate new identity-verification keys in OneSignal, set the new value, redeploy. Both appear in the secret-pattern scan list (Vera). The App API key's IP allowlist stays empty (Netlify has no fixed egress IP; Rafa §1.7). The OneSignal organization uses 2-step verification. |

### 9. Testing hooks

- **Mock OneSignal** (Quinn): `tests/mocks/onesignal.mjs` on `127.0.0.1:54334`, `POST /notifications?c=push`. It requires `Authorization: Key <dummy>` and **rejects any body outside §2**: other targeting fields, `data`, images, a non-https `url`, a `url` not under `/app/job/?id=`, a missing or non-UUID `idempotency_key`. It records requests (never the key), returns the same id for a repeated key, and can be scripted to return 200 with `errors` (no subscribers), 400, 401, 429, 500, bad JSON and a 6 s delay. Local runs set `DEV_ONESIGNAL_URL=http://127.0.0.1:54334` with `CONTEXT=dev`.
- **Function tests** (Rafa, `tests/functions/notify*.test.mjs`): every row of §7; one identical 200 body for sent, opted out and no device (Vera T-NT-6); the kill switch and `not_configured` run before the RPC; a `recipients` or `title` in the body changes nothing; the payload equals §2 (Wren's two texts, `Someone`, the 100-code-point cut at a word boundary, braces removed, the collapse topic); exactly one OneSignal call per request, never a retry inside the function; captured logs contain no UUID pattern, fixture title or fixture name; `guardInfo(mod.default).kind === "user"` for both files; each file reads only its listed env vars; the token verifies against the matching public key, with `alg ES256`, `iss` = app ID, `identity.external_id` = the caller, `exp` at most now + 3600.
- **Database tests** (Ada): allow and deny for `notify_begin` and `set_notification_prefs`; non-member → `not_found`; another member's event, or one older than 10 minutes → `no_event`; claim and create-for-self → `skip: self`; `done` to the creator, to the other members when the creator completed it or has left; opt-outs removed; unassigned since → `stale`; a repeat returns the same key, then `already_sent` after 3 attempts; every cap exact under two concurrent callers, the per-recipient cap silent; an all-opted-out event returns `skip: "no_recipients"`, never `opted_out`; no lock taken when there is no event; `private.notify_sends` not readable; a client insert into `notification_prefs` refused.
- **End to end** (Quinn, two browser contexts, mocks; the OneSignal SDK stubbed with `page.route("https://cdn.onesignal.com/**")`): A assigns B → exactly one mock request to `[B]`; B completes → A; A completes her own job → B; B turns the Done switch off on one device and it stays off on her second context (per account) → no request; "Turn off on this device" calls `logout`; going offline right after the RPC, then reloading within 10 minutes → one request with one distinct key; no prompt before a tap in a fresh profile; no CSP violation; axe clean on the Notifications section and both offer cards. Wren's §15 scenarios are the full list.
- **Owner's live check** (production, test accounts, D33 item 5): §5's six iPhone points and the same on Android or desktop Chrome, plus one assign and one done between two test accounts on two devices, and Log out stops alerts.

### 10. Task split

| Card | Owner | Output | Depends on |
|---|---|---|---|
| N1 | Ada | migration §4 with `notify_begin`, `set_notification_prefs`, `private.notify_sends`; `js/data/` additions; `docs/api/data-job-board.md` section; DB tests | ADR accepted |
| N2 | Iris | `DEV_ONESIGNAL_URL` in `DEV_NAMES`, with tests | D26 amendment |
| N3 | Rafa | `netlify/lib/onesignal.mjs`, `notify.mjs`, `notify-token.mjs`, `onesignalAppId` in public-config, `docs/api/notify.md`, function tests | N1 names, N2 |
| N4 | Wren | done: `docs/design/flows/notifications.md`; confirm §2's text and the collapse key match her §9 | this ADR |
| N5 | Sable | visual spec: Notifications section, the two offer cards, the Done-job layout (Photos above Details) | N4 |
| N6 | Juno | `site/app/js/core/push.mjs` (NT-SEC-11), `site/app/js/lib/notify-api.mjs`, the logout marker (NT-SEC-7), calls after the three RPCs, the Account section, the offer cards and job-screen lines per Wren, `site/push/onesignal/OneSignalSDKWorker.js`, sw.js precache and version | N1, N3, N4, N5 |
| N7 | Nico | the enforced minimal CSP, the device-console run with Quinn and the owner, and the sign-in page blocks (§5, NT-SEC-9), the `/push/onesignal/*` block, env vars §6 in `docs/deployment-netlify.md` and the README, owner runbook §11 | this ADR |
| N8 | Quinn | mock, e2e, live-check script | N3 |
| N9 | Vera | review of N1, N3, N6, N7 and the key setup, before any push | N1 to N8 |

Order on `main` (D23): migration (dev, then production), keys and IDV keys in Netlify, front end, then the IDV toggle in OneSignal, then the owner's live check.

### 11. Owner setup facts (Rafa's §1 has the clicks; Rafa and Nico confirm each before the owner's runbook)

1. Create a OneSignal app, Web platform, **Custom Code**; Site URL exactly `https://hearthlist.netlify.app`; a 256×256 default icon (Sable); no Safari `.p12` certificate; Auto Resubscribe on; no permission prompt configured in the dashboard. Localhost needs a separate app; our tests use the mock instead, so it is optional.
2. Settings, Keys & IDs: the App ID, and an **App API key** (`os_v2_app_…`, shown once; not an Organization key, not the legacy REST key); IP allowlist empty; rotation by adding a new key and revoking the old.
3. Identity verification: Generate New Keys; download the PEM; the toggle is turned on only after the app sends tokens (the docs' order).
4. Free plan (Rafa §1.8): 10,000 subscribers per send, 150 create requests a second, 30 days of reporting. Still to confirm in a test send: that `idempotency_key`, `web_push_topic` and `ttl` are honoured on Free.
5. No DPA on Free (Rafa §4): the owner decides whether a DPA is needed before real households.
6. The exact hosts the v16 page SDK and worker contact, by the device-console run on the enforced minimal CSP (§5, NT-SEC-9), and whether the page bundle loads more code from the CDN.
7. Whether `contents` and `headings` are rendered as Liquid templates.
8. The iOS 26 note on how Home Screen sites open (flagged in `docs/02-pwa-installability.md`), and whether a notification click from the `/push/onesignal/` worker opens the Home Screen app.
9. 2-step verification on the OneSignal account; who else has dashboard access.

## Consequences

- **Easier:** recipients, eligibility, idempotency and limits are decided in one RPC as the caller, in the same style as ADR 0005 and 0006; the browser sends only a job id and an event name. No Cron, no machine hook, no new Supabase secret.
- **Easier:** at-most-once per event comes from one key minted by the database and honoured by OneSignal, so retries anywhere are safe.
- **Harder:** two new functions, one RPC, one table and two secrets for Vera to review. Identity verification adds a token round trip at login and a key to rotate.
- **Harder:** an alert depends on the browser calling `/api/notify`. A phone that loses signal right after the change and isn't reopened within 10 minutes sends nothing; so does an alert whose one OneSignal attempt hit a 429 or 5xx with no retry inside 10 minutes. Accepted.
- **Riskier:** a third-party script from OneSignal's CDN now runs on the app origin, which holds the Supabase session, refresh token included, in `localStorage`; the worker every opted-in phone installs has the same reach. Narrowed by loading it only where push is offered or on, never on sign-in pages, and by a path-scoped `script-src`. Not removed: the owner accepted it in writing on 2026-12-09 (D35, NT-SEC-1 (d)).
- **Riskier:** job titles and display names leave our systems for OneSignal and appear on lock screens. The Privacy Policy and one line of UI copy must say so.
- **Riskier:** iOS behaviour with a worker outside the manifest scope is unverified. The first fallback (a nested scope) keeps OneSignal out of our worker; only the second changes `/app/sw.js`, and that needs a new owner decision.
- **Cost:** OneSignal Free plan limits (to verify, §11.4); about one or two function invocations per assign or complete.
- **Follow-ups:** when delete-my-account ships (D15 row g), it also deletes the person's OneSignal user by External ID, and the app offers the same as "remove this account's alerts from every device" (NT-SEC-8 (c); Rafa and Ada then). 03 §2, §5 to §8, §11 updated with this ADR (Theo); the `notifications` skill's payload link `/app/jobs/<id>` should read `/app/job/?id=`, the `api-integration` skill's "retry 429/5xx with backoff, max 3" needs a OneSignal exception, and the OneSignal knowledge note is out of date per Rafa §0 (agent-builder); G2's "creator notified" and "push on installed Android and iPhone" items are met by v2.3 with the owner's live check, but email fallback, reminders and quiet hours stay open.

## Alternatives

- **Database webhook or trigger → `pg_net` → a machine hook.** No dependence on the browser, but it needs a signed hook, a Vault key and `pg_net` on every transition for a two-person alert. Rejected for v2.3; reminders will build that path, and alerts can move onto it later.
- **`notified_at` on `chore_events`.** Rejected: it makes the event log mutable and gives no place for the key, attempts or counts.
- **Recipients computed in the function from tables read as the caller.** RLS lets a member read `household_members`, but not other people's prefs. It would also split the rule between SQL and JS. Rejected.
- **Retry inside the function** (the `api-integration` skill's backoff). Rejected: OneSignal asks for 100 s between attempts.
- **Vendored SDK.** No third-party host in `script-src`, but it is undocumented by OneSignal, may still pull chunks from the CDN, and goes stale on security fixes and identity-verification versions. Revisit if OneSignal documents self-hosting.
- **Combined worker in `/app/sw.js` from the start.** One registration, but OneSignal's code then runs in our worker and every OneSignal change touches a never-console-writable file. Kept as the fallback (D8).
- **No Identity Verification.** One function and one secret fewer, but any device could take over a member's alerts by UUID. Rejected (D33 (8)).
- **Email fallback now.** Deferred by D33 (Resend comes later).

## Owner decisions

Already decided: Identity Verification in v2.3 (D33 (8)); Wren's Q1, Q2 and Q8 (D33 (7)).
1. **CDN SDK risk: accepted (D35, 2026-12-09).** The owner answered "Accept" in Vera's NT-SEC-1 (d) words: OneSignal's CDN can run code on the app origin for everyone who turns on notifications or is shown the offer; that code could read their Hearthlist login, refresh token included, and the CSP cannot stop it sending that elsewhere; the worker every opted-in phone installs has the same reach through the app's offline cache. The acceptance holds only with the other NT-SEC-1 safeguards in place: the path-scoped `script-src` (`/sdks/web/v16/`), one loader (`site/app/js/core/push.mjs`), no SDK on the sign-in or join pages, test accounts only until the owner's own-device check, and the hard-stop runbook. Dropping any of them reopens this decision.

Still open:
2. **Limits and window** (tunable, not removable): 10 minutes; per person 20 an hour and 30 a day; 60 per household a day; 10 received per person an hour. D34 records all five as orchestrator defaults until the owner changes them.
3. **Privacy Policy text** naming OneSignal and what it receives, with no DPA claimed: owner text, before real households.

## Sources

- [Rafa's OneSignal notes](../api/onesignal-notes.md); [Wren's flow](../design/flows/notifications.md) §2 to §5, §9, §14, §15.
- [docs/decisions.md](../decisions.md) D2, D8, D11, D15 row b, D17, D21, D23, D26, D31, D32, D33, D34, D35; [ADR 0002](0002-supabase-auth-and-roles.md) §9; [ADR 0005](0005-v2-job-board.md) §1, §2, §7, §10; [ADR 0006](0006-find-pros-nearby.md) §2, §4; [docs/api/data-job-board.md](../api/data-job-board.md); `netlify/lib/auth/`, `netlify/lib/pros-common.mjs`, `netlify/functions/public-config.mjs`, `site/app/sw.js`, `site/app/js/auth/index.js`, `netlify.toml`; `knowledge/api-integration-expert/docs/06-onesignal-web-push.md`; [ADR 0001 example](../../knowledge/software-architect/examples/01-adr-push-provider/0001-web-push-provider.md).
- OneSignal (checked 2026-12-09): [Create message](https://documentation.onesignal.com/reference/push-notification), [Rate limits](https://documentation.onesignal.com/reference/rate-limits) (via Rafa), [Custom code setup](https://documentation.onesignal.com/docs/en/web-push-custom-code-setup), [Identity verification](https://documentation.onesignal.com/docs/en/identity-verification), [Service worker](https://documentation.onesignal.com/docs/en/onesignal-service-worker) (via the knowledge note, 2026-12-07).
- Not verified here: the SDK's full host list and whether it loads more chunks; Liquid rendering of `contents`; `web_push_topic` on iOS; Free-plan feature limits; the iOS notification-click behaviour from a worker outside the manifest scope.

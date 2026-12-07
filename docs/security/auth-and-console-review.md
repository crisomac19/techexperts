# Security review: Supabase Auth and the super_admin console gate

Owner: security-expert (Vera). Date: 2026-12-07. Task card T3.
Status: **design review**. No code exists yet for login, profiles or the console. Every rule below is a build requirement, and each one needs a test (section 15).

Verdict:
- **Security review: approved for the Supabase Auth + `super_admin` design direction (email and password, Google, profiles with a locked role), subject to rules A1 to A40.**
- **Security review: approved for `docs/api/data-profiles.md`**, with two low changes (section 12b).
- **Blocked:** the single-origin console in ADR 0002 §6, and a console guard without MFA (the `function-auth-guard` skill as written).
- Production use of the Agent Console stays **vetoed** until V1 to V6 in section 14 are met and the tests in section 15 pass.

## 0. Scope, inputs and sources

The owner's goal (task card T3) replaces the console password with Supabase Auth: email and password (sign up, log in, log out, forgot password) and Continue with Google; a `profiles` table with a `role` column (default `user`) that people can read only for their own row and can never change; only `super_admin` opens the Agents page, chats with agents or approves; every Netlify Function checks the access token and the role on every request; only the project URL and the **publishable** key, never the secret key.

Read for this review:
- `knowledge/security-expert/docs/01` to `06` and `examples/01` to `03`. They cover OWASP sessions, CSRF, secrets, prompt injection, headers and GitHub tokens, but nothing on Supabase Auth. For Supabase I used the official docs below, fetched 2026-12-07.
- `docs/decisions.md` (D3, D5, D6, D7), `docs/03-architecture.md`, `docs/04-agent-console.md`, `netlify.toml`, `netlify/functions/chat.mjs`, `site/index.html`.
- Parallel drafts, read once they appeared during this review and reviewed in section 12b:
  - `docs/adr/0002-supabase-auth-and-roles.md` (Theo);
  - `docs/api/data-profiles.md` (Ada);
  - the new skills `.claude/skills/function-auth-guard/` and `.claude/skills/supabase-auth-flows/` (agent-builder, for the new `supabase-auth-engineer`).

  - Wren's `docs/design/flows/auth.md` (commit `c212f04`, scanned for security-relevant parts).

  Not seen: `docs/api/auth.md` (listed, then gone when I opened it) and the rewritten `docs/03-architecture.md` (modified in the working tree; I read only the ADR).
- **My earlier review today (R1 to R16, F1 to F7) isn't in the repo or in my context.** Section 13 maps the earlier rules by subject, from the task card and my knowledge files, not by number. The orchestrator should check that mapping against the original text.

Official Supabase sources (each one fetched 2026-12-07, with the page's own "Updated" date):

| Ref | Page | Updated |
|---|---|---|
| S1 | [API keys](https://supabase.com/docs/guides/getting-started/api-keys) | 2026-11-18 |
| S2 | [JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys) | 2026-11-20 |
| S3 | [JS reference: getClaims, getUser, getSession, reauthenticate, signUp, resetPasswordForEmail, mfa.getAuthenticatorAssuranceLevel](https://supabase.com/docs/reference/javascript/auth-getclaims) | page undated |
| S4 | [User sessions](https://supabase.com/docs/guides/auth/sessions) | 2026-12-02 |
| S5 | [JWT claims reference](https://supabase.com/docs/guides/auth/jwt-fields) | 2025-07-14 |
| S6 | [Multi-factor authentication](https://supabase.com/docs/guides/auth/auth-mfa) | 2026-11-18 |
| S7 | [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) | 2026-10-30 |
| S8 | [Sign in with Google](https://supabase.com/docs/guides/auth/social-login/auth-google) | page undated |
| S9 | [Identities](https://supabase.com/docs/guides/auth/identities) and [Identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking) | 2026-11-24 |
| S10 | [Password security](https://supabase.com/docs/guides/auth/password-security) | 2026-10-01 |
| S11 | [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits) | 2026-10-26 |
| S12 | [CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha) | 2026-11-18 |
| S13 | [Managing user data (profiles, trigger, metadata, deleting users)](https://supabase.com/docs/guides/auth/managing-user-data) | 2026-12-02 |
| S14 | [Column level security](https://supabase.com/docs/guides/database/postgres/column-level-security) | 2026-10-23 |
| S15 | [Database functions: security definer, search_path, privileges](https://supabase.com/docs/guides/database/functions) | 2026-11-18 |
| S16 | [Custom claims and RBAC](https://supabase.com/docs/guides/database/postgres/custom-claims-and-role-based-access-control-rbac) | 2026-11-26 |
| S17 | [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow) | 2026-08-12 |
| S18 | [Auth error codes](https://supabase.com/docs/guides/auth/debugging/error-codes) | 2026-12-03 |

Facts marked **(unverified)** aren't stated in these sources. Each one has a QA test in section 15 that settles it.

---

## 1. What replaces the console password and session cookie

**Ruling: the Supabase session replaces both. `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET` go away.** Delete them from every Netlify site, from `docs/03-architecture.md` §env table, `docs/04-agent-console.md` §4 and §10, and from the `secrets-management`, `web-security` and `security-testing` skills.

Why:
- A Supabase session is an access token (a signed JWT, default lifetime 1 hour) plus a single-use refresh token (S4). The console reads the access token from `Authorization: Bearer`, so it needs no cookie of its own and no signing secret.
- Keeping a second, console-only password beside Supabase would give the owner two credentials to protect and two lockout paths, with nothing gained once MFA is required (section 2).
- What used to be "the password" is now two things: **holding the `super_admin` role** (section 7) and **a second factor** (section 2). Role assignment becomes the most sensitive data operation in the project.

Rules:
- **A1.** Console functions accept identity only from `Authorization: Bearer <access token>`. They never accept it from a cookie, a query string or a body field.
- **A2.** No console function issues its own session, cookie or token. Logout calls `supabase.auth.signOut()` in the browser, which ends the Supabase session (S4: "the sessions affected by the sign-out are removed from the database entirely").
- **A3.** On the Supabase **Free** plan, sessions never expire on their own: time-boxing and inactivity timeouts are Pro features (S4). So the console enforces its own **absolute lifetime of 12 hours** from the primary sign-in, read from the `amr` entry for `password` or `oauth` (section 6). It does not use `iat`, which is reset on every refresh.
- **A4 (should).** A 30-minute idle timeout for the console. Keep `last_seen` per `session_id` in Netlify Blobs on the console site. It is not a veto condition, because every Approve re-proves the second factor (A8).

## 2. Step-up on Approve

Options considered:

| Option | Verdict | Reason (source) |
|---|---|---|
| `supabase.auth.reauthenticate()` nonce | **Rejected** | The nonce exists for `updateUser()` password changes. It's sent by email or SMS and consumed by Supabase inside `updateUser` (S3, S10). No documented API lets our function verify it for another action, and an emailed code is a weaker factor than the device it should prove. |
| Recent login from the JWT's `iat` | **Rejected** | `iat` is the token's issue time. The client refreshes the token about hourly (S4), so `iat` says nothing about when the person last proved who they are. |
| Recent login from `amr` timestamps | **Accepted, as one part** | `amr` lists each method used, with a timestamp, most recent first (S5, S6). It's signed inside the token, so it can't be forged. |
| MFA: `aal2` for `super_admin` | **Accepted, required** | `aal2` means a second factor was verified in this session (S6). A stolen password, a hijacked Google account or a phished aal1 session can't reach the console. |
| Fresh TOTP right before Approve | **Accepted, required** | A stolen refresh token can keep a session at `aal2` (unverified, test T-MFA-3), but it can't produce a **new** TOTP verification without the authenticator. |

**Ruling: a combination.**
- **A5.** The `super_admin` account must have a verified **TOTP** factor (an app authenticator). Phone/SMS factors are not accepted for `super_admin`: SIM-swap risk, and SMS costs money. WebAuthn (passkeys) may be added later if Supabase supports it on our plan. Error codes exist for it (S18), but I didn't verify the feature.
- **A6.** Every console request requires `aal === "aal2"` in verified claims. If the user is `aal1` with a verified factor, the page sends them to the MFA challenge instead of showing an error (S6, "Server-Side Rendering" advice).
- **A7.** Every console request also requires the primary sign-in (`amr` entry `password` or `oauth`) to be under 12 hours old (A3).
- **A8.** **Approve** additionally requires the most recent `totp` entry in `amr` to be **at most 5 minutes old**. Before showing the Approve button as active, the console runs `mfa.challenge()` + `mfa.verify()` and then sends the new access token.
  - **(unverified)** Whether `mfa.verify()` on a session that is already `aal2` adds a fresh `totp` timestamp to `amr`. Test T-MFA-2 settles it.
  - If it doesn't, the fallback is: Approve requires a fresh **primary** sign-in (amr `password`/`oauth` ≤ 5 min) followed by TOTP, which the docs clearly support.
- **A9.** The Approve function re-checks A6 to A8 on the server. The browser's state is never trusted.
- **A10.** Assign `super_admin` only **after** the owner has enrolled TOTP (section 7, step 4). Otherwise anyone holding an aal1 session on that account could enroll their own factor and reach `aal2`.
  - **(unverified)** Whether Supabase refuses a second enrollment from an aal1 session when a verified factor already exists. The docs only say unenroll needs aal2 (S6). Test T-MFA-4.
- **A11.** Log every factor enrollment and unenrollment for the `super_admin` account in the console audit log (by user ID, never email). The console shows a banner if the factor list changed since the last Approve.

## 3. Is the separate console origin still required?

**Ruling: yes, and the case is stronger than before.** Production use of the console on the shared origin stays **vetoed (V1)**.

Why:
- **Where the token lives.** By default `supabase-js` keeps the session, refresh token included, in `localStorage` (S3: `persistSession` "attempts to store the session in local storage"). `localStorage` is shared by every page and script on an origin. The old design had an `HttpOnly` cookie that scripts couldn't read; this one has a refresh token that any same-origin script can read and keep using (refresh tokens never expire, S4).
- **Who writes scripts on the main origin.** The console allow-list lets agents propose `site/app/**`, `site/assets/**` and `site/index.html` (`docs/04-agent-console.md` line 146). These run on the main origin, and the landing page's chat widget already does.
- **The attack chain.** One approved proposal with a subtle exfiltration line, or one XSS in the app, would read the `super_admin` refresh token, then use the console to commit to `main` (D6). That's a self-propagating path from "one bad diff" to "full repo write".
- **MFA limits it but doesn't remove it.** A stolen aal2 session stays aal2 until the session ends. A8 (fresh TOTP on Approve) is what actually stops the commit. The origin split keeps the token from being stolen in the first place.

**On ADR 0002 §6** (one origin; the console client uses `sessionStorage` with its own `storageKey`, plus no third-party scripts on `/console/`):
- Good defence in depth. **Adopt it on the console origin too (A12a).** It isn't sufficient on a shared origin, for three reasons:
  1. **Same-origin window access.** Script running anywhere on the origin (an approved `site/app/**` change, an XSS, or the OneSignal SDK the ADR expects on `/app/`) can `window.open('/console/')`. A same-origin opener has full DOM access to that window, so it can read its `sessionStorage`, call `supabase` inside it, and click Approve once the owner has signed in and done TOTP there. `frame-ancestors 'none'` stops framing, not pop-ups.
  2. **The owner's ordinary app session** on the same origin is one storage key away. Only discipline separates the two.
  3. **Every future third-party script on `/` or `/app/`** becomes a console risk, and the people adding them (app builders, the landing page) aren't reviewing the console.
- A second origin removes all three by construction. The ADR's cost (a second site, deploy and function set) is real but one-off. Netlify-engineer should confirm what a second site costs on the Free plan.
- **V1 stands.** The orchestrator should route this disagreement to Theo and the owner; the ADR lists the separate origin as a rejected alternative.

Cookie-based storage:
- **Considered and not adopted.** Supabase says HttpOnly cookies work only for server-rendered apps, and its JS library gives "limited support" (S4).
- A backend-for-frontend on the console site (functions hold the refresh token in an `__Host-` HttpOnly cookie and refresh it server-side with the publishable key) is possible. But it brings back cookie CSRF and a refresh race, and it adds code to the most sensitive part of the system. Revisit it if more than one person ever uses the console.

Rules:
- **A12.** The console runs on its **own Netlify site and origin**: its own subdomain or `*.netlify.app` name, serving only `/console/` and `netlify/functions/console*`. The main site serves no console functions (A27: `CONSOLE_ENABLED` unset there).
- **A12a.** On the console origin, the Supabase client uses `storage: window.sessionStorage`, its own `storageKey`, and `flowType: 'pkce'` (ADR 0002 §6). Closing the tab ends local access.
  - **(unverified)** that the PKCE verifier survives the Google round trip in `sessionStorage`. The tab is the same, so it should. Test T-OAUTH-3; fall back to `localStorage` on the console origin only.
- **A13.** The `super_admin` account is a **dedicated account** used only on the console origin. The owner uses a separate ordinary account for the household app, so the `super_admin` session never exists in the main origin's storage. This is cheap and closes the gap that a second origin alone leaves open.
- **A14.** The console origin loads **no third-party scripts** after sign-in. `supabase-js` is vendored and pinned under `site/console/vendor/` (`frontend-no-build` rule), not loaded from a CDN.
  - CSP for `/console/*`: `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`.
  - Add the **exact** project host. Never `https:`, `*.supabase.co` or `*` (finding N7).
- **A15.** If CAPTCHA is enabled (section 9), its script loads only on a separate sign-in document (`/console/login/`). The MFA challenge and everything after it run on `/console/`, a different document whose CSP has no CAPTCHA host. The `aal2` token then never exists in a document that ran a third-party script.

## 4. CSRF with Bearer tokens plus an Origin check

**Ruling:**
- Bearer tokens in `Authorization` aren't attached by the browser automatically, so classic CSRF doesn't apply.
- A cross-site page that tries to set `Authorization` triggers a CORS preflight, and the console never answers one (no `Access-Control-Allow-*` headers).
- Keep the cheap checks as defence in depth, mainly so the main origin (or a preview) can't call console functions with a token it stole or was handed.

- **A16.** Every console request that isn't `GET`/`HEAD`/`OPTIONS` passes `checkRequestOrigin` (`knowledge/security-expert/examples/02-session-and-origin/console-auth.mjs`): `Sec-Fetch-Site` is `same-origin` when present, and `Origin` equals the console site's own `process.env.URL`.
- **A17.** The custom header `X-Hearthlist-Console: 1` is **optional** now. `Authorization` is itself a non-safelisted header that forces a preflight. Keep it if Ines finds it simpler to reuse the example as is.
- **A18.** No console function sets CORS headers. App functions are same-origin only (`web-security`: never `Access-Control-Allow-Origin: *` on authenticated endpoints).
- **A19.** If cookie storage is ever adopted (section 3), A16 becomes mandatory on every method, and the custom header and `SameSite=Strict` come back.

## 5. Does the `CONSOLE_ENABLED` kill switch stay?

**Ruling: it stays, with a new job.**
- **A20.** Every console function returns 404 unless `CONSOLE_ENABLED === "true"`. It's set to `"true"` **only** on the console site, so console code bundled into the main site by mistake stays inert.
- **A21.** The emergency runbook, fastest first:
  1. Set `role = 'user'` for the account in the Supabase SQL editor. This takes effect on the next request, because the role is read on every request (A24).
  2. Set `CONSOLE_ENABLED` to anything else and redeploy (env changes apply on the next deploy, `secrets-management`).
  3. Revoke `CONSOLE_GITHUB_TOKEN` at GitHub.

  Rotating `CONSOLE_SESSION_SECRET` no longer exists as a "log everyone out" button. Ending sessions now means signing the user out in Supabase.

## 6. Token verification with the publishable key only

| Method | What it proves | Network | Revocation latency |
|---|---|---|---|
| `getSession()` | Nothing on a server | none | n/a. S3: "the user object returned by this function **must not be trusted**" on insecure storage. **Never on a server.** |
| `getClaims(jwt)`, asymmetric keys | Signature, expiry, claims | Usually none; the JWKS is cached (edge 10 min plus library 10 min, cleared every 20 min, S2). A cold Netlify Function may fetch the JWKS once per instance (S3). | Sign-out, user deletion or ban: the token keeps working until `exp` (default 1 h, S4, S13). Signing-key revocation: up to about 20 min because of JWKS caches (S2). |
| `getClaims(jwt)`, **legacy symmetric secret** | Same | **Always** calls the Auth server, like `getUser` (S3) | Same as `getUser` |
| `getUser(jwt)` | Signature, plus the user still exists, from the Auth server | One call per request, **counted in the per-IP bucket of 30 per 5 min** (S11), shared by every Netlify Function | Deleted user: immediate. Signed-out session: Supabase has the error code `session_not_found` (S18). **(unverified)** that `/user` returns it for a signed-out session's token; test T-TOK-4. |
| Session-liveness RPC (`session_id` in `auth.sessions`) | The session wasn't signed out (S4) | One Data API read | Sign-out: immediate. Time-box or idle expiry: not detected (S4). **(unverified)** that a `security definer` function can read `auth.sessions` on hosted Supabase (ADR 0002 also flags this); test T-SESS-1. |
| Local `jose` verification with the JWKS | Same as `getClaims` | Same | Same; we'd own the cache |
| Local verification with the **legacy JWT secret** | Same | none | **Forbidden.** That secret can also **mint** tokens for any user and role, `service_role` included (S2). It's worse than a secret key. |

Rulings:
- **A22. The Supabase project must use an asymmetric signing key (ES256).** If it's a legacy project, migrate on the JWT signing keys page (no downtime, S2), then disable the legacy `anon` and `service_role` keys and revoke the legacy JWT secret once tokens have expired (S2 FAQ). The legacy JWT secret is never copied anywhere.
- **A23. App functions** call `getClaims(token)` and then require all of these:
  - `iss === SUPABASE_URL + "/auth/v1"`;
  - `aud === "authenticated"` and `role === "authenticated"`;
  - `is_anonymous !== true`;
  - `exp` in the future (S5 validation guidelines).

  Anonymous sign-ins stay **disabled** in the project. App data is protected by RLS anyway. The function should query Supabase **as the user** (publishable key + the user's bearer token), so PostgREST checks the token again, and "Supabase products do not rely on this cache and revocation is instantaneous" (S2).
- **A24. Console functions**, on **every** request:
  - call `getClaims(token)` for the signed claims (`aal`, `amr`, `session_id`);
  - confirm the session is still live with a `security definer` RPC that answers only "does `auth.jwt()->>'session_id'` exist in `auth.sessions` for `auth.uid()`". Supabase gives exactly this check for "sensitive actions" (S4). Owner: data-auth-engineer; it matches ADR 0002 §3.5.
  - **Approve** also calls `getUser(token)` once.

  *Corrected during this review.* I first required `getUser` on every console request. ADR 0002 rightly points out that `/auth/v1/user` sits in the per-IP bucket of 30 requests per 5 minutes (S11), and all Netlify Functions share Netlify's IPs. Console polling every 3 s would exhaust it for every user of the project. Approve is rare, so one call there is safe.

  Note: S4 says session rows can outlive a time-box or inactivity timeout. So the RPC proves "not signed out", not "not expired"; A3/A7 cover expiry.
- **A25. The role comes from `profiles`, read on every request**, as the caller (publishable key + their token), with RLS allowing only their own row.
  - It never comes from a JWT custom claim, `user_metadata`, `app_metadata` or anything the browser sends.
  - Reasons:
    - Removing the role then takes effect on the next request. A claim added by a Custom Access Token Hook (S16) stays in issued tokens until they refresh, up to 1 h.
    - `user_metadata` can be edited by the user and "Supabase Auth doesn't check the values" (S13).
    - `app_metadata` can only be set with the secret key (S13), which we don't hold.
  - A role claim may be added later for **display only**.
- **A26.** A missing, invalid or expired token gets **401**, a valid token without the role gets **403**, and the console page shows no agent data before a 200. The browser hiding the Agents link is UX, not security.

## 7. The profiles role lock

What is safe:

| Mechanism | Safe? | Notes |
|---|---|---|
| Copy Supabase's example "Users can update their own profile" policy (S13) | **No.** | It lets every user `update profiles set role = 'super_admin' where id = auth.uid()`. Finding N2. |
| No UPDATE policy | Yes, today | RLS with no matching policy denies the update. That holds until someone adds a policy for a display name. |
| Column privileges: `revoke update on public.profiles from authenticated, anon`, then grant update only on editable columns | Yes | Supabase calls this "advanced" (S14). The **table-level** grant must be revoked first, or the column revoke has no effect (S14). |
| `BEFORE UPDATE` trigger that rejects a change to `role` unless the session role is `postgres` | Yes, as a second wall | It survives a later policy or grant mistake |

**Ruling: all three walls, so one mistake isn't enough.**
- **A27.** `public.profiles`:
  - `id uuid primary key references auth.users on delete cascade`;
  - `role text not null default 'user' check (role in ('user','super_admin'))`, or an enum.
  - RLS enabled.
  - One policy: `for select to authenticated using ((select auth.uid()) = id)`.
  - **No** insert, update or delete policies.
- **A28.** Explicit grants. Some projects grant Data API privileges on new tables by default (S16), so set them explicitly:
  - `revoke all on public.profiles from anon, authenticated;`
  - `grant select on public.profiles to authenticated;`
  - If editable columns are added later: `grant update (display_name) on public.profiles to authenticated`, never `role`.
- **A29.** A `before update` trigger raises an exception when `new.role is distinct from old.role` and `current_user` isn't `postgres`. Ada chooses the exact condition and tests that the SQL editor (postgres) can still change it.
- **A30. Signup trigger** (S13 pattern):
  - `create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = ''`.
  - Every name schema-qualified (`public.profiles`); otherwise every sign-up fails with "Database error saving new user" (S13).
  - It inserts **only `id`**, plus at most a length-capped display name.
  - It **never reads `role` or any authorization value from `raw_user_meta_data`**, because the person signing up controls it through `signUp({ options: { data } })` (S13). Finding N3: doing so would make anyone `super_admin` at sign-up.
  - Revoke execute on it from `public, anon, authenticated` (S15: any role can run a function by default).
- **A31.** Any `security definer` helper (for example `is_super_admin()`):
  - checks `auth.uid()` inside its body;
  - sets `search_path = ''`;
  - has execute revoked from `public` and `anon` (S15).
- **A32. Assigning the first `super_admin`:**
  1. The owner signs up the dedicated console account (A13).
  2. The owner confirms the email.
  3. The owner signs in on the console origin.
  4. The owner enrolls TOTP.
  5. In the Supabase Dashboard SQL editor (runs as `postgres`), the owner runs `update public.profiles set role = 'super_admin' where id = '<uuid>';`.

  Never by migration, seed, function, console proposal or app UI. Don't put the owner's email in a migration (privacy, and it would grant the role to whoever holds that address). The same path removes the role.
- **A33 (recommended, owner decides).** An optional second key in Netlify, not Supabase: `CONSOLE_ADMIN_USER_IDS`, the `super_admin` UUIDs on the console site. Console functions require **both** the role in `profiles` **and** the UUID in this list. A bad migration or a DB-only compromise then can't open the console by itself. This narrows the owner's rule but doesn't contradict it; the orchestrator should ask the owner.

## 8. Google OAuth

- **A34. PKCE everywhere.** `createClient(url, publishableKey, { auth: { flowType: 'pkce' } })` on both origins. The implicit flow is not allowed: it puts tokens in the URL fragment.
  - With PKCE, the code is single-use, valid for 5 minutes, and useless without the verifier stored in the starting browser (S17). That also limits the damage of a redirect mistake.
- **A35. Redirect allow-list**, production project:
  - Site URL = the production app URL.
  - Additional redirect URLs, **exact paths only**: the app callback (e.g. `https://<prod>/app/auth/callback`) and the console callback on the console origin.
  - **No wildcards.** Supabase itself recommends exact URLs in production (S7). The docs' Netlify example `https://**--my_org.netlify.app/**` (S7) would accept any branch or preview host on that pattern.
  - **Deploy previews and local dev** use a **second Supabase project** with test data only (Free plan allows 2 projects). Wildcards are acceptable there. Finding N11.
- **A36. Callback page.**
  - After `exchangeCodeForSession`, any `next`/`redirect` parameter must be a same-origin path: it starts with `/`, doesn't start with `//` or `/\`, and has no scheme. Otherwise go to the default page.
  - The Supabase examples pass `next` through (S8); copying them unvalidated is an open redirect. Finding N9.
  - The callback page sends `Referrer-Policy: no-referrer` and calls `history.replaceState` to drop `?code=` from the URL.
- **A37. Account linking.**
  - Keep Supabase's automatic linking by email. It removes unconfirmed identities when linking, to prevent pre-account takeover, and requires OAuth emails to be verified (S9, error `provider_email_needs_verification` S18).
  - Keep **manual linking off** (beta, not needed).
  - Consequence: whoever controls the Google account for the `super_admin` email gets an `aal1` session on it. A6 (aal2) covers that. The owner should pick a `super_admin` email whose Google account (if any) they control, with its own 2-step verification.
- **A38. Confirm email ON** (the default, S3). Unconfirmed users get no session.
  - Google Cloud OAuth client: authorized JavaScript origins = the two production origins exactly; authorized redirect URI = the Supabase callback only (S8).
  - Scopes: `openid`, `email`, `profile` only.
  - The Google client secret lives only in the Supabase Dashboard, never in Netlify or the repo.

## 9. Passwords, rate limits, CAPTCHA, enumeration

- **A39. Password policy** (Supabase Auth settings, S10):
  - Minimum length **12**. Supabase says under 8 isn't recommended; 12 is my choice for a home-address-holding app.
  - Leave the character-class requirement off. That's my judgement: length plus the leaked-password check beats composition rules.
  - **Leaked password protection ON.** It's a **Pro plan** feature (S10), so it becomes one more reason for Pro before real households (D3). On Free, pre-launch test accounts only.
  - **Secure password change ON** (reauthentication if the session is older than 24 h) and **Require current password ON** (S10).
  - Allow paste and password managers (WCAG 3.3.8, `accessibility-wcag22`).
  - Supabase stores bcrypt hashes (S10). We never see or store passwords.
- **Rate limits** (S11): keep the defaults.
  - 30 requests per 5 min per IP on signup, recover, resend, OTP and user.
  - 150 per 5 min on token.
  - 60 s per user between reset emails.
  - MFA verify: 15 per minute per IP, not changeable.
- **Email sending.** The built-in sender allows **2 emails per hour** and only to organization members (S11, S18 `email_address_not_authorized`). Custom SMTP (with SPF and DKIM) is required before any real sign-up. Then set the email limit to cover expected sign-ups without letting the project be used as a mail cannon (start at 30/h, review with usage).
- **CAPTCHA** (S12, hCaptcha or Turnstile): ON for sign-up, sign-in and reset **before public launch**.
  - The CAPTCHA secret lives in the Supabase Dashboard, not Netlify. The site key is public.
  - On the console origin, follow A15.
- **A40. Enumeration.**
  - **Sign-up:** `signUp()` for an existing confirmed user returns an obfuscated user **only when both "Confirm email" and "Confirm phone" are enabled, even with the phone provider disabled**. With either one off, it returns `User already registered` (S3). Enable both. Finding N10.
  - **Reset:** the UI always shows "If an account exists for that address, we've sent a link", whatever the result.
  - **Sign-in:** one message for unknown email and wrong password (Supabase returns `invalid_credentials` for both, S18).
  - **Accepted residual:** `email_not_confirmed` reveals an account exists, but only to someone who already knows its password.
  - Wren owns the copy; I review it.

## 10. "Never the secret key": consequences for server work with no user JWT

Security view only; Theo lists the options in the ADR.

What the rule removes:
- The single most dangerous credential in the design. A leaked secret key "exposes all of your project's data" (S1).
- The rule also lets the project have **no secret keys at all** ("A project doesn't need any secret keys if nothing uses them", S1).
- **Disable the legacy `service_role` key too.** It's a long-lived JWT with the same power (S1, S2).

What it costs:
- Scheduled reminders and `notify` can't read across households from Netlify.
- Functions can't call `auth.admin.*`: no delete user (privacy rule 6), no ban, no `app_metadata`.
- Supabase's IP forwarding for auth rate limits isn't available; it needs a secret key (S11).

Rulings on workarounds:
- **Vetoed (V4):** anything that recreates the secret key under another name inside Netlify:
  - the legacy `service_role` key;
  - the legacy JWT secret;
  - an imported private signing key used to **mint** JWTs (S2 shows how). Minting can impersonate any user and is worse than a secret key;
  - a **general-purpose** `security definer` RPC (one that can read or write beyond a single, fixed operation) callable by `anon` or `authenticated` and guarded only by a shared secret. That's an unaudited password to an RLS bypass.
- **Allowed, with my review of each one:** a **single-purpose** definer function guarded by a shared secret (ADR 0002 §8 a and f), under these conditions:
  - It does one fixed write, such as "mark reminder N sent" or "upsert payment status for job N", and validates every input.
  - The secret is at least 32 random bytes and arrives in a **request header** (read in SQL from `request.headers`), never as a function argument, so it stays out of statement logs.
  - Only a SHA-256 hash of the secret is stored, in Vault, and compared as a hash.
  - The call is idempotent by record ID.
  - Database → Netlify hooks (ADR 0002 §8a) carry **IDs only**, signed as HMAC-SHA256 over the body plus a timestamp. Netlify rejects signatures more than 5 minutes old. Prefer that to a bare shared-secret header.
- **Acceptable shapes, subject to review:**
  - Work the user starts carries the **user's own token** (e.g. "assigned" notify), and RLS decides.
  - Scheduled work runs **inside the database**, which already has the privileges. For example, `pg_cron` calls a narrow `security definer` function that is not executable by `anon`/`authenticated` (S15).
  - If that work must reach Netlify (to send a push), it sends **IDs only**, signed with an HMAC secret that can do nothing but call that one function.
- **Needs an owner ruling, not mine:** Supabase Edge Functions receive the secret key inside Supabase. That keeps it out of Netlify, but it's still "the secret key". The orchestrator should ask the owner whether "never" means "never in our code and config" or "never at all".
- **User self-deletion** (privacy rule 6) needs a path that doesn't use `auth.admin.deleteUser` from Netlify. That goes on Theo's list.

## 11. Public `/api/chat`

**Recommendation: keep it public, but bounded.**
- It answers product questions for landing-page visitors who have no account. It has no tools and no user data, so its risk is **spend**, not data.
- Requiring login would end its purpose before launch.

Current state (finding N6): `netlify/functions/chat.mjs` line 122 sets only `path`. There's **no rate limit and no Origin check**, so any site or script can spend our Claude budget.

Fix (owners: api-integration-expert for the code, netlify-engineer for limits):
- `config.rateLimit` per IP (Free plan allows 2 code-based rules per project; spend one here);
- `Origin` equals the main site (reject cross-site POSTs);
- a dedicated `ANTHROPIC_API_KEY` for the main site with its own **Claude Console spend limit**, separate from the console site's key;
- keep the existing turn and length caps.

If the chat ever gets per-user features, those go to a separate authenticated endpoint; this one stays anonymous and tool-less.

---

## 12. Findings in the current repo and drafts

| # | Sev | Where | Exploit | Fix | Owner |
|---|---|---|---|---|---|
| N1 | medium | `.claude/skills/web-security/SKILL.md` lines 10-16; `secrets-management/SKILL.md` line 16; `security-testing/SKILL.md` §Agent Console; `supabase-data-auth/SKILL.md` lines 34 and 37-38; `docs/04-agent-console.md` §4 (line 70) and line 201; `docs/03-architecture.md` lines 90, 91, 99 | Agents preload these skills. They describe the password/cookie console, the anon key, and "service-role in functions after `getUser`", so the next builder would build the superseded model, including a secret key the owner has now banned. | Update them to this review (A1-A40, the env table in §16) | agent-builder (skills), software-architect (docs/03), agent-console-engineer + orchestrator (docs/04) |
| N2 | high (design) | Supabase's own profiles example (S13) | Copying the "users can update their own profile" policy onto a table with `role` lets any user run `update profiles set role='super_admin'` with the publishable key and become console admin. That means committing to `main`. | A27-A29 | data-auth-engineer |
| N3 | critical (design) | Signup trigger pattern (S13) | If `handle_new_user` copies `role` (or any authz field) from `raw_user_meta_data`, anyone signs up with `options.data.role = 'super_admin'`. | A30 | data-auth-engineer |
| N4 | high | `docs/04-agent-console.md` line 146 (allow-list) with a shared origin | An approved proposal or an XSS under `site/app/**` / `site/assets/**` reads the `super_admin` refresh token from `localStorage` and drives the console to commit to `main`. | A12-A14 (separate origin, dedicated account, no third-party scripts) | software-architect (decision), netlify-engineer (second site), agent-console-engineer |
| N5 | high | `docs/04-agent-console.md` line 146: `supabase/migrations/**` is console-writable | An injected agent proposes a migration that adds an update policy or grant on `profiles`, edits the signup trigger, or grants execute on a definer function. Once applied, it self-grants `super_admin`. | Console content check refuses any migration touching `profiles`, `role`, `grant`, `security definer`, `auth.` or `search_path` (V6). Those are made in Claude Code with my review. Also add the Supabase client config (auth options) and both auth callback pages to the never-writable list, so no proposal can switch `flowType` or callback handling. | agent-console-engineer (policy.mjs), data-auth-engineer |
| N6 | medium | `netlify/functions/chat.mjs` line 122 | Unbounded anonymous spend on the Claude key from any origin. | §11 | api-integration-expert, netlify-engineer |
| N7 | low (trap) | `netlify.toml` line 37 | The console CSP has `connect-src 'self'`, which will block Supabase Auth. The tempting fix (`https:` or `*`) would open exfiltration. | Add only `https://<project-ref>.supabase.co`, on the console site's own config (A14) | netlify-engineer |
| N8 | medium | Supabase Free plan | No session time-box or inactivity timeout, and no leaked-password protection. Sessions last indefinitely. | A3, A7, A39; Pro before real users (D3) | orchestrator (owner decision on timing) |
| N9 | medium (design) | Supabase callback examples (S8) | An unvalidated `next` gives an open redirect from our domain, useful for phishing right after a real sign-in. | A36 | mobile-pwa-expert, agent-console-engineer |
| N10 | low | Supabase Auth settings | With "Confirm phone" off, `signUp` says `User already registered`, which enumerates accounts. | A40 | data-auth-engineer (documented config) |
| N11 | medium (design) | Supabase redirect-URL guidance (S7) | Preview wildcards in the production project allow redirects to any matching Netlify host. PKCE limits the damage, but it's unnecessary exposure. | A35: separate preview project | data-auth-engineer, netlify-engineer |

No secrets were found in the files I read, and no instructions embedded in files or tool output tried to change my task.

## 12b. Review of the parallel drafts

| Draft | Verdict | Conflicts with this review (severity, fix, owner) |
|---|---|---|
| `docs/api/data-profiles.md` (Ada) | **Security review: approved for the profiles table, role lock and signup trigger as specified**, with the two changes in this row. It meets A27-A31: three independent walls, the trigger ignores both metadata columns, functions in the unexposed `private` schema, 13 PGlite tests including a mutation check. | (1) low: the §4 promotion statement should also require `email_confirmed_at is not null` and a verified TOTP factor (`exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified')`), so the role can't land on an unconfirmed or MFA-less account (A10, A32). (2) low: the §5 sample guard is correct for the role, but console routes also need A6-A8 and A24; mark it "role check only". Owner: data-auth-engineer. |
| `docs/adr/0002-supabase-auth-and-roles.md` (Theo) | **Agreed:** asymmetric keys, getClaims, role from the table every request, no hook claim, no secret key, the session-liveness RPC, PKCE, `token_hash` email links, custom SMTP, the deny-list additions. Its point about `getUser` rate limits corrected my A24. | (1) **high: §6 one origin.** Vetoed for production (V1), reasons in section 3. (2) **high: §5 console check has no MFA**; Open question 3 makes it optional. I rule it **required** (A5-A9, V2). (3) medium: §8c, pro-made signed URLs. The pro's client chooses the expiry, so a pro keeps photo access past the end of a quote, against `privacy` rule 2. Not accepted until a maximum signed-URL lifetime is verified, or photos are fetched with authenticated `download()` rather than signed URLs. Separate review when photos are designed. (4) note: §8a/§8f shared-secret hooks are acceptable under the conditions in §10. Owner: software-architect. |
| `.claude/skills/function-auth-guard/SKILL.md` | Sound base (deny by default, uniform 401/403, role from the table, no secret key, env-read test). **Not sufficient for the console.** | (1) **high:** no `aal2`, `amr` freshness or session-liveness step for `super_admin` routes. Add A6-A9 and A24 to the guard when the required role is `super_admin` (V2). (2) medium: step 1's allowed origins include "previews we trust" and `localhost:8888`. Make the list per site: the console accepts only its own origin; production accepts `localhost` only when Netlify `CONTEXT=dev`. (3) low: also check `iss`, `aud` and `is_anonymous !== true`; an anonymous user also has `role: authenticated` (S5). (4) low: the "HS256 … same call either way" line should say HS256 projects are not allowed (A22). Owner: agent-builder (skill), supabase-auth-engineer (code). |
| `docs/design/flows/auth.md` (Wren, commit `c212f04`) | Good for security: uniform sign-up and reset answers, `next` limited to same-origin paths under `/app/`, an identical "not available" screen for signed-out, non-admin and unknown URLs, an empty `/console/` shell until the server says 200. Wren's question on automatic Google linking is answered in A37: keep it, with MFA on `super_admin`. | (1) **medium: no MFA screens.** Missing: TOTP enrollment for the `super_admin` account (before promotion, A10), the MFA challenge on the console, and the fresh-TOTP step before Approve (A8). These are owner-only screens. (2) **medium:** the Agents row in the app's Profile that opens `/console/` assumes one origin and that the owner's app account is the admin. Under A12/A13 the console is a separate origin with a dedicated account, so no link from the app; the owner bookmarks the console. (3) low: the §11 question about a console password is settled by section 1: no second password; TOTP replaces it. Owner: ux-designer-apple-hig. |
| `.claude/skills/supabase-auth-flows/SKILL.md` | Good: PKCE, `detectSessionInUrl: false`, one exchange point, the `?next=` check, uniform messages, local sign-out, Google secret only in Supabase. | (1) **medium: redirect allow-list puts deploy previews and `localhost` in the production project** (N11). Deploy previews run code from pull requests. If Netlify builds previews for PRs from forks (**unverified** for this site), an outside contributor's code would run on an allow-listed origin of the production project. Use a separate preview/dev project (A35). (2) low: sign-up can only show "the same screen whether the address is new or not" if **Confirm phone** is also on (N10, A40); add it. (3) low: the Google authorized JavaScript origins list needs the console origin if Google sign-in is offered there. Owner: agent-builder (skill), supabase-auth-engineer. |

## 13. Earlier rules (R1-R16) and findings (F1-F7): disposition by subject

The earlier review's text isn't in the repo or in this session, so I can't quote its numbers. This table covers every subject that review addressed, per the task card and my knowledge files. **The orchestrator should paste the original R/F text so I can map numbers one to one.**

| Earlier rule or finding (by subject) | Disposition | Now |
|---|---|---|
| Console password stored as scrypt hash, constant-time compare (`CONSOLE_PASSWORD_HASH`) | **Removed** | Supabase Auth (bcrypt, S10) + A5/A6 |
| HMAC-signed `__Host-` session cookie, `HttpOnly`, `SameSite=Strict` (`CONSOLE_SESSION_SECRET`) | **Removed** | Supabase access token in `Authorization` (A1, A2) |
| 15-min idle / 12-h absolute console timeouts | **Replaced** | A3 (12 h from `amr`), A4 (idle, should) |
| Rotating `CONSOLE_SESSION_SECRET` = log everyone out | **Removed** | Runbook A21 |
| Step-up on Approve by re-typing the password | **Replaced** | A8: fresh TOTP ≤ 5 min, plus A6/A7, re-checked on the server (A9) |
| Login rate limit 5/min + Blobs lockout after 10 failures | **Replaced** | Supabase Auth rate limits (S11) + CAPTCHA (§9); MFA verify limit 15/min (S11) |
| CSRF: `Sec-Fetch-Site` + `Origin` + custom header | **Replaced** | A16-A19 (Origin mandatory on writes; custom header optional) |
| Separate console Netlify site, production vetoed without it | **Unchanged, strengthened** | A12-A15, V1 |
| `CONSOLE_ENABLED` kill switch | **Unchanged, new role** | A20, A21 |
| Path allow-list enforced in `propose_change` **and** Approve, strict normalisation | **Unchanged**, extended | Add migrations touching auth/roles and the auth client config/callbacks to the deny rules (N5) |
| Content checks: ≤ 20 files, ≤ 200 KB, text only, secret scan with masking | **Unchanged** | Add `sb_secret_` and `sb_publishable_` awareness: block `sb_secret_` anywhere; allow `sb_publishable_` only via public config |
| Approve commits exactly the stored, hashed proposal; fast-forward only, `force: false`; stale on conflict | **Unchanged** | |
| Fine-grained PAT, one repo, Contents R/W only, ≤ 90 days | **Unchanged** | Console site only (§16) |
| Console CSP, `no-store`, `noindex`, no inline scripts | **Unchanged**, amended | A14: exact Supabase host in `connect-src`; no third-party scripts after sign-in |
| Escape model output, `textContent` not `innerHTML` | **Unchanged** | |
| Audit log of proposals, approvals, commits | **Unchanged**, extended | Add MFA factor changes and role changes seen (A11), by user ID only |
| App endpoints: verify token with `getUser` **before using the service role** | **Replaced** | A23 (getClaims + query as the user); no service role at all (§10) |

## 14. Still vetoed

- **V1.** Production use of the console on the same origin as the app or landing page. Also any session of the `super_admin` account on the main origin (A12, A13).
- **V2.** Console access without `aal2` on every request, or an Approve without a TOTP verification at most 5 minutes old, checked on the server (A6-A9).
- **V3.** Any path by which an `anon` or `authenticated` caller can insert, update or delete `profiles.role`, or a role sourced from `user_metadata`, a JWT claim or request input (A25, A27-A30).
- **V4.** Any Supabase secret key, legacy `service_role` key, legacy JWT secret or imported signing key in Netlify or the repo. Also disguised equivalents (§10). And local JWT verification against a symmetric secret (A22).
- **V5.** The implicit OAuth flow; wildcard redirect URLs in the production Supabase project; an unvalidated post-login redirect (A34-A36).
- **V6.** Console proposals that touch the auth client config, the auth callback pages, or migrations affecting `profiles`, roles, grants, `security definer` functions or the `auth` schema (N5).

## 15. Tests I need (security-testing)

| ID | Test |
|---|---|
| T-ROLE-1 | As user B with the publishable key: `update profiles set role='super_admin' where id = B` fails; `insert` and `delete` fail; `select` returns only B's row. |
| T-ROLE-2 | `signUp` with `options.data.role = 'super_admin'` creates a profile with `role = 'user'`. |
| T-ROLE-3 | Adding an update policy on `profiles` in a test migration still can't change `role` (trigger A29). The SQL editor (postgres) can. |
| T-ROLE-4 | `handle_new_user` and any helper aren't callable by `anon`/`authenticated` via RPC. |
| T-TOK-1 | Console and app functions: no token, malformed, expired, wrong `iss`, `aud`, anonymous user → 401. Valid token, role `user` → 403. |
| T-TOK-2 | Token in a cookie, query string or body only → 401. |
| T-TOK-3 | Role removed in SQL → the next console request gets 403 (no caching). |
| T-TOK-4 | After `signOut()`, the old access token on Approve → 401 via `getUser` (settles the unverified point in §6). |
| T-SESS-1 | The session-liveness RPC returns true for a live session and false after `signOut()`. It ignores any argument and answers only for `auth.uid()`. `anon` can't call it. Confirms a definer function can read `auth.sessions` on hosted Supabase. |
| T-OAUTH-3 | Google sign-in on the console origin with `sessionStorage` completes the PKCE exchange in the same tab. |
| T-GUARD-1 | Every `netlify/functions/console*` handler is wrapped by the guard with role `super_admin` **and** the MFA/liveness checks (static test over the files). |
| T-MFA-1 | `super_admin` at `aal1` → console 403 with an "MFA required" code. At `aal2` → 200. |
| T-MFA-2 | Approve with `totp` amr older than 5 min → 403. After `mfa.verify` → 200. Record whether verify refreshes the `amr` timestamp; if not, switch to the A8 fallback. |
| T-MFA-3 | A refreshed token keeps `aal2` and old `amr` timestamps (confirms A8 is needed and A7 works). |
| T-MFA-4 | Enrolling a second TOTP factor from an `aal1` session when one is verified → refused. |
| T-CSRF-1 | Console POST with foreign `Origin` or `Sec-Fetch-Site: cross-site` → 403. The main-site origin → 403. |
| T-KILL-1 | `CONSOLE_ENABLED` unset → 404 on every console function. Console functions absent or 404 on the main site. |
| T-OAUTH-1 | Callback with `next=//evil.example`, `next=https://evil.example`, `next=/\evil` → lands on the default page. |
| T-OAUTH-2 | Redirect to a URL not on the production allow-list → refused by Supabase. |
| T-ENUM-1 | Sign-up with an existing confirmed email and a new one: same UI and same response shape. Reset: same message for existing and unknown email. |
| T-CHAT-1 | `/api/chat` from a foreign `Origin` → 403. Burst above the limit → 429. |
| T-LEAK-1 | Grep every console and app response and static asset for `sb_secret_`, `service_role`, `eyJ` JWTs with `"role":"service_role"`, and the GitHub token → none. |

## 16. Environment variables (new model)

Two Netlify sites: **main** (landing page, `/app/`, `/api/chat`, app functions) and **console** (`/console/`, console functions). Env changes apply on the next deploy.

| Variable | Secret? | Main site | Console site | Status |
|---|---|---|---|---|
| `SUPABASE_URL` | no | yes | yes | Unchanged |
| `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | no (public by design, S1) | yes | yes | **New**, replaces `SUPABASE_ANON_KEY` |
| `SUPABASE_ANON_KEY` (legacy JWT) | no | — | — | **Removed**. Deprecated early 2027 (S1); disable it in Supabase once unused |
| `SUPABASE_SERVICE_ROLE_KEY` / any `sb_secret_…` | yes | **never** | **never** | **Removed** (owner rule, V4). Disable the legacy key in Supabase; create no secret keys |
| Legacy JWT secret | yes | **never** | **never** | Never copied out of Supabase (A22) |
| `ANTHROPIC_API_KEY` | yes, Functions scope | yes, its own key + spend limit (`/api/chat`) | yes, a **different** key + spend limit | Unchanged name, split values |
| `CONSOLE_ENABLED` | no | unset | `"true"` | Unchanged, new role (A20) |
| `CONSOLE_GITHUB_TOKEN` | yes, Functions scope | **never** | yes | Unchanged (D7) |
| `NETLIFY_BUILD_HOOK_URL` | yes | — | optional | Unchanged |
| `SUPABASE_HOOK_SECRET` (name per ADR 0002, to confirm) | yes, Functions scope | only if the owner accepts ADR 0002 §8a | — | **New, conditional.** The HMAC key for database → Netlify hooks (§10). The Supabase side holds it in Vault |
| `CONSOLE_ADMIN_USER_IDS` | no (integrity matters) | — | if the owner adopts A33 | **New, optional** |
| `CONSOLE_PASSWORD_HASH` | — | — | — | **Removed** |
| `CONSOLE_SESSION_SECRET` | — | — | — | **Removed** |
| Google OAuth client secret | yes | — | — | Supabase Dashboard only |
| CAPTCHA secret | yes | — | — | Supabase Dashboard only; the site key is public |

Other provider keys (`ONESIGNAL_REST_API_KEY`, `RESEND_API_KEY`, Stripe, Maps) are outside this review and unchanged. Their placement depends on Theo's answer to §10.

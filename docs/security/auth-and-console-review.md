# Security review: Supabase Auth and the super_admin console gate

Owner: security-expert (Vera). Date: 2026-12-07. Task card T3.
Status: **design review**. No code exists yet for login, profiles or the console. Every rule below is a build requirement, and each one needs a test (section 15).

Verdict:
- **Security review: approved for the Supabase Auth + `super_admin` design direction (email and password, Google, profiles with a locked role), subject to rules A1 to A40.**
- **Security review: approved for `docs/api/data-profiles.md`**, with two low changes (section 12b).
- **Blocked:** the single-origin console in ADR 0002 §6, and a console guard without MFA (the `function-auth-guard` skill as written).
- Production use of the Agent Console stays **vetoed** until V1 to V6 in section 14 are met and the tests in section 15 pass.
- **Wave 3 (final design review, section 17):** the docs may be pushed to `main`; the production veto stands and grows to V1 to V9. Section 17 supersedes this list where they differ, and maps the earlier R1-R16 and F1-F7 one to one.
- **Wave 4 (owner decisions D15-D21 and the `/api/chat` hardening, section 18):** approved for pushing to `main`, first code change included. The production veto on the console and the auth screens stands (V1 to V9, V6 widened by A52, V1 by A53).
- **Round 2 (D22, D23, A33/A53/A54/A52 and the chat `Sec-Fetch-Site` check, section 19):** approved for fast-forwarding `main` to `065aaec`. No veto on the push. Rulings (a) to (d) and one new medium (A52b) are in section 19; the production veto stands, with V6 widened by A52b.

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
  2. Revoke `CONSOLE_GITHUB_TOKEN` at GitHub. *(Moved up in wave 3, section 17: it is instant and also covers old deploy permalinks, which keep the env values they were deployed with.)*
  3. Set `CONSOLE_ENABLED` to anything else and redeploy (env changes apply on the next deploy, `secrets-management`), then delete or lock old console deploys.
  4. If a bad commit already shipped: publish the last good deploy of the main site (rollback), then revert in Git.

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

---

## 17. Final review (wave 3)

Task card T10, 2026-12-07. Scope: every change on this branch since `origin/main` (`git diff $(git merge-base HEAD origin/main) HEAD`; the merge base is the initial commit, so the push also carries the landing page, `netlify.toml` and `netlify/functions/chat.mjs`). Design only: no app, console or auth code exists.

Read: ADR 0002 (revised), `docs/decisions.md` D10-D14, `docs/api/data-profiles.md` (§4, §5, §9, §10), `docs/api/data-auth-settings.md`, `docs/design/flows/auth.md` §11 and §15, `docs/deployment-netlify.md`, `docs/04-agent-console.md` §1-7 and §10, `docs/03-architecture.md` §6 and the public-config paragraph, the skills `function-auth-guard`, `supabase-auth-flows`, `web-security`, `secrets-management`, `security-testing`, `agent-security`, `supabase-data-auth`, and the examples below. Knowledge first: `knowledge/security-expert/docs/01-06` (OWASP sessions, CSRF, secrets, LLM01, headers, GitHub PAT); nothing beyond them and the S1-S18 sources in section 0 was needed, and no new web source was fetched for this section.

Run here (Node 22):
- `knowledge/security-expert/examples/01-path-allow-list`: 9 of 9 pass.
- `knowledge/supabase-auth-engineer/examples/03-function-auth-guard`: 26 of 26 pass.
- `knowledge/data-auth-engineer/examples/02-pro-signed-photo-url`: 6 of 6 pass.
- My secret scanner (`examples/03-secret-scan`) over every tracked file: 7 hits, all deliberate test dummies (`sk-ant-test-not-real`, `github_pat_test`, `sb_secret_dummy_…` in the guard test). No real key. No embedded instructions tried to change my task.
- Not run: the PGlite tests in `data-profiles.md` §9 (I read the SQL and the test code; Ada reports 34 of 34) and anything against real Supabase, Netlify or GitHub.

### 17.1 Verdict

**Security review: approved for pushing these design docs, agents, skills and knowledge files to `main`.** No blockers. This approves documents, not a deployment and not production use of anything.

Two conditions on the push itself (not blockers, but do them in this order):
1. The push carries `netlify/functions/chat.mjs` as it is today: no rate limit, no Origin check, client-supplied assistant turns accepted (F4/N6). If the main Netlify site is, or becomes, Git-linked to `main`, this push deploys it. Before that: the owner sets a monthly spend limit on the main site's own Anthropic key (deployment step 10). Rafa's fix (§11) is the first code task after the push.
2. The docs below that guide builders contain the gaps in 17.5. Nobody builds the console or the auth screens before those fixes land (they are design fixes, a few lines each).

### 17.2 What stays vetoed for production

The console must not be used in production, and the auth screens must not take real users, until all of these hold and the section 15 tests plus the new tests in 17.6 pass:

- **V1** (unchanged, one new path): no `super_admin` session on the main origin. New path found in wave 3: the email templates in `supabase-auth-flows` use `{{ .SiteURL }}/app/...`, so a console password reset would land on the **main** origin and create the admin's recovery session there (A47). Also blocks Option B unless its 404 is verified (A45).
- **V2** (unchanged): `aal2` on every console request; Approve only with a TOTP at most 5 min old, checked on the server.
- **V3, V4, V5** (unchanged).
- **V6** (widened): console proposals may not touch the console's own code at all (CSS included), any `supabase/**` file, the app's email-link pages (`site/app/reset/**` as well as `site/app/auth/**`), or the owner runbooks that contain privileged steps (A41-A43). The regex migration screen does not meet V6 on its own (A42).
- **V7** (new, was R7): Approve commits only a proposal whose content hash equals the hash of what the page showed; stored proposals are immutable (A44).
- **V8** (new, was R2): console functions answer only on the console's canonical host, so old deploy permalinks, which keep `CONSOLE_ENABLED` and the token value they were deployed with, are dead (A46).
- **V9** (new, was R13/F5): no secret env var has a value in any non-production deploy context of either site, because on the Free plan every variable is visible to the build, and a fork pull request controls the build (A48).

Held, not vetoed: pro photo access (ADR 0002 §9 row c), see 17.4.

### 17.3 Earlier rules R1-R16 and findings F1-F7, one to one

Status words: **met in design** (the docs say it; tests pending), **partly** (a gap is listed), **open** (not done).

| Earlier | Subject | Now | Status |
|---|---|---|---|
| R1 | Separate console origin and secrets | A12, A12a, A13, A14, §16; ADR §6; D13; deployment §2-3 | Met in design. Layout A recommended (A45) |
| R2 | Kill switch `CONSOLE_ENABLED` plus canonical host check | A20, A21 (reordered), **A46** | **Partly.** The kill switch survived, the canonical host check was dropped in every wave 2 doc. Restored as A46, V8 |
| R3 | Server-side login gate (scrypt, signed cookie) | Replaced by A1, A2, A5-A7, A22-A26 (Supabase token, role from the table, `aal2`, 12 h, liveness RPC) | Met in design |
| R4 | Brute-force limits on login | Replaced by Supabase Auth limits (§9), MFA verify 15/min, CAPTCHA before launch (A15) | Met in design (Supabase-enforced) |
| R5 | CSRF: `Sec-Fetch-Site`, `Origin`, custom header | A16-A19 | Met. The guard example checks `Origin` only, which OWASP accepts as the mandatory check; `Sec-Fetch-Site` stays optional (A16 amended in 17.4) |
| R6 | Step-up on Approve | A8, A9, V2 | Met in design; T-MFA-2 decides code-only vs password + code |
| R7 | Approve commits exactly what the owner saw (content hash, re-checks, fast-forward, 24 h) | 04 §6 has re-checks, fast-forward, 24 h; **the content hash is gone** | **Partly.** Restored as A44, V7 |
| R8 | Agents can't write anything that runs with console authority or that agents read as orders | 04 §7.2, N5, V6 | **Partly.** Gaps: console CSS, `supabase/**` via a regex, `site/app/reset/**`, owner runbooks in `docs/`, shared `netlify/lib/**` (A41-A43) |
| R9 | Credit caps on public `/api/chat` | §11, N6; deployment §6 rule 1 | **Open in code** (live function unchanged) |
| R10 | Credit caps inside the console | 04 §7.5; deployment §6 (run 5/60 s, chat 20/60 s); in-code counters for Approve and polling | Met in design |
| R11 | Anthropic spend limits and separate keys | §11, §16; deployment step 10; 03 §6 | Met in design |
| R12 | Least-privilege GitHub token | D7, 04 §7.1, §16 (console site only) | Met in design |
| R13 | Secrets never reach the browser, diffs or logs | 04 §7.3-7.4, A14, T-LEAK-1, secret scan | **Partly.** Free-plan build exposure and fork previews (A48, V9) |
| R14 | Stop auto publishing and the instant-kill order | Deployment §2.4 keeps auto publish **on**; A21 | Met, with a ruling: auto publish on is accepted because Approve is the owner's publish step after a fresh TOTP. A21 reordered (token before redeploy) |
| R15 | Headers: noindex, COOP, function headers | Deployment §7.2 (CSP, COOP, `noindex`, `no-store`); guard sets `no-store` on its own responses | Met in design for static files. Function responses: A50 |
| R16 | Audit and rotation | A11, 04 §6 step 6, deployment step 26 | Met in design |
| F1 | Same-origin Approve | A12, V1, ADR §6 revised, D13 | **Closed in design** (pending the second site) |
| F2 | Console JS/HTML writable in the allow-list example | Example now refuses all of `site/console/` except `*.css` (test "only site/console/*.css …") | **Closed** for JS and HTML. Residual: CSS (A41) |
| F3 | `docs/decisions.md` writable | Denied in the example, 04 §7.2 and `agent-security` | **Closed** |
| F4 | `/api/chat` spend amplifier | N6, §11 | **Open** (live code) |
| F5 | "Functions scope only" vs the Free plan | Deployment §3.1 now states it honestly | **Partly.** Still promised in `secrets-management` line 11, `03-architecture.md` §6 line 150 and `04` §7.1 line 153 (A48) |
| F6 | No `noindex` | Deployment §7.2 `X-Robots-Tag: noindex, nofollow` | **Closed in design** (not yet applied) |
| F7 | Naming inconsistencies | Most console names now agree | **Partly.** Remaining list in 17.5 (F7a-F7g) |

### 17.4 Rulings on the items you asked about

**ADR 0002 as revised.**
- §4 guards: **approved.** One change: the console guard checks `aal` **before** the role (A49). One wording fix: `requireUser` "403 or 503" becomes the skill's single 403 for any lookup failure and 500 for misconfiguration.
- §6 separate console site: **approved** (V1 met in design). Option A preferred (A45).
- §7 MFA: **approved.** Q12 and recovery rulings below.
- §9 machine endpoints: **approved with A51** (secret length check, idempotency on the database-to-Netlify path, fixed target URL).

**Theo's `GET /api/console/config` (only the Supabase URL and publishable key): accepted**, as the one named unguarded console endpoint, under these conditions:
- `GET` only (405 otherwise); 404 unless `CONSOLE_ENABLED === "true"` and the host check (A46) passes.
- It reads exactly two env vars (an env-read test like the guard's), refuses to start if the key starts with `sb_secret_` (500), returns exactly `{ supabaseUrl, publishableKey }` with `Cache-Control: no-store`, no CORS headers.
- It is wrapped in `publicRoute`, and T-GUARD-1 allows this one file by name and asserts its response has exactly those two keys.
- The CSP's exact `connect-src` host is the backstop: a tampered URL can't send tokens anywhere else.
- A committed static `config.js` in the console's never-writable folder would also be acceptable and needs no exception; Theo and Ines may pick either.

**`data-profiles.md` §4 (guarded promotion): approved.** Both of my low changes are applied and tested (tests 14-24). Its own caveat stands: run the block once on a test project, because the real `auth.mfa_factors` columns are stubbed in PGlite.

**`data-profiles.md` §10 (`public.session_is_live()`): approved** for the design, subject to T-SESS-1 on a test project. No arguments, `security definer`, `search_path = ''`, execute only for `authenticated`, fails closed, text comparison for malformed claims: all correct. Being in `public` is fine: it only ever answers about the caller's own token.
- **Ada's question, `auth.sessions.not_after`: yes, add `and (s.not_after is null or s.not_after > now())`, but only after the T-SESS-1 run confirms the column exists** on hosted Supabase. A `language sql` body is checked at creation, so a missing column fails the migration loudly, not silently. On Free the column is null and changes nothing; on Pro with a time-box it stops a timed-out session that still has its row. It is defence in depth: A3/A7 (12 h from `amr`) stay the gate.

**`data-auth-settings.md`: approved**, with two additions (Ada):
- a row for **email templates**: every template uses `{{ .RedirectTo }}`, never `{{ .SiteURL }}` (A47);
- a row for **Secure email change** ON (confirmation on both the old and new address), so a stolen session can't move the admin account's email.

**`docs/design/flows/auth.md` §11: approved for security.** Answers:
- **Q9** (owner creates the console account in the dashboard, auto-confirmed): meets A32. Before promotion, the owner completes one password reset from the console origin. That proves the mailbox and that the reset link lands on the console origin (A47).
- **Q10** Google on the console: **off.** Then remove the console host from the Google client's authorized origins (deployment §5).
- **Q11** setup screen before the role: **accepted.** Enrolling TOTP on one's own account harms no one and reveals nothing. Condition: the server is role-blind before `aal2` (A49), so a non-admin sees S9 only after the code, as the spec wants.
- **Q12** TOTP before a password change or reset: **on the console origin the order is C2 → C4 → C1c**, whatever Supabase enforces. After a successful change, call `signOut({ scope: "others" })`, then the local sign-out the spec already has. Whether Supabase itself refuses `updateUser({ password })` at `aal1` for an account with a verified factor is unverified: T-MFA-5.
- **Q13** recovery: a second TOTP authenticator enrolled from an `aal2` session on a separate device; the setup key kept offline, **not** in the same password manager that holds the console password (one vault would then hold both factors). Break-glass: the owner removes the factor in the Supabase dashboard, whose own login must have 2-step verification. Any factor change raises the A11 banner. Iris writes this in `docs/auth/`.
- **Q14** banner: the acknowledgement is an audit event (user id, time, factor ids); a new change raises it again; it does **not** clear after an Approve. The factor list must come from the server (a definer RPC answering only for `auth.uid()`, owner Ada) because a client-side `listFactors()` can be suppressed by whoever holds the session. Until that RPC exists the banner is UX only; A11 is not a veto condition.
- **Q15** settled by T-MFA-2; the password + code fallback is acceptable.
- **Q16** draft in `sessionStorage`: **accepted.** Only the owner's own unsent text; never agent output or proposal content; cleared on voluntary log out, on "Use a different account" and when the tab closes.
- **Q17** idle limit: **adopt it as a client-side timer**: after 30 minutes with no pointer, key, scroll or focus event (polling does not count), call `signOut({ scope: "local" })`. That revokes this session on the server, so the liveness RPC then refuses it. No Blobs state needed. It stays a *should* (A4), not a veto.
- **Q18** Turnstile in a non-interactive mode, only on the console's sign-in document (A15).

**`docs/deployment-netlify.md`:**
- **Option A vs B:** Option A. Under Option B the main site still serves the console's sign-in page, so a phishing link or a mistake signs the admin in on the main origin (V1) unless the 404 rule works; it is unverified. B is acceptable only with `curl` proof of the 404 on every console path before go-live (A45).
- **Per-site env vars:** the tables are right. Add A48 (production-context-only secrets, `NPM_FLAGS=--ignore-scripts`).
- **Console CSP:** approved as written; add `object-src 'none'`. `img-src data:` is needed for Supabase's TOTP QR code. `no-store` on the vendored `supabase-js`: accepted (a re-download per visit is cheap).
- **COOP `same-origin`:** approved; it also means sign-in is redirect-only, which fits Q10.
- **Callback `Referrer-Policy: no-referrer`:** approved. If Netlify merges two values into one header, browsers apply the last valid token, which is `no-referrer`; also add `<meta name="referrer" content="no-referrer">` to the callback page.
- **Rate-limit allocation:** approved (main: `/api/chat` and one money-spending endpoint; console: run and chat; Approve and polling with in-code counters).
- **Deploy-preview redirect pattern on the dev project:** approved for the **dev project only**, which must hold synthetic data and no real addresses. The `*` form is narrower than Supabase's `**--` example and can't cross a dot.
- **`ignore` command:** add `package.json` and `package-lock.json` to the watched paths, and prove that a manual "Trigger deploy" after an env change is **not** skipped (T-KILL-2). If it is skipped, the kill switch in A21 step 3 silently does nothing.
- **Checklist step 23** must run Ada's guarded block (`data-profiles.md` §4), not the bare `update` it shows.
- Step 4 "ES256 or RS256": either asymmetric algorithm meets A22; the docs say ES256 because it is Supabase's default.

**`docs/04-agent-console.md` §4, §6, §7.2-7.5: does the deny-list meet V6? Not yet.** It meets the letter of N5 for the auth client config and the main callback, but four gaps remain (A41-A43) and the content hash from R7 is missing from §6 (A44). §4 and §7.5 are fine.

**D10-D14: approved.** Two wording notes for the orchestrator: D12's "refuses any role change not made as `postgres`" should read "refuses a role change by a client role (`anon`, `authenticated`)", as Ada's trigger does; D12 should point to Ada's guarded promotion block rather than a bare `update`.

**Skills and knowledge.**
- `function-auth-guard`, `web-security`, `security-testing`, `supabase-data-auth`: approved with the fixes in 17.5.
- `agent-security`: the never-writable list must be updated to A41-A43.
- `secrets-management`: line 11 must drop the "Functions scope only" promise (F5).
- `supabase-auth-flows`: the template lines must switch to `{{ .RedirectTo }}` (A47).
- **`knowledge/security-expert/examples/01-path-allow-list` (Otto's rewrite): F2 and F3 are closed.** It still allows `site/console/*.css` and `supabase/migrations/`, which A41 and A42 now refuse; Otto updates the example and its tests.
- **Wrapper form `requireConsoleAdmin(handler, { approve })`: accepted, and it becomes the canonical form.** It is safer than `(req, …)`: the handler can't run unless the guard passes, so there is no return value to forget. Conditions: T-GUARD-1 checks that each console file's default export is the return value of `requireConsoleAdmin(...)` (and `publicRoute(...)` only for the config file), and that the approve and run functions pass `{ approve: true }` literally where needed. ADR §4, `04` lines 46 and 127, and the skill's table switch to this one form (F7a).

**Pro photo signed URLs, now signed by the caller: still held.** Signing as the caller removes the secret key, which was the V4 problem. The privacy problem is unchanged: the same Storage SELECT policy that lets the function sign for 300 s lets the pro's own client call `createSignedUrl` with any expiry, and a signed URL can't be revoked one by one. Three ways to lift the hold, owner's choice with my review:
1. pros fetch with authenticated `download()` and the app never shows them a URL, and the owner accepts in writing that a pro can still mint a long URL while the quote is active (it is equivalent to saving the photo, which a pro can always do);
2. a per-quote copy of the photos that is deleted when the quote ends, which kills any URL;
3. a verified Supabase maximum on signed-URL lifetime.

### 17.5 New rules (A41-A51) and remaining fixes with owners

| Rule | Sev | Where | Exploit | Fix | Owner |
|---|---|---|---|---|---|
| **A41** | medium | `04` §7.2 line 162 ("`site/console/*.css` (styles only)"); `agent-security` line 19; allow-list example line 10 | An injected agent proposes console CSS that hides lines or files of later diffs (`display:none` on removed lines, `.file:nth-child(n+2)`). The owner then approves something different from what the diff shows, defeating R7. | Nothing under `site/console/**` or `console-site/**` is console-writable, CSS included. Theme changes go through Claude Code like the rest of the console. **This replaces my earlier allowance.** | agent-console-engineer + orchestrator (`04`), agent-builder (skill, example) |
| **A42** | high (production) | `04` §7.3 line 174; example line 21 | Migrations run as `postgres`. A regex can't see `execute 'upd'||'ate public.pro'||'files …'`, `alter table public.chores disable row level security`, `create view public.x as select * from public.chores` (views bypass RLS by default), or a new table without RLS. Any of these exposes every household or grants `super_admin`. `04` §7.3 and the example also disagree (the example screens `policy` and `trigger`, `04` doesn't). | `supabase/**` is never console-writable. Every migration already needs my review (`supabase-data-auth`), so the console path adds risk and saves nothing. Remove `supabase/migrations/**` from the allowed column. | agent-console-engineer + orchestrator (`04`), agent-builder (skill, example) |
| **A43** | medium | `04` §7.2 allowed column (`docs/**`), never column | (a) `site/app/reset/**` (where `supabase-auth-flows` puts the recovery page, which consumes the recovery `token_hash`) is writable; only `site/app/auth/**` is denied. (b) `docs/**` is writable, including documents the owner executes or follows with privileged access: `docs/api/data-profiles.md` (SQL the owner runs as `postgres`), `docs/api/data-auth-settings.md`, `docs/auth/**` (TOTP recovery runbooks), `docs/deployment-netlify.md` (which site gets the GitHub token), plus `docs/adr/**`, `docs/qa/**` (gate verdicts) and `docs/expert-roster.md` (ownership map), which agents read as orders. (c) Nothing states that console functions may import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned dependencies. | Add to never-writable: `site/app/reset/**` (or move the page under `site/app/auth/`), `docs/api/**`, `docs/auth/**`, `docs/adr/**`, `docs/qa/**`, `docs/deployment-netlify.md`, `docs/04-agent-console.md`, `docs/03-architecture.md`, `docs/expert-roster.md`, `knowledge/**` (explicitly), `tests/auth/**`, `tests/security/**`, any `netlify.toml`, `_headers` or `_redirects` at any depth. Static test: console functions import nothing else from `netlify/lib/`. | agent-console-engineer + orchestrator (`04`), agent-builder (skill, example), qa-engineer (test) |
| **A44** | high (production) | `04` §6 lines 121-128 | If a stored proposal can change after the owner opened it (an agent run updating a pending proposal, a Blobs write bug), the owner approves v1 and the server commits v2. | Proposals are immutable after `propose_change` (a revision is a new id). The page computes SHA-256 over the canonical proposal JSON it rendered and sends `{ id, sha256 }`; Approve recomputes over the stored proposal and returns 409 on a mismatch. Restores R7. | agent-console-engineer, orchestrator (`04` §6) |
| **A45** | medium | deployment §2.3 | Option B serves the console's sign-in page on the main origin unless an unverified 404 rule works: the admin session can then exist on the main origin (V1). | Option A. If the owner picks B: `curl` proof that every `/console/*` path is 404 on the main site, recorded before go-live. | owner (choice), netlify-engineer, software-architect (ADR §6 wording) |
| **A46** | medium | ADR §6, `function-auth-guard`, deployment §3 | Every Netlify deploy keeps a permanent URL (`<deploy-id>--<site>.netlify.app`) that serves that deploy's functions with the env values fixed at its deploy time. After the owner unsets `CONSOLE_ENABLED` and redeploys, old permalinks still answer with `CONSOLE_ENABLED = "true"`. | `requireConsoleAdmin` and the config endpoint first return 404 unless the request host equals the host of `process.env.URL` (`localhost:8888` only when `CONTEXT=dev`), then check `CONSOLE_ENABLED`. Runbook A21: token revocation is step 2. **Unverified:** that function invocations on permalinks use that deploy's env snapshot; T-KILL-3 settles it, and the rule stays either way. | supabase-auth-engineer (guard), agent-builder (skill), netlify-engineer (runbook) |
| **A47** | high (V1 path) | `supabase-auth-flows` lines 29 and 32 (`{{ .SiteURL }}/app/...`) | Templates hard-code the main origin. A console password reset or confirmation link then opens `/app/reset/` on the main origin and creates the admin's recovery session in main-origin storage. | Every template uses `{{ .RedirectTo }}`; every `signUp`, `resetPasswordForEmail` and `signInWithOtp` call passes `emailRedirectTo` or `redirectTo` for its own origin's exact page; the production allow-list keeps only those exact URLs. Test T-OAUTH-4. | agent-builder (skill), supabase-auth-engineer (runbook, `docs/api/auth.md`), data-auth-engineer (settings row) |
| **A48** | medium | deployment §3.1 line 78; `secrets-management` line 11; `03-architecture.md` line 150; `04` line 153 | On Free, every variable is visible to the build. A fork pull request's deploy preview runs the PR's own `netlify.toml` (it can set a build command) and the PR's `package.json` install scripts. Any secret with a value in the Deploy Previews or Branch deploys context can be printed to the build log or sent out. | Every secret on both sites has a **Production-context value only** (previews and branches unset), checked at each env change. Set `NPM_FLAGS=--ignore-scripts` on both sites. Check Netlify's sensitive-variable policy for fork PRs and set it to require approval (unverified on Free). Fix the three "Functions scope only" lines (F5). | netlify-engineer, owner (dashboard), agent-builder (skill), software-architect (03), orchestrator (04) |
| **A49** | low | guard example lines 74-77; skill "The extra code appears only after a valid `super_admin` identity is proven" | Role is checked before `aal`, so an `aal1` caller learns whether the account is admin (`mfa_required` vs plain 403), and a non-admin sees S9 before the code, against the flow spec §11.9 item 4. | In the console guard, check `aal === "aal2"` right after the claims and before the role read: any `aal1` caller gets 403 `mfa_required`. Update the test that asserts the order. | supabase-auth-engineer (example), agent-builder (skill) |
| **A50** | low | 04 §2, `netlify-functions` | Netlify headers rules don't apply to function responses. | Every console function response carries `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`; one helper in `netlify/lib/console/`. | agent-console-engineer |
| **A51** | low | guard example line 111; ADR §9 | (a) `secret.length < 32` counts characters, so 32 hex characters (16 bytes) pass. (b) ADR §9's database-to-Netlify bullet doesn't say idempotent, so a request replayed within 5 min sends a push twice. (c) The `pg_net` target URL must not be a deploy URL. | (a) Require 64 hex characters (32 bytes) or 43+ base64url. (b) Add "idempotent by reminder id" to ADR §9. (c) The SQL holds the canonical main host, `https` only. | supabase-auth-engineer (example), software-architect (ADR) |

Other fixes (low):

| # | Where | Fix | Owner |
|---|---|---|---|
| F7a | ADR §4 line 66, `04` lines 46 and 127, `function-auth-guard` line 17 | One form: `requireConsoleAdmin(handler, { approve })` | software-architect, orchestrator, agent-builder |
| F7b | `function-auth-guard` line 33 | `session_is_live` is now defined (`data-profiles.md` §10), not a placeholder | agent-builder |
| F7c | deployment §4.1 (`/app/auth/confirm`, no trailing slash, console at root) vs `supabase-auth-flows` (`/app/auth/callback/`, `/app/reset/`, `/console/auth/callback/`) | One list of exact callback URLs, decided after Option A/B; exact-match redirect URLs fail on a missing slash, and the tempting fix is a wildcard (V5) | supabase-auth-engineer (source), netlify-engineer (copy) |
| F7d | ADR §4 line 64 "403 or 503" | Single 403 for any lookup failure, 500 for misconfiguration (skill wins) | software-architect |
| F7e | `knowledge/security-expert/docs/03` and `06` call the token `GITHUB_TOKEN` and say "Functions scope where the plan allows" | `CONSOLE_GITHUB_TOKEN`, console site only, production context only (A48) | agent-builder |
| F7f | `supabase-data-auth` line 19: `is_member` uses `set search_path = public`, in `public`, execute not revoked | `search_path = ''`, schema-qualified names, `revoke execute … from public, anon` (A31) | agent-builder |
| F7g | `data-profiles.md` cites "ADR 0002 section 3 step 5" for the liveness RPC | ADR §4 step 4 | data-auth-engineer |
| L1 | Guard test fixtures contain literal `sb_secret_dummy…` | Build the dummy at runtime (as the secret-scan test does), so a repo-wide `sb_secret_` check stays clean | agent-builder |
| L2 | `.gitignore` has `.env` only | `.env*` with `!.env.example` | orchestrator |
| L3 | `docs/deployment-netlify.md` §5 lists the console host as a Google origin | Drop it if Q10 stays off | netlify-engineer |
| L4 | `CONSOLE_ENABLED` check not in the guard example | Put the host check (A46) and `CONSOLE_ENABLED` inside `requireConsoleAdmin`, first, so no console function can forget them | supabase-auth-engineer |

### 17.6 Tests to add (qa-engineer)

| ID | Test |
|---|---|
| T-MFA-5 | `updateUser({ password })` from an `aal1` session of an account with a verified TOTP: record whether Supabase refuses it. Console reset flow runs C4 before C1c either way; other sessions are gone after the change. |
| T-OAUTH-4 | A password reset requested on the console origin emails a link whose host is the console host; same for the app. |
| T-KILL-2 | Unset `CONSOLE_ENABLED`, use "Trigger deploy": the build is not skipped by `ignore`, and every console function returns 404. |
| T-KILL-3 | A console function called on an older deploy's permalink host returns 404 (A46). |
| T-APPROVE-HASH | Approve with a hash that doesn't match the stored proposal → 409, no GitHub call; editing a pending proposal is impossible (A44). |
| T-PATH-2 | Path fuzz adds `site/console/x.css`, `console-site/x.css`, `supabase/migrations/x.sql`, `site/app/reset/index.html`, `docs/api/data-profiles.md`, `docs/auth/x.md`, `docs/qa/x.md`, `knowledge/x.md`, `site/app/netlify.toml`: all refused at `propose_change` and at Approve. |
| T-ENV-1 | For each secret on both sites, the Deploy Previews and Branch deploys values are empty (dashboard or `netlify env:list --context deploy-preview`). |
| T-GUARD-2 | Static: console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages; the config endpoint is the only `publicRoute` on the console site and returns exactly two keys. |

## 18. Owner decisions and chat hardening review (wave 4)

Date 2026-12-07. Scope: `git diff origin/main HEAD` (main at `f17a8f4`, HEAD `cc14c52`, 72 files). This wave carries the first code change, so the veto applies to code that deploys as soon as it reaches `main` if the main site is Git-linked.

Read: `knowledge/security-expert/docs/01-06` and `examples/01-03` first (no new web source was needed; Netlify rate-limit facts from `knowledge/netlify-engineer/docs/06-rate-limiting.md`); `docs/decisions.md` D15-D21; `netlify/functions/chat.mjs`, `netlify/lib/system-prompt.mjs`, `site/assets/js/chat.js`, both chat test files; `docs/api/auth.md` §2, §4, §7; `docs/auth/emergency.md`, `docs/auth/totp-recovery.md`; `docs/api/data-profiles.md` §10-§11; `docs/api/data-auth-settings.md` rows 13 and 21; `docs/deployment-netlify.md` §2, §3, §7, §9-§11; `docs/04-agent-console.md` §2, §6, §7.2-7.3; `docs/design/flows/auth.md` (Google and console parts); the guard example, `check-wrappers.mjs`, the allow-list example, and the skills `agent-security`, `secrets-management`, `function-auth-guard`.

Run here (Node 22.23):

| Command | Result |
|---|---|
| `node --experimental-test-module-mocks --test tests/functions/chat.test.mjs` | 16 of 16 pass |
| `node --test tests/unit/chat-widget-history.test.mjs` | 6 of 6 pass |
| Mutation checks on a scratch copy of `chat.mjs` (one change each, then restored): Origin check removed; prefix match instead of exact; `max_tokens` 4096; total cap removed; `X-Robots-Tag` removed; `aggregateBy: ["domain"]`; kill switch removed | each caught (1 or 2 tests fail) |
| Same, body-size cap removed | **not caught** (C1) |
| `knowledge/supabase-auth-engineer/examples/03-function-auth-guard` (guard + T-GUARD-1) | 34 of 34 pass |
| `knowledge/security-expert/examples/01-path-allow-list` | 10 of 10 pass |
| Three hand-written bypass inputs against `check-wrappers.mjs` | all three pass the check (G1) |
| Secret scanner (`examples/03-secret-scan`) over the 72 changed files | 1 hit: the dummy `sk-ant-test-…` literal in `tests/functions/chat.test.mjs` line 6 (C2). No real key |

Not run: anything against Netlify, Supabase, Anthropic or GitHub; the PGlite suite in `data-profiles.md` (read, not run; Ada reports 46 of 46). Five unrelated knowledge examples fail here only for missing packages (`playwright`, `@electric-sql/pglite`, …); none is in this diff. No text in any file or tool output tried to change my task.

### 18.1 Verdict

**Security review: approved for pushing HEAD `cc14c52` to `main`, including the `/api/chat` hardening.** No code blockers. The new `chat.mjs` strictly reduces the exposure that `main` has today (no rate limit, no Origin check, 4,096 output tokens, uncapped history).

One gate, owner, before the push if the main site is Git-linked (it was already deployment §9 step 0): the main site's `ANTHROPIC_API_KEY` is its **own** key with a monthly spend limit set in the Claude Console, and its value is set in the Production context only (A48). If that is not confirmed, push only after it is; it takes minutes.

Not in the push, for the record: the working tree's `package.json` `test` script is uncommitted and `tests/e2e/` is untracked. Neither affects security; commit them separately if wanted.

### 18.2 `/api/chat` code review (Rafa) and rulings

What I checked in `netlify/functions/chat.mjs`:
- **Rate limit:** `config.rateLimit` 20 per 60 s by `["ip","domain"]`, on the function's own `path`. Valid on Free (code-based rule, 2 per project; window ≤ 180 s). Enforcement can lag up to 10 s and an invalid rule does not fail the deploy: Nico reads the post-processing log on the first deploy (deployment §6 already says so).
- **Origin:** exact match against the origins of `URL` and `DEPLOY_PRIME_URL`, plus `localhost:8888` only when `CONTEXT=dev`. `null`, a suffix trick and `localhost` outside dev get 403 (tested). `DEPLOY_PRIME_URL` is accepted: in production it is the same site's branch alias, and a preview deploy has no Anthropic key (A48), so it answers 500.
- **Caps:** body ≤ 60,000 characters before parsing; ≤ 20 messages; user ≤ 2,000 and assistant ≤ 3,200 characters; ≤ 12,000 characters in total; strict alternation starting and ending with `user`; only `role` and `content` are forwarded. Unknown roles (`system`) are refused.
- **Output:** `max_tokens` 800. **Kill switch:** only `CHAT_ENABLED === "false"`, checked before the key and before any SDK call. **Headers:** every response has `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`, and no CORS header. **Logs:** error message only, never the body, never the key (tested: the key appears in no response body or header).
- `netlify/lib/system-prompt.mjs` holds no secret or internal-only text, so prompt extraction costs nothing.

`site/assets/js/chat.js` (Juno): `trimHistory` keeps the history inside every server cap with a 1,000-character margin, truncates an over-long assistant reply to 3,200 so a reply cut at `max_tokens` is still accepted, and a 400 resets the history instead of failing every later send. All model and server text is rendered with `textContent`; the only `innerHTML` writes are constant strings. **`globalThis.HearthlistChatHistory` is harmless:** in a browser `document` is always defined, so the branch never runs, and even if it did it would expose one pure function and five constants, no state, key or network call.

Rulings on Rafa's four points:

1. **A missing `Origin` is allowed: accepted for `/api/chat`.** Every current browser sends `Origin` on a `POST` from `fetch`, so the property that matters holds: no third-party page can make its visitors' browsers spend our budget from thousands of IPs. A script can forge any `Origin`, so refusing a missing one would add nothing. Condition: the docs must say this is the chat's documented exception (C3).
2. **Assistant cap 3,200: accepted.** The 12,000-character total is the binding cap: the worst request is about 3,000 to 4,000 input tokens plus the system prompt, and 800 output tokens. Forged assistant turns can steer tone, but the endpoint has no tools, no user data and no secret in its prompt, so the impact is off-topic text, not data or privilege.
3. **Kill switch answers 200 with the busy text: accepted.** It calls nothing and reveals nothing, and the widget shows it like any reply. It is **not** an instant stop: it applies on the next deploy. The instant stop is disabling the main site's key in the Claude Console (C4).
4. **Per-IP limits can be sidestepped; the spend limit is the backstop: accepted, and that is why the spend limit is the gate in 18.1.** 20 per minute is about 1,200 calls per hour per IP; IPv6 ranges or a botnet multiply that. Set the monthly limit to an amount the owner can lose in full, with the 80% alert in deployment §8.

**Is it safe to ship? Yes**, with the spend limit in place.

### 18.3 Rulings on the questions asked

**Ines: deny `site/app/sw.js` and `site/app/vendor/**` to console proposals? Yes, both (A52).**
- A service worker controls every request from every page in `/app/`, including `/app/auth/**` and `/app/reset/**`, which are denied precisely because they handle tokens and codes. A proposed `sw.js` can serve rewritten copies of those pages or of `site/app/js/auth/**`, so allowing it undoes the deny-list. It also outlives a revert until the browser's next update check.
- A vendored library is code the auth module imports (pinned `supabase-js`). Replacing it replaces the auth client, and a minified diff can't be reviewed, which is the A41 argument again.
- Because any app script can register a **different** worker file (`navigator.serviceWorker.register("/app/x.js", { scope: "/app/" })`), denying `sw.js` alone is not enough: the registration call lives in a denied file (e.g. `site/app/js/auth/` or a new denied `site/app/js/core/`), and §7.3 adds a content check that refuses `serviceWorker.register` and `importScripts(` in any proposed file under `site/`. False positives are acceptable.
- Not needed: `site/app/manifest.webmanifest` (its `start_url` and `scope` must stay same-origin).

**Ada: is "Google off on the console" enough when Google is per Supabase project? Not on its own (A53).** No button, no callback and no Google origin stop the console from *starting* a Google sign-in. They don't stop Google from *reaching* the console account: automatic linking by verified email is on (row 13, A37), so if the console account's address is a Google account and the owner ever presses "Continue with Google" in the app, Google is linked to the `super_admin` account and a session of it exists on the main origin (V1). `aal2` still stops it from using the console, so this is defence in depth, but V1 is a veto rule, so close it in three cheap places:
- `requireConsoleAdmin`: after the role check, the newest primary `amr` entry must have method `password`; `oauth` gets 403 (`session_too_old` code is fine, or plain 403).
- Ada's promotion block refuses when the account has any identity other than `email` (`exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')`), and the guarded block is re-run (or a check query run) after any factor or identity change.
- The console account's email address is not a Google account and is never used with Google sign-in (runbook `docs/auth/console-account.md`).
Test T-OAUTH-5 below.

**Iris: a `Sec-Fetch-Site` check on all routes? Accepted, with these limits (A54).**
- Applies to every `public`, `user` and `super_admin` **function**, every method. If the header is present: `same-origin` passes; `none` passes for `GET`/`HEAD` only; `same-site` and `cross-site` get 403. If it is absent, the `Origin` rule decides alone (OWASP: the Origin fallback is mandatory).
- Never on `machine` routes (Stripe, `pg_net` and the scheduler send no fetch metadata, and their proof is the signature) and never on static pages: email links arrive as `cross-site` navigations to `/reset/` and `/app/auth/…`.
- It is an addition, never a replacement for the `Origin` check. Update `docs/api/auth.md` §4.1 step 1 (it says non-GET only today), the guard example, and test both sides.

**Nico's open item (deployment §7.1 item 4): `Referrer-Policy: no-referrer` on the main `/app/auth/callback/` and `/app/reset/`? Yes**, as on the console's `/reset/`: the header rule, `<meta name="referrer" content="no-referrer">` on both pages, and `history.replaceState` to drop `code`/`token_hash` from the URL right after it is consumed. Same `curl -I` check that the header appears once.

**`docs/api/data-profiles.md` §11 `public.my_mfa_factors()`: approved** (no argument, definer, `search_path = ''`, answers only for `auth.uid()`, no secret columns, `anon` refused, 12 tests including mutation checks). Subject to T-FACT-1 on a test project. The conditional `not_after` clause in §10 matches my 17.4 ruling.

**Runbooks: approved.** `docs/auth/totp-recovery.md` break-glass is in the right order (demote, then password if in doubt, then remove the factor, then re-promote with the guarded block). `docs/auth/emergency.md` follows A21 (role, then token, then `CONSOLE_ENABLED` and permalinks). 

**§17 items:** closed in design in ADR 0002 (§2, §4, §6, §9), `docs/03`, `docs/04` (§2, §6 content hash with 409 `hash_mismatch` and no GitHub call, §7.2/7.3 deny-list), `docs/api/auth.md` (12-step order, `redirectTo` without a query string, `next` in `sessionStorage` validated by `safeNext`), `data-auth-settings.md` (row 21 `{{ .RedirectTo }}`), `deployment-netlify.md` (Option A, console `netlify.toml` with `object-src 'none'`, the `/reset/` Referrer-Policy, production-only secrets, `NPM_FLAGS`), and `docs/design/flows/auth.md` (no console Google, C2 retired). The leftovers are low and listed in 18.5.

### 18.4 Skills and knowledge (Otto)

- **Guard example (34 tests):** now has the host and `CONSOLE_ENABLED` 404 gate first (A46, L4), `aal` before the role (A49), the A50 headers on every guard response and runtime-built `sb_secret_` dummies (L1). Still open: A51a (`secret.length < 32` at line 133; the note in `docs/api/auth.md` §4.4 is right, the example is not) and A54.
- **`check-wrappers.mjs` (T-GUARD-1): useful as a lint, not as proof (G1).** Three inputs pass it while the real default export is unguarded: (a) `const x = "//"; export default handlerUnguarded;` with a template string elsewhere containing `export default requireConsoleAdmin(h)` (the comment stripper eats the real export, the string supplies the fake one); (b) a local `const requireConsoleAdmin = (h) => h;`; (c) `import { requireConsoleAdmin } from "./not-the-guard.mjs"`. Console code is never console-writable and every change gets my review, so this is low, but the test is meant to catch exactly the mistake a review misses.
- **Allow-list example (10 tests): A41-A43 met.** Add A52, and the low additions in 18.5.
- **`agent-security`:** A41-A43 are in; it omits `docs/03-architecture.md` and `docs/04-agent-console.md` from the never-writable list that `04` §7.2 and the example both have. Add A52.
- **`secrets-management`:** fixed (production-context values, `NPM_FLAGS`, no "Functions scope"). Other files still promise "Functions scope": `docs/decisions.md` D7 and D8, `docs/expert-roster.md` S18, `docs/chore-app-agent-build-plan.md` rule 1 (A48, F5).

### 18.5 Remaining fixes, with owners

| ID | Sev | Where | Exploit or gap | Fix | Owner |
|---|---|---|---|---|---|
| **A52** | medium (V6) | `04` §7.2-7.3, allow-list example, `agent-security` | A proposed service worker or vendored library rewrites the denied auth pages and client from an allowed path | Never-writable: `site/app/sw.js`, any `vendor/` under `site/`; SW registration only in a denied file; §7.3 refuses `serviceWorker.register` and `importScripts(` under `site/`; T-PATH-3 | orchestrator + agent-console-engineer (`04`), agent-builder (skill, example), mobile-pwa-expert (registration location) |
| **A53** | medium (V1) | guard, promotion block, console runbook | Google auto-linking puts a `super_admin` session on the main origin | Console guard requires primary `amr` method `password`; promotion refuses non-`email` identities; console address is not a Google account; T-OAUTH-5 | supabase-auth-engineer (guard, `docs/api/auth.md`, runbook), data-auth-engineer (`data-profiles.md` §4), agent-builder (skill, example) |
| **A54** | low | `docs/api/auth.md` §4.1, guard example, `function-auth-guard` | — (hardening) | Sec-Fetch-Site rule as in 18.3 | supabase-auth-engineer, agent-builder |
| G1 | low | `check-wrappers.mjs` | Static T-GUARD-1 passes three unguarded files | Keep the lint, and add a runtime check: `requireConsoleAdmin`/`publicRoute` register their return value in a module-private `WeakSet` with the `approve` flag (`isGuarded(fn)`); the test imports every `netlify/functions-console/*.mjs` and asserts `isGuarded(mod.default)`. T-GUARD-2 also pins the guard's import specifier and refuses a local declaration of the wrapper names | supabase-auth-engineer (guard), agent-builder (example), qa-engineer (test) |
| A51a | low | guard example line 133 | 16-byte hook secret accepted | 64 hex or 43+ base64url, by decoded length | agent-builder |
| C1 | low | `tests/functions/chat.test.mjs` line 139 | The body-size test sends invalid JSON, so removing the cap goes unnoticed | Send valid JSON padded with whitespace past 60,000 characters → 400, no SDK call. Also name the constant `MAX_BODY_CHARS` (it counts UTF-16 units, not bytes) | api-integration-expert, qa-engineer |
| C2 | low | `tests/functions/chat.test.mjs` line 6 | A literal `sk-ant-…` dummy trips the console's secret scan and my scanner on every run | Build it at run time, as L1 did | api-integration-expert |
| C3 | low | `docs/api/auth.md` §4.3 ("403 on a … missing Origin") and §7 ("no client-supplied assistant turns") | Docs contradict the code and these rulings; the next builder "fixes" one or the other | Record the `/api/chat` exceptions (missing Origin allowed; capped assistant turns accepted; not wrapped in `publicRoute`) | supabase-auth-engineer |
| C4 | low | deployment §10-§11 | The runbook offers only `CHAT_ENABLED`, which waits for a deploy | Add: "Fastest stop for chat spend: disable or rotate the main site's key in the Claude Console (instant); then `CHAT_ENABLED=false` and redeploy" | netlify-engineer |
| D1 | low | `docs/api/auth.md` §4.2 "Differences" paragraph | Says the example lacks the host check and checks role before `aal`; both are now fixed | Leave only Sec-Fetch-Site (A54) and A51a | supabase-auth-engineer |
| D2 | low | `agent-security` skill | Omits `docs/03` and `docs/04` from never-writable | Add them | agent-builder |
| D3 | low | `docs/decisions.md` D7, D8; `docs/expert-roster.md` S18; build plan rule 1 | "Functions scope" is impossible on Free (A48, F5) | "Netlify env var, secret, Production-context value only" | orchestrator |
| D4 | low | `04` §7.2 | `docs/chore-app-agent-build-plan.md` (numbered rules agents follow), `docs/design/flows/auth.md` (the `safeNext` and console-screen rules Iris builds from) and `tests/functions/chat.test.mjs` (T-CHAT-1) are console-writable | Add the two docs to never-writable (A43's reasoning); move the chat tests under `tests/security/` | orchestrator + agent-console-engineer, qa-engineer |
| D5 | low | main `netlify.toml` | The `/console/*` CSP block is dead under Option A (deployment §7.1 item 1) | Remove it with the main-site header work, with my review | netlify-engineer |
| R1 | low | deployment §7.1 item 4 | Codes in the URL of the main callback and reset pages | `no-referrer` header + meta + `replaceState` (18.3) | netlify-engineer, mobile-pwa-expert |

### 18.6 Still vetoed for production

Unchanged from 17.2, with two widenings: the console must not be used in production, and the auth screens must not take real users, until V1 to V9 hold and the §15 and §17.6 tests plus the ones below pass.
- **V6** now includes A52 (service worker and vendored code).
- **V1** now includes A53 (no Google identity on the `super_admin` account; console refuses `oauth` primary sign-in).
- D21 stands: Supabase Pro before the first real household and before production console use.
- Held, not vetoed: pro photo access (ADR 0002 §9 row c).
- **Not vetoed:** `/api/chat` as reviewed here, once the main site's own key has its spend limit.

### 18.7 Tests to add (qa-engineer)

| ID | Test |
|---|---|
| T-CHAT-2 | Valid JSON over 60,000 characters → 400, no SDK call (C1). After deploy: 25 POSTs in a minute from one IP → 429 at or after the 21st (allow the 10 s lag); the deploy log shows the rule accepted |
| T-PATH-3 | Refused at `propose_change` and Approve: `site/app/sw.js`, `site/app/vendor/x.js`, `site/assets/vendor/x.js`, and any `site/**` file whose content contains `serviceWorker.register` or `importScripts(` (A52) |
| T-OAUTH-5 | A test account with a linked Google identity: promotion block refuses it; a `super_admin` token whose newest primary `amr` is `oauth` → console 403 (A53) |
| T-FETCH-1 | Every function class: `Sec-Fetch-Site: cross-site` or `same-site` → 403; `same-origin` and absent pass to the Origin rule; `none` passes on GET only; machine routes ignore it (A54) |
| T-GUARD-1b | Runtime brand check over `netlify/functions-console/*.mjs`, plus the three G1 inputs as failing fixtures for the static lint |

## 19. Round 2 review (D22, D23, A33, A52 to A54)

Date 2026-12-07. Scope: `git diff c72fa7b 065aaec -- . ':!*.pyc'` (45 files, branch `claude/brave-dijkstra-3reuyq`). Quinn's uncommitted edit to `docs/qa/owner-decisions-verification.md` came in while I worked and is not part of this review. Read first: `knowledge/security-expert/docs/01-06` and `examples/01-03`. Source checked for this round: Supabase "Auth identities" (https://supabase.com/docs/guides/auth/identities, updated 2026-11-24, fetched 2026-12-07). Everything else is from the knowledge files or the earlier sections.

| Command (Node 22.23, Python 3) | Result |
|---|---|
| `node --experimental-test-module-mocks --test tests/functions/*.test.mjs` | 28 of 28 pass |
| guard example `03-function-auth-guard/*.test.mjs` | 53 of 53 pass |
| `knowledge/security-expert/examples/*/*.test.mjs` | 20 of 20 pass |
| header checker: unittest, and `check_netlify_toml.py netlify.toml` | 12 of 12, `OK` |
| Mutations on scratch copies, each restored: chat `Sec-Fetch-Site` removed; chat `none` allowed on POST; guard `Sec-Fetch-Site` removed; A33 check removed; UUID filter removed; `oauth` refusal removed; tie allowed; hook-secret regex loosened | each caught (1 to 4 tests fail) |
| Allow-list example with `navigator.serviceWorker?.register(...)`, an aliased `s.register(...)`, and a new `site/app/x-sw.js` with only a `fetch` handler | **all three accepted** (A52b below) |
| Secret scan (`examples/03-secret-scan`) over the 45 changed files, plus a prefix grep of the added lines | no findings |

Not run: anything against Netlify, Supabase, Anthropic or GitHub; Ada's PGlite suite (read, not run). No text in any file or tool output tried to change my task.

### 19.1 Verdict

**Security review: approved for fast-forwarding `main` to `065aaec`. I do not veto the push.**
- **`chat.mjs` (A54):** the check is in the right place (after the method, before the kill switch, the key and the body), it trims and lower-cases, refuses `same-site`, `cross-site` and unknown values, allows `none` only on GET or HEAD, and is added to the Origin rule, never instead of it. It only narrows what `main` serves today. C1, C2 and N4 are closed (`MAX_BODY_CHARS`, dummies built at run time).
- **D23 means this push goes live as soon as it lands** if the main site is Git-linked. The 18.1 gate still applies: the main site has its **own** `ANTHROPIC_API_KEY` with a monthly spend limit, value in Production only. If the owner has not confirmed it yet, confirm it first.
- **Root `netlify.toml`:** removing the dead `/console/*` block is right (D5 closed; `site/console/` does not exist). The two `no-referrer` rules are approved (R1). Netlify does not document how two rules that set the same header combine, so the R1 `curl -I` check after deploy must show `no-referrer` as the only value or the last one on both paths.
- **D22 / A33:** the example fails closed (unset, empty, commas only, or non-UUID entries all give 403) and checks the list after the role, so it reveals nothing. Approved.
- **A53, Ada's promotion block:** approved. Supabase's identity object has `user_id` and `provider`, and `provider_id` is the `auth.users` id "for `email` and `phone`". So the `'email'` value and the column names match the documentation. That is still the API object, not the table, so the `select provider, user_id from auth.identities limit 5;` check on a test project stays required (T-OAUTH-5). A user with no identity rows passes the check, which is correct: no Google.
- **Header checker, skills, allow-list example (A52, D2, D4):** approved, with A52b.
- **Landing page:** contrast, an accessible name and caption changes only. No new script, `innerHTML` with data, or third-party resource.
- **Production veto:** unchanged (V1 to V9, 18.6). V6 now also covers A52b.

### 19.2 Rulings on the four questions

**(a) Mixed `amr`: refuse if any `oauth` entry exists.** The "newest primary entry decides" rule is replaced. The console guard now requires both of these:
- no `amr` entry has method `oauth`;
- at least one entry has method `password`.

The 12 h limit is measured from the newest `password` entry. Otherwise 403 with no `code`, and `session_too_old` as before.

Why:
- The newest-wins rule is only safe if we know when Supabase adds a `password` entry to a session that started with Google (re-authentication, linking, a password update). We have not checked that, and it may differ between versions.
- A legitimate console session never contains `oauth`. The promotion block refuses any account with a Google identity, and the console has no Google button. So the stricter rule costs nothing and fails closed. An `oauth` entry in a `super_admin` session is an anomaly, not a case to handle.
- The tie case goes away.

The example's test `tok-oauth-mixed-aa` (older `oauth`, newer `password` → 200) must become 403.

**(b) HMAC key: use the 32 decoded bytes, not the 64-character string as UTF-8.**
- The format stays exactly 64 hex characters (A51a). Generate it with `openssl rand -hex 32`.
- Node: `createHmac("sha256", Buffer.from(secret, "hex"))`.
- Postgres sender: `encode(extensions.hmac(convert_to(ts || '.' || body, 'UTF8'), decode(secret, 'hex'), 'sha256'), 'hex')`, signing exactly the bytes it sends.

Both forms carry the same 256 bits, so this is not about strength. It is about agreement between the two sides. In UTF-8 form, `ABCD…` and `abcd…` are different keys, so a case change when pasting into Vault or Netlify breaks the hooks without any visible error. Decoded bytes match the "32 random bytes" in every doc. The base64url alternative in `docs/api/auth.md` §4.4 is dropped: one format, one parser.

Both sides must pass this known-answer vector (computed here with Node):
- key (hex) `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`
- message `1700000000.{"id":"00000000-0000-4000-8000-000000000001"}`
- expected HMAC-SHA256 (hex) `615af396ae352fa970626ecaa409da717660aa3d1185599e3ff368cce5df2ca9`

The UTF-8-string form gives `76bf7ac9…2a82`, so a test catches the wrong form (T-HOOK-2).

**(c) `site/push/**`: yes, add it to the A52 never-writable list.**
- Today it is already out of reach, so there is no exploit now: it is outside `ALLOWED_PREFIXES`, and the OneSignal worker contains `importScripts(`, which the content check refuses.
- It belongs on the list anyway. It is a service worker that loads third-party code and controls the notifications users see and the URLs those notifications open.
- The deny-list has to hold even if someone later widens the allowed prefixes to `site/`.

**(d) Allow-list unset: only an `aal2` `super_admin` sees the 403, and earlier steps still answer 401 or 404. Accepted.** That order is the point (A49). The empty-list state is visible only to someone who has already proven the role. Its 403 body is the same as a wrong role's, so nobody learns whether the list exists. The config route staying 200 is fine: it returns only public values.

One low addition, for diagnosis without leaking: when the parsed list is empty, the guard logs one line, `console allow-list empty or invalid`. The log has no ids and no value, so the owner can tell "variable missing" from "wrong role" in the function log.

### 19.3 New finding

| ID | Sev | Where | Exploit | Fix | Owner |
|---|---|---|---|---|---|
| **A52b** | medium (V6; not blocking this push, because no console or app exists) | `allow-list.mjs` `FORBIDDEN_CONTENT`; `docs/04-agent-console.md` §7.3; `agent-security` skill item 5 | The A52 content check is a regex, and two cheap rewrites get past it. `navigator.serviceWorker?.register("/app/x-sw.js", { scope: "/app/" })` (optional chaining) and `const s = navigator.serviceWorker; s.register(...)` both pass. The worker file itself needs neither token: a new `site/app/x-sw.js` with a `fetch` handler that calls `respondWith` passes. A two-file proposal therefore installs a worker that serves rewritten `/app/auth/**` pages, which is exactly what A52 exists to stop. The full-diff review is the only remaining wall. | (1) Under `site/`, refuse any file containing the bare tokens `serviceworker`, `importscripts` or `respondwith` (case-insensitive, any context). False positives are acceptable. (2) The structural wall, which a regex cannot give: every HTML document the main site serves gets a header CSP whose `worker-src` lists exactly `https://<main-host>/app/sw.js` and the OneSignal worker URL. It is set in `netlify.toml`, which agents can never write, and does not rely on undocumented header merging. Nico designs it with my review when `/app/` ships. (3) T-PATH-3 gets the three inputs above. | agent-builder (example, skill), agent-console-engineer (`04` §7.3), netlify-engineer (CSP), qa-engineer (test) |

Low documentation drift, all in `docs/api/auth.md`:
- line 162 still allows base64url and says "by decoded length" (see (b));
- line 222 still says "Not in the example guard yet" for `CONSOLE_ADMIN_USER_IDS`;
- lines 134 and 222 cite "owner decision 9" where `docs/decisions.md` has D22. The ADR's "owner decision 10" should likewise read D23.

### 19.4 Tests to add or change (qa-engineer)

| ID | Test |
|---|---|
| T-OAUTH-5 (changed) | `super_admin` token with `oauth` anywhere in `amr` → 403, whatever the timestamps (older `oauth` plus newer `password` included); `password` + `totp` → 200; no `password` entry → 403 |
| T-HOOK-2 | The 19.2 (b) vector, in the guard test and in Ada's sender SQL test: the expected hex matches; an uppercase copy of the secret still verifies; the UTF-8-string form is refused |
| T-PATH-3 (extended) | Refused: `site/push/onesignal/OneSignalSDKWorker.js`; any `site/**` file containing `serviceWorker?.register`, an aliased `.register` after `serviceWorker`, or `respondWith` |
| T-CSP-W1 | After the `/app/` CSP ships: every HTML document on the main site carries `worker-src` with exactly the two worker URLs; registering any other script as a worker fails in Chromium |
| T-A33-LOG | `CONSOLE_ADMIN_USER_IDS` unset → 403 and exactly one log line without values |

## Handoff (§19)

Status: done. Changed: `docs/security/auth-and-console-review.md` only (one verdict line at the top, this section). No commit, no push.

## Handoff (§18)

Status: done. Changed: `docs/security/auth-and-console-review.md` only (one verdict line at the top, this section). No commit, no push. Fixes listed in 18.5 with owners; every fixed item needs a test from 18.7 (qa-engineer).

## Handoff (T10)

Status: done (design review). Changed: `docs/security/auth-and-console-review.md` only (verdict lines, A21 order, this section). No commit, no push.

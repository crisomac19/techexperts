# data-auth-settings: Supabase Auth dashboard settings  (owner: data-auth-engineer)

Status: checklist for the owner. Nothing here is code, and none of it is set yet (pre-launch; the owner has not created the Supabase project in this repo's docs). These are settings in the Supabase dashboard (and one Management API call), required by the security review `docs/security/auth-and-console-review.md` rules A22, A23, A37 to A40 and ADR `docs/adr/0002-supabase-auth-and-roles.md`. The `supabase-auth-engineer` flows (`docs/api/auth.md`) and the `profiles` design (`docs/api/data-profiles.md`) assume them.

Path / table: Supabase dashboard, two projects (decided by the owner, 2026-12-07, decision 6): a **production** project and a second **dev/preview** project for deploy previews and local work. Region: the same as the Netlify Functions region; the owner confirms the exact value in both dashboards.
Auth: the owner, signed in to the Supabase dashboard. Nothing here goes into the repo, a Netlify variable or the browser.
Input: the values in the checklist below.
Output: a project whose Auth server enforces the rules the app and console functions rely on.
Errors: if a setting is left off, the failure mode is named in the "If wrong" column.
Limits: some settings need the Pro plan (marked). **Supabase Pro is required before any real household signs up** (owner decision 8): on Free, sessions never expire and leaked-password protection is unavailable (review N8). Free is for test accounts only. Both projects get these settings, except where a row says otherwise; the Pro-only rows matter for production.
Side effects: changing password rules does not log anyone out; existing users keep their password but get a `WeakPasswordError` at next sign-in if it falls short (https://supabase.com/docs/guides/auth/password-security).
Changed: 2026-12-07 first version. 2026-12-07 (wave 4, owner decisions and review section 17): redirect rows match the canonical URL list exactly; email-template row (A47, `{{ .RedirectTo }}` with `token_hash`) and Secure email change row added; second project decided; Pro required before real households; Google on for the main site only. A53 note on the console account email added.

Dashboard menu names move between releases. The links below are the URLs the official docs give (`_` stands for the project reference); if one does not open, search the dashboard's Authentication section for the setting's name. Rows marked **(unverified)** are not stated in the pages I fetched on 2026-12-07; the test column says how to confirm them.

## 1. Checklist

| # | Setting | Value | Where (dashboard URL from the docs) | Plan | Rule | If wrong | Source |
|---|---|---|---|---|---|---|---|
| 1 | Confirm email | **On** (the default on hosted projects) | `/dashboard/project/_/auth/providers`, Email provider | Free | A38 | Unconfirmed users get a session; promotion guard in `data-profiles.md` section 4 would be the only wall | [Passwords](https://supabase.com/docs/guides/auth/passwords) ("On hosted Supabase projects, this is true by default") |
| 2 | Confirm phone | **On**, even though we offer no phone sign-in | `/dashboard/project/_/auth/providers`, Phone provider | Free | A40 | `signUp()` for an existing address answers `User already registered`, which tells a stranger whether an account exists | [JS reference signUp](https://supabase.com/docs/reference/javascript/auth-signup): obfuscated user only "when both Confirm email and Confirm phone (even when phone provider is disabled) are enabled" |
| 3 | Minimum password length | **12** | `/dashboard/project/_/auth/providers?provider=Email` | Free | A39 | Weak passwords on an app that holds home addresses. Supabase: "Anything less than 8 characters is not recommended"; 12 is the security review's choice | [Password security](https://supabase.com/docs/guides/auth/password-security) |
| 4 | Required characters | Leave **off** | same page | Free | A39 | none (review's judgement: length plus the leaked-password check beats composition rules) | same |
| 5 | Prevent leaked passwords | **On** | same page | **Pro and above** | A39 | Credential-stuffing passwords accepted. Uses the HaveIBeenPwned Pwned Passwords API. On Free: test accounts only, no real households | same ("available on the Pro Plan and above") |
| 6 | Secure password change (require reauthentication) | **On** | same page | Free **(unverified)** that it is on every plan | A39 | A stolen session older than 24 hours could change the password without the nonce | same (a user "recently logged in" means a session created within 24 hours) |
| 7 | Require current password when changing password | **On** | same page | Free **(unverified)** that it is on every plan | A39 | A stolen session can change the password without knowing it | same |
| 8 | MFA, app authenticator (TOTP) | **Enabled**, enrollment and verification both allowed (not "Verification Disabled") | Authentication settings, MFA section (the docs name no URL; **unverified** menu path) | Free | A5 to A10 | The `super_admin` account cannot reach `aal2`, so the console never opens | [MFA](https://supabase.com/docs/guides/auth/auth-mfa): control enrollment and challenge/verify in the dashboard, "Verification Disabled" turns off challenge and verify. [TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp): "enabled on all Supabase projects by default" |
| 9 | MFA, phone | Leave **off** | same | Free | A5 | SMS factors are not accepted for `super_admin` (SIM-swap risk, SMS cost); the promotion block already requires a TOTP factor | review A5 |
| 10 | JWT signing keys | **Asymmetric key (ES256)** is the current key; legacy JWT secret migrated away | `/dashboard/project/_/settings/jwt` | Free | A22 | `getClaims()` falls back to a call to the Auth server, hitting the per-IP limit of 30 requests per 5 minutes shared by all our Netlify Functions | [JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys) |
| 11 | API keys | Use the **publishable** key only. After the signing-key rotation has settled, **disable the legacy `anon` and `service_role` keys**. Never create or use a secret key for the app (owner rule, ADR 0002) | Settings, API Keys | Free | A22, ADR 0002 | A leaked legacy `service_role` JWT bypasses RLS | [API keys](https://supabase.com/docs/guides/getting-started/api-keys) (`knowledge/data-auth-engineer/docs/03-...`) |
| 12 | Anonymous sign-ins | **Off** (default) | Authentication, Sign In / Providers | Free | A23 | An anonymous user also has role `authenticated`; the guards reject `is_anonymous = true`, but there is no reason to allow it | review A23 |
| 13 | Manual identity linking | **Off** (default); keep automatic linking by verified email | Authentication settings | Free | A37 | Not needed; beta | [Identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking) |
| 14 | Custom SMTP | **On**, with a verified sending domain (SPF, DKIM, DMARC). Resend is a listed provider. Needed **before any real sign-up** | `/dashboard/project/_/auth/smtp` | Free | review section 9 | The built-in sender delivers only to addresses on the project's team and only 2 emails per hour, so sign-up confirmation and password reset fail for everyone else | [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) |
| 15 | Rate limits | Keep the defaults (below) except **email sent** | `/dashboard/project/_/auth/rate-limits` | Free | review section 9 | See section 2 | [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), [Change Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits/change) |
| 16 | Redirect URLs and Site URL, **production project** | Site URL: `https://<main-host>/app/`. Redirect allow-list, exactly these three URLs and nothing else (no wildcard, trailing slash always): `https://<main-host>/app/auth/callback/`, `https://<main-host>/app/reset/`, `https://<console-host>/reset/`. `<main-host>` and `<console-host>` are the two Netlify hosts; the console is a separate site on its own `*.netlify.app` host (decision 2) | `/dashboard/project/_/auth/url-configuration` | Free | A35, A47 | Open redirect or code theft through a deploy preview; a missing slash fails the exact match and the tempting fix is a wildcard | [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) |
| 16b | Redirect URLs and Site URL, **dev/preview project** | Allow-list: `http://localhost:8888/**` and `https://deploy-preview-*--<main-site-name>.netlify.app/**`. These wildcard patterns live only in this project, never in production. Site URL: `http://localhost:8888/app/` **(my choice, not in the decisions file; confirm)** | same | Free | A35 | A preview or local build can never reach production data or sessions because it points at a different project (separate keys, users and database) | same |
| 17 | Session time-box and inactivity timeout | Time-box 12 hours, inactivity 30 minutes **if on Pro**. On Free: not available, so the console enforces its own limits (A3, A4) | `/dashboard/project/_/auth/sessions` | **Pro and above** | A3, A4, A7 | Sessions never expire on Free. Even on Pro, rows can stay in `auth.sessions` after a time-box or timeout, so the liveness RPC proves "not signed out", not "not expired" | [User sessions](https://supabase.com/docs/guides/auth/sessions) |
| 18 | Access token (JWT) expiry | Default **1 hour**; do not go below 5 minutes. Shorter bounds how long a signed-out token still works on endpoints that do not call the liveness RPC | `/dashboard/project/_/auth/sessions` | Free | A24 | Clock-skew and refresh-load problems below 5 minutes | [User sessions](https://supabase.com/docs/guides/auth/sessions) FAQ |
| 19 | CAPTCHA (hCaptcha or Turnstile) | **On** for sign-up, sign-in and reset **before public launch** | Authentication, Bot and Abuse Protection **(unverified menu name)** | Free | review section 9, A15 | Bots can fill sign-up and trigger reset emails. Secret lives in the dashboard, site key is public | [CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha) |
| 20 | Refresh token reuse detection | Leave **on** (default, reuse interval 10 s) | `/dashboard/project/_/auth/sessions`, advanced | Free | review section 6 | A stolen refresh token keeps working | [User sessions](https://supabase.com/docs/guides/auth/sessions) FAQ |
| 18b | **Owner check for job notifications** (security review NT-SEC-1 (e), `docs/security/v2.3-review-notifications.md`) | Before the owner turns notifications on, open `/dashboard/project/_/auth/sessions` on **both** projects and confirm two things: **JWT expiry is 3600 seconds or less** (rows 18) and **refresh-token reuse detection is on** (row 20). Neither can be verified from this repo: the repo holds no Supabase project export, and the dashboard page is the only place that shows them. Written here as an owner check, not as a confirmed fact. Why it matters: OneSignal's CDN script runs on the app origin and could read the stored session, so the lifetime of an access token and the detection of a copied refresh token are the limits on what a stolen session is worth | same | Free | NT-SEC-1 (e) | If expiry is above 3600 s, lower it; if reuse detection is off, turn it on, then tell Ada and Iris | [User sessions](https://supabase.com/docs/guides/auth/sessions) |
| 21 | Email templates: Confirm signup, Reset password (and Change email address, if used) | Every link is built from `{{ .RedirectTo }}` with `token_hash`, **never `{{ .SiteURL }}`**: confirm signup `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`; reset password `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`; change email `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email_change` **(unverified type value; no change-email screen exists yet)**. Every `signUp`, `resetPasswordForEmail` and `signInWithOtp` call passes `emailRedirectTo` or `redirectTo` set to its own origin's exact page from row 16. Set in both projects | `/dashboard/project/_/auth/templates` **(unverified path)** | Free (custom templates are on every plan **(unverified)**) | **A47**, V1, T-OAUTH-4 | With `{{ .SiteURL }}` the Site URL (the main origin) is used for every email, so a console password reset opens `/app/reset/` on the main origin and creates the admin's recovery session there | [Redirect URLs, "Email templates when using redirectTo"](https://supabase.com/docs/guides/auth/redirect-urls) (says to replace `{{ .SiteURL }}` with `{{ .RedirectTo }}`; its example appends a path to `{{ .RedirectTo }}`, ours do not because `redirectTo` is already the exact page), [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates) (not re-read here) |
| 22 | Secure email change | **On** (the default: a confirmation link goes to both the current and the new address) | `/dashboard/project/_/auth/providers`, Email provider (the JS reference links this page) | Free | review section 17 (Secure email change ON) | With it off, a stolen session can change the account email to one the attacker owns and take over password reset | [JS reference `updateUser`](https://supabase.com/docs/reference/javascript/auth-updateuser) ("By default, email updates sends a confirmation link to both the user's current and new email... disable Secure email change") |
| 23 | Google provider | **On in the production project, for the main site only.** Authorized JavaScript origin in Google Cloud: `https://<main-host>` only. Authorized redirect URI: the Supabase callback URL the dashboard shows. **Off for the console**: no console OAuth callback, no console origin in Google (decision 7). The console account is created by the owner in the dashboard with no open sign-up on the console, so there is nothing for Google to add. Client ID and secret live only in the Supabase dashboard | Authentication, Sign In / Providers | Free | A36 to A38, decision 7 | A Google sign-in on the console origin would create an admin-origin session through a path the design removed | [Login with Google](https://supabase.com/docs/guides/auth/social-login/auth-google) |

**Console account email (A53):** the console account's email address must never be a Google account, and the owner never presses "Continue with Google" with it. Automatic linking by verified email is on (row 13), so a Google sign-in with the same address would link Google to the `super_admin` account and create a session of it on the main origin (V1). `aal2` would still stop it using the console, but this is a veto rule: use an address at a provider or domain with no Google account (not a Gmail address, and not a Google Workspace address), and the promotion block in `docs/api/data-profiles.md` section 4 refuses an account that has any non-`email` identity.

Row 23 records only the dashboard-level Google decision (main site only). The Google Cloud setup (client, scopes, consent screen) is A36 to A38 and belongs to `supabase-auth-engineer`'s flow notes. Supabase's Google provider is per project, not per origin, so "off for the console" is enforced by the console having no Google button and no OAuth callback page (`supabase-auth-engineer`), not by a dashboard switch. Note that `https://<console-host>/reset/` is on the production allow-list (row 16), so the allow-list alone would not stop a hand-built Google sign-in that returns there; the console guard's `aal2` and `super_admin` checks and the owner-created-account rule are what hold. Reported to Vera as a question, not claimed solved.

## 2. Rate limits

Defaults from https://supabase.com/docs/guides/auth/rate-limits (updated 2026-10-26, fetched 2026-12-07). All counted per IP unless noted, so every user behind Netlify's function IPs shares a bucket when a function calls Auth.

| Operation | Default | Changeable | What we do |
|---|---|---|---|
| Sign-ups and sign-ins (`signup`, `recover`, `resend`, `magiclink`, `otp`, `user`) | 30 per 5 min per IP, burst 30 | Yes | Keep. `getUser()` counts here, which is why functions use `getClaims()` and the console calls `getUser()` only on Approve |
| Token requests (password, refresh, ID token, PKCE) | 150 per 5 min per IP, burst 30 | Yes | Keep |
| Verification (`verify`) | 30 per 5 min per IP | Yes | Keep |
| Reset, sign-up confirmation, OTP per user | 60 s between requests for the same user | Yes | Keep |
| MFA challenge and verify | 15 per minute per IP, burst 30 | **No** | Nothing to set; a mistyped TOTP code is not a lockout problem at this rate |
| Emails sent by Auth | 2 per hour with the built-in sender; **30 per hour is imposed when custom SMTP is first saved** | Yes, with custom SMTP | After custom SMTP is on, set it to cover expected sign-ups without letting the project be used as a mail cannon. Start at 30 per hour (the review's figure) and review with real usage |
| SMS sent by Auth | 30 per hour | Yes | We send no SMS from Auth; set it low (for example 5) if the phone provider stays enabled for Confirm phone **(unverified)** that this is needed |
| Anonymous sign-ins | 30 per hour | Yes | Anonymous sign-ins are off |

Changing a limit: dashboard `/dashboard/project/_/auth/rate-limits`, or the Management API (`PATCH https://api.supabase.com/v1/projects/$PROJECT_REF/config/auth` with a personal access token). The documented field names are `rate_limit_email_sent`, `rate_limit_sms_sent`, `rate_limit_verify`, `rate_limit_token_refresh`, `rate_limit_otp`, `rate_limit_anonymous_users` and `rate_limit_web3`; which dashboard row each one maps to is not stated, so check the dashboard after any API change. The personal access token is a secret: use it only from the owner's own terminal, never in the repo, a Netlify variable or a chat message.

IP forwarding (counting per end user instead of per Netlify IP) needs a secret key, which the owner banned (ADR 0002), so it stays off. Consequence: heavy traffic through our functions can exhaust the shared per-IP buckets. This is one more reason the guards use `getClaims()` with asymmetric keys.

## 3. Order of work

1. Create both projects (production and dev/preview); note the region of each and match it to the Netlify Functions region (decision 6; the owner confirms the value in both dashboards).
2. Signing keys: migrate to an asymmetric key (rows 10, 11). Steps and the wait before revoking the legacy secret: https://supabase.com/docs/guides/auth/signing-keys (wait at least the token lifetime plus 15 minutes, so 1 hour 15 minutes at the default).
3. Email provider settings (rows 1 to 7), phone provider setting (row 2), MFA (rows 8, 9), anonymous and linking (rows 12, 13).
4. Custom SMTP with SPF, DKIM and DMARC, then the email rate limit (rows 14, 15).
5. Redirect URLs (rows 16 and 16b), email templates (row 21), Secure email change (row 22), Google for the main site (row 23), CAPTCHA before launch (row 19).
6. **Upgrade the production project to Pro** and set the Pro-plan items (rows 5, 17) before any real household signs up (owner decision 8, review N8). The dev/preview project can stay on Free (test accounts only; it pauses after a week of low activity, which only costs a restore click).
7. Run the checks below.

## 4. How to check the settings (tests for QA, no code needed from me)

| Check | Expected | Review test |
|---|---|---|
| Sign up with an address that already has a confirmed account, then with a new one | Same response shape and same UI message (row 2) | T-ENUM-1 |
| Sign up with an 11-character password; with a 12-character one | First rejected with a weak-password error; second accepted (row 3) | none yet; ask Quinn to add |
| (Pro only) Sign up with `password1234` or another known-leaked password | Rejected (row 5) | none yet |
| Call `GET /auth/v1/settings` with the publishable key | Public settings; check that external email confirmation is required and anonymous sign-ins are off. **(unverified)** which fields it returns | none yet |
| Read a token header from a fresh sign-in | `alg` is `ES256` and a `kid` is present (row 10) | with T-TOK-1 |
| Sign-in redirect to an origin not on the allow-list | Refused by Supabase | T-OAUTH-2 |
| Request a password reset from the console origin and from the app | The email link's host is the console host for the first and the main host for the second (row 21) | T-OAUTH-4 |
| Read the production allow-list in the dashboard | Exactly the three URLs in row 16, no wildcard, no `localhost`, no `deploy-preview` | none yet; ask Quinn to add |
| Change an account email from a signed-in session | Confirmation links go to both addresses (row 22) | none yet |
| Enroll TOTP on a test account, verify it, run the promotion block in `data-profiles.md` section 4 | Promoted; the same block on an unconfirmed or TOTP-less account is refused | `data-profiles.md` tests 14 to 24 (stubbed) plus one run on a test project |
| Session-liveness RPC after `signOut()` | `false` | T-SESS-1 (`data-profiles.md` section 10) |

## 5. Not covered here

- Google OAuth client setup (A36 to A38): `supabase-auth-engineer`.
- Email template wording (`supabase-auth-engineer`, with Wren for copy). The link shape (`{{ .RedirectTo }}` with `token_hash`) is fixed by row 21.
- Netlify environment variables and headers: `netlify-engineer`.
- Whether `pg_cron`, `pg_net` and the Vault work on the Free plan (ADR 0002 section 8): unverified, not an Auth setting.

## 6. Sources (all fetched 2026-12-07 from supabase.com/docs)

- Password security: https://supabase.com/docs/guides/auth/password-security (updated 2026-10-01)
- Passwords (email confirmation default): https://supabase.com/docs/guides/auth/passwords
- JS reference `signUp` (Confirm email plus Confirm phone, obfuscated user): https://supabase.com/docs/reference/javascript/auth-signup
- Auth rate limits and how to change them: https://supabase.com/docs/guides/auth/rate-limits (updated 2026-10-26), https://supabase.com/docs/guides/auth/rate-limits/change
- Custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- MFA and TOTP: https://supabase.com/docs/guides/auth/auth-mfa (updated 2026-11-18), https://supabase.com/docs/guides/auth/auth-mfa/totp (updated 2026-11-03)
- JWT signing keys: https://supabase.com/docs/guides/auth/signing-keys
- API keys: https://supabase.com/docs/guides/getting-started/api-keys
- Sessions (time-box and inactivity are Pro, refresh token reuse, JWT expiry guidance): https://supabase.com/docs/guides/auth/sessions (updated 2026-12-02)
- Redirect URLs, including "Email templates when using redirectTo": https://supabase.com/docs/guides/auth/redirect-urls
- `updateUser` (Secure email change): https://supabase.com/docs/reference/javascript/auth-updateuser
- Canonical auth URLs and owner decisions 1 to 8 (2026-12-07): the owner's decisions file; the redirect rows follow it exactly.
- CAPTCHA: https://supabase.com/docs/guides/auth/auth-captcha (title only checked; not re-read in this session, per the review's S12)

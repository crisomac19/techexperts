# Supabase providers and the redirect allow-list  (owner steps, both projects)

Exact URLs come from `docs/api/auth.md` section 1. Other settings (confirm email, phone, MFA, password rules) are in `docs/api/data-auth-settings.md`; do that checklist first and use this page only for providers and redirects. Source: https://supabase.com/docs/guides/auth/redirect-urls and https://supabase.com/docs/guides/auth/social-sign-in/auth-google. Dashboard URL for redirects, from Ada's checklist: `/dashboard/project/<ref>/auth/url-configuration`.

## A. Production project (real data)

1. Authentication, URL Configuration:
   - **Site URL:** `https://<main-host>/app/`
   - **Redirect URLs**, exactly these three and nothing else:
     - `https://<main-host>/app/auth/callback/`
     - `https://<main-host>/app/reset/`
     - `https://<console-host>/reset/`
   - Keep the trailing slashes. No `*`, no `**`, no `localhost`, no deploy previews (V5, A35). If something fails with a redirect error, fix the page's URL, do not add a wildcard.
2. Authentication, Providers:
   - **Google:** turn on; paste the Client ID and Client Secret from `google-cloud-oauth.md`. Leave "skip nonce check" off **(unverified)** option name. Copy the callback URL shown here into the Google client (step 3 of that runbook). The secret stays in this dashboard only.
   - **Email:** per Ada's checklist.
   - **Phone:** stays off as a sign-in method; the Confirm phone toggle is on (Ada's row 2).
   - No other provider. Anonymous sign-ins off.
3. Console: there is **no Google on the console** and no console callback (decision 7). Do not add a console OAuth URL anywhere.
4. Automatic linking by verified email stays on, manual linking off (Ada's row 13). Because of linking, the console account's address must not be a Google account (`console-account.md`, A53).

## B. Dev and preview project (synthetic data only)

Redirect URLs (owner decision list):
- `http://localhost:8888/**`
- `https://deploy-preview-*--<main-site-name>.netlify.app/**`

Site URL: `http://localhost:8888/app/`. Use only fake accounts and no real addresses. Never point a preview deploy at the production project's URL or key. Wildcards are acceptable here only because the data is synthetic (review 17.4).

Google on the dev project is optional. If wanted, make a second, separate Google OAuth client for it (JavaScript origin `http://localhost:8888`), never add `localhost` to the production client.

## C. Check (qa-engineer or the owner)

1. Production: start Google sign-in from `https://<main-host>/app/login/`; you should return to `/app/auth/callback/` and then the app.
2. From the dev project, try a sign-in with a `redirectTo` that is not on its list. Expected: Supabase refuses it or falls back to the Site URL **(unverified which)**; test T-OAUTH-2.
3. Production: confirm the list shows exactly the three URLs. Screenshot or copy the list into your own notes, not into the repo.

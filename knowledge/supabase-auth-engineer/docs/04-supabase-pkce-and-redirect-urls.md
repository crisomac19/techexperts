# Supabase: PKCE flow and redirect URLs

Sources (fetched 2026-12-07, GitHub docs source):
- https://supabase.com/docs/guides/auth/sessions/pkce-flow
- https://supabase.com/docs/guides/auth/redirect-urls

## What the docs say

**PKCE**
- After a successful verification the user lands on `https://yourapp.com/...?code=<...>`. "The `code` parameter is commonly known as the Auth Code and can be exchanged for an access token by calling `exchangeCodeForSession(code)`."
- "For security purposes, the code has a validity of 5 minutes and can only be exchanged for an access token once. You will need to restart the authentication flow from scratch if you wish to obtain a new access token."
- Client options: `flowType: 'pkce'`, `detectSessionInUrl: true` (exchange automatically after the redirect), and a custom `storage` adapter where `localStorage` isn't available. In a browser, `persistSession` defaults to true with local storage.
- `exchangeCodeForSession` is used "when `flowType` is set to `pkce`". Without a flow id it uses the most recently stored verifier. If the verifier is gone ("evicted, already used, or from another device") the call fails.

**Redirect URLs**
- The `redirectTo` you pass "should match the Redirect URLs list". Configure it in the dashboard (Authentication, URL Configuration) or `additional_redirect_urls` in `config.toml`.
- **Site URL** is the default redirect when none is given. "Change this from `http://localhost:3000` to your production URL ... This setting is critical for email confirmations and password resets."
- Wildcards: `*` matches non-separator characters (separators are `.` and `/`), `**` matches any characters, `?` one non-separator character. So `http://localhost:3000/*` matches `/foo` but not `/foo/bar`; `/**` matches both.
- "While the globstar (`**`) is useful for local development and preview URLs, we recommend setting the exact redirect URL path for your site URL in production."
- Netlify: set `SITE_URL` to the official URL and add `http://localhost:3000/**` and `https://**--my_org.netlify.app/**` for previews.
- When `redirectTo` is used, email templates may need `{{ .RedirectTo }}` instead of `{{ .SiteURL }}`. **Hearthlist always uses `{{ .RedirectTo }}`** (A47), so a console reset lands on the console host.
- On failure the user is still redirected, with `error`, `error_code`, `error_description` in the URL fragment.

## What this means for Hearthlist

- Client: `createClient(url, publishableKey, { auth: { flowType: 'pkce', detectSessionInUrl: false } })` and one callback page that calls `exchangeCodeForSession` once, then removes `?code=` from the URL. `examples/01-pkce-callback/` does this and refuses double use.
- Allow list (proposed; owner enters it in the dashboard; Nico's `docs/deployment-netlify.md` has the real hostnames). Our site serves the app under `/app/`, so keep patterns narrow:
  - Site URL: the production origin, e.g. `https://<production-host>/app/`
  - `https://<production-host>/app/**`
  - Deploy previews: `https://deploy-preview-*--<site-name>.netlify.app/app/**` (Netlify's deploy-preview host shape is in the Netlify docs, not on this page; confirm against a real preview)
  - Branch deploys, only if used: `https://*--<site-name>.netlify.app/app/**`
  - Local: `http://localhost:8888/app/**` (Netlify CLI's default port; the page's examples use 3000)
  - Never `**` alone or a bare `https://**`.
- Remove localhost entries from the production project when real users arrive (the Google page says the same for Google's origins). If dev and production use separate Supabase projects, each gets only its own list.
- `?next=` after login is our own parameter: accept only paths under `/app/` (`safeNext` in example 1).

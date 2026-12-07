# Supabase: Login with Google

Sources (fetched 2026-12-07, rendered page, "Updated Nov 25, 2026"):
- https://supabase.com/docs/guides/auth/social-sign-in/auth-google (the older URL `.../social-login/auth-google` redirects here; the GitHub source path for it returned 404, so the rendered page was used)
- https://supabase.com/docs/reference/javascript/auth-signinwithoauth

Not fetched: Google's own Cloud Console help pages. Everything about the Google Cloud Console below is as the Supabase page describes it. Re-check the console screens when doing the real setup.

## What the docs say

**Google Cloud (Google Auth Platform console)**
- Prepare a Google Cloud project. In the Google Auth Platform console set up **Audience** (who may sign in), **Data Access (Scopes)** and **Branding / Verification**.
- Required scopes: `openid` (add manually), `.../auth/userinfo.email` and `.../auth/userinfo.profile` (added by default). More scopes, "especially those on the sensitive or restricted list", can trigger Google verification "which may take a long time".
- Branding: verifying your logo and name "may take a few business days". Without a custom domain on the Supabase project, users see `<project-id>.supabase.co` on the consent screen, which "can make your application more susceptible to successful phishing attempts". The docs suggest `auth.example.com`.
- Create an **OAuth client ID**, type **Web application**:
  - **Authorized JavaScript origins**: your app's URL, as origin only ("If your app is hosted on `https://example.com/app` add `https://example.com`"); add `http://localhost:<port>` for local development and remove it when going to production.
  - **Authorized redirect URIs**: your Supabase project's callback URL, shown on the Google provider page of the dashboard (`https://<project-ref>.supabase.co/auth/v1/callback`; the page's own example for local development is `http://127.0.0.1:54321/auth/v1/callback`).
  - Save the Client ID and Client Secret.

**Supabase**
- Dashboard, Authentication, Providers, Google: enable it and paste the Client ID and Client Secret. Locally, `supabase/config.toml` has `[auth.external.google]` with `enabled`, `client_id`, `secret = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET)"` and `skip_nonce_check`. The Management API fields are `external_google_enabled`, `external_google_client_id`, `external_google_secret`.
- The Google client secret lives in Supabase (and Google), never in our repo or in Netlify front-end code.

**Code**
- `supabase.auth.signInWithOAuth({ provider: 'google' })`. In a browser it redirects the page to Google's consent screen, then back.
- "For an implicit flow, that's all you need to do." For PKCE, "provide a `redirectTo` URL which points to a callback route", which "should be added to your redirect allow list", and exchange the code there (`docs/04`).
- `signInWithOAuth` "supports the PKCE flow". Failed sign-ins still redirect back, with the error in the URL (`docs/04`).
- Pre-built options (One Tap, personalized button, `signInWithIdToken`) exist but need extra setup (nonce handling) and are out of scope for the first version.

## What this means for Hearthlist

- Our button is **Continue with Google**, calling `signInWithOAuth({ provider: 'google', options: { redirectTo } })` with `flowType: 'pkce'`. See `examples/01-pkce-callback/`.
- Owner-only setup (runbook goes in `docs/auth/`): Google Cloud project, consent screen, Web client, the two lists above, paste the credentials into Supabase. Authorized JavaScript origins: the production origin and `http://localhost:8888`. Netlify deploy-preview URLs don't need to be in Google's list when the browser only talks to Supabase's callback (our reading; check with a preview deploy).
- Keep to the three default scopes so Google verification stays simple.
- Decide with the owner: a custom domain for the Supabase project (needs a paid plan, check the pricing page) or accept `<project-ref>.supabase.co` on the consent screen for the pre-launch stage.
- An email that already exists as a password account and then uses Google: account linking rules are in Supabase's identity-linking docs, which weren't fetched. Don't assume; read that page before shipping the screens.

# Example 1: Continue with Google, email links and the one callback page

URLs (the canonical list is D16 in `docs/decisions.md`, with `docs/api/auth.md`; always the trailing-slash form): the main site's one callback is `https://<main-host>/app/auth/callback/`, for both a Google PKCE return (`?code=`) and an email confirmation (`?token_hash=...&type=email`). We serve it as a directory index file, `site/app/auth/callback/index.html`: Netlify's "Pretty URLs" is a deprecated post-processing setting we don't rely on, while `dir/index.html` is plain static file serving. The Supabase redirect allow-list entry is that exact URL. The other pages are `/app/login/`, `/app/signup/`, `/app/forgot/` and `/app/reset/` (the recovery link, example 2). There is **no `/app/auth/confirm`**. The console site has no Google and no callback at all. Whether Netlify also answers the no-slash form is **not verified**; netlify-engineer or QA should check it.

`startSignUp` calls `signUp` with `emailRedirectTo` = the exact callback URL (no query string), so the confirmation email returns to this origin (A47). `startGoogleSignIn` calls `signInWithOAuth({ provider: "google" })` with `redirectTo` = the exact callback URL, **with no query string** (it must match the allow-list entry). Where to go after sign-in is not in the URL: the page that starts the flow keeps `next` in `sessionStorage` (key `hl.auth.next`, passed in as `storage`), and the callback reads and removes it once. `handleAuthCallback` runs on that page and handles both things that arrive there:

1. refuses to exchange anything when the URL carries an `error` (in the query string or the fragment);
2. a Google `?code=`: `exchangeCodeForSession` exactly once (single use, valid 5 minutes, only in the browser that started it), even if the page script runs twice;
3. an email confirmation link `?token_hash=...&type=email`: `verifyOtp`, which has no same-browser limit, so a link opened from Mail in Safari still works when sign-up began in the installed app. Only `email`, `signup` and `email_change` are accepted here; the recovery link goes to `/app/reset/` (example 2);
4. removes the code or token from the address bar whether it worked or not;
5. shows one generic message on failure (no provider text);
6. only sends the user to a plain path under `/app/` (`safeNext`, also rejects encoded slashes) read from `sessionStorage`; a `?next=` in the URL is ignored, so `?next=https://evil.example` can't become an open redirect (Vera A36). There is no console variant: the console has no Google sign-in and no callback.

The client is built with `flowType: "pkce"` and `detectSessionInUrl: false`, so this is the only place that exchanges a code or verifies a token. The email template for the confirmation builds its link from `{{ .RedirectTo }}`, never `{{ .SiteURL }}`: `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`, and after it the person lands on `/app/`. The page needs JavaScript to consume the token, so a mail scanner that only fetches the URL doesn't use it up (our reasoning, not tested).

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/01-pkce-callback/*.test.mjs
```

Verified 2026-12-08 on Node 22: 12 of 12 tests pass (after moving `next` from `redirectTo` to `sessionStorage`), against a hand-written fake of `supabase.auth`.

Not verified: a real Google sign-in, a real `exchangeCodeForSession` or `verifyOtp`, a real browser redirect, the no-slash URL on Netlify. Those need a Supabase project with the Google provider configured (`docs/03`) and a browser; run them at G1 with the Playwright e2e from `qa-engineer`.

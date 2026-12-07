# Example 1: Continue with Google, email links and the one callback page

URLs (Wren's flow spec `docs/design/flows/auth.md` §2): the callback is `/app/auth/callback`. We serve it as a directory index file, `site/app/auth/callback/index.html`, and the code always uses the **trailing-slash form `/app/auth/callback/`**. Reason: Netlify's "Pretty URLs" is a deprecated post-processing setting we don't rely on, while `dir/index.html` is plain static file serving. The Supabase redirect allow-list entry is the exact URL `https://<prod>/app/auth/callback/`. The same rule applies to `/app/login/`, `/app/signup/`, `/app/forgot/` and `/app/reset/`. Whether Netlify also answers the no-slash form is **not verified**; netlify-engineer or QA should check it (the allow-list entry would then need the same form).

`startGoogleSignIn` calls `signInWithOAuth({ provider: "google" })` with a `redirectTo` on our own origin. `handleAuthCallback` runs on that page and handles both things that arrive there:

1. refuses to exchange anything when the URL carries an `error` (in the query string or the fragment);
2. a Google `?code=`: `exchangeCodeForSession` exactly once (single use, valid 5 minutes, only in the browser that started it), even if the page script runs twice;
3. an email confirmation link `?token_hash=...&type=email`: `verifyOtp`, which has no same-browser limit, so a link opened from Mail in Safari still works when sign-up began in the installed app. Only `email`, `signup` and `email_change` are accepted here; the recovery link goes to `/app/reset/` (example 2);
4. removes the code or token from the address bar whether it worked or not;
5. shows one generic message on failure (no provider text);
6. only sends the user to a plain path under `/app/` (`safeNext`, also rejects encoded slashes), so `?next=https://evil.example` can't become an open redirect (Vera A36). `callbackPath` and `nextPrefix` let the console origin use its own callback and `/console/` prefix.

The client is built with `flowType: "pkce"` and `detectSessionInUrl: false`, so this is the only place that exchanges a code or verifies a token. The email template for confirmation links to `{{ .SiteURL }}/app/auth/callback/?token_hash={{ .TokenHash }}&type=email&next=/app/`. The page needs JavaScript to consume the token, so a mail scanner that only fetches the URL doesn't use it up (our reasoning, not tested).

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/01-pkce-callback/*.test.mjs
```

Verified 2026-12-07 on Node 22: 11 of 11 tests pass, against a hand-written fake of `supabase.auth`.

Not verified: a real Google sign-in, a real `exchangeCodeForSession` or `verifyOtp`, a real browser redirect, the no-slash URL on Netlify. Those need a Supabase project with the Google provider configured (`docs/03`) and a browser; run them at G1 with the Playwright e2e from `qa-engineer`.

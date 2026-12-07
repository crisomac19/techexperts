# Example 1: Continue with Google and the PKCE callback

`startGoogleSignIn` calls `signInWithOAuth({ provider: "google" })` with a `redirectTo` on our own origin. `handleAuthCallback` runs on that page and:

1. refuses to exchange anything when the URL carries an `error` (in the query string or the fragment);
2. exchanges `?code=` with `exchangeCodeForSession` exactly once (the code is valid for 5 minutes and single-use, see `docs/04`), even if the page script runs twice;
3. removes `?code=` from the address bar whether the exchange worked or not;
4. shows one generic message on failure (no provider text);
5. only sends the user to a plain path under `/app/` (`safeNext`), so `?next=https://evil.example` can't become an open redirect.

The client is meant to be built with `flowType: "pkce"` and `detectSessionInUrl: false`, so this is the only place that exchanges the code.

Run:

```bash
node --test knowledge/supabase-auth-engineer/examples/01-pkce-callback/*.test.mjs
```

Verified 2026-12-07 on Node 22: 7 of 7 tests pass, against a hand-written fake of `supabase.auth`.

Not verified: a real Google sign-in, a real `exchangeCodeForSession`, or a real browser redirect. Those need a Supabase project with the Google provider configured (`docs/03`) and a browser; run them at G1 with the Playwright e2e from `qa-engineer`.

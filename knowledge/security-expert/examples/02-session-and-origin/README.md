# Example 2: console password, session cookie and CSRF checks

`console-auth.mjs` puts three OWASP cheat sheets into code:
- **Password Storage.** scrypt with N=2^17, r=8, p=1 (the OWASP minimum when Argon2id isn't available), a random salt, and a constant-time compare. Node's `maxmem` is raised because the default 32 MiB cap is below the 128 MiB these parameters need.
- **Session Management.**
  - The cookie is `__Host-`, `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, with no `Domain`.
  - It's an HMAC-signed stateless token with a 128-bit random nonce.
  - 15-minute idle timeout and 12-hour absolute timeout.
  - Changing `CONSOLE_SESSION_SECRET` invalidates every session (kill switch).
- **CSRF.**
  - `Sec-Fetch-Site` must be `same-origin` when present.
  - `Origin` must match (the mandatory fallback).
  - The custom header `X-Hearthlist-Console: 1` is required on state-changing requests.

The tests cover the round trip, a tampered payload, secret rotation, both timeouts, the cookie attributes, and cross-site, same-site, legacy-browser and missing-header requests.

Run:

```bash
node --test knowledge/security-expert/examples/02-session-and-origin/*.test.mjs
```

Verified 2026-12-07 on Node 22: 4 of 4 tests pass. The scrypt test takes about half a second, the cost the parameters are meant to impose.

Not covered here: login rate limiting. Use Netlify `config.rateLimit` on `/api/console/login` (netlify-engineer `docs/06-rate-limiting.md`).

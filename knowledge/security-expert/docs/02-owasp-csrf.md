# OWASP: CSRF prevention

Source (fetched 2026-12-07): https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html

## What the cheat sheet says

- For modern browsers you may rely on **Fetch Metadata** (`Sec-Fetch-Site`) plus the documented fallbacks. **A fallback to standard Origin verification is mandatory**, because some legacy browsers don't send `Sec-Fetch-*`. Support is in all modern browsers including Safari 16.4+ (over 98% coverage, per the sheet).
- Policy:
  - reject non-safe methods (POST, PUT, PATCH, DELETE) when `Sec-Fetch-Site: cross-site`;
  - allow `same-origin`;
  - treat `same-site` as allowed only if you trust sibling subdomains;
  - `none` is user-driven navigation.
- Origin verification: if `Origin` is present it must match the target origin. Otherwise fall back to `Referer`.
- `SameSite` cookies help, as defense in depth.
- If an API can't use forms, require a **custom request header**. Cross-site requests can't set one without a CORS preflight.
- Never validate a CSRF token from the cookie alone.

## What this means for Hearthlist

- Updated 2026-12-07 (review A16 to A19): identity is a Bearer token in `Authorization`, which the browser never attaches by itself, so classic cookie CSRF doesn't apply. Every state-changing console endpoint (`/api/console/*` non-GET) still checks:
  1. `Sec-Fetch-Site` is `same-origin`, or is absent;
  2. `Origin` equals the console site's own origin (`process.env.URL`; the main site's origin is refused);
  3. the custom header `X-Hearthlist-Console: 1` is optional now (A17).
  The old fourth check, the `SameSite=Strict` session cookie, is gone. If cookie storage is ever adopted, the Origin check becomes mandatory on every method and the header and `SameSite=Strict` come back (A19).
- There's no CORS allowance for the console or the app (A18). The console has its own origin; its functions are same-origin to its page.
- Example: `examples/02-session-and-origin/` (only `checkRequestOrigin` is still current).

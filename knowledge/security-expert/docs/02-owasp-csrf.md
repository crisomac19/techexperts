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

- Every state-changing console endpoint (`/api/console/*` POST) checks, in order:
  1. `Sec-Fetch-Site` is `same-origin`, or is absent;
  2. `Origin` equals the site origin (`process.env.URL`, a Netlify read-only variable);
  3. the custom header `X-Hearthlist-Console: 1` is present;
  4. the session cookie, `SameSite=Strict`, is valid.
- There's no CORS allowance for the console. Netlify serves the page and the function from the same origin.
- Example: `examples/02-session-and-origin/`.

---
name: web-security
description: "Web security for Hearthlist's functions and pages: console login with scrypt and HMAC-signed HttpOnly cookies, Origin/CSRF checks, Supabase token verification, input validation, security headers and CSP, CORS, and rate limits. Use when building or reviewing any endpoint, login, cookie, header or form."
metadata:
  roster-id: S19
---

# Web security

## Console session (docs/04-agent-console.md §4)
- `CONSOLE_PASSWORD_HASH` = scrypt hash with salt and parameters (Node `crypto.scrypt`). Compare with `crypto.timingSafeEqual`.
- Cookie `console_session=<base64url payload>.<HMAC-SHA256(payload, CONSOLE_SESSION_SECRET)>`; payload has `exp` ≤ 8 h. Flags: `HttpOnly; Secure; SameSite=Strict; Path=/api/console`.
- Verify HMAC (timing-safe) and expiry on every console call. Logout clears the cookie.
- POSTs: require `Origin` to equal the site origin.
- Login: `config.rateLimit` (5/min per IP) + Blobs failure counter → 15-minute lockout after 10 failures.
- Kill switch: `CONSOLE_ENABLED !== "true"` → 404.

## App endpoints
- Require `Authorization: Bearer <Supabase access token>`; verify it with Supabase (`auth.getUser(token)`) before using the service role; then check membership for the household in question.
- Validate input against an explicit schema; reject unknown fields; cap string lengths and array sizes.

## Headers
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (or CSP `frame-ancestors 'none'`), `Permissions-Policy` limited to camera (for `/app/`). CSP for `/app/` and `/console/`: `default-src 'self'`, connect-src only to Supabase, OneSignal, Sentry, PostHog as needed; no inline scripts in the console.

## CORS
Same-origin only. Never `Access-Control-Allow-Origin: *` on authenticated endpoints.

## Output
Escape everything rendered from data (agent files, job titles, pro names). Use `textContent`, not `innerHTML`, for user data.

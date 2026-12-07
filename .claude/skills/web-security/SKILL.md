---
name: web-security
description: "Web security for Hearthlist's functions and pages: Supabase token verification with the publishable key, the super_admin console gate (MFA, role on every request), Origin checks, input validation, security headers and CSP, CORS, and rate limits. Use when building or reviewing any endpoint, login, cookie, header or form."
metadata:
  roster-id: S19
---

# Web security

## Who is calling (details: `function-auth-guard`; rulings: `docs/security/auth-and-console-review.md`)
- Identity only from `Authorization: Bearer <Supabase access token>`, never a cookie, query string or body. No function issues its own session or cookie. There is no console password, no scrypt hash and no HMAC session cookie: those were removed.
- Verify with `auth.getClaims(token)` and the **publishable key** (asymmetric ES256 keys), check `iss`, `aud`, `is_anonymous`, then read `profiles.role` as the caller so RLS applies. No Supabase secret key, `service_role` key or JWT secret anywhere. Then check household membership for the household in question.
- Four classes: public (rate limit + Origin), user (`user` or `super_admin`), super_admin (console), machine (HMAC hooks, provider signatures).
- Console: `super_admin` plus `aal2`, 12 h limit, session-liveness RPC on every request, fresh TOTP (at most 5 min) on Approve. The console runs on its own Netlify origin, with its own `sessionStorage` client and no third-party scripts after sign-in.
- Non-GET requests: `Origin` must equal this site's own origin (per-site list; `localhost:8888` only when `CONTEXT=dev`). Bearer tokens aren't sent automatically, so cookie CSRF doesn't apply, but keep the check.
- Sign-in abuse is limited by Supabase Auth's own rate limits and CAPTCHA, not by our code. Kill switch: `CONSOLE_ENABLED !== "true"` returns 404.

## App endpoints
- Validate input against an explicit schema; reject unknown fields; cap string lengths and array sizes.

## Headers
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (or CSP `frame-ancestors 'none'`), `Permissions-Policy` limited to camera (for `/app/`). CSP for `/app/`: `default-src 'self'`, connect-src only to Supabase, OneSignal, Sentry, PostHog as needed. CSP for the console site: `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` (the exact project host, never `https:` or `*`; no inline or third-party scripts; vendored, pinned supabase-js).

## CORS
Same-origin only. Never `Access-Control-Allow-Origin: *` on authenticated endpoints.

## Output
Escape everything rendered from data (agent files, job titles, pro names). Use `textContent`, not `innerHTML`, for user data.

# OWASP: HTTP security headers and password storage

Sources (fetched 2026-12-07):
- HTTP Headers Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
- Content Security Policy Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
- Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

## Headers (recommended values from the cheat sheet)

| Header | Value |
|---|---|
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` (read the warning first: a misconfiguration locks users out) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| Framing | CSP `frame-ancestors` (it obsoletes `X-Frame-Options`; keep `X-Frame-Options: DENY` for old browsers) |
| `Content-Security-Policy` | Start from `default-src 'self'` and add only what's needed. Avoid `'unsafe-inline'` for scripts. |
| `Permissions-Policy` | Turn off features the page doesn't use |

Netlify applies `_headers` and `netlify.toml` headers only to static files. **Functions must set their own headers** (netlify-engineer docs).

## Password storage

- **Argon2id**: at least 19 MiB of memory, 2 iterations, parallelism 1.
- **If Argon2id isn't available, scrypt**: N = 2^17, r = 8 (1024-byte blocks), p = 1.
- bcrypt: work factor 10 or more, 72-byte input limit. PBKDF2-HMAC-SHA-256: 600,000 or more iterations (FIPS).
- Use a unique salt per password. Hash, don't encrypt. Compare in constant time.

## What this means for Hearthlist

- **Superseded 2026-12-07:** there is no console password and no `/api/console/login` (review §1). Supabase Auth stores bcrypt hashes and rate-limits sign-in itself; we never see or store passwords. Our password policy is Supabase's: minimum 12, no composition rules, paste allowed, leaked-password protection on Pro (A39). The scrypt parameters above are kept only as general OWASP knowledge.
- Rate limits: Supabase Auth's own limits plus CAPTCHA before launch (review §9). Keep Netlify's `config.rateLimit` rules (Free plan: 2 per project) for `/api/chat` and other public endpoints.
- CSP for the console site: `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`. Use the exact project host, never `https:` or `*` (A14, N7).

# OWASP: session management (Agent Console login)

Source (fetched 2026-12-07 from the OWASP Cheat Sheet Series source, OWASP/CheatSheetSeries): https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html

## What the cheat sheet says

- **Entropy.** Session IDs need at least **64 bits** of entropy from a CSPRNG. In hex that's at least 16 characters. Bearer-style tokens should use **at least 128 bits, preferably 160 or more**. Any fixed or predictable part lowers the effective entropy.
- **Storage.** Storing tokens verbatim is only acceptable in a tightly controlled store: high entropy stops guessing, not reuse of a leaked token.
- **Cookie.** `Secure`, `HttpOnly`, `SameSite`, and the `__Host-` prefix ("must be set with `Secure`, must not have a `Domain` attribute, and must use `Path=/`... **Recommended for session IDs**"). The cheat sheet's example:
  `Set-Cookie: __Host-SessionID=<value>; Secure; HttpOnly; SameSite=Strict; Path=/`
- **Timeouts.** Every session needs both an **idle timeout** and an **absolute timeout**. Common idle values are 2 to 5 minutes for high-value apps and 15 to 30 minutes for low-risk ones.
- **Rotation.** Issue a new session after login and after any privilege change. Invalidate it on the server at logout.

## What this means for the Agent Console

- The console is high value: it can commit to main. Use a 15-minute idle timeout (owner convenience with re-login is acceptable) and a 12-hour absolute timeout.
- Netlify Functions are stateless, so the session is an **HMAC-signed cookie** (`__Host-hl_console`) carrying `{iat, exp, last}` and a random nonce, signed with `CONSOLE_SESSION_SECRET` (32+ random bytes, in Netlify env vars only).
  - The function rejects bad signatures, `exp` in the past, and `last` older than the idle timeout.
  - It refreshes `last` on each request.
- Logout clears the cookie. Rotating the secret is the kill switch: it logs everyone out.
- Example: `examples/02-session-and-origin/`.

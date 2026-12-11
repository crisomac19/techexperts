# Draft: OneSignal support request (Token Identity Verification rejects valid JWTs)

Status: draft for the owner to send from the OneSignal dashboard (Help, or support@onesignal.com). Written 2026-12-11. Decision D36.
Send it from the owner's own account. Never attach a private key, a REST API key or a full JWT.

---

**Subject:** Token Identity Verification: valid ES256 JWT rejected with 401 on POST /apps/{app_id}/users

Hello,

Our web app uses Web SDK v16 (160901) from the CDN, with the Custom Code integration. Token Identity Verification is turned on for app `8afd6ba0-9829-442b-9076-bdf6667146e7`. Every `OneSignal.login(externalId, jwt)` fails, so no user or subscription is ever created.

What we see:
- The SDK sends `POST https://api.onesignal.com/apps/8afd6ba0-9829-442b-9076-bdf6667146e7/users` with `Authorization: Bearer <jwt>`. The response is `401 {"errors": ["Access denied.  Please include an 'Authorization: ...' header with a valid API key ..."]}`.
- The same request sent directly from the browser, with the same token, gets the same 401.

What we checked:
- The token is ES256. Its header is `{"alg":"ES256","typ":"JWT"}`, and its signature is raw r||s (JWS format).
- The payload is `{"iss":"<our App ID>","iat":<now>,"exp":<now+3540>,"identity":{"external_id":"<the id passed to login>"}}`.
- We verified the signature in the browser with WebCrypto, against the public key copied with the copy button in Settings > Keys & IDs > Identity Verification. It verifies (true).
- The app's `/sync/.../web` config shows `"jwt_required": true` and `"integration": {"kind":"custom"}`.
- The keys were regenerated several times on 2026-12-10. The last pair was generated and stored together, then checked as above.

Questions:
1. Is there a delay after "Generate New Keys" before the new public key is used to verify tokens?
2. Does the `/users` endpoint need anything else in the JWT, such as a `kid` header?
3. Can you see the reason for the 401 on your side?

We can provide a short-lived test token for a test user if that helps.

Thank you.

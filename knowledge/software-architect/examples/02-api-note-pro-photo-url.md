# Example 2: an API note another agent can build on

What good looks like: written **before** the UI is built, for an agent that hasn't seen the conversation. Every value is concrete, and every error says what the caller should do. This note matches the run-tested function in `knowledge/data-auth-engineer/examples/02-pro-signed-photo-url/` (rewritten 2026-12-07: no secret key; the function signs as the caller and a Storage policy decides).

---

# pro-photo-url  (owner: data-auth-engineer)

Path / table: `POST /api/pro-photo-url` (Netlify Function `netlify/functions/pro-photo-url.mjs`)
Auth: Supabase session, `Authorization: Bearer <access token>`, checked by the app guard (`requireUser`). The caller must be a pro linked to the chore through a `jobs` row; a Storage policy enforces the same link. The function uses only the publishable key plus the caller's token.
Input (JSON):

| Field | Type | Required | Limits |
|---|---|---|---|
| `path` | string | yes | `household/{uuid}/chore/{uuid}/{name}.webp`; name 1–64 of `A–Z a–z 0–9 _ -` |

Output:
- `200` `{ "url": "<signed URL>", "expiresIn": 300 }` with `Cache-Control: no-store`. Use the URL at once; ask again for each view.

Errors:
- `400` `bad_json` / `bad_path`: a client bug; don't retry.
- `401` `sign_in_required`: refresh the session, then retry once.
- `404` `not_found`: not linked to this pro, or no such chore. Show "This photo isn't available." Don't retry.
- `405`: only POST.
- `502` `storage_error`: retry once after 1 s, then show "Couldn't load the photo."

Limits: one Supabase query pair plus one Storage call; well under the 60 s sync limit (5 s client timeout). No rate-limit rule (the Free plan's 2 are used); abuse is bounded by RLS and the 300 s expiry.
Side effects: none stored. Logs carry the request id and status only, never the path or user id.
Example:

```http
POST /api/pro-photo-url
Authorization: Bearer eyJ...
Content-Type: application/json

{"path":"household/11111111-1111-4111-8111-111111111111/chore/c1c1c1c1-0000-4000-8000-0000000000c1/before.webp"}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: no-store

{"url":"https://<project>.supabase.co/storage/v1/object/sign/chore-photos/household/.../before.webp?token=...","expiresIn":300}
```

Changed: 2026-12-07 first version. 2026-12-07 later: signs as the caller instead of with a secret key (owner rule). Open (security review): a pro's own client could request a longer expiry, so a maximum signed-URL lifetime or `download()` is needed before production.

---

Why this is good: the security-relevant choices are explicit and testable. The same 404 is returned for "not yours" and "missing"; the expiry is short; nothing is cached; nothing personal is logged. QA can write tests straight from the Errors list.

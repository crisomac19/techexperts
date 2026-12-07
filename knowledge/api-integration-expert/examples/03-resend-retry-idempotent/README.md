# Example 3: send email through Resend with retries that can't double-send

`email.mjs` is the shape of `netlify/lib/email.mjs`, the only module that calls Resend:
- it sends `Authorization: Bearer`, JSON `{from, to: [...], subject, html}`;
- it sends **one `Idempotency-Key` reused on every attempt** (Resend: unique per request, 24-hour expiry, max 256 characters);
- it retries network errors, `429` and `5xx` with exponential backoff (or `Retry-After`), up to 3 attempts; other `4xx` are final;
- an optional recipient allow-list enforces "no messages to real people without the owner's sign-off" before any request;
- it returns `{ ok, id | error, attempts }` instead of throwing, so the caller decides what to log. It never logs addresses or bodies.

The test runs a local HTTP server that behaves like Resend's idempotency (same key gives the same email id). It proves:
- a `500`, then a dropped connection, then success still produces exactly one email;
- `422` is not retried;
- `429` gives up after 3;
- the allow-list blocks before any network call.

Run:

```bash
node --test knowledge/api-integration-expert/examples/03-resend-retry-idempotent/*.test.mjs
```

Verified 2026-12-07 on Node 22: 4 of 4 tests pass.

Not verified: the real Resend API, and whether it sends `Retry-After` on 429 (the code handles both cases).

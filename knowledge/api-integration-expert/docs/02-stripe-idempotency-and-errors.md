# Stripe idempotent requests and errors

Source (fetched 2026-12-07): https://docs.stripe.com/api/idempotent_requests and https://docs.stripe.com/api/errors

## What the docs say

- Idempotency lets you retry a create or update "without accidentally performing the same operation twice". Send the `Idempotency-Key` header.
- Stripe (API v1) saves the status code and body of the first request with a key once endpoint execution begins; retries with the same key return the saved response, **including `500` errors**.
- Keys: "we suggest using V4 UUIDs, or another random string with enough entropy". "Idempotency keys are up to 255 characters long." Don't use email addresses or personal identifiers as keys.
- Keys can be pruned once they are at least 24 hours old; a reused key after that makes a new request.
- Parameters are compared with the original request; a mismatch is an `idempotency_error` ("re-used on a request that does not match the first request's API endpoint and parameters").
- If parameters fail validation or the request conflicts with one executing concurrently, no result is saved and you can retry. `409 Conflict`: "The request conflicts with another request (perhaps due to using the same idempotent key)."
- "All `POST` requests accept idempotency keys. Don't send idempotency keys in `GET` and `DELETE` requests because it has no effect."
- Error types: `api_error`, `card_error`, `idempotency_error`, `invalid_request_error`.

## What this means for Hearthlist

- Derive the key from our own record, not a fresh random value per attempt: e.g. `quote-accept:{quote_id}` hashed into a UUID-shaped string, so a double tap on "Accept quote" and a network retry both hit the same key. Never put a person's email or phone in it.
- Retry only on network errors, `409` and `5xx` with backoff; never on `card_error` or `invalid_request_error`.
- Observed in the `stripe` Node SDK 23.2.0 source (`RequestSender.js`): for API v1 it adds a random `stripe-node-retry-{uuid}` key to every `POST` that has none, and in Node it retries network failures twice by default (`maxNetworkRetries` 2). That protects one call's retries, not a user tapping twice: still pass our own key for user-triggered creates.

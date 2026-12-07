# Example 1: verify a Stripe webhook, then process each event once

`stripe-webhook.mjs` is the core of `netlify/functions/stripe-webhook.mjs`:

- reads the **raw** body with `req.text()` and verifies it with `stripe.webhooks.constructEvent(rawBody, signature, secret)`;
- answers 400 with no details on any failure;
- records `event.id` before acting, so a redelivered event (Stripe retries for up to three days) is acknowledged with 200 and not processed twice;
- returns 2xx quickly; slow work belongs in a background function.

The test uses the real `stripe` SDK offline: `stripe.webhooks.generateTestHeaderString` signs payloads the way Stripe does, so nothing calls Stripe. It proves:
- a valid event is handled once and a duplicate is not;
- the same JSON re-serialised (different bytes) fails verification, which is why the raw body matters;
- a wrong secret, a missing header and an hour-old timestamp are rejected (the SDK's default tolerance is 300 seconds, `Webhook.DEFAULT_TOLERANCE` in the SDK source);
- the header has the `t=...,v1=...` shape.

The keys in the test are dummies built at runtime; real ones are `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in Netlify env vars, test mode only until the owner signs off.

Run (needs `stripe` installed where you run it):

```bash
node --test knowledge/api-integration-expert/examples/01-stripe-webhook-verify/*.test.mjs
```

Verified 2026-12-07 on Node 22 with `stripe` 23.2.0: 4 of 4 tests pass.

Not verified: delivery from a real Stripe test-mode endpoint or `stripe listen` (needs the Stripe CLI and an account), and the `stripe_events` table that `recordEvent` would write to.

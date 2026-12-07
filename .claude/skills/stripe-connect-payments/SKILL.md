---
name: stripe-connect-payments
description: "Stripe Connect for Hearthlist's pro payments: platform pricing options and fees, charge types, test mode only until the owner signs off, webhooks, amounts in cents, and the open fee decision. Use for any payment, payout, refund or pro onboarding work."
metadata:
  roster-id: S13
---

# Payments with Stripe Connect

**Status: undecided whether Hearthlist handles payments at all** (product document pricing FAQ; `docs/decisions.md`). Build only in **test mode** until the owner decides and signs off.

## Facts (stripe.com/connect/pricing, Dec 2026)
- "Stripe handles pricing": no Connect fees for the platform.
- "You handle pricing": **0.25% + 25¢ per payout** sent to a pro.
- Card processing fees are separate (stripe.com/pricing).
- Connect has three charge types (docs.stripe.com/connect/charges). The architect picks one in an ADR before building.

## Rules
1. Test keys only (`sk_test_…`, `pk_test_…`). A live key in any environment needs the owner's written sign-off.
2. Amounts are integers in cents plus a currency; never floats.
3. Every create call sends an `Idempotency-Key`.
4. `/api/stripe-webhook` verifies the signature with `STRIPE_WEBHOOK_SECRET` on the raw body; the database is updated from webhooks, not from client redirects.
5. Store Stripe IDs (`payments.stripe_payment_id`, `pros.stripe_account_id`), never card data.
6. Refunds and disputes are logged in `audit_events`.
7. Security-expert reviews every payment change.

// Uses the real stripe SDK offline: generateTestHeaderString signs a payload like Stripe does.
import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { handleStripeWebhook } from "./stripe-webhook.mjs";

const stripe = new Stripe("sk_test_" + "x".repeat(24)); // dummy; no network call is made
const endpointSecret = "whsec_" + "test".repeat(8);     // dummy signing secret built at runtime
const payload = JSON.stringify({ id: "evt_test_1", object: "event", type: "payment_intent.succeeded",
  data: { object: { id: "pi_1", amount: 12500, currency: "usd" } } }, null, 2);

function makeDeps() {
  const seen = new Set(), handled = [];
  return { stripe, endpointSecret, handled,
    recordEvent: async (id) => (seen.has(id) ? false : (seen.add(id), true)),
    handle: async (e) => handled.push(e.type) };
}
const post = (body, sig) => new Request("https://x/api/stripe-webhook", {
  method: "POST", body, headers: sig ? { "stripe-signature": sig } : {} });
const sign = (body, secret = endpointSecret, timestamp) =>
  stripe.webhooks.generateTestHeaderString({ payload: body, secret, timestamp });

test("a correctly signed event is handled once; a redelivery is acknowledged but not re-run", async () => {
  const deps = makeDeps();
  const r1 = await handleStripeWebhook(post(payload, sign(payload)), deps);
  assert.equal(r1.status, 200);
  const r2 = await handleStripeWebhook(post(payload, sign(payload)), deps);
  assert.deepEqual(await r2.json(), { received: true, duplicate: true });
  assert.deepEqual(deps.handled, ["payment_intent.succeeded"]);
});

test("re-serialised JSON fails: verification needs the raw body", async () => {
  const deps = makeDeps();
  const reserialised = JSON.stringify(JSON.parse(payload)); // same data, different bytes
  const res = await handleStripeWebhook(post(reserialised, sign(payload)), deps);
  assert.equal(res.status, 400);
  assert.equal(deps.handled.length, 0);
});

test("wrong secret, missing header and stale timestamp are rejected", async () => {
  const deps = makeDeps();
  assert.equal((await handleStripeWebhook(post(payload, sign(payload, "whsec_other")), deps)).status, 400);
  assert.equal((await handleStripeWebhook(post(payload, null), deps)).status, 400);
  const old = Math.floor(Date.now() / 1000) - 60 * 60; // an hour old: outside the default 300 s tolerance
  assert.equal((await handleStripeWebhook(post(payload, sign(payload, endpointSecret, old)), deps)).status, 400);
  assert.equal(deps.handled.length, 0);
});

test("the header has the t=...,v1=... shape", () => {
  assert.match(sign(payload), /^t=\d+,v1=[0-9a-f]{64}$/);
});

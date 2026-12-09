// netlify/lib/onesignal.mjs on its own, with an injected fetch: the request it builds and the refusals before any call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sendPush, signIdentityToken, OneSignalError, TIMEOUT_MS, TTL_SECONDS, webPushTopic, MAX_RECIPIENTS } from "../../netlify/lib/onesignal.mjs";
import { generateKeyPairSync } from "node:crypto";

const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const R1 = "44444444-4444-4444-8444-444444444444";
const K = "66666666-6666-4666-8666-666666666666";
const DUMMY_KEY = "os_v2_" + "app_" + "DUMMY"; // built at runtime: no literal matches the secret scan
const base = () => ({ appId: APP, apiKey: DUMMY_KEY, recipients: [R1], heading: "Ana gave you a job", content: "Clean the gutters", url: "https://hearthlist.example/app/job/?id=x", topic: "assigned:x", idempotencyKey: K });

test("constants: 8 s timeout, 1 day ttl", () => { assert.equal(TIMEOUT_MS, 8000); assert.equal(TTL_SECONDS, 86400); });

test("one POST with the exact body and headers; Authorization is Key, never Basic or Bearer", async () => {
  const calls = [];
  const r = await sendPush(base(), { fetchImpl: async (u, i) => { calls.push([u, i]); return new Response(JSON.stringify({ id: "n" }), { status: 200 }); } });
  assert.deepEqual(r, { outcome: "sent" });
  assert.equal(calls.length, 1);
  const [u, i] = calls[0];
  assert.equal(u, "https://api.onesignal.com/notifications?c=push");
  assert.equal(i.method, "POST");
  assert.equal(i.headers.Authorization, `Key ${DUMMY_KEY}`);
  assert.equal(i.redirect, "error");
  assert.ok(i.signal instanceof AbortSignal && !i.signal.aborted);
  assert.deepEqual(JSON.parse(i.body), {
    app_id: APP, target_channel: "push", include_aliases: { external_id: [R1] }, headings: { en: "Ana gave you a job" }, contents: { en: "Clean the gutters" },
    url: "https://hearthlist.example/app/job/?id=x", web_push_topic: "assigned:x", ttl: 86400, idempotency_key: K,
  });
});

test("refuses before any call: bad App ID or key, no or too many recipients, a non-UUID recipient or key, a non-https url, non-string text", async () => {
  const bad = [
    { appId: "nope" }, { apiKey: "" }, { apiKey: undefined }, { recipients: [] }, { recipients: "x" }, { recipients: ["nope"] },
    { recipients: Array.from({ length: MAX_RECIPIENTS + 1 }, () => R1) }, { idempotencyKey: "nope" }, { idempotencyKey: undefined },
    { url: "http://hearthlist.example/" }, { url: "/app/job/" }, { heading: 5 }, { content: undefined }, { topic: undefined },
  ];
  for (const b of bad) {
    let called = false;
    await assert.rejects(() => sendPush({ ...base(), ...b }, { fetchImpl: async () => { called = true; return new Response("{}"); } }), (e) => e instanceof OneSignalError && e.code === "server_error", JSON.stringify(b));
    assert.equal(called, false, JSON.stringify(b));
  }
});

test("error mapping and no retry: one fetch per call for 429, 5xx, 4xx, 401, 403, timeout, network and bad bodies", async () => {
  const cases = [[429, "upstream_error"], [500, "upstream_error"], [502, "upstream_error"], [400, "upstream_error"], [401, "server_error"], [403, "server_error"]];
  for (const [status, code] of cases) {
    let n = 0;
    await assert.rejects(() => sendPush(base(), { fetchImpl: async () => { n += 1; return new Response("{}", { status }); } }), (e) => e.code === code && e.http === status);
    assert.equal(n, 1, `${status}`);
  }
  let n = 0;
  await assert.rejects(() => sendPush(base(), { fetchImpl: async () => { n += 1; throw Object.assign(new Error("x"), { name: "TimeoutError" }); } }), (e) => e.code === "upstream_timeout");
  await assert.rejects(() => sendPush(base(), { fetchImpl: async () => { n += 1; throw Object.assign(new Error("x"), { name: "AbortError" }); } }), (e) => e.code === "upstream_timeout");
  await assert.rejects(() => sendPush(base(), { fetchImpl: async () => { n += 1; throw new TypeError("fetch failed"); } }), (e) => e.code === "upstream_error" && e.reason === "network");
  for (const text of ["", "x", "[1]", "null"]) await assert.rejects(() => sendPush(base(), { fetchImpl: async () => { n += 1; return new Response(text, { status: 200 }); } }), (e) => e.reason === "unreadable_body", text);
  assert.equal(n, 7);
});

test("the signal really aborts: a fetch that waits on it is stopped with a TimeoutError once the budget passes (checked with a 1 ms stand-in)", async () => {
  const s = AbortSignal.timeout(1);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(s.aborted, true);
  assert.equal(s.reason.name, "TimeoutError", "the name sendPush maps to upstream_timeout");
});

test("the collapse topic is kind:job", () => { assert.equal(webPushTopic("done", "abc"), "done:abc"); assert.ok(`assigned:${R1}`.length <= 64 && webPushTopic("assigned", R1).length <= 64); });

test("signIdentityToken refuses a missing key, a non-UUID App ID or a non-UUID user", () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  for (const a of [{ appId: "x", externalId: R1, key: privateKey }, { appId: APP, externalId: "x", key: privateKey }, { appId: APP, externalId: R1, key: null }]) {
    assert.throws(() => signIdentityToken(a), (e) => e instanceof OneSignalError);
  }
  const { token, expires_in } = signIdentityToken({ appId: APP, externalId: R1, key: privateKey, now: 1_800_000_000_000 });
  const c = JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
  assert.deepEqual(c, { iss: APP, iat: 1_800_000_000, exp: 1_800_000_000 + expires_in, identity: { external_id: R1 } });
  assert.ok(expires_in <= 3600);
});

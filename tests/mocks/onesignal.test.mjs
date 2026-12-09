// Self-test for the OneSignal mock (ADR 0007 section 9), driven two ways: raw HTTP (the mock's own rules) and the REAL
// netlify/lib/onesignal.mjs client plus the REAL netlify/lib/notify-text.mjs pointed at the mock through fetchImpl (the contract:
// the nine fields, the header, the text rules, the error mapping). A mock that accepts what the product never sends, or refuses what it does, fails here.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import os from "node:os";
import { startOnesignalMock, validateBody, HEADING_MAX, CONTENT_MAX } from "./onesignal.mjs";
import { sendPush, webPushTopic, TTL_SECONDS, OneSignalError } from "../../netlify/lib/onesignal.mjs";
import { buildAlertText } from "../../netlify/lib/notify-text.mjs";

let mock;
before(async () => { mock = await startOnesignalMock(); });
after(async () => { await mock.close(); });
beforeEach(() => mock.reset());

const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const R1 = "11111111-1111-4111-8111-111111111111", R2 = "22222222-2222-4222-8222-222222222222";
const JOB = "33333333-3333-4333-8333-333333333333", JOB2 = "44444444-4444-4444-8444-444444444444";
const KEY = `os_v2_${"app_"}${Math.random().toString(36).slice(2)}DUMMY`; // a dummy; the mock must never store it
const idem = () => crypto.randomUUID();
const good = (over = {}) => ({
  app_id: APP, target_channel: "push", include_aliases: { external_id: [R1] },
  headings: { en: "Ana gave you a job" }, contents: { en: "Clean the gutters" },
  url: `https://hearthlist.example/app/job/?id=${JOB}`, web_push_topic: `assigned:${JOB}`, ttl: 86400, idempotency_key: idem(), ...over,
});
const post = (body, { auth = `Key ${KEY}`, query = "?c=push", headers = {}, raw } = {}) => fetch(`${mock.url}/notifications${query}`, {
  method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}), ...headers }, body: raw ?? JSON.stringify(body),
});
const ctl = (p, body, method = "POST") => fetch(`${mock.url}/__mock${p}`, { method, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) }).then((r) => r.json());

test("a body that is exactly ADR 0007 section 2 is accepted and answered 200 { id, external_id: <the key> }", async () => {
  const b = good();
  const r = await post(b);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.match(j.id, /^[0-9a-f-]{36}$/);
  assert.equal(j.external_id, b.idempotency_key);
  assert.deepEqual(validateBody(b), []);
});

test("the nine fields are the whole contract: every extra OneSignal field is a 400, one by one", async () => {
  const extras = {
    include_player_ids: [R1], include_subscription_ids: [R1], include_external_user_ids: [R1], included_segments: ["Subscribed Users"], excluded_segments: ["x"],
    filters: [{ field: "tag" }], data: { job: JOB }, big_picture: "https://x.example/a.png", chrome_web_image: "https://x.example/a.png", chrome_web_icon: "https://x.example/i.png",
    chrome_web_badge: "https://x.example/b.png", firefox_icon: "https://x.example/i.png", template_id: APP, subtitle: { en: "x" }, buttons: [{ id: "a", text: "a" }], web_buttons: [{ id: "a", text: "a" }],
    send_after: "2026-12-10 09:00:00 GMT-0500", delayed_option: "timezone", priority: 10, collapse_id: "x", name: "campaign", custom_data: {}, web_url: "https://x.example/", app_url: "x://", ios_sound: "x", is_ios: true,
  };
  for (const [k, v] of Object.entries(extras)) {
    const r = await post(good({ [k]: v }));
    assert.equal(r.status, 400, `${k} must be refused`);
    assert.match(JSON.stringify((await r.json()).errors), new RegExp(`field not in ADR 0007 section 2: ${k}`));
  }
});

test("targeting is only external ids that are UUIDs: other alias labels, an email, a phone, a non-UUID, duplicates, none, and too many are refused", async () => {
  const cases = [
    { include_aliases: { onesignal_id: [R1] } }, { include_aliases: { external_id: [R1], onesignal_id: [R2] } }, { include_aliases: { external_id: ["ana@example.test"] } },
    { include_aliases: { external_id: ["+15555550100"] } }, { include_aliases: { external_id: ["not-a-uuid"] } }, { include_aliases: { external_id: ["AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"] } },
    { include_aliases: { external_id: [R1, R1] } }, { include_aliases: { external_id: [] } }, { include_aliases: {} }, { include_aliases: [R1] }, { include_aliases: "all" },
    { include_aliases: { external_id: Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`) } },
    { target_channel: "email" }, { target_channel: undefined },
  ];
  for (const c of cases) assert.equal((await post(good(c))).status, 400, JSON.stringify(c).slice(0, 80));
  assert.equal((await post(good({ include_aliases: { external_id: [R1, R2] } }))).status, 200, "two distinct UUIDs are fine");
});

test("text rules: one language, non-empty, no braces, controls, bidi or zero-width characters, no doubled or untrimmed whitespace, within 60 and 120 code points", async () => {
  const cases = [
    { headings: { en: "Ana gave you a job", fr: "x" } }, { headings: { fr: "x" } }, { headings: "Ana gave you a job" }, { headings: { en: "" } }, { headings: { en: "  " } },
    { contents: { en: "{{ name }}" } }, { contents: { en: "Fix {a}" } }, { contents: { en: "tab\there" } }, { contents: { en: "line\nbreak" } }, { contents: { en: "\u202Eevil" } },
    { contents: { en: "zero\u200Bwidth" } }, { contents: { en: "a  b" } }, { contents: { en: " leading" } }, { contents: { en: "x".repeat(CONTENT_MAX + 1) } },
    { headings: { en: `${"x".repeat(HEADING_MAX - 14)} gave you a job` } },
  ];
  for (const c of cases) assert.equal((await post(good(c))).status, 400, JSON.stringify(c).slice(0, 80));
  assert.equal((await post(good({ contents: { en: "x".repeat(CONTENT_MAX) } }))).status, 200, "exactly the maximum is fine");
  assert.equal((await post(good({ contents: { en: "Fix the 🔧 tap" } }))).status, 200, "an emoji is a character, not an error");
});

test("the link: https only, no credentials, path /app/job/, the query exactly ?id=<uuid>, no fragment, and the topic must name the same job and a known kind", async () => {
  const bad = [
    `http://hearthlist.example/app/job/?id=${JOB}`, `https://u:p@hearthlist.example/app/job/?id=${JOB}`, `https://hearthlist.example/app/jobs/?id=${JOB}`, `https://hearthlist.example/app/job?id=${JOB}`,
    `https://hearthlist.example/app/job/?id=${JOB}&x=1`, `https://hearthlist.example/app/job/?id=${JOB}#top`, "https://hearthlist.example/app/job/", "https://hearthlist.example/app/job/?id=abc",
    `https://hearthlist.example/app/job/?foo=${JOB}`, "javascript:alert(1)", "/app/job/?id=" + JOB, 42,
  ];
  for (const url of bad) assert.equal((await post(good({ url }))).status, 400, String(url));
  for (const web_push_topic of [`assigned:${JOB2}`, `done:${JOB2}`, `reopened:${JOB}`, `assigned-${JOB}`, JOB, `assigned:${JOB}x`, "assigned:", 7]) assert.equal((await post(good({ web_push_topic }))).status, 400, String(web_push_topic));
  assert.equal((await post(good({ web_push_topic: `done:${JOB}` }))).status, 400, "a 'gave you a job' heading with a done topic is a mismatch");
  assert.equal((await post(good({ web_push_topic: `done:${JOB}`, headings: { en: "Ana finished a job" }, contents: { en: "Clean the gutters. Review it." } }))).status, 200);
  assert.equal((await post(good({ web_push_topic: `done:${JOB}`, headings: { en: "Ana finished a job" }, contents: { en: "Clean the gutters" } }))).status, 400, "a done alert without 'Review it.' is refused");
});

test("ttl, app_id and the idempotency key: ttl is an integer up to 86400; the key must be an RFC 9562 UUID (version 1 to 8, variant 8 to b); missing fields are named", async () => {
  for (const c of [{ ttl: 0 }, { ttl: 86401 }, { ttl: 1.5 }, { ttl: "86400" }, { app_id: "not-a-uuid" }, { app_id: APP.toUpperCase() },
    { idempotency_key: "not-a-uuid" }, { idempotency_key: "00000000-0000-0000-0000-000000000000" }, { idempotency_key: "11111111-1111-9111-8111-111111111111" }, { idempotency_key: "11111111-1111-4111-c111-111111111111" }, { idempotency_key: 5 }]) {
    assert.equal((await post(good(c))).status, 400, JSON.stringify(c));
  }
  for (const k of ["app_id", "target_channel", "include_aliases", "headings", "contents", "url", "web_push_topic", "ttl", "idempotency_key"]) {
    const b = good(); delete b[k];
    const r = await post(b);
    assert.equal(r.status, 400, `missing ${k}`);
    assert.match(JSON.stringify(await r.json()), new RegExp(`missing field: ${k}`));
  }
  assert.equal((await post(good({ ttl: 86400, idempotency_key: "0192d3b4-7d1e-7a3b-9c5d-123456789abc" }))).status, 200, "a version 7 UUID is a valid RFC 9562 key");
});

test("Authorization is Key <key>: Basic, Bearer, none and an empty Key are 401; the query must be c=push; a body that is not JSON, not an object or too big is 400; other methods 405", async () => {
  for (const auth of [`Basic ${KEY}`, `Bearer ${KEY}`, "Key", "Key ", "", KEY]) assert.equal((await post(good(), { auth })).status, 401, JSON.stringify(auth));
  assert.equal((await post(good(), { query: "" })).status, 400);
  assert.equal((await post(good(), { query: "?c=email" })).status, 400);
  assert.equal((await post(null, { raw: "{not json" })).status, 400);
  for (const raw of ["[]", "null", '"x"', "42"]) assert.equal((await post(null, { raw })).status, 400, raw);
  assert.equal((await post(null, { raw: JSON.stringify({ ...good(), pad: "x".repeat(9000) }) })).status, 400, "over the body cap");
  assert.equal((await post(good(), { headers: { "content-type": "text/plain" } })).status, 400);
  assert.equal((await fetch(`${mock.url}/notifications?c=push`)).status, 405);
  assert.equal((await fetch(`${mock.url}/other`)).status, 404);
});

test("the request log records what was asked and how it ended, and never the key; refused bodies are recorded with their reasons", async () => {
  await post(good({ data: { x: 1 } }));
  await post(good(), { auth: `Bearer ${KEY}` });
  await post(good());
  const log = mock.requests();
  assert.equal(log.length, 3);
  assert.deepEqual(log.map((r) => [r.authKind, r.keyPresent, r.valid, r.status]), [["Key", true, false, 400], ["Bearer", true, false, 401], ["Key", true, true, 200]]);
  assert.ok(log[0].errors.some((e) => /data/.test(e)));
  assert.ok(!JSON.stringify(log).includes(KEY) && !JSON.stringify(await (await fetch(`${mock.url}/__mock/requests`)).json()).includes(KEY), "the key is never stored");
  assert.deepEqual(log.map((r) => r.seq), [1, 2, 3]);
});

test("idempotency: the same key sends once and returns the same id; every request is logged; deliveries() lists the key once; a new key is a new delivery", async () => {
  const b = good();
  const a1 = await (await post(b)).json();
  const a2 = await (await post(b)).json();
  const a3 = await (await post(good())).json();
  assert.equal(a1.id, a2.id);
  assert.notEqual(a1.id, a3.id);
  assert.deepEqual(mock.requests().map((r) => r.deduped), [false, true, false]);
  const d = await ctl("/deliveries", null, "GET");
  assert.equal(d.length, 2);
  assert.deepEqual(d.map((x) => x.count), [2, 1]);
  assert.equal(d[0].key, b.idempotency_key);
});

test("scripted answers: no subscribers, one skipped recipient, 400, 401, 403, 429, 500, bad JSON; times limits them; reset clears them", async () => {
  const set = (mode, extra) => ctl("/script", { mode, ...extra });
  await set("no_subscribers");
  let r = await post(good()); assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { id: "", errors: ["All included players are not subscribed"] });
  assert.equal((await ctl("/deliveries", null, "GET")).length, 0, "nobody was subscribed, so nothing was delivered");
  await set("invalid_aliases");
  r = await post(good({ include_aliases: { external_id: [R1, R2] } })); const j = await r.json();
  assert.equal(r.status, 200); assert.ok(j.id); assert.deepEqual(j.errors, { invalid_aliases: { external_id: [R1] } });
  for (const s of [400, 401, 403, 429, 500]) { await set(String(s)); assert.equal((await post(good())).status, s, `status ${s}`); }
  await set("badjson");
  r = await post(good()); assert.equal(r.status, 200); await assert.rejects(r.json());
  await set("500", { times: 1 });
  assert.equal((await post(good())).status, 500);
  assert.equal((await post(good())).status, 200, "the second call passes");
  await set("500"); mock.reset();
  assert.equal((await post(good())).status, 200);
  assert.equal(mock.requests().length, 1);
  await set("500"); await set(null);
  assert.equal((await post(good())).status, 200, "a null mode clears the script");
});

test("a scripted failure never hides an invalid body: validation runs first, so a bad payload is a 400 whatever the script says", async () => {
  await ctl("/script", { mode: "500" });
  assert.equal((await post(good({ data: { x: 1 } }))).status, 400);
  assert.equal((await post(good(), { auth: "Bearer x" })).status, 401);
});

test("a failed attempt does not burn the key: after a scripted 5xx the same key succeeds and is delivered once", async () => {
  const b = good();
  await ctl("/script", { mode: "500", times: 1 });
  assert.equal((await post(b)).status, 500);
  assert.equal((await post(b)).status, 200);
  const d = await ctl("/deliveries", null, "GET");
  assert.equal(d.length, 1); assert.equal(d[0].key, b.idempotency_key);
});

test("the delay mode waits delayMs and then answers normally; the client can give up first", async () => {
  await ctl("/script", { mode: "delay", delayMs: 400 });
  const t0 = Date.now();
  assert.equal((await post(good())).status, 200);
  assert.ok(Date.now() - t0 >= 380, "it waited");
  await ctl("/script", { mode: "delay", delayMs: 5000 });
  const t1 = Date.now();
  await assert.rejects(fetch(`${mock.url}/notifications?c=push`, { method: "POST", headers: { "content-type": "application/json", authorization: `Key ${KEY}` }, body: JSON.stringify(good()), signal: AbortSignal.timeout(150) }));
  assert.ok(Date.now() - t1 < 2000);
});

test("it listens on 127.0.0.1 only: an address of another interface is refused", async (t) => {
  assert.match(mock.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const other = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
  if (!other) return t.skip("no non-loopback interface in this sandbox: nothing to probe");
  await new Promise((resolve, reject) => {
    const s = net.connect({ host: other, port: mock.port, timeout: 1000 });
    s.on("connect", () => { s.destroy(); reject(new Error(`reachable on ${other}`)); });
    s.on("error", resolve); s.on("timeout", () => { s.destroy(); resolve(); });
  });
});

// ---- the contract with the real client and the real text builder ----
const toMock = (url, init) => fetch(String(url).replace("https://api.onesignal.com", mock.url), init);
const send = (over = {}) => {
  const text = buildAlertText(over.event ?? "assigned", { title: over.title ?? "Clean the gutters", actorName: over.name ?? "Ana" });
  return sendPush({ appId: APP, apiKey: KEY, recipients: over.recipients ?? [R1], heading: text.heading, content: text.content, url: `https://hearthlist.example/app/job/?id=${JOB}`,
    topic: webPushTopic(over.event ?? "assigned", JOB), idempotencyKey: over.key ?? idem() }, { fetchImpl: toMock });
};

test("contract: the real sendPush body passes the mock for both alerts; the mock records exactly nine fields, Key auth, c=push, ttl = the client's TTL", async () => {
  assert.deepEqual(await send(), { outcome: "sent" });
  assert.deepEqual(await send({ event: "done" }), { outcome: "sent" });
  const log = mock.requests();
  assert.deepEqual(log.map((r) => [r.authKind, r.query.c, r.valid, r.status]), [["Key", "push", true, 200], ["Key", "push", true, 200]]);
  assert.deepEqual(Object.keys(log[0].body).sort(), ["app_id", "contents", "headings", "idempotency_key", "include_aliases", "target_channel", "ttl", "url", "web_push_topic"]);
  assert.equal(log[0].body.ttl, TTL_SECONDS);
  assert.deepEqual(log.map((r) => r.body.headings.en), ["Ana gave you a job", "Ana finished a job"]);
});

test("contract: the worst-case text the real builder can produce (40-character name, 100-character title, emoji) is within the mock's limits", async () => {
  const name = "N".repeat(39) + "é", title = Array.from({ length: 30 }, () => "wordy").join(" ") + " 🔧";
  for (const event of ["assigned", "done"]) assert.deepEqual(await send({ event, name, title }), { outcome: "sent" });
  const t = mock.requests().map((r) => [Array.from(r.body.headings.en).length, Array.from(r.body.contents.en).length]);
  assert.ok(t.every(([h, c]) => h <= HEADING_MAX && c <= CONTENT_MAX), JSON.stringify(t));
  assert.deepEqual(await send({ name: "{{ x }}", title: "{{ leak }}\u202E\u200B\n\t x" }), { outcome: "sent" }, "text the builder cleans never trips the mock's text rules");
});

test("contract: the real client maps the mock's answers: 200 with no id is no_subscribers, 429 and 500 upstream_error (never retried), 401 server_error, bad JSON upstream_error, slow upstream_timeout", async () => {
  await ctl("/script", { mode: "no_subscribers" });
  assert.deepEqual(await send(), { outcome: "no_subscribers" });
  const code = async (mode) => { await ctl("/script", { mode }); mock.requests().length = 0; try { await send(); return "ok"; } catch (e) { assert.ok(e instanceof OneSignalError); return `${e.code}:${e.reason}:${mock.requests().length}`; } };
  assert.equal(await code("429"), "upstream_error:onesignal_retryable:1");
  assert.equal(await code("500"), "upstream_error:onesignal_retryable:1");
  assert.equal(await code("400"), "upstream_error:onesignal_rejected:1");
  assert.equal(await code("401"), "server_error:onesignal_auth:1");
  assert.equal(await code("403"), "server_error:onesignal_auth:1");
  assert.equal(await code("badjson"), "upstream_error:unreadable_body:1");
});

test("contract: the client's own 8 s budget is what stops a slow upstream (a stand-in 150 ms signal proves the abort path against the mock's delay mode)", async () => {
  await ctl("/script", { mode: "delay", delayMs: 2500 });
  const slow = (url, init) => toMock(url, { ...init, signal: AbortSignal.timeout(150) });
  await assert.rejects(sendPush({ appId: APP, apiKey: KEY, recipients: [R1], heading: "Ana gave you a job", content: "x", url: `https://hearthlist.example/app/job/?id=${JOB}`, topic: `assigned:${JOB}`, idempotencyKey: idem() }, { fetchImpl: slow }),
    (e) => e instanceof OneSignalError && e.code === "upstream_timeout");
});

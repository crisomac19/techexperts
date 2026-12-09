// POST /api/notify through the REAL guard (requireUser), the real supabase-js client against the local Supabase stand-in, with the notify_begin RPC
// scripted and OneSignal replaced by a fake behind globalThis.fetch. No real network, dummy keys only. ADR 0007 sections 2, 7, 8, 9.
import { test, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startMockSupabase } from "../auth/helpers/mock-supabase.mjs";

const { default: notify, config } = await import("../../netlify/functions/notify.mjs");
const { guardInfo } = await import("../../netlify/lib/auth/index.mjs");

const SITE = "https://hearthlist.example";
const PUB = "sb_publishable_testkey123";
const APP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REST_KEY = "os_v2_" + "app_" + "DUMMYKEY".repeat(3); // built at runtime so no literal matches the secret scan
const UID = "11111111-1111-4111-8111-111111111111";
const ANA = "44444444-4444-4444-8444-444444444444";
const BEN = "55555555-5555-4555-8555-555555555555";
const CHORE = "33333333-3333-4333-8333-333333333333";
const KEY = "66666666-6666-4666-8666-666666666666";
const TITLE = "Clean the gutters";
const NAME = "Zelda";

const sb = await startMockSupabase({ roles: { [UID]: "user" } });
after(() => sb.close());
const token = () => sb.mint({ sub: UID, exp: Math.floor(Date.now() / 1000) + 3600 });

let rpcReply, osReply, rpcCalls, osCalls, logs, realFetch;
const realConsole = { log: console.log, error: console.error, warn: console.warn };
const okRpc = (over = {}) => ({ ok: true, recipients: [ANA], idempotency_key: KEY, title: TITLE, actor_name: NAME, ...over });
const osOk = () => new Response(JSON.stringify({ id: "99999999-9999-4999-8999-999999999999", external_id: KEY }), { status: 200 });

beforeEach(() => {
  for (const k of ["NOTIFY_ENABLED", "DEV_ONESIGNAL_URL", "CHAT_ENABLED", "PROS_ENABLED"]) delete process.env[k];
  process.env.URL = SITE;
  process.env.CONTEXT = "dev"; // lets the guard accept the http loopback Supabase stand-in
  process.env.SUPABASE_URL = sb.url;
  process.env.SUPABASE_PUBLISHABLE_KEY = PUB;
  process.env.ONESIGNAL_APP_ID = APP_ID;
  process.env.ONESIGNAL_REST_API_KEY = REST_KEY;
  rpcReply = () => okRpc();
  osReply = () => osOk();
  rpcCalls = []; osCalls = []; logs = [];
  for (const k of ["log", "error", "warn"]) console[k] = (...a) => { logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    const headers = new Headers(init?.headers ?? input.headers);
    if (url.hostname === "api.onesignal.com" || url.port === "54334") {
      osCalls.push({ method: init?.method, url: url.href, headers, body: init?.body ? JSON.parse(init.body) : null, signal: init?.signal, redirect: init?.redirect });
      return osReply(osCalls.length);
    }
    const m = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
    if (url.origin === sb.url && m && m[1] === "notify_begin") {
      rpcCalls.push({ name: m[1], body: JSON.parse(init.body), authorization: headers.get("authorization"), apikey: headers.get("apikey") });
      const r = rpcReply();
      return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(input, init);
  };
});
afterEach(() => { globalThis.fetch = realFetch; Object.assign(console, realConsole); });

const call = (body, { headers = {}, method = "POST", raw, auth = true, ctx = { requestId: "req-01abc" } } = {}) => notify(new Request(`${SITE}/api/notify`, {
  method, headers: { "Content-Type": "application/json", Origin: SITE, "Sec-Fetch-Site": "same-origin", ...(auth ? { Authorization: `Bearer ${token()}` } : {}), ...headers },
  ...(method === "GET" ? {} : { body: raw ?? JSON.stringify(body) }),
}), ctx);
const B = (over = {}) => ({ chore_id: CHORE, event: "assigned", ...over });
const json = async (res) => JSON.parse(await res.text());
const noCalls = () => assert.equal(rpcCalls.length + osCalls.length, 0);

test("user route with the right path, and no rateLimit rule (both Free-plan rules are used)", () => {
  assert.equal(guardInfo(notify)?.kind, "user");
  assert.equal(config.path, "/api/notify");
  assert.equal(config.rateLimit, undefined);
});

test("401 without a token and with a cookie only; cross-site and foreign Origin 403: nothing runs", async () => {
  assert.equal((await call(B(), { auth: false })).status, 401);
  assert.equal((await call(B(), { auth: false, headers: { Cookie: `sb-access-token=${token()}` } })).status, 401);
  assert.equal((await call(B(), { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await call(B(), { headers: { Origin: "https://evil.example" } })).status, 403);
  noCalls();
});

test("405 for a wrong method, before the kill switch, the keys, the body and everything else", async () => {
  process.env.NOTIFY_ENABLED = "false";
  delete process.env.ONESIGNAL_APP_ID;
  const res = await call(null, { method: "GET" });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("allow"), "POST");
  noCalls();
});

test("kill switch: only the exact value false turns it off, before the keys, the body, the RPC and OneSignal", async () => {
  process.env.NOTIFY_ENABLED = "false";
  delete process.env.ONESIGNAL_REST_API_KEY; // would be a 500 if the keys were checked first
  const res = await call({ nonsense: true }); // would be a 400 if the body were checked first
  assert.equal(res.status, 503);
  assert.deepEqual(await json(res), { error: "unavailable" });
  noCalls();
  process.env.ONESIGNAL_REST_API_KEY = REST_KEY;
  for (const v of ["", "FALSE", "0", "true", "no"]) { process.env.NOTIFY_ENABLED = v; assert.equal((await call(B())).status, 200, `NOTIFY_ENABLED=${v}`); }
  delete process.env.NOTIFY_ENABLED;
  assert.equal((await call(B())).status, 200, "unset means on");
});

test("keys: a missing or invalid App ID, REST key or site URL gives 500 not_configured, names logged (no values), BEFORE the body and the RPC", async () => {
  const cases = [
    ["ONESIGNAL_APP_ID", (u) => (u ? delete process.env.ONESIGNAL_APP_ID : (process.env.ONESIGNAL_APP_ID = "not-a-uuid"))],
    ["ONESIGNAL_REST_API_KEY", (u) => (u ? delete process.env.ONESIGNAL_REST_API_KEY : (process.env.ONESIGNAL_REST_API_KEY = ""))],
    ["ONESIGNAL_REST_API_KEY", () => { process.env.ONESIGNAL_REST_API_KEY = "has a space"; }],
  ];
  for (const [name, mutate] of cases) {
    for (const unset of [true, false]) {
      logs.length = 0;
      process.env.URL = SITE; process.env.ONESIGNAL_APP_ID = APP_ID; process.env.ONESIGNAL_REST_API_KEY = REST_KEY;
      mutate(unset);
      const res = await call({ garbage: 1 }); // a bad body: the keys are checked first
      assert.equal(res.status, 500, name);
      assert.deepEqual(await json(res), { error: "server_error", reason: "not_configured" });
      assert.ok(logs.some((l) => l.includes(name)), `${name} is named in the log`);
      assert.ok(!logs.join("\n").includes(REST_KEY));
    }
  }
  noCalls(); // no event is claimed by a misconfigured deploy
});

test("site URL: the job link must be https. The guard checks the Origin against URL first, so this is reachable only in dev (localhost:8888 over http)", async () => {
  process.env.URL = "http://localhost:8888";
  logs.length = 0;
  const res = await call(B(), { headers: { Origin: "http://localhost:8888" } });
  assert.equal(res.status, 500);
  assert.deepEqual(await json(res), { error: "server_error", reason: "not_configured" });
  assert.ok(logs.some((l) => l.includes("URL")));
  noCalls();
});

test("400 bad_input before any RPC or OneSignal call", async () => {
  const bad = [
    ["no chore_id", { event: "assigned" }], ["no event", { chore_id: CHORE }], ["upper-case uuid", B({ chore_id: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" })],
    ["not a uuid", B({ chore_id: "abc" })], ["numeric chore_id", B({ chore_id: 5 })], ["unknown event", B({ event: "claimed" })],
    ["event with case", B({ event: "Assigned" })], ["event as array", B({ event: ["assigned"] })], ["event null", B({ event: null })],
  ];
  for (const [name, b] of bad) assert.equal((await call(b)).status, 400, name);
  for (const raw of ["{nope", "[]", "null", "\"x\"", ""]) assert.equal((await call(null, { raw })).status, 400, raw);
  assert.equal((await call(B({ pad: "a".repeat(1100) }))).status, 400, "over 1 KB");
  assert.equal((await call(B({ pad: "a".repeat(900) }))).status, 200, "just under 1 KB is fine");
  assert.deepEqual(await json(await call({})), { error: "bad_input" });
  assert.equal(rpcCalls.length, 1, "only the valid 900-byte body reached the RPC");
});

test("the RPC is called as the caller (bearer token, publishable key) with only the job id and the event", async () => {
  const t = token();
  const res = await notify(new Request(`${SITE}/api/notify`, { method: "POST", headers: { Origin: SITE, "Sec-Fetch-Site": "same-origin", Authorization: `Bearer ${t}` }, body: JSON.stringify(B({ event: "done" })) }), { requestId: "r" });
  assert.equal(res.status, 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "notify_begin");
  assert.deepEqual(rpcCalls[0].body, { p_chore_id: CHORE, p_event: "done" });
  assert.equal(rpcCalls[0].authorization, `Bearer ${t}`);
  assert.equal(rpcCalls[0].apikey, PUB);
});

test("the OneSignal call: one POST, Key auth, exact body, 8 s timeout, no redirects; the payload is exactly ADR 0007 section 2 (assigned)", async () => {
  const res = await call(B());
  assert.equal(res.status, 200);
  assert.deepEqual(await json(res), { result: "ok" });
  assert.equal(osCalls.length, 1, "exactly one OneSignal call");
  const c = osCalls[0];
  assert.equal(c.method, "POST");
  assert.equal(c.url, "https://api.onesignal.com/notifications?c=push");
  assert.equal(c.headers.get("authorization"), `Key ${REST_KEY}`);
  assert.equal(c.headers.get("content-type"), "application/json");
  assert.ok(c.signal instanceof AbortSignal);
  assert.equal(c.redirect, "error");
  assert.deepEqual(c.body, {
    app_id: APP_ID, target_channel: "push",
    include_aliases: { external_id: [ANA] },
    headings: { en: `${NAME} gave you a job` },
    contents: { en: TITLE },
    url: `${SITE}/app/job/?id=${CHORE}`,
    web_push_topic: `assigned:${CHORE}`,
    ttl: 86400,
    idempotency_key: KEY,
  });
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("done: Wren's text, the done collapse topic, every recipient in ONE request with the RPC's key", async () => {
  rpcReply = () => okRpc({ recipients: [ANA, BEN] });
  const res = await call(B({ event: "done" }));
  assert.equal(res.status, 200);
  assert.equal(osCalls.length, 1);
  const b = osCalls[0].body;
  assert.deepEqual(b.include_aliases, { external_id: [ANA, BEN] });
  assert.equal(b.headings.en, `${NAME} finished a job`);
  assert.equal(b.contents.en, `${TITLE}. Review it.`);
  assert.equal(b.web_push_topic, `done:${CHORE}`);
  assert.equal(b.idempotency_key, KEY);
});

test("text is built server-side: Someone fallback, braces removed, 100 code point cut at a word boundary", async () => {
  const long = `${"gutter ".repeat(20)}end`; // 143 characters
  rpcReply = () => okRpc({ title: `{{ user.tags.x }} {% if a %}${long}`, actor_name: null });
  await call(B());
  const b = osCalls[0].body;
  assert.equal(b.headings.en, "Someone gave you a job");
  assert.ok(!/[{}]/.test(b.contents.en) && !/[{}]/.test(b.headings.en));
  assert.ok(b.contents.en.endsWith("…"));
  assert.ok(Array.from(b.contents.en).length <= 100);
  assert.ok(b.contents.en.startsWith("user.tags.x % if a %gutter"), "only the braces go; the rest of the text stays");
  rpcReply = () => okRpc({ title: "Fix {{name}}", actor_name: "  {A}\n{b}  " });
  await call(B({ event: "done" }));
  assert.equal(osCalls[1].body.headings.en, "A b finished a job");
  assert.equal(osCalls[1].body.contents.en, "Fix name. Review it.");
});

test("nothing from the body but the job id and event is used: recipients, title, text, url, topic, key and app_id fields have no effect", async () => {
  const res = await call(B({
    recipients: ["77777777-7777-4777-8777-777777777777"], include_aliases: { external_id: ["77777777-7777-4777-8777-777777777777"] },
    title: "Evil title", heading: "Evil heading", contents: { en: "Evil" }, text: "Evil", actor_name: "Evil", url: "https://evil.example/", web_push_topic: "evil",
    idempotency_key: "88888888-8888-4888-8888-888888888888", app_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", included_segments: ["All"], ttl: 1, data: { x: 1 },
  }));
  assert.equal(res.status, 200);
  assert.deepEqual(rpcCalls[0].body, { p_chore_id: CHORE, p_event: "assigned" });
  const text = JSON.stringify(osCalls[0].body);
  assert.ok(!text.includes("Evil") && !text.includes("evil") && !text.includes("7777") && !text.includes("8888") && !text.includes("bbbb"));
  assert.deepEqual(Object.keys(osCalls[0].body).sort(), ["app_id", "contents", "headings", "idempotency_key", "include_aliases", "target_channel", "ttl", "url", "web_push_topic"]);
});

test("empty recipients: 200 skipped, no OneSignal call, for every RPC skip reason", async () => {
  for (const skip of ["self", "opted_out", "stale", "no_recipients", "already_sent", "recipient_limit"]) {
    logs.length = 0;
    rpcReply = () => ({ ok: true, recipients: [], skip });
    const res = await call(B());
    assert.equal(res.status, 200, skip);
    assert.deepEqual(await json(res), { result: "ok" });
    assert.ok(logs.some((l) => l.includes(`"skip":"${skip}"`)));
  }
  rpcReply = () => ({ ok: true, recipients: [], skip: `x ${ANA}` }); // an unknown skip text is not echoed into the log
  logs.length = 0;
  assert.equal((await call(B())).status, 200);
  assert.ok(!logs.join("\n").includes(ANA));
  assert.equal(osCalls.length, 0);
});

test("RPC results: not_found 404, no_event 409, rate_limited 429 with Retry-After; OneSignal is never called", async () => {
  const table = [
    [{ ok: false, error: "not_found" }, 404, { error: "not_found" }],
    [{ ok: false, error: "no_event" }, 409, { error: "no_event" }],
    [{ ok: false, error: "rate_limited", retry_after_seconds: 1234 }, 429, { error: "rate_limited", retry_after_seconds: 1234 }],
    [{ ok: false, error: "rate_limited", retry_after_seconds: "soon" }, 429, { error: "rate_limited", retry_after_seconds: 60 }],
    [{ ok: false, error: "weird" }, 500, { error: "server_error" }],
  ];
  for (const [reply, status, body] of table) {
    rpcReply = () => reply;
    const res = await call(B());
    assert.equal(res.status, status, JSON.stringify(reply));
    assert.deepEqual(await json(res), body);
    if (status === 429) assert.equal(res.headers.get("retry-after"), String(body.retry_after_seconds));
  }
  assert.equal(osCalls.length, 0);
});

test("RPC raised errors and malformed results: vocabulary mapped, anything else 500 server_error, OneSignal never called", async () => {
  const raised = (message, code) => () => new Response(JSON.stringify({ message, code }), { status: 400, headers: { "content-type": "application/json" } });
  for (const [message, status] of [["not_authenticated", 401], ["bad_input", 400], ["not_found", 404], ["boom", 500]]) {
    rpcReply = raised(message, "P0001");
    assert.equal((await call(B())).status, status, message);
  }
  logs.length = 0;
  rpcReply = raised("function not found", "PGRST202");
  assert.equal((await call(B())).status, 500);
  assert.ok(logs.some((l) => l.includes("rpc_not_deployed")));
  const bads = [
    { ok: true }, { ok: true, recipients: "x" }, null, "x", { ok: true, recipients: [ANA] },
    { ok: true, recipients: [ANA], idempotency_key: "nope", title: TITLE, actor_name: NAME },
    { ok: true, recipients: ["not-a-uuid"], idempotency_key: KEY, title: TITLE, actor_name: NAME },
    { ok: true, recipients: Array.from({ length: 51 }, () => ANA), idempotency_key: KEY, title: TITLE, actor_name: NAME },
  ];
  for (const bad of bads) {
    rpcReply = () => bad;
    const res = await call(B());
    assert.equal(res.status, 500, JSON.stringify(bad)?.slice(0, 80));
    assert.deepEqual(await json(res), { error: "server_error" });
  }
  assert.equal(osCalls.length, 0);
});

test("OneSignal answers: 200 with an id is sent, even with errors.invalid_aliases; 200 without an id (no subscribers) is skipped, not an error", async () => {
  osReply = () => new Response(JSON.stringify({ id: "n1", errors: { invalid_aliases: { external_id: [BEN] } } }), { status: 200 });
  const sentRes = await call(B());
  const sentBody = await sentRes.text();
  assert.equal(sentBody, '{"result":"ok"}');
  for (const b of [{ id: "", errors: ["All included players are not subscribed"] }, { errors: ["x"] }, { id: null }, {}]) {
    osReply = () => new Response(JSON.stringify(b), { status: 200 });
    const res = await call(B());
    assert.equal(res.status, 200, JSON.stringify(b));
    assert.equal(await res.text(), sentBody, "NT-SEC-4 b: byte-identical to a send");
  }
  rpcReply = () => ({ ok: true, recipients: [], skip: "opted_out" });
  assert.equal(await (await call(B())).text(), sentBody, "an opted-out recipient looks exactly like a sent alert");
  assert.ok(logs.some((l) => l.includes('"skip":"no_subscribers"')));
});

test("OneSignal failures map per ADR section 7 and are NEVER retried inside the function (one call each)", async () => {
  const cases = [
    [429, 502, "upstream_error"], [500, 502, "upstream_error"], [503, 502, "upstream_error"],
    [400, 502, "upstream_error"], [404, 502, "upstream_error"], [422, 502, "upstream_error"],
    [401, 500, "server_error"], [403, 500, "server_error"],
  ];
  for (const [os, status, code] of cases) {
    osCalls.length = 0; logs.length = 0;
    osReply = () => new Response(JSON.stringify({ errors: [`secret detail ${ANA}`] }), { status: os, headers: { "Retry-After": "100" } });
    const res = await call(B());
    assert.equal(res.status, status, `${os}`);
    assert.deepEqual(await json(res), { error: code });
    assert.equal(osCalls.length, 1, `no retry after ${os}`);
    assert.ok(logs.some((l) => l.includes(`"onesignal_http":${os}`)), `onesignal_http ${os} logged`);
    assert.ok(!logs.join("\n").includes("secret detail"), "OneSignal's error text is never logged");
    assert.equal(res.headers.get("retry-after"), null, "the browser retries on next load, not by header");
  }
  assert.ok(true);
});

test("OneSignal auth failure is logged as onesignal_auth (our key, not the caller's problem)", async () => {
  osReply = () => new Response("{}", { status: 401 });
  logs.length = 0;
  await call(B());
  assert.ok(logs.some((l) => l.includes("onesignal_auth")));
});

test("timeout is 504 upstream_timeout, a network error and an unreadable body are 502, each with one call", async () => {
  osReply = () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); };
  let res = await call(B());
  assert.equal(res.status, 504);
  assert.deepEqual(await json(res), { error: "upstream_timeout" });
  assert.equal(osCalls.length, 1);
  osReply = () => { throw new TypeError("fetch failed"); };
  res = await call(B());
  assert.equal(res.status, 502);
  assert.deepEqual(await json(res), { error: "upstream_error" });
  for (const text of ["not json {", "[]", "null"]) {
    osReply = () => new Response(text, { status: 200 });
    res = await call(B());
    assert.equal(res.status, 502, text);
  }
  assert.equal(osCalls.length, 5, "one call per request, never more");
});

test("DEV_ONESIGNAL_URL: honoured only under CONTEXT=dev and loopback; otherwise the real host", async () => {
  process.env.DEV_ONESIGNAL_URL = "http://127.0.0.1:54334";
  await call(B());
  assert.equal(osCalls.at(-1).url, "http://127.0.0.1:54334/notifications?c=push");
  process.env.DEV_ONESIGNAL_URL = "http://evil.example:54334"; // not loopback: ignored
  await call(B());
  assert.equal(osCalls.at(-1).url, "https://api.onesignal.com/notifications?c=push");
  process.env.DEV_ONESIGNAL_URL = "http://127.0.0.1:54334";
  process.env.CONTEXT = "production"; // not dev: ignored (the guard then needs an https Supabase URL, so only the module is checked)
  const { sendPush } = await import("../../netlify/lib/onesignal.mjs");
  let seen;
  await sendPush({ appId: APP_ID, apiKey: REST_KEY, recipients: [ANA], heading: "h", content: "c", url: `${SITE}/app/job/?id=${CHORE}`, topic: "t", idempotencyKey: KEY },
    { fetchImpl: async (u) => { seen = u; return osOk(); } });
  assert.equal(seen, "https://api.onesignal.com/notifications?c=push");
});

test("logs carry no ids, titles, names, keys or OneSignal text, on success and on every failure", async () => {
  const marks = ["os_v2_", "eyJ", "Key ", CHORE, UID, ANA, BEN, KEY, TITLE, NAME, REST_KEY, APP_ID, "99999999-9999", "Authorization"];
  const run = async () => { logs.length = 0; await call(B({ event: "done" })); return logs.join("\n"); };
  rpcReply = () => okRpc({ recipients: [ANA, BEN] });
  const all = [await run()];
  osReply = () => new Response(JSON.stringify({ errors: { invalid_aliases: { external_id: [ANA] } } }), { status: 500 });
  all.push(await run());
  osReply = () => { throw new Error(`boom ${ANA} ${TITLE}`); };
  all.push(await run());
  rpcReply = () => ({ ok: true, recipients: [], skip: "self" });
  all.push(await run());
  rpcReply = () => ({ ok: false, error: "rate_limited", retry_after_seconds: 9 });
  all.push(await run());
  const text = all.join("\n");
  for (const m of marks) assert.ok(!text.includes(m), `a log line contains ${m}`);
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text), "no UUID pattern at all");
  for (const line of text.split("\n")) { const o = JSON.parse(line); assert.equal(o.fn, "notify"); assert.ok(["fn", "rid", "status", "ms", "event", "recipients", "onesignal_http", "skip", "reason"].every((k) => true) && Object.keys(o).every((k) => ["fn", "rid", "status", "ms", "event", "recipients", "onesignal_http", "skip", "reason"].includes(k)), line); }
});

test("without a request id from Netlify the log still has no UUID (rid is short hex)", async () => {
  logs.length = 0;
  await call(B(), { ctx: {} });
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(logs.join("\n")));
});

test("NT-SEC-10 b: the env reads of one request are recorded; only the listed names are read", async () => {
  const reads = new Set();
  const real = process.env;
  process.env = new Proxy(real, { get(t, k, r) { if (typeof k === "string") reads.add(k); return Reflect.get(t, k, r); }, has(t, k) { if (typeof k === "string") reads.add(k); return Reflect.has(t, k); } });
  try {
    assert.equal((await call(B())).status, 200);
    assert.equal((await call(B({ event: "done" }))).status, 200);
  } finally { process.env = real; }
  const allowed = new Set(["ONESIGNAL_APP_ID", "ONESIGNAL_REST_API_KEY", "NOTIFY_ENABLED", "URL", "CONTEXT", "DEV_ONESIGNAL_URL"]);
  const ours = [...reads].filter((k) => /^(ONESIGNAL|NOTIFY|DEV_|URL$|CONTEXT$|SUPABASE|CHAT|PROS|ANTHROPIC|GITHUB|GOOGLE|STRIPE|RESEND|TWILIO)/.test(k));
  for (const k of ours) assert.ok(allowed.has(k), `unexpected env read: ${k}`);
  assert.ok(reads.has("ONESIGNAL_REST_API_KEY") && reads.has("ONESIGNAL_APP_ID") && reads.has("NOTIFY_ENABLED"));
  assert.ok(![...reads].some((k) => /IDV|SECRET|SERVICE_ROLE/.test(k)));
});

test("the REST key never appears in a response body, and the function reads only its listed env vars", async () => {
  osReply = () => new Response(JSON.stringify({ errors: [REST_KEY] }), { status: 400 });
  const text = await (await call(B())).text();
  assert.ok(!text.includes(REST_KEY));
  const src = ["netlify/functions/notify.mjs", "netlify/lib/notify-common.mjs", "netlify/lib/onesignal.mjs", "netlify/lib/notify-text.mjs"]
    .map((f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8")).join("\n");
  const code = src.replace(/^\s*\/\/.*$/gm, "");
  const names = new Set([...code.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]));
  assert.deepEqual([...names].sort(), ["NOTIFY_ENABLED", "ONESIGNAL_APP_ID", "ONESIGNAL_REST_API_KEY", "URL"]);
  assert.ok(!/ONESIGNAL_IDV|service_role|SECRET_KEY|new Anthropic/.test(code));
});

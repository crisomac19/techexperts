// GET /api/public-config. Real guard (publicRoute) and real dev-override; env is set per test; no network.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import handler, { config } from "../../netlify/functions/public-config.mjs";
import { guardInfo } from "../../netlify/lib/auth/index.mjs";

const SITE = "https://hearthlist.example";
const KEY = "sb_publishable_testkey123";
const URL_OK = "https://abcd1234.supabase.co";
const get = (headers = {}, method = "GET") => new Request(`${SITE}/api/public-config`, { method, headers });
const APP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ENV = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "CONTEXT", "URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ONESIGNAL_APP_ID", "NOTIFY_ENABLED", "ONESIGNAL_REST_API_KEY", "ONESIGNAL_IDV_PRIVATE_KEY", "ASK_TIM_ENABLED", "ANTHROPIC_API_KEY"];

beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  process.env.URL = SITE;
  process.env.SUPABASE_URL = URL_OK;
  process.env.SUPABASE_PUBLISHABLE_KEY = KEY;
});

test("default export is wrapped by publicRoute; config path and rate limit present", () => {
  assert.equal(guardInfo(handler)?.kind, "public");
  assert.equal(config.path, "/api/public-config");
  assert.ok(config.rateLimit.windowLimit > 0);
});

test("200 returns exactly { supabaseUrl, publishableKey, onesignalAppId, askTimEnabled } with no-store; onesignalAppId is null until the owner sets ONESIGNAL_APP_ID", async () => {
  const res = await handler(get({ "Sec-Fetch-Site": "same-origin" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { supabaseUrl: URL_OK, publishableKey: KEY, onesignalAppId: null, askTimEnabled: false });
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("works with no Sec-Fetch-Site or Origin (curl)", async () => {
  assert.equal((await handler(get())).status, 200);
});

test("onesignalAppId (ADR 0007 section 5): the App ID when it is a UUID and the kill switch is not false, else null", async () => {
  const id = async () => (await (await handler(get())).json()).onesignalAppId;
  process.env.ONESIGNAL_APP_ID = APP_ID;
  assert.equal(await id(), APP_ID);
  for (const v of ["", "true", "FALSE", "0"]) { process.env.NOTIFY_ENABLED = v; assert.equal(await id(), APP_ID, `NOTIFY_ENABLED=${v}`); }
  process.env.NOTIFY_ENABLED = "false";
  assert.equal(await id(), null, "kill switch hides the opt-in");
  delete process.env.NOTIFY_ENABLED;
  for (const bad of ["not-a-uuid", "", " ", `${APP_ID} `, "os_v2_" + "app_" + "secretlooking", "<script>"]) { process.env.ONESIGNAL_APP_ID = bad; assert.equal(await id(), null, JSON.stringify(bad)); }
  delete process.env.ONESIGNAL_APP_ID;
  assert.equal(await id(), null);
});

test("a bad or missing App ID never turns the response into an error: Supabase config still 200", async () => {
  process.env.ONESIGNAL_APP_ID = "garbage";
  const res = await handler(get());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { supabaseUrl: URL_OK, publishableKey: KEY, onesignalAppId: null, askTimEnabled: false });
});

test("ignores other secrets in env: they never appear in the body (the REST key and the identity key included)", async () => {
  process.env.SUPABASE_SECRET_KEY = "sb_secret_nope";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "nope";
  process.env.ONESIGNAL_REST_API_KEY = "os_v2_" + "app_" + "nope";
  process.env.ONESIGNAL_IDV_PRIVATE_KEY = "nope";
  process.env.ONESIGNAL_APP_ID = APP_ID;
  const text = await (await handler(get())).text();
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ["askTimEnabled", "onesignalAppId", "publishableKey", "supabaseUrl"]);
  assert.ok(!text.includes("nope"));
});

test("500 for a secret key, a legacy JWT key, a wrong prefix or no key; value never in body", async () => {
  for (const bad of ["sb_secret_abc", "eyJhbGciOi.payload.sig", "pk_test_x", "", undefined]) {
    if (bad === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = bad;
    const res = await handler(get());
    const text = await res.text();
    assert.equal(res.status, 500, String(bad));
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(JSON.parse(text), { error: "server_error" });
    if (bad) assert.ok(!text.includes(bad));
  }
});

test("500 when SUPABASE_URL is missing, plain http outside dev, or malformed", async () => {
  for (const bad of [undefined, "http://abcd.supabase.co", "http://127.0.0.1:54321", "not a url", "https://u:p@x.supabase.co"]) {
    if (bad === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = bad;
    assert.equal((await handler(get())).status, 500, String(bad));
  }
});

test("local mock URL (http, loopback) is returned only under CONTEXT=dev", async () => {
  process.env.SUPABASE_URL = "http://127.0.0.1:54321";
  assert.equal((await handler(get())).status, 500);
  process.env.CONTEXT = "dev";
  const res = await handler(get());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).supabaseUrl, "http://127.0.0.1:54321");
  process.env.SUPABASE_URL = "http://evil.example";
  assert.equal((await handler(get())).status, 500);
});

test("cross-site request is refused by the guard before the handler", async () => {
  const res = await handler(get({ "Sec-Fetch-Site": "cross-site" }));
  assert.equal(res.status, 403);
});

test("405 on POST with Allow: GET", async () => {
  const res = await handler(get({ Origin: SITE }, "POST"));
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("allow"), "GET");
});

test("askTimEnabled (ADR 0008 section 6): true only for the exact value true; never reads ANTHROPIC_API_KEY", async () => {
  const flag = async () => (await (await handler(get())).json()).askTimEnabled;
  assert.equal(await flag(), false, "unset is off");
  for (const v of ["", "TRUE", "True", "1", "yes", " true", "false"]) { process.env.ASK_TIM_ENABLED = v; assert.equal(await flag(), false, JSON.stringify(v)); }
  process.env.ASK_TIM_ENABLED = "true";
  assert.equal(await flag(), true, "true with no Anthropic key still reports the switch only");
  process.env.ANTHROPIC_API_KEY = "dummy";
  assert.equal(await flag(), true);
});

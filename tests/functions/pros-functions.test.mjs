// POST /api/pros/search and /api/pros/saved through the REAL guard (requireUser), the real supabase-js client against the local Supabase stand-in,
// with the pro_*_begin RPCs scripted and Google replaced by a fake behind globalThis.fetch. No real network, dummy keys only.
import { test, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startMockSupabase } from "../auth/helpers/mock-supabase.mjs";

const { default: search, config: searchConfig } = await import("../../netlify/functions/pros-search.mjs");
const { default: saved, config: savedConfig } = await import("../../netlify/functions/pros-saved.mjs");
const { guardInfo } = await import("../../netlify/lib/auth/index.mjs");
const { SEARCH_FIELD_MASK, DETAILS_FIELD_MASK } = await import("../../netlify/lib/places.mjs");

const SITE = "https://hearthlist.example";
const PUB = "sb_publishable_testkey123";
const GKEY = "AIza-test-DUMMY-key";
const UID = "11111111-1111-4111-8111-111111111111";
const HID = "22222222-2222-4222-8222-222222222222";
const CHORE = "33333333-3333-4333-8333-333333333333";
const ZIP = "94110";
const PLACE_ID = "ChIJsavedPlace123";

const sb = await startMockSupabase({ roles: { [UID]: "user" } });
after(() => sb.close());
const token = () => sb.mint({ sub: UID, exp: Math.floor(Date.now() / 1000) + 3600 });

const gplace = (over = {}) => ({
  id: "ChIJexample1", displayName: { text: "Example Plumbing 1" }, rating: 4.7, userRatingCount: 213, nationalPhoneNumber: "(415) 555-0100",
  internationalPhoneNumber: "+1 415-555-0100", websiteUri: "https://example.test/p1", googleMapsUri: "https://maps.google.com/?cid=1",
  shortFormattedAddress: "Mission District, San Francisco", businessStatus: "OPERATIONAL", attributions: [], ...over,
});

// ---- scripted world ----
let rpcReply, googleReply, rpcCalls, googleCalls, logs, realFetch;
const realConsole = { log: console.log, error: console.error, warn: console.warn };

beforeEach(() => {
  for (const k of ["PROS_ENABLED", "CONTEXT", "DEV_GOOGLE_PLACES_URL", "CHAT_ENABLED"]) delete process.env[k];
  process.env.URL = SITE;
  process.env.CONTEXT = "dev"; // lets the guard accept the http loopback Supabase stand-in
  process.env.SUPABASE_URL = sb.url;
  process.env.SUPABASE_PUBLISHABLE_KEY = PUB;
  process.env.GOOGLE_MAPS_API_KEY = GKEY;
  rpcReply = () => ({ ok: true, zip: ZIP });
  googleReply = () => new Response(JSON.stringify({ places: [gplace()] }), { status: 200 });
  rpcCalls = []; googleCalls = []; logs = [];
  for (const k of ["log", "error", "warn"]) console[k] = (...a) => { logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    const headers = new Headers(init?.headers ?? input.headers);
    if (url.host === "places.googleapis.com") {
      googleCalls.push({ method: init?.method, url: url.href, mask: headers.get("x-goog-fieldmask"), key: headers.get("x-goog-api-key"), body: init?.body ? JSON.parse(init.body) : null, signal: init?.signal });
      return googleReply(googleCalls.length);
    }
    const m = /^\/rest\/v1\/rpc\/(pro_[a-z_]+)$/.exec(url.pathname);
    if (url.origin === sb.url && m) {
      rpcCalls.push({ name: m[1], body: JSON.parse(init.body), authorization: headers.get("authorization"), apikey: headers.get("apikey") });
      const r = rpcReply(m[1]);
      return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(input, init);
  };
});
afterEach(() => { globalThis.fetch = realFetch; Object.assign(console, realConsole); });

const call = (fn, body, { headers = {}, method = "POST", raw, auth = true } = {}) => fn(new Request(`${SITE}/api/pros/x`, {
  method, headers: { "Content-Type": "application/json", Origin: SITE, "Sec-Fetch-Site": "same-origin", ...(auth ? { Authorization: `Bearer ${token()}` } : {}), ...headers },
  ...(method === "GET" ? {} : { body: raw ?? JSON.stringify(body) }),
}));
const S = (over = {}) => ({ chore_id: CHORE, trade: "plumber", ...over });
const json = async (res) => JSON.parse(await res.text());

test("both files are user routes with the right paths and no rateLimit rule (both Free-plan rules are used)", () => {
  assert.equal(guardInfo(search)?.kind, "user");
  assert.equal(guardInfo(saved)?.kind, "user");
  assert.equal(searchConfig.path, "/api/pros/search");
  assert.equal(savedConfig.path, "/api/pros/saved");
  assert.equal(searchConfig.rateLimit, undefined);
  assert.equal(savedConfig.rateLimit, undefined);
});

test("401 without a token, and with a cookie only: no RPC, no Google call", async () => {
  for (const fn of [search, saved]) {
    const res = await call(fn, S(), { auth: false });
    assert.equal(res.status, 401);
    assert.deepEqual(await json(res), { error: "unauthorized" });
    assert.equal((await call(fn, S(), { auth: false, headers: { Cookie: `sb-access-token=${token()}` } })).status, 401);
  }
  assert.equal(rpcCalls.length + googleCalls.length, 0);
});

test("a cross-site request is refused by the guard before anything runs", async () => {
  assert.equal((await call(search, S(), { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await call(search, S(), { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal(rpcCalls.length + googleCalls.length, 0);
});

test("405 for a wrong method (after the guard)", async () => {
  const res = await call(search, null, { method: "GET" });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("allow"), "POST");
  assert.equal(rpcCalls.length, 0);
});

test("kill switch: only the exact value false turns both functions off, before any RPC or Google call", async () => {
  process.env.PROS_ENABLED = "false";
  for (const [fn, b] of [[search, S()], [saved, { chore_id: CHORE }]]) {
    const res = await call(fn, b);
    assert.equal(res.status, 503);
    assert.deepEqual(await json(res), { error: "unavailable" });
  }
  assert.equal(rpcCalls.length + googleCalls.length, 0);
  for (const v of ["", "FALSE", "0", "true", "no"]) { process.env.PROS_ENABLED = v; assert.equal((await call(search, S())).status, 200, `PROS_ENABLED=${v}`); }
  delete process.env.PROS_ENABLED;
  assert.equal((await call(search, S())).status, 200, "unset means on");
});

test("missing GOOGLE_MAPS_API_KEY: 500 not_configured, name logged (no value), no RPC (no quota used), no Google call", async () => {
  for (const unset of [true, false]) {
    if (unset) delete process.env.GOOGLE_MAPS_API_KEY; else process.env.GOOGLE_MAPS_API_KEY = "";
    for (const [fn, b] of [[search, S()], [saved, { chore_id: CHORE }]]) {
      const res = await call(fn, b);
      assert.equal(res.status, 500);
      assert.deepEqual(await json(res), { error: "server_error", reason: "not_configured" });
    }
  }
  assert.equal(rpcCalls.length + googleCalls.length, 0);
  assert.ok(logs.some((l) => l.includes("GOOGLE_MAPS_API_KEY")));
});

test("400 bad_input before any RPC or Google call", async () => {
  const bad = [
    ["no chore_id", { trade: "plumber" }], ["upper-case uuid", S({ chore_id: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" })], ["not a uuid", S({ chore_id: "abc" })],
    ["numeric chore_id", S({ chore_id: 5 })], ["unknown trade", S({ trade: "wizard" })], ["no trade", { chore_id: CHORE }],
    ["details with markup", S({ details: "<script>" })], ["details with quote", S({ details: 'a "b"' })], ["details too long", S({ details: "a".repeat(61) })],
    ["details not a string", S({ details: 7 })], ["details with newline", S({ details: "a\nb" })],
  ];
  for (const [name, b] of bad) assert.equal((await call(search, b)).status, 400, name);
  assert.equal((await call(search, null, { raw: "{nope" })).status, 400);
  assert.equal((await call(search, null, { raw: "[]" })).status, 400);
  assert.equal((await call(search, null, { raw: "null" })).status, 400);
  assert.equal((await call(search, S({ details: "a".repeat(1100) }))).status, 400, "over 1 KB");
  assert.equal((await call(saved, {})).status, 400);
  assert.equal((await call(saved, { chore_id: "x" })).status, 400);
  assert.deepEqual(await json(await call(search, {})), { error: "bad_input" });
  assert.equal(rpcCalls.length + googleCalls.length, 0);
});

test("search: RPC is called as the caller (bearer token, publishable key) with only the chore id; Google gets the exact mask and body", async () => {
  const t = token();
  const res = await search(new Request(`${SITE}/api/pros/search`, { method: "POST", headers: { Origin: SITE, "Sec-Fetch-Site": "same-origin", Authorization: `Bearer ${t}` }, body: JSON.stringify(S({ details: "  leaking   kitchen sink " })) }));
  assert.equal(res.status, 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "pro_search_begin");
  assert.deepEqual(rpcCalls[0].body, { p_chore_id: CHORE });
  assert.equal(rpcCalls[0].authorization, `Bearer ${t}`);
  assert.equal(rpcCalls[0].apikey, PUB);
  assert.equal(googleCalls.length, 1);
  const g = googleCalls[0];
  assert.equal(g.url, "https://places.googleapis.com/v1/places:searchText");
  assert.equal(g.mask, SEARCH_FIELD_MASK);
  assert.equal(g.key, GKEY);
  assert.deepEqual(g.body, { textQuery: `plumber leaking kitchen sink in ${ZIP}`, pageSize: 10, regionCode: "us", languageCode: "en", includedType: "plumber", strictTypeFiltering: false });
  assert.ok(g.signal instanceof AbortSignal);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("the ZIP is never read from the request: a zip field has no effect", async () => {
  await call(search, S({ zip: "10001", ZIP: "10001", postal_code: "10001", household_zip: "10001" }));
  assert.equal(googleCalls[0].body.textQuery, `plumber in ${ZIP}`);
  assert.ok(!JSON.stringify(googleCalls[0].body).includes("10001"));
  assert.deepEqual(rpcCalls[0].body, { p_chore_id: CHORE });
});

test("search response: { results } with only contract fields; closed dropped; Google extras and the key never leak", async () => {
  googleReply = () => new Response(JSON.stringify({ places: [
    gplace({ location: { latitude: 37.7, longitude: -122.4 }, formattedAddress: "1 Main St", reviews: [{ text: "great" }], photos: [{ name: "x" }], priceLevel: "X", types: ["plumber"], attributions: [{ provider: "Example Source", providerUri: "https://source.example/" }] }),
    gplace({ id: "closed1", businessStatus: "CLOSED_PERMANENTLY" }),
    gplace({ id: "ChIJexample2", displayName: { text: "Example Plumbing 2" } }),
  ] }), { status: 200 });
  const res = await call(search, S());
  const text = await res.text();
  const body = JSON.parse(text);
  assert.deepEqual(Object.keys(body), ["results"]);
  assert.deepEqual(body.results.map((r) => r.place_id), ["ChIJexample1", "ChIJexample2"]);
  assert.deepEqual(body.results[0], {
    place_id: "ChIJexample1", name: "Example Plumbing 1", area: "Mission District, San Francisco", rating: 4.7, rating_count: 213,
    phone_display: "(415) 555-0100", phone_href: "+14155550100", website: "https://example.test/p1", maps_url: "https://maps.google.com/?cid=1",
    attributions: [{ provider: "Example Source", provider_uri: "https://source.example/" }],
  });
  for (const forbidden of ["latitude", "formattedAddress", "reviews", "photos", "priceLevel", "types", "businessStatus", "closed1", ZIP, GKEY, UID, HID, "zip"]) {
    assert.ok(!text.includes(forbidden), `response must not contain ${forbidden}`);
  }
});

test("RPC results: not_found 404, bad_state 409, zip_missing 409, rate_limited 429 with Retry-After; Google is never called", async () => {
  const table = [
    [{ ok: false, error: "not_found" }, 404, { error: "not_found" }],
    [{ ok: false, error: "bad_state" }, 409, { error: "bad_state" }],
    [{ ok: false, error: "zip_missing" }, 409, { error: "zip_missing" }],
    [{ ok: false, error: "rate_limited", retry_after_seconds: 1234 }, 429, { error: "rate_limited", retry_after_seconds: 1234 }],
  ];
  for (const [reply, status, body] of table) {
    rpcReply = () => reply;
    const res = await call(search, S());
    assert.equal(res.status, status, JSON.stringify(reply));
    assert.deepEqual(await json(res), body);
    if (status === 429) assert.equal(res.headers.get("retry-after"), "1234");
  }
  assert.equal(googleCalls.length, 0);
  rpcReply = () => ({ ok: false, error: "rate_limited", retry_after_seconds: "soon" });
  const res = await call(search, S());
  assert.deepEqual(await json(res), { error: "rate_limited", retry_after_seconds: 60 }, "a bad value falls back to 60 s");
});

test("the limit-reached result keeps counting: a returned refusal and then ok both work on the same function", async () => {
  rpcReply = () => ({ ok: false, error: "rate_limited", retry_after_seconds: 5 });
  assert.equal((await call(search, S())).status, 429);
  rpcReply = () => ({ ok: true, zip: ZIP });
  assert.equal((await call(search, S())).status, 200);
});

test("RPC raised errors and malformed results: vocabulary mapped, anything else 500 server_error, Google never called", async () => {
  const raised = (message, code) => () => new Response(JSON.stringify({ message, code }), { status: 400, headers: { "content-type": "application/json" } });
  for (const [message, status] of [["not_found", 404], ["not_allowed", 403], ["bad_state", 409], ["bad_input", 400], ["boom", 500]]) {
    rpcReply = raised(message, "P0001");
    assert.equal((await call(search, S())).status, status, message);
  }
  rpcReply = raised("function not found", "PGRST202");
  assert.equal((await call(search, S())).status, 500);
  assert.ok(logs.some((l) => l.includes("rpc_not_deployed")));
  for (const bad of [{ ok: true }, { ok: true, zip: "9411" }, { ok: true, zip: "94110-1234" }, { ok: true, zip: "94110 plumber" }, { ok: false, error: "weird" }, null, "x"]) {
    rpcReply = () => bad;
    const res = await call(search, S());
    assert.equal(res.status, 500, JSON.stringify(bad));
    assert.deepEqual(await json(res), { error: "server_error" });
  }
  assert.equal(googleCalls.length, 0);
});

test("Google failures map per the ADR table and are never retried", async () => {
  const cases = [
    [429, { error: { status: "RESOURCE_EXHAUSTED", message: `quota for ${ZIP}` } }, 503, "unavailable"],
    [403, { error: { status: "PERMISSION_DENIED" } }, 500, "server_error"],
    [400, { error: { status: "INVALID_ARGUMENT" } }, 502, "upstream_error"],
    [404, { error: { status: "NOT_FOUND" } }, 502, "upstream_error"],
    [500, { error: { status: "INTERNAL" } }, 502, "upstream_error"],
    [200, "not json {", 502, "upstream_error"],
  ];
  for (const [gs, gb, status, code] of cases) {
    googleCalls.length = 0;
    googleReply = () => new Response(typeof gb === "string" ? gb : JSON.stringify(gb), { status: gs });
    const res = await call(search, S());
    assert.equal(res.status, status, `${gs}`);
    assert.deepEqual(await json(res), { error: code });
    assert.equal(googleCalls.length, 1, `no retry after ${gs}`);
  }
  assert.ok(logs.some((l) => l.includes("google_permission_denied")));
});

test("Google timeout is 504 upstream_timeout (one call, no retry); a network failure is 502", async () => {
  const err = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  googleReply = () => { throw err; };
  const res = await call(search, S());
  assert.equal(res.status, 504);
  assert.deepEqual(await json(res), { error: "upstream_timeout" });
  assert.equal(googleCalls.length, 1);
  googleReply = () => { throw new TypeError("fetch failed"); };
  assert.equal((await call(search, S())).status, 502);
});

// ---- pros-saved ----
test("saved: the place ID comes from the RPC, never from the body; GET places/{id} with the exact details mask; response is { pro }", async () => {
  rpcReply = () => ({ ok: true, place_id: PLACE_ID });
  googleReply = () => new Response(JSON.stringify(gplace({ id: PLACE_ID, displayName: { text: "Example Plumbing 9" }, location: { latitude: 1 } })), { status: 200 });
  const res = await call(saved, { chore_id: CHORE, place_id: "ChIJattacker", placeId: "ChIJattacker", zip: "10001" });
  assert.equal(res.status, 200);
  assert.equal(rpcCalls[0].name, "pro_details_begin");
  assert.deepEqual(rpcCalls[0].body, { p_chore_id: CHORE });
  assert.equal(googleCalls.length, 1);
  assert.equal(googleCalls[0].method, "GET");
  assert.equal(googleCalls[0].url, `https://places.googleapis.com/v1/places/${PLACE_ID}`);
  assert.equal(googleCalls[0].mask, DETAILS_FIELD_MASK);
  const text = await res.text();
  const body = JSON.parse(text);
  assert.deepEqual(Object.keys(body), ["pro"]);
  assert.equal(body.pro.place_id, PLACE_ID);
  assert.equal(body.pro.name, "Example Plumbing 9");
  assert.ok(!text.includes("latitude") && !text.includes("attacker"));
});

test("saved: RPC refusals (not_found, bad_state = no pro saved, rate_limited) and a bad place id from the RPC never reach Google", async () => {
  for (const [reply, status] of [[{ ok: false, error: "not_found" }, 404], [{ ok: false, error: "bad_state" }, 409], [{ ok: false, error: "rate_limited", retry_after_seconds: 30 }, 429],
    [{ ok: true, place_id: "has space" }, 500], [{ ok: true }, 500], [{ ok: true, place_id: "a".repeat(600) }, 500]]) {
    rpcReply = () => reply;
    assert.equal((await call(saved, { chore_id: CHORE })).status, status, JSON.stringify(reply).slice(0, 40));
  }
  assert.equal(googleCalls.length, 0);
});

test("saved: Google 404 or NOT_FOUND is 410 place_gone; 429 is 503; 500 is 502; timeout is 504", async () => {
  rpcReply = () => ({ ok: true, place_id: PLACE_ID });
  for (const [gs, gb, status, code] of [[404, { error: { status: "NOT_FOUND" } }, 410, "place_gone"], [404, "x", 410, "place_gone"], [429, { error: { status: "RESOURCE_EXHAUSTED" } }, 503, "unavailable"],
    [500, {}, 502, "upstream_error"], [403, { error: { status: "PERMISSION_DENIED" } }, 500, "server_error"]]) {
    googleReply = () => new Response(typeof gb === "string" ? gb : JSON.stringify(gb), { status: gs });
    const res = await call(saved, { chore_id: CHORE });
    assert.equal(res.status, status);
    assert.deepEqual(await json(res), { error: code });
  }
  googleReply = () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); };
  assert.equal((await call(saved, { chore_id: CHORE })).status, 504);
});

test("logs: one JSON line per request; no ZIP, details, query, place ID, name, phone, ids, key or token in any line, on success or failure", async () => {
  const t = token();
  rpcReply = (name) => (name === "pro_search_begin" ? { ok: true, zip: ZIP } : { ok: true, place_id: PLACE_ID });
  googleReply = () => new Response(JSON.stringify(gplace({ id: PLACE_ID })), { status: 200 });
  await call(saved, { chore_id: CHORE });
  googleReply = () => new Response(JSON.stringify({ places: [gplace()] }), { status: 200 });
  await call(search, S({ details: "leaking secretword sink" }));
  googleReply = () => new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", message: `plumber leaking secretword in ${ZIP} ${GKEY}` } }), { status: 429 });
  await call(search, S({ details: "leaking secretword sink" }));
  googleReply = () => new Response(JSON.stringify({ error: { status: "PERMISSION_DENIED", message: `key ${GKEY} ${ZIP}` } }), { status: 403 });
  await call(search, S({ details: "leaking secretword sink" }));
  rpcReply = () => ({ ok: false, error: "rate_limited", retry_after_seconds: 9 });
  await call(search, S());
  rpcReply = () => new Response(JSON.stringify({ message: `boom ${ZIP} ${HID}`, code: "XX000" }), { status: 400, headers: { "content-type": "application/json" } });
  await call(search, S());
  process.env.PROS_ENABLED = "false";
  await call(search, S());
  delete process.env.PROS_ENABLED;
  delete process.env.GOOGLE_MAPS_API_KEY;
  await call(search, S());

  const mine = logs.filter((l) => l.includes('"fn":"pros-'));
  assert.ok(mine.length >= 8, `expected a line per request, got ${mine.length}`);
  for (const l of mine) { const o = JSON.parse(l); assert.ok(o.fn && o.rid && Number.isInteger(o.status) && Number.isFinite(o.ms)); }
  const all = logs.join("\n");
  for (const forbidden of [ZIP, "secretword", "leaking", PLACE_ID, "ChIJexample1", "Example Plumbing", "555-01", "(415)", UID, HID, CHORE, GKEY, t, "plumber in", "textQuery", "pros/search?"]) {
    assert.ok(!all.includes(forbidden), `a log line contains ${forbidden}`);
  }
  assert.ok(logs.some((l) => l.includes('"google_status":"RESOURCE_EXHAUSTED"') && l.includes('"google_http":429')));
  assert.ok(logs.some((l) => l.includes("GOOGLE_MAPS_API_KEY is not set")));
});

test("static: the function and lib files read only the allowed env vars, never a secret Supabase key, and never send * as a mask", () => {
  const files = ["netlify/functions/pros-search.mjs", "netlify/functions/pros-saved.mjs", "netlify/lib/pros-common.mjs", "netlify/lib/places.mjs"];
  const used = new Set();
  for (const f of files) {
    const src = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
    for (const m of src.matchAll(/process\.env\.([A-Z0-9_]+)/g)) used.add(m[1]);
    for (const m of src.matchAll(/process\.env\[\s*["']([A-Z0-9_]+)["']/g)) used.add(m[1]);
    assert.ok(!/service_role|sb_secret_|SUPABASE_SECRET|JWT_SECRET|new Anthropic|X-Goog-FieldMask["']?\s*:\s*["']\*/i.test(src), f);
    assert.ok(/requireUser|handleProsRequest|searchText|getPlaceDetails/.test(src));
  }
  assert.deepEqual([...used].sort(), ["GOOGLE_MAPS_API_KEY", "PROS_ENABLED"]);
  const places = readFileSync(new URL("../../netlify/lib/places.mjs", import.meta.url), "utf8");
  assert.ok(places.includes('devBaseUrl(DEV_BASE_URL_NAME) ?? DEFAULT_BASE_URL') && places.includes('"DEV_GOOGLE_PLACES_URL"'));
});

test("FP-5: the 1 KB body cap is by bytes: 1,024 passes, 1,025 is 400 with no RPC, and multi-byte text counts as bytes", async () => {
  const sized = (bytes, ch = "x") => {
    const base = JSON.stringify({ chore_id: CHORE, trade: "plumber", pad: "" });
    const unit = Buffer.byteLength(ch);
    const need = bytes - Buffer.byteLength(base);
    return JSON.stringify({ chore_id: CHORE, trade: "plumber", pad: ch.repeat(need / unit) });
  };
  const exact = sized(1024);
  assert.equal(Buffer.byteLength(exact), 1024);
  assert.equal((await call(search, null, { raw: exact })).status, 200);
  const rpcBefore = rpcCalls.length;
  const over = sized(1025);
  assert.equal(Buffer.byteLength(over), 1025);
  const res = await call(search, null, { raw: over });
  assert.equal(res.status, 400);
  assert.deepEqual(await json(res), { error: "bad_input" });
  const wide = sized(1026, "\u00e9"); // 2 bytes each, well under 1,024 characters
  assert.ok(wide.length < 1024 && Buffer.byteLength(wide) > 1024);
  assert.equal((await call(search, null, { raw: wide })).status, 400);
  assert.equal((await call(saved, null, { raw: over })).status, 400);
  assert.equal((await call(search, null, { raw: sized(1_000_000) })).status, 400);
  assert.equal(rpcCalls.length, rpcBefore, "an oversized body never reaches the RPC");
});

test("FP-5: a place ID from the RPC that needs encoding or holds dots never reaches Google (the details URL path is only the checked id)", async () => {
  for (const bad of ["..", "a/b", "a?b", "%2e%2e", "a b", "a.b"]) {
    rpcReply = () => ({ ok: true, place_id: bad });
    assert.equal((await call(saved, { chore_id: CHORE })).status, 500, bad);
  }
  assert.equal(googleCalls.length, 0);
  rpcReply = () => ({ ok: true, place_id: "ChIJ-_ok9" });
  googleReply = () => new Response(JSON.stringify(gplace({ id: "ChIJ-_ok9" })), { status: 200 });
  assert.equal((await call(saved, { chore_id: CHORE })).status, 200);
  assert.equal(googleCalls[0].url, "https://places.googleapis.com/v1/places/ChIJ-_ok9");
});

test("FP-5: an unexpected non-PlacesError in the Google step is 502 upstream_error, and its message is in no log line or response", async () => {
  const boom = { get ok() { throw new TypeError("leak 94110 secretword ChIJexample1"); }, status: 200 };
  googleReply = () => boom;
  const res = await call(search, S({ details: "secretword" }));
  const text = await res.text();
  assert.equal(res.status, 502);
  assert.deepEqual(JSON.parse(text), { error: "upstream_error" });
  assert.ok(!text.includes("secretword") && !text.includes("94110"));
  assert.ok(logs.some((l) => l.includes('"fn":"pros-search"') && l.includes('"reason":"unexpected"')));
  const all = logs.join("\n");
  for (const f of ["leak", "secretword", "94110", "ChIJexample1", "TypeError"]) assert.ok(!all.includes(f), `a log line contains ${f}`);
});

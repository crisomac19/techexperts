// Self-tests for the Google Places mock (ADR 0006 section 7), driven two ways: raw HTTP (the mock's own rules) and the REAL
// netlify/lib/places.mjs client pointed at the mock through fetchImpl (the contract: masks, body, mapping, error mapping).
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startPlacesMock, SEARCH_MASK, DETAILS_MASK, MIXED_EXPECTED_IDS, CLEAN_IDS, FIXTURE_SETS } from "./google-places.mjs";
import * as places from "../../netlify/lib/places.mjs";

let mock;
before(async () => { mock = await startPlacesMock(); });
after(async () => { await mock.close(); });
beforeEach(() => mock.reset());

const KEY = `mock-google-${Math.random().toString(36).slice(2)}`;
const toMock = (url, init) => fetch(String(url).replace("https://places.googleapis.com", mock.url), init);
const search = (opts = {}) => places.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: toMock, ...opts });
const details = (placeId, opts = {}) => places.getPlaceDetails({ apiKey: KEY, placeId, fetchImpl: toMock, ...opts });
const raw = (path, { method = "GET", headers = {}, body } = {}) => fetch(`${mock.url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const good = { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": SEARCH_MASK };
const body = { textQuery: "plumber in 94110", pageSize: 10, regionCode: "us", languageCode: "en" };

test("the mock's two masks are the exact constants the function sends (an independent copy that must not drift)", () => {
  assert.equal(SEARCH_MASK, places.SEARCH_FIELD_MASK);
  assert.equal(DETAILS_MASK, places.DETAILS_FIELD_MASK);
  assert.ok(!SEARCH_MASK.includes("*") && !DETAILS_MASK.includes("*"));
});

test("requests without a key or without a mask are 400, like Google", async () => {
  assert.equal((await raw("/v1/places:searchText", { method: "POST", headers: { "X-Goog-FieldMask": SEARCH_MASK }, body })).status, 400);
  assert.equal((await raw("/v1/places:searchText", { method: "POST", headers: { "X-Goog-Api-Key": KEY }, body })).status, 400);
  assert.equal((await raw("/v1/places/ChIJmixed_01", { headers: { "X-Goog-Api-Key": KEY } })).status, 400);
});

test("any mask other than the ADR's is refused: widened, narrowed, reordered, '*', and the other call's mask", async () => {
  for (const mask of [`${SEARCH_MASK},places.reviews`, SEARCH_MASK.replace(",places.attributions", ""), SEARCH_MASK.split(",").reverse().join(","), "*", "places.*", DETAILS_MASK]) {
    const r = await raw("/v1/places:searchText", { method: "POST", headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": mask }, body });
    assert.equal(r.status, 400, `mask ${mask.slice(0, 40)}`);
  }
  for (const mask of [`${DETAILS_MASK},reviews`, DETAILS_MASK.replace(",attributions", ""), SEARCH_MASK, "*"]) {
    const r = await raw("/v1/places/ChIJmixed_01", { headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": mask } });
    assert.equal(r.status, 400, `mask ${mask.slice(0, 40)}`);
  }
  assert.ok(mock.requests().every((r) => r.maskOk === false), "every refused request is recorded as maskOk: false");
});

test("the search body may hold only what Hearthlist sends (no location bias, no page token) and needs a text query", async () => {
  for (const extra of [{ locationBias: { circle: {} } }, { pageToken: "x" }, { rankPreference: "DISTANCE" }]) {
    assert.equal((await raw("/v1/places:searchText", { method: "POST", headers: good, body: { ...body, ...extra } })).status, 400);
  }
  assert.equal((await raw("/v1/places:searchText", { method: "POST", headers: good, body: { ...body, textQuery: "" } })).status, 400);
  assert.equal((await raw("/v1/places:searchText", { method: "POST", headers: good, body: { ...body, pageSize: 50 } })).status, 400);
  assert.equal((await raw("/v1/places:searchText", { method: "POST", headers: good, body })).status, 200);
});

test("the requests log holds mask, body and 'a key was sent', never the key", async () => {
  await search();
  const r = mock.requests();
  assert.equal(r.length, 1);
  assert.equal(r[0].keyPresent, true);
  assert.equal(r[0].maskOk, true);
  assert.equal(r[0].body.pageSize, 10);
  assert.equal(r[0].body.regionCode, "us");
  assert.match(r[0].body.textQuery, /^plumber in 94110$/);
  assert.ok(!JSON.stringify(r).includes(KEY));
});

test("the real client maps the mixed set: closed place and foreign maps link dropped, javascript: website dropped, order kept", async () => {
  const out = await search();
  assert.deepEqual(out.map((p) => p.place_id), [...MIXED_EXPECTED_IDS]);
  const by = Object.fromEntries(out.map((p) => [p.place_id, p]));
  const full = by.ChIJmixed_01;
  assert.deepEqual({ name: full.name, rating: full.rating, rating_count: full.rating_count, phone_display: full.phone_display, phone_href: full.phone_href }, { name: "Example Plumbing 1", rating: 4.7, rating_count: 213, phone_display: "(415) 555-0101", phone_href: "+14155550101" });
  assert.equal(by.ChIJmixed_02.rating, undefined);
  assert.equal(by.ChIJmixed_03.phone_display, undefined);
  assert.equal(by.ChIJmixed_04.website, undefined);
  assert.equal(by.ChIJmixed_06.attributions.length, 2);
  assert.equal(by.ChIJmixed_06.attributions[1].provider_uri, undefined);
  assert.equal(by.ChIJmixed_08.website, undefined, "a javascript: website never passes");
  assert.equal(by.ChIJmixed_09.rating_count, 1);
  assert.equal(by.ChIJmixed_10.rating_count, 1204);
  assert.ok(!MIXED_EXPECTED_IDS.includes("ChIJmixed_05") && !MIXED_EXPECTED_IDS.includes("ChIJmixed_07"));
});

test("fixture sets: clean10 (10 valid, in order), one, none; chosen by control call or by a keyword in the search text", async () => {
  await fetch(`${mock.url}/__mock/fixtures`, { method: "POST", body: JSON.stringify({ set: "clean10" }) });
  assert.deepEqual((await search()).map((p) => p.place_id), [...CLEAN_IDS]);
  await fetch(`${mock.url}/__mock/fixtures`, { method: "POST", body: JSON.stringify({ set: "one" }) });
  assert.equal((await search()).length, 1);
  await fetch(`${mock.url}/__mock/fixtures`, { method: "POST", body: JSON.stringify({ set: "none" }) });
  assert.deepEqual(await search(), []);
  mock.reset();
  assert.equal((await search({ details: "fixture-clean" })).length, 10);
  assert.equal((await search({ details: "fixture-one" })).length, 1);
  assert.equal((await search({ details: "fixture-none" })).length, 0);
});

test("demo set (video card V3): three Example Plumbing businesses, neutral (555) 555-010x phones and a neutral address, no rating, no review count, no reviews", async () => {
  await fetch(`${mock.url}/__mock/fixtures`, { method: "POST", body: JSON.stringify({ set: "demo" }) });
  const rawRes = await raw("/v1/places:searchText", { method: "POST", headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": SEARCH_MASK, "content-type": "application/json" }, body: { textQuery: "plumber near 12345" } });
  const { places } = await rawRes.json();
  assert.deepEqual(places.map((p) => p.displayName.text), ["Example Plumbing 1", "Example Plumbing 2", "Example Plumbing 3"]);
  for (const p of places) {
    assert.match(p.nationalPhoneNumber, /^\(555\) 555-010[1-3]$/);
    assert.equal(p.shortFormattedAddress, "Demo address, near 12345", "no city, state or real area code");
    assert.equal(p.rating, undefined, "no invented rating may reach a frame");
    assert.equal(p.userRatingCount, undefined);
    assert.equal(p.reviews, undefined);
  }
  assert.equal(FIXTURE_SETS.includes("demo"), true);
  assert.equal((await details(places[0].id)).name, "Example Plumbing 1", "Place Details finds the demo ids too");
});

test("Place Details returns only the masked fields (no businessStatus), by id, for every set; place IDs use only letters, digits, _ and -", async () => {
  const one = await details("ChIJmixed_01");
  assert.equal(one.name, "Example Plumbing 1");
  const rawRes = await raw("/v1/places/ChIJmixed_01", { headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": DETAILS_MASK } });
  assert.deepEqual(Object.keys(await rawRes.json()).sort(), DETAILS_MASK.split(",").sort());
  assert.equal((await details("ChIJclean-03")).place_id, "ChIJclean-03");
  for (const id of [...MIXED_EXPECTED_IDS, ...CLEAN_IDS]) assert.match(id, /^[A-Za-z0-9_-]+$/);
});

test("a gone place is 404 NOT_FOUND (place_gone for the saved call), also for unknown ids and ids marked gone", async () => {
  await assert.rejects(details("ChIJgone"), (e) => e.code === "place_gone" || e.kind === "place_gone" || /place_gone/.test(String(e.message)));
  await assert.rejects(details("ChIJnobody"), (e) => /place_gone/.test(`${e.code}${e.kind}${e.message}`));
  await fetch(`${mock.url}/__mock/gone`, { method: "POST", body: JSON.stringify({ ids: ["ChIJmixed_02"] }) });
  await assert.rejects(details("ChIJmixed_02"), (e) => /place_gone/.test(`${e.code}${e.kind}${e.message}`));
  assert.equal((await raw("/v1/places/bad id!", { headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": DETAILS_MASK } })).status, 400);
});

test("scripted failures map to the ADR's errors through the real client: 429, 403, 500, bad JSON, bad body, and a timeout", async () => {
  const set = (b) => fetch(`${mock.url}/__mock/script`, { method: "POST", body: JSON.stringify(b) });
  const status = async (p) => { try { await p; return "ok"; } catch (e) { return e.status ?? e.code ?? e.kind ?? e.message; } };
  await set({ mode: "429" });
  const s429 = await status(search());
  await set({ mode: "403" });
  const s403 = await status(search());
  await set({ mode: "500" });
  const s500 = await status(search());
  await set({ mode: "badjson" });
  const sBad = await status(search());
  await set({ mode: "bad_body" });
  const sBody = await status(search());
  assert.deepEqual([s429, s403, s500, sBad, sBody].map(String).map((x) => x.replace(/^.*(unavailable|server_error|upstream_error).*$/, "$1")), ["unavailable", "server_error", "upstream_error", "upstream_error", "upstream_error"]);
  await set({ mode: "timeout", delayMs: 3000 });
  const t0 = Date.now();
  assert.match(String(await status(search({ timeoutMs: 150 }))), /upstream_timeout/);
  assert.ok(Date.now() - t0 < 2000, "the client gave up on its own timeout");
});

test("a script can be limited to one call, to 'times' calls, and cleared by reset", async () => {
  const set = (b) => fetch(`${mock.url}/__mock/script`, { method: "POST", body: JSON.stringify(b) });
  await set({ mode: "500", only: "details" });
  assert.equal((await search()).length, 8, "search is untouched");
  await assert.rejects(details("ChIJmixed_01"));
  await set({ mode: "429", times: 1 });
  await assert.rejects(search());
  assert.equal((await search()).length, 8, "the second call passes");
  await set({ mode: "500" });
  mock.reset();
  assert.equal((await search()).length, 8);
  assert.deepEqual(mock.requests().map((r) => r.kind), ["search"]);
});

test("fixtures carry only invented names and 555-01xx numbers (nothing real can appear in a screenshot)", async () => {
  const out = [...(await search()), ...(await search({ details: "fixture-clean" }))];
  for (const p of out) {
    assert.match(p.name, /^Example (Plumbing|Electric|Roofing|Services) \d+$/);
    if (p.phone_display) assert.match(p.phone_display, /^\(415\) 555-01\d\d$/);
    if (p.website) assert.match(p.website, /^https:\/\/example\.test\//);
  }
});

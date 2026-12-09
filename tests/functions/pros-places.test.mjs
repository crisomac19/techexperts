// netlify/lib/places.mjs: masks, request shape, trade table, mapping filters, error mapping, timeout, no retry. No network (fetchImpl injected).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as P from "../../netlify/lib/places.mjs";

const NAME = "DEV_GOOGLE_PLACES_URL"; // must be in the real DEV_NAMES (the base-URL test below fails if it is dropped)

const KEY = "AIza-test-DUMMY-key";
const ok = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const place = (over = {}) => ({
  id: "ChIJexample1", displayName: { text: "Example Plumbing 1", languageCode: "en" }, rating: 4.7, userRatingCount: 213,
  nationalPhoneNumber: "(415) 555-0100", internationalPhoneNumber: "+1 415-555-0100", websiteUri: "https://example.test/plumbing",
  googleMapsUri: "https://maps.google.com/?cid=123", shortFormattedAddress: "Mission District, San Francisco", businessStatus: "OPERATIONAL",
  attributions: [{ provider: "Example Source", providerUri: "https://source.example/p" }], ...over,
});
function recorder(responder) {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url: String(url), init }); return responder(calls.length, url, init); };
  return { calls, fetchImpl };
}
beforeEach(() => { delete process.env[NAME]; delete process.env.CONTEXT; });

test("field masks are exactly the ADR 0006 constants, never *", () => {
  assert.equal(P.SEARCH_FIELD_MASK, "places.id,places.displayName,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.shortFormattedAddress,places.businessStatus,places.attributions");
  assert.equal(P.DETAILS_FIELD_MASK, "id,displayName,rating,userRatingCount,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,shortFormattedAddress,attributions");
  assert.ok(!P.SEARCH_FIELD_MASK.includes("*") && !P.DETAILS_FIELD_MASK.includes("*"));
  assert.ok(!/location|formattedAddress,|reviews|photos|openingHours|types/i.test(P.SEARCH_FIELD_MASK.replace("shortFormattedAddress", "")));
});

test("searchText sends the exact mask, key header, POST body (pageSize 10, regionCode us) to the default host", async () => {
  const r = recorder(() => ok({ places: [place()] }));
  const out = await P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", details: "", fetchImpl: r.fetchImpl });
  assert.equal(r.calls.length, 1);
  const { url, init } = r.calls[0];
  assert.equal(url, "https://places.googleapis.com/v1/places:searchText");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["X-Goog-FieldMask"], P.SEARCH_FIELD_MASK);
  assert.equal(init.headers["X-Goog-Api-Key"], KEY);
  assert.equal(init.redirect, "error");
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(init.body), { textQuery: "plumber in 94110", pageSize: 10, regionCode: "us", languageCode: "en", includedType: "plumber", strictTypeFiltering: false });
  assert.equal(out.length, 1);
});

test("textQuery adds details; includedType only for Table A trades; no nextPageToken in the body", () => {
  assert.equal(P.buildTextQuery(P.tradeForKey("hvac"), { details: "no heat", zip: "02134" }), "HVAC contractor no heat in 02134");
  const hvac = P.buildSearchBody(P.tradeForKey("hvac"), { details: "", zip: "02134" });
  assert.deepEqual(hvac, { textQuery: "HVAC contractor in 02134", pageSize: 10, regionCode: "us", languageCode: "en" });
  assert.ok(!("includedType" in hvac) && !("strictTypeFiltering" in hvac) && !("pageToken" in hvac));
});

test("trade table: 15 keys, every key distinct, each category maps to one trade, Table A types only for the five confirmed", () => {
  assert.equal(P.TRADES.length, 15);
  assert.equal(new Set(P.TRADE_KEYS).size, 15);
  const cats = P.TRADES.flatMap((t) => t.categories);
  assert.equal(new Set(cats).size, cats.length);
  assert.equal(P.tradeForCategory("water_leak_active"), "plumber");
  assert.equal(P.tradeForCategory("other"), "handyman");
  assert.equal(P.tradeForCategory("nope"), null);
  const typed = Object.fromEntries(P.TRADES.filter((t) => t.googleType).map((t) => [t.key, t.googleType]));
  assert.deepEqual(typed, { plumber: "plumber", electrician: "electrician", roofer: "roofing_contractor", locksmith: "locksmith", painter: "painter" });
  assert.ok(Object.isFrozen(P.TRADES) && Object.isFrozen(P.TRADES[0]));
});

test("place details: GET places/{id}, exact mask, id URL-encoded", async () => {
  const r = recorder(() => ok(place()));
  const pro = await P.getPlaceDetails({ apiKey: KEY, placeId: "ChIJexample1", fetchImpl: r.fetchImpl });
  assert.equal(r.calls[0].url, "https://places.googleapis.com/v1/places/ChIJexample1");
  assert.equal(r.calls[0].init.method, "GET");
  assert.equal(r.calls[0].init.headers["X-Goog-FieldMask"], P.DETAILS_FIELD_MASK);
  assert.equal(pro.place_id, "ChIJexample1");
  assert.equal(r.calls.length, 1);
});

test("FP-4: isPlaceId is exactly ^[A-Za-z0-9_-]{1,512}$; anything else is refused before any fetch", async () => {
  for (const good of ["a", "ChIJ-_9zZ", "A".repeat(512), "-", "_"]) assert.equal(P.isPlaceId(good), true, good.slice(0, 20));
  const bad = [".", "..", "...", "a.b", "a/b", "../x", "a?b", "a#b", "%2e%2e", "a%2fb", "a b", "a\nb", "a\u0000b", "", "A".repeat(513), "caf\u00e9", 5, null, undefined, {}];
  for (const v of bad) assert.equal(P.isPlaceId(v), false, JSON.stringify(v)?.slice(0, 20));
  const r = recorder(() => ok(place()));
  for (const v of bad) {
    await assert.rejects(P.getPlaceDetails({ apiKey: KEY, placeId: v, fetchImpl: r.fetchImpl }), (e) => e.code === "server_error" && e.reason === "bad_place_id");
  }
  assert.equal(r.calls.length, 0, "a bad place id never reaches Google");
  const g = recorder(() => ok(place({ id: "ChIJ-_9zZ" })));
  await P.getPlaceDetails({ apiKey: KEY, placeId: "ChIJ-_9zZ", fetchImpl: g.fetchImpl });
  assert.equal(g.calls[0].url, "https://places.googleapis.com/v1/places/ChIJ-_9zZ");
  assert.ok(!new URL(g.calls[0].url).pathname.includes(".."));
});

test("a missing key throws not_configured before any call", async () => {
  const r = recorder(() => ok({}));
  await assert.rejects(P.searchText({ apiKey: "", trade: "plumber", zip: "94110", fetchImpl: r.fetchImpl }), (e) => e.code === "server_error" && e.reason === "not_configured");
  assert.equal(r.calls.length, 0);
});

test("base URL: dev override only under CONTEXT=dev and loopback; otherwise production host", async () => {
  const hit = async () => { const r = recorder(() => ok({ places: [] })); await P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: r.fetchImpl }); return r.calls[0].url; };
  process.env[NAME] = "http://127.0.0.1:54333";
  assert.equal(await hit(), "https://places.googleapis.com/v1/places:searchText", "ignored outside dev");
  process.env.CONTEXT = "dev";
  assert.equal(await hit(), "http://127.0.0.1:54333/v1/places:searchText");
  process.env[NAME] = "http://evil.example";
  assert.equal(await hit(), "https://places.googleapis.com/v1/places:searchText", "non-loopback ignored");
});

test("results: Google's order kept, closed dropped, no id or name dropped, at most 10, no score or badge field", async () => {
  const many = Array.from({ length: 14 }, (_, i) => place({ id: `ChIJ${i}`, displayName: { text: `Example Plumbing ${i}` } }));
  many[1] = place({ id: "closedP", businessStatus: "CLOSED_PERMANENTLY" });
  many[2] = place({ id: "closedT", businessStatus: "CLOSED_TEMPORARILY" });
  many[3] = place({ id: undefined });
  many[4] = place({ displayName: undefined });
  const out = await P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: recorder(() => ok({ places: many })).fetchImpl });
  assert.equal(out.length, 10);
  assert.deepEqual(out.slice(0, 3).map((r) => r.place_id), ["ChIJ0", "ChIJ5", "ChIJ6"]);
  assert.ok(!out.some((r) => r.place_id === "closedP" || r.place_id === "closedT"));
  for (const r of out) {
    assert.deepEqual(Object.keys(r).sort(), ["area", "attributions", "maps_url", "name", "phone_display", "phone_href", "place_id", "rating", "rating_count", "website"]);
  }
});

test("mapping: output holds only the contract fields; Google extras never pass through", () => {
  const m = P.mapPlace(place({ location: { latitude: 1, longitude: 2 }, formattedAddress: "1 Main St", reviews: [{ text: "x" }], photos: [{ name: "p" }], regularOpeningHours: {}, types: ["plumber"] }));
  assert.deepEqual(m, {
    place_id: "ChIJexample1", name: "Example Plumbing 1", area: "Mission District, San Francisco", rating: 4.7, rating_count: 213,
    phone_display: "(415) 555-0100", phone_href: "+14155550100", website: "https://example.test/plumbing", maps_url: "https://maps.google.com/?cid=123",
    attributions: [{ provider: "Example Source", provider_uri: "https://source.example/p" }],
  });
  assert.ok(!("businessStatus" in m));
});

test("mapping: website keeps only http(s); maps_url only https on google.com; bad ones are dropped", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.test", "//x.test", "not a url", "https://u:p@x.test/", `https://x.test/${"a".repeat(2050)}`, 5, null]) {
    assert.equal(P.mapPlace(place({ websiteUri: bad })).website, undefined, String(bad).slice(0, 30));
  }
  assert.equal(P.mapPlace(place({ websiteUri: "http://x.test/a" })).website, "http://x.test/a");
  for (const bad of ["http://maps.google.com/?cid=1", "https://evil.example/?cid=1", "https://google.com.evil.example/", "https://notgoogle.com/", "javascript:1", "https://u:p@maps.google.com/", undefined]) {
    assert.equal(P.mapPlace(place({ googleMapsUri: bad })), null, String(bad)); // maps_url is always present, so the place is dropped
  }
  assert.ok(P.mapPlace(place({ googleMapsUri: "https://www.google.com/maps/place/?q=place_id:abc" })));
});

test("mapping: phone_href is + and digits; junk phone numbers and bad ratings are dropped; attributions are cleaned", () => {
  assert.equal(P.phoneHref("+44 20 7946 0958"), "+442079460958");
  assert.equal(P.phoneHref("(415) 555-0100"), undefined);
  assert.equal(P.phoneHref("+1"), undefined);
  const m = P.mapPlace(place({ nationalPhoneNumber: "<b>call</b>", internationalPhoneNumber: "tel:evil", rating: 9, userRatingCount: -1.5,
    attributions: [{ provider: "A", providerUri: "javascript:x" }, { provider: "" }, { providerUri: "https://x.test" }, "x", { provider: "B", providerUri: "http://plain.test" }] }));
  assert.equal(m.phone_display, undefined);
  assert.equal(m.phone_href, undefined);
  assert.equal(m.rating, undefined);
  assert.equal(m.rating_count, undefined);
  assert.deepEqual(m.attributions, [{ provider: "A" }, { provider: "B" }]);
});

test("error mapping per ADR 0006 table (search)", async () => {
  const cases = [
    [429, { error: { status: "RESOURCE_EXHAUSTED", message: "Quota for 94110 plumber" } }, "unavailable"],
    [429, "not json", "unavailable"],
    [403, { error: { status: "PERMISSION_DENIED" } }, "server_error"],
    [404, { error: { status: "NOT_FOUND" } }, "upstream_error"],
    [400, { error: { status: "INVALID_ARGUMENT" } }, "upstream_error"],
    [401, { error: { status: "UNAUTHENTICATED" } }, "upstream_error"],
    [500, { error: { status: "INTERNAL" } }, "upstream_error"],
    [503, "<html>", "upstream_error"],
  ];
  for (const [status, body, code] of cases) {
    const r = recorder(() => ok(body, status));
    await assert.rejects(P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: r.fetchImpl }), (e) => e instanceof P.PlacesError && e.code === code && e.googleHttp === status, `${status} ${code}`);
    assert.equal(r.calls.length, 1, `no retry after ${status}`);
  }
});

test("Google 403 carries the reason google_permission_denied; the status enum is kept, the message never", async () => {
  const err = await P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: recorder(() => ok({ error: { status: "PERMISSION_DENIED", message: "key AIza... zip 94110" } }, 403)).fetchImpl }).catch((e) => e);
  assert.equal(err.reason, "google_permission_denied");
  assert.equal(err.googleStatus, "PERMISSION_DENIED");
  assert.ok(!JSON.stringify(err).includes("94110") && !String(err.message).includes("94110"));
});

test("error mapping (details): 404 and NOT_FOUND are place_gone", async () => {
  for (const [status, body] of [[404, { error: { status: "NOT_FOUND" } }], [404, "x"], [400, { error: { status: "NOT_FOUND" } }]]) {
    await assert.rejects(P.getPlaceDetails({ apiKey: KEY, placeId: "ChIJgone", fetchImpl: recorder(() => ok(body, status)).fetchImpl }), (e) => e.code === "place_gone");
  }
});

test("bad bodies (not JSON, array, wrong shape, place without a link) are upstream_error", async () => {
  for (const body of ["{oops", "[]", "null", JSON.stringify({ places: "nope" })]) {
    await assert.rejects(P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: recorder(() => ok(body)).fetchImpl }), (e) => e.code === "upstream_error", body);
  }
  await assert.rejects(P.getPlaceDetails({ apiKey: KEY, placeId: "ChIJx", fetchImpl: recorder(() => ok({ id: "ChIJx" })).fetchImpl }), (e) => e.code === "upstream_error");
  assert.deepEqual(await P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: recorder(() => ok({})).fetchImpl }), [], "no places key means no results");
});

test("timeout: 8 s constant, a hanging call aborts as upstream_timeout, a network error is upstream_error, neither is retried", async () => {
  assert.equal(P.TIMEOUT_MS, 8000);
  const hang = recorder((_n, _u, init) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(init.signal.reason))));
  const keepAlive = setTimeout(() => {}, 5000); // AbortSignal.timeout timers are unref'd; keep the loop alive while we wait
  await assert.rejects(P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", timeoutMs: 25, fetchImpl: hang.fetchImpl }), (e) => e.code === "upstream_timeout");
  clearTimeout(keepAlive);
  assert.equal(hang.calls.length, 1);
  const net = recorder(() => { throw new TypeError("fetch failed"); });
  await assert.rejects(P.searchText({ apiKey: KEY, trade: "plumber", zip: "94110", fetchImpl: net.fetchImpl }), (e) => e.code === "upstream_error");
  assert.equal(net.calls.length, 1);
});

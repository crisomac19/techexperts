import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { buildNearbyRequest, searchNearby, scorePros, haversineM } from "./places-pros.mjs";

const origin = { latitude: 27.9506, longitude: -82.4572 }; // Tampa
const near = (dLat) => ({ latitude: origin.latitude + dLat, longitude: origin.longitude });
const place = (id, o) => ({ id, displayName: { text: id }, businessStatus: "OPERATIONAL", types: ["plumber"],
  location: near(0.01), ...o });

test("request: POST, explicit field mask (never *), radius clamped, max 10 results", () => {
  const { url, init } = buildNearbyRequest({ apiKey: "k", lat: 1, lng: 2, radiusM: 90000, includedTypes: ["plumber"] });
  assert.equal(url, "https://places.googleapis.com/v1/places:searchNearby");
  assert.equal(init.method, "POST");
  const mask = init.headers["X-Goog-FieldMask"];
  assert.ok(mask && !mask.includes("*"));
  assert.ok(mask.split(",").every((f) => f.startsWith("places.")));
  const body = JSON.parse(init.body);
  assert.equal(body.locationRestriction.circle.radius, 50000);
  assert.equal(body.maxResultCount, 10);
  assert.throws(() => buildNearbyRequest({ apiKey: "", lat: 1, lng: 2, radiusM: 1, includedTypes: ["plumber"] }));
  const urgent = buildNearbyRequest({ apiKey: "k", lat: 1, lng: 2, radiusM: 5000, includedTypes: ["plumber"], urgent: true });
  assert.match(urgent.init.headers["X-Goog-FieldMask"], /places\.currentOpeningHours/);
});

test("search: sends the headers to the server and times out instead of hanging", async () => {
  let seen;
  const server = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
      seen = { method: req.method, mask: req.headers["x-goog-fieldmask"], key: req.headers["x-goog-api-key"], body: JSON.parse(b) };
      if (req.url === "/slow") return; // never answers
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ places: [place("a", { rating: 4.8, userRatingCount: 120 })] }));
    });
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const params = { apiKey: "test-key", lat: 27.95, lng: -82.45, radiusM: 8000, includedTypes: ["plumber"] };
  try {
    const places = await searchNearby(params, { endpoint: `${base}/v1/places:searchNearby` });
    assert.equal(places.length, 1);
    assert.equal(seen.method, "POST");
    assert.equal(seen.key, "test-key");
    assert.match(seen.mask, /places\.rating/);
    await assert.rejects(searchNearby(params, { endpoint: `${base}/slow`, timeoutMs: 200 }), /TimeoutError|aborted/i);
  } finally { server.closeAllConnections(); server.close(); }
});

test("score: 5.0 from 3 reviews does not beat 4.7 from 400; filters closed, far and wrong-trade", () => {
  const places = [
    place("few", { rating: 5.0, userRatingCount: 3 }),
    place("many", { rating: 4.7, userRatingCount: 400 }),
    place("mid", { rating: 4.2, userRatingCount: 50 }),
    place("closed", { rating: 4.9, userRatingCount: 300, businessStatus: "CLOSED_PERMANENTLY" }),
    place("far", { rating: 4.9, userRatingCount: 300, location: near(0.5) }),
    place("painter", { rating: 4.9, userRatingCount: 300, types: ["painter"] }),
  ];
  const ranked = scorePros(places, { origin, radiusM: 8000, trades: ["plumber"] });
  assert.deepEqual(ranked.map((r) => r.placeId), ["many", "few", "mid"]);
  for (const r of ranked) assert.ok(r.match >= 0 && r.match <= 100);
});

test("score: verified pro and open-now (urgent only) add 10 each, capped at 100", () => {
  const p = [place("v", { rating: 5, userRatingCount: 1000, location: origin, currentOpeningHours: { openNow: true } })];
  const plain = scorePros(p, { origin, radiusM: 8000, trades: ["plumber"] })[0].match;
  const boosted = scorePros(p, { origin, radiusM: 8000, trades: ["plumber"], urgent: true, verifiedPlaceIds: new Set(["v"]) })[0].match;
  assert.ok(plain >= 75 && plain <= 80, String(plain));
  assert.equal(boosted, 100);
  assert.ok(Math.abs(haversineM(origin, near(0.01)) - 1112) < 5); // 0.01° latitude ≈ 1.11 km
});

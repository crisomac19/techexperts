// Google Places API (New) mock for "Find pros nearby" (ADR 0006 section 7). Test use only.
//
//   POST /v1/places:searchText     Text Search (New)
//   GET  /v1/places/{id}           Place Details (New)
//
// Behaves like Google where it matters to us:
//   - X-Goog-Api-Key is required (400 without it); the key is never stored, only "was one sent".
//   - X-Goog-FieldMask is required, and it must be EXACTLY one of the two masks in ADR 0006 sections 1 and 3 (400 otherwise).
//     A widened mask therefore fails every test. The two masks are written out here on purpose, as an independent copy:
//     tests/mocks/google-places.test.mjs checks that they equal the constants in netlify/lib/places.mjs.
//   - Only the masked fields come back (a response is projected through the mask, like Google's).
//   - The search body may hold only the fields Hearthlist sends; anything else is a 400 (no location bias, no page token).
// Fixtures are invented ("Example Plumbing 1", numbers 555-01xx). No real business, so nothing real can reach a screenshot.
//
// Fixture sets (choose with POST /__mock/fixtures {set}, or by a keyword in the search text: "fixture-clean", "fixture-one", "fixture-none"):
//   mixed (default)  10 raw places: a full one, no rating, no phone, no website, CLOSED_PERMANENTLY, third-party attributions,
//                    a maps link that is not on a Google host, a javascript: website, one review, 1,204 reviews.
//                    The function drops the closed one and the bad maps link, so 8 reach the screen (MIXED_EXPECTED_IDS).
//   clean10          10 valid places, no gaps.      one   1 valid place.      none   no results (Google answers {}).
//   demo             3 places for the demo video: "Example Plumbing 1" to "3", (555) 555-0101 to 0103, "Demo address, near 12345", no rating, no review count (POST /__mock/fixtures only; no keyword).
// Place Details looks the id up in every set. "ChIJgone" and any unknown id answer 404 NOT_FOUND; ids can be marked gone with POST /__mock/gone.
//
// Control (never reachable in production: the mock is a test-only server on 127.0.0.1):
//   POST /__mock/script   { mode: "429"|"403"|"500"|"timeout"|"badjson"|"bad_body"|null, times?: n, only?: "search"|"details", delayMs?: n }
//   POST /__mock/fixtures { set }          POST /__mock/gone { ids: [...] }         POST /__mock/reset
//   GET  /__mock/requests                  [{ at, kind, method, path, mask, maskOk, keyPresent, body }]

import "./lib/tripwire.mjs";
import { listen, readJson, sendJson } from "./lib/http.mjs";

export const SEARCH_MASK =
  "places.id,places.displayName,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.shortFormattedAddress,places.businessStatus,places.attributions";
export const DETAILS_MASK =
  "id,displayName,rating,userRatingCount,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,shortFormattedAddress,attributions";

const SEARCH_BODY_KEYS = new Set(["textQuery", "pageSize", "regionCode", "languageCode", "includedType", "strictTypeFiltering"]);
const ID_CHARS = /^[A-Za-z0-9_-]{1,512}$/; // what real place IDs look like; the live check confirms it (scripts: tests/live/places-live-check.mjs)

const gerr = (res, http, status, message) => sendJson(res, http, { error: { code: http, message, status } });

// ---- fixtures ----
const nat = (n) => `(415) 555-01${String(n).padStart(2, "0")}`;
const intl = (n) => `+1 415-555-01${String(n).padStart(2, "0")}`;
const brand = (query) => (/plumb/i.test(query) ? "Example Plumbing" : /electric/i.test(query) ? "Example Electric" : /roof/i.test(query) ? "Example Roofing" : "Example Services");

function raw(set, n, brandName, over = {}) {
  const id = `ChIJ${set}${set === "mixed" ? "_" : "-"}${String(n).padStart(2, "0")}`;
  return {
    id, displayName: { text: `${brandName} ${n}`, languageCode: "en" },
    rating: 4.7, userRatingCount: 213, nationalPhoneNumber: nat(n), internationalPhoneNumber: intl(n),
    websiteUri: `https://example.test/p${n}`, googleMapsUri: `https://maps.google.com/?cid=${1000 + n}`,
    shortFormattedAddress: "Mission District, San Francisco", businessStatus: "OPERATIONAL", attributions: [],
    ...over,
  };
}

function build(set, brandName) {
  if (set === "none") return [];
  if (set === "one") return [raw("one", 1, brandName)];
  // demo: for the landing-page demo video only (card V3). Three businesses, (555) 555-0101 to 0103 (555-0100 to 0199 is reserved for fiction), a neutral address with no city, state or real area code, and NO rating, NO userRatingCount, NO reviews
  // (content-integrity: no invented ratings may reach a frame). The brand is fixed so the screen reads "Example Plumbing 1" to "3".
  if (set === "demo") return [1, 2, 3].map((n) => { const x = raw("demo", n, "Example Plumbing", { nationalPhoneNumber: `(555) 555-010${n}`, internationalPhoneNumber: `+1 555-555-010${n}`, shortFormattedAddress: "Demo address, near 12345" }); delete x.rating; delete x.userRatingCount; return x; });
  if (set === "clean10") return Array.from({ length: 10 }, (_, i) => raw("clean", i + 1, brandName, { rating: 4.9 - i * 0.1, userRatingCount: 20 + i * 37 }));
  // mixed
  const m = (n, over) => raw("mixed", n, brandName, over);
  const noRating = m(2); delete noRating.rating; delete noRating.userRatingCount;
  const noPhone = m(3); delete noPhone.nationalPhoneNumber; delete noPhone.internationalPhoneNumber;
  const noSite = m(4); delete noSite.websiteUri;
  return [
    m(1), noRating, noPhone, noSite,
    m(5, { businessStatus: "CLOSED_PERMANENTLY" }),
    m(6, { attributions: [{ provider: "Example Source", providerUri: "https://source.example/" }, { provider: "Other Source" }] }),
    m(7, { googleMapsUri: "https://evil.example/maps?cid=7" }),
    m(8, { websiteUri: "javascript:alert(1)" }),
    m(9, { rating: 5.0, userRatingCount: 1 }),
    m(10, { rating: 4.2, userRatingCount: 1204 }),
  ];
}
/** The ids the function should show for the mixed set, in Google's order: the closed place (5) and the foreign maps link (7) are dropped. */
export const MIXED_EXPECTED_IDS = Object.freeze([1, 2, 3, 4, 6, 8, 9, 10].map((n) => `ChIJmixed_${String(n).padStart(2, "0")}`));
export const CLEAN_IDS = Object.freeze(Array.from({ length: 10 }, (_, i) => `ChIJclean-${String(i + 1).padStart(2, "0")}`));
export const FIXTURE_SETS = Object.freeze(["mixed", "clean10", "one", "none", "demo"]);

// Keep only the fields named in a mask (dotted paths, `places.` prefix stripped by the caller).
function project(obj, fields) {
  const out = {};
  for (const f of fields) if (f in obj) out[f] = obj[f];
  return out;
}

export async function startPlacesMock(opts = {}) {
  let requests, set, gone, script, timers;
  const reset = () => { requests = []; set = "mixed"; gone = new Set(["ChIJgone"]); script = null; timers = new Set(); };
  reset();

  const record = (r) => { requests.push({ at: new Date().toISOString(), ...r }); };
  const checkHeaders = (req, res, kind, expectedMask, extra) => {
    const keyPresent = Boolean(String(req.headers["x-goog-api-key"] ?? "").trim());
    const mask = req.headers["x-goog-fieldmask"] ?? null;
    const maskOk = mask === expectedMask;
    record({ kind, method: req.method, path: req.url.split("?")[0], mask, maskOk, keyPresent, ...extra });
    if (!keyPresent) { gerr(res, 400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key."); return false; }
    if (mask === null || mask === "") { gerr(res, 400, "INVALID_ARGUMENT", "FieldMask is a required parameter, provide it via the URL parameter $fields or fields, or via the HTTP header X-Goog-FieldMask."); return false; }
    if (!maskOk) { gerr(res, 400, "INVALID_ARGUMENT", `The mock accepts only the field mask in ADR 0006 for ${kind}; got a different one.`); return false; }
    return true;
  };

  /** A scripted failure, when one applies to this call. Returns true when it answered. */
  const scripted = async (res, kind) => {
    if (!script || (script.only && script.only !== kind)) return false;
    if (script.times !== undefined) { if (script.times <= 0) { script = null; return false; } script.times -= 1; }
    switch (script.mode) {
      case "429": gerr(res, 429, "RESOURCE_EXHAUSTED", "Quota exceeded for quota metric 'Requests' (mock)."); return true;
      case "403": gerr(res, 403, "PERMISSION_DENIED", "Requests to this API are blocked (mock)."); return true;
      case "500": gerr(res, 500, "INTERNAL", "Internal error (mock)."); return true;
      case "badjson": res.writeHead(200, { "content-type": "application/json" }); res.end("{not json"); return true;
      case "bad_body": sendJson(res, 200, { places: "not an array" }); return true;
      case "timeout": {
        await new Promise((resolve) => { const t = setTimeout(() => { timers.delete(t); resolve(); }, script?.delayMs ?? 10_000); timers.add(t); });
        if (!res.writableEnded && !res.destroyed) sendJson(res, 200, {});
        return true;
      }
      default: return false;
    }
  };

  const server = await listen(async (req, res) => {
    const url = new URL(req.url, "http://mock");
    const p = url.pathname;

    // ---- control ----
    if (p === "/__mock/reset" && req.method === "POST") { for (const t of timers) clearTimeout(t); reset(); return sendJson(res, 200, { ok: true }); }
    if (p === "/__mock/requests" && req.method === "GET") return sendJson(res, 200, requests);
    if (p === "/__mock/script" && req.method === "POST") {
      const b = await readJson(req);
      script = b.mode ? { mode: b.mode, times: Number.isInteger(b.times) ? b.times : undefined, only: b.only, delayMs: b.delayMs } : null;
      return sendJson(res, 200, { ok: true, script });
    }
    if (p === "/__mock/fixtures" && req.method === "POST") {
      const b = await readJson(req);
      if (!FIXTURE_SETS.includes(b.set)) return sendJson(res, 400, { message: `set must be one of ${FIXTURE_SETS.join(", ")}` });
      set = b.set; return sendJson(res, 200, { ok: true, set });
    }
    if (p === "/__mock/gone" && req.method === "POST") { const b = await readJson(req); gone = new Set(["ChIJgone", ...(b.ids ?? [])]); return sendJson(res, 200, { ok: true }); }

    // ---- Text Search (New) ----
    if (p === "/v1/places:searchText") {
      if (req.method !== "POST") return gerr(res, 405, "METHOD_NOT_ALLOWED", "Use POST.");
      let body;
      try { body = await readJson(req); } catch { body = null; }
      if (!checkHeaders(req, res, "search", SEARCH_MASK, { body })) return;
      if (!body || typeof body !== "object" || Array.isArray(body)) return gerr(res, 400, "INVALID_ARGUMENT", "Invalid JSON payload.");
      const extraKeys = Object.keys(body).filter((k) => !SEARCH_BODY_KEYS.has(k));
      if (extraKeys.length) return gerr(res, 400, "INVALID_ARGUMENT", `The mock refuses fields Hearthlist does not send: ${extraKeys.join(", ")}.`);
      if (typeof body.textQuery !== "string" || !body.textQuery.trim()) return gerr(res, 400, "INVALID_ARGUMENT", "Text query is required.");
      if (body.pageSize !== undefined && !(Number.isInteger(body.pageSize) && body.pageSize >= 1 && body.pageSize <= 20)) return gerr(res, 400, "INVALID_ARGUMENT", "pageSize must be between 1 and 20.");
      if (await scripted(res, "search")) return;
      const q = body.textQuery;
      const useSet = /fixture-clean/i.test(q) ? "clean10" : /fixture-one/i.test(q) ? "one" : /fixture-none/i.test(q) ? "none" : set;
      const fields = SEARCH_MASK.split(",").map((f) => f.replace(/^places\./, ""));
      const places = build(useSet, brand(q)).slice(0, body.pageSize ?? 20).map((x) => project(x, fields));
      return sendJson(res, 200, places.length ? { places } : {});
    }

    // ---- Place Details (New) ----
    const m = /^\/v1\/places\/([^/]+)$/.exec(p);
    if (m) {
      if (req.method !== "GET") return gerr(res, 405, "METHOD_NOT_ALLOWED", "Use GET.");
      const id = decodeURIComponent(m[1]);
      if (!checkHeaders(req, res, "details", DETAILS_MASK, { placeId: id })) return;
      if (!ID_CHARS.test(id)) return gerr(res, 400, "INVALID_ARGUMENT", "Invalid place ID.");
      if (await scripted(res, "details")) return;
      if (gone.has(id)) return gerr(res, 404, "NOT_FOUND", "Place not found.");
      const all = ["mixed", "clean10", "one", "demo"].flatMap((s) => build(s, "Example Plumbing"));
      const hit = all.find((x) => x.id === id);
      if (!hit) return gerr(res, 404, "NOT_FOUND", "Place not found.");
      return sendJson(res, 200, project(hit, DETAILS_MASK.split(",")));
    }
    return gerr(res, 404, "NOT_FOUND", "Not found (mock).");
  }, opts.port ?? 0);

  return {
    url: server.url, port: server.port,
    requests: () => requests,
    reset: () => { for (const t of timers) clearTimeout(t); reset(); },
    setScript: (s) => { script = s; },
    setFixtures: (s) => { set = s; },
    close: async () => { for (const t of timers) clearTimeout(t); await server.close(); },
  };
}

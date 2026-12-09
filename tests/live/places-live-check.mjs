#!/usr/bin/env node
// LIVE check of Google Places API (New) for "Find pros nearby" (ADR 0006 section 7). Run ONCE by the owner, with a real key, before production.
// It is NEVER run in CI or by `npm test` (the file name has no `.test.`, and it refuses to run when CI is set).
//
//   GOOGLE_MAPS_API_KEY=<your server key> node tests/live/places-live-check.mjs [--zip 94110] [--probe-429 --confirm-billing]
//
// What it confirms (each line prints PASS, FAIL or INFO, and the run exits 1 on any FAIL):
//   1. Text Search (New) with the exact billed field mask from netlify/lib/places.mjs answers 200 with places, returns no field outside the mask,
//      and every returned place ID uses only letters, digits, "_" and "-" (the character set the `chore_pros.place_id` check and the Place Details URL assume).
//   2. Place Details (New) with the exact mask answers 200 for one of those IDs and returns the same ID.
//   3. A request with NO field mask is refused (400), so a missing mask can never silently bill the most expensive SKU. (It does not send "*": Google accepts that and bills it.)
//   4. A Place Details call for an ID that does not exist: which status and `error.status` Google really uses (the function maps 404 or NOT_FOUND to place_gone).
//   5. Optional, only with --probe-429 --confirm-billing: calls Text Search until Google answers 429 (your daily cap, ADR 0006 section 6, step 4) and records the
//      error body shape (the function expects `error.status` = RESOURCE_EXHAUSTED). At most 40 billed calls, inside the 1,000 free a month.
//   Billing (SKUs) cannot be read from a response. Step 6 below prints what to look at in the Cloud console.
//
// Cost: 2 billed calls (1 Text Search Enterprise, 1 Place Details Enterprise), well inside the 1,000 free requests a month each.
// The key is read from the environment only, sent only in the X-Goog-Api-Key header to places.googleapis.com, and never printed.
// No business name, phone or website is printed or written to disk; only counts, field names and ID character classes.
import { SEARCH_FIELD_MASK, DETAILS_FIELD_MASK, buildSearchBody, tradeForKey } from "../../netlify/lib/places.mjs";

const REAL_BASE = "https://places.googleapis.com";
const ID_CHARS = /^[A-Za-z0-9_-]+$/;

const gstatus = async (res) => { try { const j = await res.clone().json(); return { status: j?.error?.status ?? null, keys: Object.keys(j ?? {}), errKeys: Object.keys(j?.error ?? {}) }; } catch { return { status: null, keys: [], errKeys: [] }; } };

/** Pure-ish runner (fetch and output are injectable so the mock can drive it in tests/mocks/places-live-check.test.mjs). Returns { results, failed }. */
export async function run({ key, base = REAL_BASE, zip = "94110", probe429 = false, fetchImpl = globalThis.fetch, out = (l) => console.log(l), timeoutMs = 15_000 } = {}) {
  if (!key) throw new Error("GOOGLE_MAPS_API_KEY is not set");
  const results = [];
  const say = (level, name, detail = "") => { results.push({ level, name, detail }); out(`${level.padEnd(4)} ${name}${detail ? `: ${detail}` : ""}`.replaceAll(key, "[key]")); };
  const call = (path, init) => fetchImpl(`${base}${path}`, { ...init, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  const hdr = (mask) => ({ "Content-Type": "application/json", "X-Goog-Api-Key": key, ...(mask ? { "X-Goog-FieldMask": mask } : {}) });
  const searchFields = SEARCH_FIELD_MASK.split(",").map((f) => f.replace(/^places\./, ""));
  const detailsFields = DETAILS_FIELD_MASK.split(",");

  // 1. Text Search
  let ids = [];
  try {
    const body = buildSearchBody(tradeForKey("plumber"), { zip, details: "" });
    const r = await call("/v1/places:searchText", { method: "POST", headers: hdr(SEARCH_FIELD_MASK), body: JSON.stringify(body) });
    if (r.status !== 200) { const g = await gstatus(r); say("FAIL", "Text Search answers 200", `HTTP ${r.status}, error.status ${g.status ?? "unreadable"} (key restricted to Places API (New)? billing on?)`); }
    else {
      const j = await r.json();
      const places = Array.isArray(j.places) ? j.places : [];
      say(places.length ? "PASS" : "FAIL", "Text Search answers 200 with places", `${places.length} place(s)`);
      const extra = [...new Set(places.flatMap((p) => Object.keys(p)).filter((k) => !searchFields.includes(k)))];
      say(extra.length ? "FAIL" : "PASS", "no field outside the mask comes back", extra.length ? `unexpected: ${extra.join(", ")}` : `fields seen: ${[...new Set(places.flatMap((p) => Object.keys(p)))].sort().join(", ")}`);
      ids = places.map((p) => p.id).filter((v) => typeof v === "string");
      const bad = ids.filter((v) => !ID_CHARS.test(v));
      say(ids.length === places.length && !bad.length ? "PASS" : "FAIL", "place IDs use only letters, digits, _ and -", bad.length ? `${bad.length} ID(s) outside the set; characters: ${[...new Set(bad.join("").replace(/[A-Za-z0-9_-]/g, ""))].map((c) => `U+${c.codePointAt(0).toString(16)}`).join(" ")}` : `lengths ${Math.min(...ids.map((v) => v.length))} to ${Math.max(...ids.map((v) => v.length))}`);
      const statuses = [...new Set(places.map((p) => p.businessStatus).filter(Boolean))];
      say("INFO", "businessStatus values seen", statuses.join(", ") || "none");
      say("INFO", "places with attributions", String(places.filter((p) => Array.isArray(p.attributions) && p.attributions.length).length));
    }
  } catch (e) { say("FAIL", "Text Search reachable", e?.name === "TimeoutError" ? `no answer in ${timeoutMs / 1000} s` : String(e?.message ?? e).replaceAll(key, "[key]")); }

  // 2. Place Details
  if (ids.length) {
    try {
      const r = await call(`/v1/places/${encodeURIComponent(ids[0])}`, { headers: hdr(DETAILS_FIELD_MASK) });
      if (r.status !== 200) say("FAIL", "Place Details answers 200 for a place ID from Text Search", `HTTP ${r.status}`);
      else {
        const j = await r.json();
        say(j.id === ids[0] ? "PASS" : "FAIL", "Place Details returns the same ID", j.id === ids[0] ? "" : "IDs differ: IDs are not stable between the two calls");
        const extra = Object.keys(j).filter((k) => !detailsFields.includes(k));
        say(extra.length ? "FAIL" : "PASS", "Place Details returns no field outside its mask", extra.length ? `unexpected: ${extra.join(", ")}` : "");
      }
    } catch (e) { say("FAIL", "Place Details reachable", String(e?.message ?? e).replaceAll(key, "[key]")); }
  } else say("INFO", "Place Details skipped", "no place ID from step 1");

  // 3. No mask
  try {
    const r = await call("/v1/places:searchText", { method: "POST", headers: hdr(null), body: JSON.stringify(buildSearchBody(tradeForKey("plumber"), { zip })) });
    say(r.status === 400 ? "PASS" : "FAIL", "a request with no field mask is refused (400)", `HTTP ${r.status}${r.status === 200 ? " (BILLED: Google answered without a mask)" : ""}`);
  } catch (e) { say("FAIL", "no-mask request", String(e?.message ?? e)); }

  // 4. A place that does not exist
  try {
    const r = await call("/v1/places/ChIJ_hearthlist-no-such-place_0000", { headers: hdr(DETAILS_FIELD_MASK) });
    const g = await gstatus(r);
    const mapsToGone = r.status === 404 || g.status === "NOT_FOUND";
    say(mapsToGone ? "PASS" : "FAIL", "a place that does not exist maps to place_gone (404 or NOT_FOUND)", `HTTP ${r.status}, error.status ${g.status ?? "none"} (an unknown-but-valid ID may also be INVALID_ARGUMENT; if so Rafa must map it)`);
  } catch (e) { say("FAIL", "unknown place request", String(e?.message ?? e)); }

  // 5. The 429 body (optional, billed)
  if (probe429) {
    let n = 0, got = null;
    const body = JSON.stringify(buildSearchBody(tradeForKey("plumber"), { zip }));
    while (n < 40 && !got) { n += 1; const r = await call("/v1/places:searchText", { method: "POST", headers: hdr(SEARCH_FIELD_MASK), body }); if (r.status === 429) got = { http: 429, ...(await gstatus(r)), retryAfter: r.headers.get("retry-after") }; else await r.arrayBuffer(); }
    if (got) say(got.status === "RESOURCE_EXHAUSTED" ? "PASS" : "FAIL", "Google's 429 carries error.status RESOURCE_EXHAUSTED", `after ${n} call(s); body keys ${got.keys.join(",")}; error keys ${got.errKeys.join(",")}; Retry-After ${got.retryAfter ?? "absent"}`);
    else say("INFO", "429 not reached", `${n} calls without a 429: the daily cap (ADR 0006 section 6 step 4) is not set below 40 yet`);
  } else say("INFO", "429 body not checked", "run again with --probe-429 --confirm-billing after setting the daily cap to 30 (up to 40 billed calls)");

  // 6. Billing, by hand
  say("INFO", "billing (do by hand, a response cannot show it)", "Cloud console > Billing > Reports > group by SKU, filter Places API (New): expect only 'Text Search Enterprise' and 'Place Details Enterprise'; none of 'Pro', 'Preferred', 'Atmosphere' or 'Contact' data SKUs. Reports lag by a day or so");
  return { results, failed: results.filter((r) => r.level === "FAIL").length };
}

// ---- command line ----
const isMain = import.meta.url === new URL(process.argv[1] ?? "", "file://").href || process.argv[1]?.endsWith("places-live-check.mjs");
if (isMain && !process.env.PLACES_LIVE_CHECK_IMPORTED) {
  const args = process.argv.slice(2);
  const flag = (f) => args.includes(f);
  const val = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
  if (process.env.CI) { console.error("places-live-check: refusing to run in CI (it makes real, billed Google calls). Run it by hand, once."); process.exit(2); }
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) { console.error("places-live-check: set GOOGLE_MAPS_API_KEY in your shell (not in a file) and run again."); process.exit(2); }
  if (flag("--probe-429") && !flag("--confirm-billing")) { console.error("places-live-check: --probe-429 makes up to 40 billed Text Search calls. Add --confirm-billing to go ahead."); process.exit(2); }
  const base = val("--base", REAL_BASE);
  if (base !== REAL_BASE && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) { console.error("places-live-check: --base may only be the real Google host or a loopback mock (the key must not go anywhere else)."); process.exit(2); }
  const zip = val("--zip", "94110");
  if (!/^\d{5}$/.test(zip)) { console.error("places-live-check: --zip must be 5 digits."); process.exit(2); }
  console.log(`places-live-check against ${base === REAL_BASE ? "GOOGLE (real, billed)" : `mock ${base}`}, ZIP ${zip}\n`);
  const { failed } = await run({ key, base, zip, probe429: flag("--probe-429") });
  console.log(`\n${failed ? `${failed} check(s) FAILED: send this output to Rafa (function) or Ada (place_id check). Do not paste your key.` : "All checks passed. Now do the billing check by hand (last INFO line)."}`);
  process.exit(failed ? 1 : 0);
}

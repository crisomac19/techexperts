// Google Places API (New) client for "Find pros nearby" (ADR 0006). One module, two calls:
//   searchText(...)       POST /v1/places:searchText   (Text Search Enterprise SKU)
//   getPlaceDetails(...)  GET  /v1/places/{id}         (Place Details Enterprise SKU)
// Rules: the field masks are the exact constants below (never "*"); an 8 s timeout and NO automatic retry (every call is billed);
// Google's error message is never read or logged (it can echo the query), only its HTTP status and `error.status` enum;
// the key goes only in the X-Goog-Api-Key header and is never logged. Only the place ID may be stored by callers (Google terms).
// Sources (checked 2026-12-09, Google pages "Last updated 2026-11-19 UTC"):
//   Text Search (New)   https://developers.google.com/maps/documentation/places/web-service/text-search
//   Place Details (New) https://developers.google.com/maps/documentation/places/web-service/place-details
//   Place types Table A https://developers.google.com/maps/documentation/places/web-service/place-types
//   Policies            https://developers.google.com/maps/documentation/places/web-service/policies
import { devBaseUrl } from "./auth/dev-override.mjs";

export const DEFAULT_BASE_URL = "https://places.googleapis.com";
export const DEV_BASE_URL_NAME = "DEV_GOOGLE_PLACES_URL"; // needs the third DEV_NAMES entry from Iris (ADR 0006 card P2); devBaseUrl throws TypeError until it is there
export const TIMEOUT_MS = 8000;
export const PAGE_SIZE = 10;
const MAX_BODY_CHARS = 1_000_000;

// Exact masks, pinned by tests/functions/pros-places.test.mjs (ADR 0006 sections 1 and 3).
export const SEARCH_FIELD_MASK =
  "places.id,places.displayName,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.shortFormattedAddress,places.businessStatus,places.attributions";
export const DETAILS_FIELD_MASK =
  "id,displayName,rating,userRatingCount,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,shortFormattedAddress,attributions";

// Trades (ADR 0006 section 2). `googleType` is set only where the type is in Places "Table A" (usable as includedType),
// confirmed 2026-12-09: plumber, electrician, roofing_contractor, locksmith, painter (Services group).
// Not in Table A (so no includedType, the query phrase does the work): HVAC, gutters, mold, appliance repair, flooring, windows and doors,
// landscaping, house cleaning, pest control, handyman. `general_contractor` exists but only in Table B (responses), so it can't filter a request.
export const TRADES = Object.freeze([
  { key: "plumber", phrase: "plumber", googleType: "plumber", categories: ["plumbing", "leak", "water_leak_active", "gas"] },
  { key: "electrician", phrase: "electrician", googleType: "electrician", categories: ["electrical", "electrical_hazard"] },
  { key: "hvac", phrase: "HVAC contractor", googleType: null, categories: ["heating_cooling"] },
  { key: "roofer", phrase: "roofing contractor", googleType: "roofing_contractor", categories: ["roof"] },
  { key: "gutter", phrase: "gutter cleaning", googleType: null, categories: ["gutter"] },
  { key: "mold", phrase: "mold remediation", googleType: null, categories: ["mold"] },
  { key: "locksmith", phrase: "locksmith", googleType: "locksmith", categories: ["broken_lock"] },
  { key: "appliance_repair", phrase: "appliance repair", googleType: null, categories: ["appliance"] },
  { key: "painter", phrase: "house painter", googleType: "painter", categories: ["walls_paint"] },
  { key: "flooring", phrase: "flooring contractor", googleType: null, categories: ["floors"] },
  { key: "windows_doors", phrase: "window and door repair", googleType: null, categories: ["doors_windows"] },
  { key: "landscaper", phrase: "landscaper", googleType: null, categories: ["yard_garden"] },
  { key: "house_cleaning", phrase: "house cleaning service", googleType: null, categories: ["cleaning"] },
  { key: "pest_control", phrase: "pest control", googleType: null, categories: ["pests"] },
  { key: "handyman", phrase: "handyman", googleType: null, categories: ["smoke_co_detector", "other"] },
].map((t) => Object.freeze({ ...t, categories: Object.freeze(t.categories) })));
export const TRADE_KEYS = Object.freeze(TRADES.map((t) => t.key));
const BY_KEY = new Map(TRADES.map((t) => [t.key, t]));
export const tradeForKey = (key) => BY_KEY.get(key) ?? null;
export const tradeForCategory = (category) => TRADES.find((t) => t.categories.includes(category))?.key ?? null;

// HTTP status we answer with, per error code (ADR 0006 section 2 table).
export const STATUS_FOR = Object.freeze({
  upstream_error: 502, upstream_timeout: 504, unavailable: 503, place_gone: 410, server_error: 500,
});

export class PlacesError extends Error {
  // code: a key of STATUS_FOR. reason: our own label for the log. googleHttp / googleStatus: for the log only.
  constructor(code, { reason, googleHttp, googleStatus } = {}) {
    super(code);
    this.name = "PlacesError";
    this.code = code;
    this.reason = reason;
    this.googleHttp = googleHttp;
    this.googleStatus = googleStatus;
  }
}

const baseUrl = () => devBaseUrl(DEV_BASE_URL_NAME) ?? DEFAULT_BASE_URL;

// textQuery = "{phrase} {details} in {zip}" (no details part when empty). `details` has already been validated by the caller.
export function buildTextQuery(trade, { details = "", zip }) {
  return `${trade.phrase}${details ? ` ${details}` : ""} in ${zip}`;
}

export function buildSearchBody(trade, { details, zip }) {
  const body = { textQuery: buildTextQuery(trade, { details, zip }), pageSize: PAGE_SIZE, regionCode: "us", languageCode: "en" };
  if (trade.googleType) { body.includedType = trade.googleType; body.strictTypeFiltering = false; }
  return body; // one page only: nextPageToken is never followed, every page is billed
}

// Google's error body: read only the `error.status` enum (never `error.message`).
async function googleStatusOf(res) {
  try {
    const text = await res.text();
    if (text.length > MAX_BODY_CHARS) return undefined;
    const s = JSON.parse(text)?.error?.status;
    return typeof s === "string" && /^[A-Z_]{3,40}$/.test(s) ? s : undefined;
  } catch { return undefined; }
}

export function failureFor(googleHttp, googleStatus, { details = false } = {}) {
  const meta = { googleHttp, googleStatus };
  if (googleHttp === 404 || googleStatus === "NOT_FOUND") {
    return details ? new PlacesError("place_gone", meta) : new PlacesError("upstream_error", meta);
  }
  if (googleHttp === 429 || googleStatus === "RESOURCE_EXHAUSTED") return new PlacesError("unavailable", meta); // our daily cap (ADR section 6)
  if (googleHttp === 403 || googleStatus === "PERMISSION_DENIED") return new PlacesError("server_error", { ...meta, reason: "google_permission_denied" }); // our config
  return new PlacesError("upstream_error", meta);
}

async function call(url, init, { details, timeoutMs, fetchImpl }) {
  let res;
  try {
    res = await (fetchImpl ?? globalThis.fetch)(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeoutMs) }); // no retry, ever
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") throw new PlacesError("upstream_timeout");
    throw new PlacesError("upstream_error", { reason: "network" });
  }
  if (!res.ok) throw failureFor(res.status, await googleStatusOf(res), { details });
  let data;
  try {
    const text = await res.text();
    if (text.length > MAX_BODY_CHARS) throw new Error("too large");
    data = JSON.parse(text);
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") throw new PlacesError("upstream_timeout");
    throw new PlacesError("upstream_error", { reason: "bad_body", googleHttp: res.status });
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw new PlacesError("upstream_error", { reason: "bad_body", googleHttp: res.status });
  return data;
}

const headersFor = (apiKey, mask) => ({ "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": mask });

// Returns an array of mapped results (at most 10, Google's order, closed businesses dropped). Throws PlacesError.
export async function searchText({ apiKey, trade, zip, details = "", timeoutMs = TIMEOUT_MS, fetchImpl } = {}) {
  if (!apiKey) throw new PlacesError("server_error", { reason: "not_configured" });
  const t = typeof trade === "string" ? tradeForKey(trade) : trade;
  if (!t) throw new TypeError("unknown trade");
  const data = await call(`${baseUrl()}/v1/places:searchText`, {
    method: "POST", headers: headersFor(apiKey, SEARCH_FIELD_MASK), body: JSON.stringify(buildSearchBody(t, { details, zip })),
  }, { details: false, timeoutMs, fetchImpl });
  const places = data.places === undefined ? [] : data.places;
  if (!Array.isArray(places)) throw new PlacesError("upstream_error", { reason: "bad_body" });
  const out = [];
  for (const p of places) {
    if (p?.businessStatus === "CLOSED_PERMANENTLY" || p?.businessStatus === "CLOSED_TEMPORARILY") continue;
    const mapped = mapPlace(p);
    if (mapped) out.push(mapped);
    if (out.length === PAGE_SIZE) break;
  }
  return out;
}

// Returns one mapped place. Throws PlacesError (place_gone when Google no longer knows the ID).
export async function getPlaceDetails({ apiKey, placeId, timeoutMs = TIMEOUT_MS, fetchImpl } = {}) {
  if (!apiKey) throw new PlacesError("server_error", { reason: "not_configured" });
  if (!isPlaceId(placeId)) throw new PlacesError("server_error", { reason: "bad_place_id" });
  const data = await call(`${baseUrl()}/v1/places/${encodeURIComponent(placeId)}`, {
    method: "GET", headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": DETAILS_FIELD_MASK },
  }, { details: true, timeoutMs, fetchImpl });
  const mapped = mapPlace(data);
  if (!mapped) throw new PlacesError("upstream_error", { reason: "bad_body" });
  return mapped;
}

// ---- mapping: only what the UI needs, every value checked ----
// Place ID: stored indefinitely (allowed). Exactly the database rule (chore_pros check) and site/app/js/data/pros.mjs: ^[A-Za-z0-9_-]{1,512}$.
// No dots or slashes, so a value like ".." can never reach the details URL. If the live check (ADR 0006 section 7) shows other characters,
// widen all three together and never allow a value made only of dots.
export const isPlaceId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,512}$/.test(v);

const str = (v, max) => (typeof v === "string" && v.trim() !== "" && v.length <= max ? v.trim() : undefined);

export function safeWebsite(v) {
  if (typeof v !== "string" || v.length > 2048) return undefined;
  try {
    const u = new URL(v);
    return (u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password ? u.href : undefined;
  } catch { return undefined; }
}

const isGoogleHost = (h) => h === "google.com" || h.endsWith(".google.com");
export function safeMapsUrl(v) {
  if (typeof v !== "string" || v.length > 2048) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && isGoogleHost(u.hostname) ? u.href : undefined;
  } catch { return undefined; }
}

// "+" and digits from internationalPhoneNumber; the browser builds tel: and sms: links from it.
export function phoneHref(v) {
  if (typeof v !== "string" || !v.trim().startsWith("+")) return undefined;
  const digits = v.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : undefined;
}

function mapAttributions(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const a of list.slice(0, 10)) {
    const provider = str(a?.provider, 200);
    if (!provider) continue;
    const uri = safeWebsite(a?.providerUri);
    out.push(uri?.startsWith("https://") ? { provider, provider_uri: uri } : { provider });
  }
  return out;
}

// Returns null when the place lacks an id, a name or a valid Google Maps link (those three are always present in our output).
export function mapPlace(p) {
  if (p === null || typeof p !== "object") return null;
  const place_id = isPlaceId(p.id) ? p.id : undefined;
  const name = str(p.displayName?.text, 200);
  const maps_url = safeMapsUrl(p.googleMapsUri);
  if (!place_id || !name || !maps_url) return null;
  const out = { place_id, name };
  const area = str(p.shortFormattedAddress, 200);
  if (area) out.area = area;
  if (typeof p.rating === "number" && Number.isFinite(p.rating) && p.rating >= 0 && p.rating <= 5) out.rating = p.rating;
  if (Number.isInteger(p.userRatingCount) && p.userRatingCount >= 0) out.rating_count = p.userRatingCount;
  const display = typeof p.nationalPhoneNumber === "string" && /^[0-9 ()+.\-]{3,30}$/.test(p.nationalPhoneNumber.trim()) ? p.nationalPhoneNumber.trim() : undefined;
  if (display) out.phone_display = display;
  const href = phoneHref(p.internationalPhoneNumber);
  if (href) out.phone_href = href;
  const website = safeWebsite(p.websiteUri);
  if (website) out.website = website;
  out.maps_url = maps_url;
  out.attributions = mapAttributions(p.attributions);
  return out;
}

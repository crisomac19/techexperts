// Pro finder core: one Places (New) Nearby Search call with an explicit field mask, then the
// match score from docs/01-use-case-and-scoring.md §3.2. Runs only in a Netlify Function.
export const ENDPOINT = "https://places.googleapis.com/v1/places:searchNearby";
const BASE_FIELDS = ["places.id", "places.displayName", "places.formattedAddress", "places.location",
  "places.businessStatus", "places.types", "places.rating", "places.userRatingCount"];

export function buildNearbyRequest({ apiKey, lat, lng, radiusM, includedTypes, urgent = false }) {
  if (!apiKey) throw new Error("GOOGLE_MAPS_API_KEY missing");
  if (![lat, lng, radiusM].every(Number.isFinite)) throw new TypeError("lat, lng, radiusM must be numbers");
  if (!Array.isArray(includedTypes) || includedTypes.length === 0) throw new TypeError("includedTypes required");
  const radius = Math.min(50000, Math.max(1, radiusM)); // docs: 0.0 < radius <= 50000.0
  const fields = urgent ? [...BASE_FIELDS, "places.currentOpeningHours"] : BASE_FIELDS;
  return {
    url: ENDPOINT,
    init: {
      method: "POST", // Nearby Search (New) only supports POST
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": fields.join(",") },
      body: JSON.stringify({ includedTypes, maxResultCount: 10,
        locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius } } }),
    },
  };
}

export async function searchNearby(params, { fetchImpl = fetch, timeoutMs = 5000, endpoint } = {}) {
  const { url, init } = buildNearbyRequest(params);
  const res = await fetchImpl(endpoint ?? url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`places_${res.status}`); // the body may echo request details: don't pass it on
  return (await res.json()).places ?? [];
}

const toRad = (d) => (d * Math.PI) / 180;
export function haversineM(a, b) {
  const dLat = toRad(b.latitude - a.latitude), dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export function scorePros(places, { origin, radiusM, trades, urgent = false, verifiedPlaceIds = new Set(), m = 20 }) {
  const candidates = places
    .filter((p) => p.businessStatus === "OPERATIONAL")
    .filter((p) => (p.types ?? []).some((t) => trades.includes(t)))
    .map((p) => ({ p, d: haversineM(origin, p.location) }))
    .filter(({ d }) => d <= radiusM);
  const rated = candidates.filter(({ p }) => p.userRatingCount > 0);
  const C = rated.length ? rated.reduce((s, { p }) => s + p.rating, 0) / rated.length : 3;
  return candidates.map(({ p, d }) => {
    const v = p.userRatingCount ?? 0, R = p.rating ?? C;
    const adjusted = (v / (v + m)) * R + (m / (v + m)) * C;
    const parts = {
      rating: ((adjusted - 1) / 4) * 50,
      distance: 20 * (1 - d / radiusM),
      volume: 10 * Math.min(1, Math.log10(v + 1) / Math.log10(201)),
      openNow: urgent && p.currentOpeningHours?.openNow ? 10 : 0,
      verified: verifiedPlaceIds.has(p.id) ? 10 : 0,
    };
    const match = Math.min(100, Object.values(parts).reduce((a, b) => a + b, 0));
    // Google's rating stays labelled as Google's; nothing here is "vetted".
    return { placeId: p.id, name: p.displayName?.text, googleRating: p.rating ?? null,
      googleRatingCount: v, distanceM: Math.round(d), match: Math.round(match) };
  }).sort((a, b) => b.match - a.match);
}

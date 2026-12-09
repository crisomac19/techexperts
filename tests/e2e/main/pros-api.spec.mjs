// Find pros nearby, v2.2 (ADR 0006, docs/api/pros.md): the two functions end to end, with NO screens needed.
// Real functions under `netlify dev`, the SQL-backed Supabase mock (Ada's RPCs and RLS on PGlite) and the Google Places mock.
// Covers flow spec find-a-pro.md section 18 where it is about the server: 1 (a zip in the request has no effect), 5 (every error state), 8 (save, partner reads, remove),
// 9 (place_gone and the other saved-pro errors), 10 (nothing from Google is stored). The screens are in pros-ui.spec.mjs.
// One project only: the server behaviour does not depend on the viewport.
import { test, expect } from "@playwright/test";
import { resetMocks, scriptPlaces, placesFixtures, placesGone } from "../helpers/mock.mjs";
import { adminSql } from "../helpers/v2.mjs";
import { person, rpc, mustRpc, select, household, proSearch, proSaved, placesRequests, MIXED_IDS, CLEAN_IDS, GOOGLE_WORDS } from "../helpers/pros.mjs";

test.beforeEach(async ({}, info) => { test.skip(info.project.name !== "desktop-chromium", "server behaviour; one project is enough"); await resetMocks(); });

const KEYS = ["place_id", "name", "area", "rating", "rating_count", "phone_display", "phone_href", "website", "maps_url", "attributions"];
const calls = async (kind) => (await placesRequests()).filter((r) => r.kind === kind);

test.describe("search: the happy path and what is sent to Google", () => {
  test("a member of a household with a ZIP and a Needs a pro job gets Google's results in Google's order, mapped to the contract", async () => {
    const t = await household();
    const r = await proSearch(t.alex, { chore_id: t.cid, trade: "plumber" });
    expect(r.status).toBe(200);
    expect(r.body.results.map((p) => p.place_id)).toEqual(MIXED_IDS); // closed place and foreign maps link dropped, order kept
    for (const p of r.body.results) {
      expect(Object.keys(p).every((k) => KEYS.includes(k)), `no field outside the contract: ${Object.keys(p)}`).toBe(true);
      expect(p.maps_url).toMatch(/^https:\/\/maps\.google\.com\//);
    }
    const [one, noRating, noPhone, noSite, attrib, jsSite, oneReview, many] = r.body.results;
    expect([one.name, one.rating, one.rating_count, one.phone_display, one.phone_href]).toEqual(["Example Plumbing 1", 4.7, 213, "(415) 555-0101", "+14155550101"]);
    expect(noRating.rating).toBeUndefined();
    expect(noPhone.phone_display).toBeUndefined();
    expect(noSite.website).toBeUndefined();
    expect(attrib.attributions).toEqual([{ provider: "Example Source", provider_uri: "https://source.example/" }, { provider: "Other Source" }]);
    expect(jsSite.website).toBeUndefined();
    expect([oneReview.rating_count, many.rating_count]).toEqual([1, 1204]);
  });

  test("every response is private and uncacheable, has no CORS headers, and the key never appears in it", async () => {
    const t = await household();
    const r = await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
    expect(r.headers.get("content-type")).toMatch(/application\/json/);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-robots-tag")).toBe("noindex");
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
    expect(JSON.stringify(r.body)).not.toMatch(/mock-google|X-Goog|apiKey/i);
  });

  test("what Google receives: the exact mask, one page of 10, region us, the ZIP from the database, the trade's type, a key (never logged here)", async () => {
    const t = await household();
    await proSearch(t.sam, { chore_id: t.cid, trade: "plumber", details: "water heater" });
    const [g] = await calls("search");
    expect(g.maskOk).toBe(true);
    expect(g.keyPresent).toBe(true);
    expect(g.body).toMatchObject({ textQuery: "plumber water heater in 94110", pageSize: 10, regionCode: "us", includedType: "plumber", strictTypeFiltering: false });
    expect(Object.keys(g.body).sort()).toEqual(["includedType", "languageCode", "pageSize", "regionCode", "strictTypeFiltering", "textQuery"]);
  });

  test("a trade without a Google type sends no includedType (the phrase does the work)", async () => {
    const t = await household({ category: "gutter" });
    await proSearch(t.sam, { chore_id: t.cid, trade: "gutter" });
    const [g] = await calls("search");
    expect(g.body.textQuery).toBe("gutter cleaning in 94110");
    expect(g.body.includedType).toBeUndefined();
  });

  test("scenario 1: a zip or place_id in the request has no effect (the ZIP comes from the household row)", async () => {
    const t = await household();
    await proSearch(t.sam, { chore_id: t.cid, trade: "plumber", zip: "10001", place_id: "ChIJevil", location: { lat: 1, lng: 2 } });
    const [g] = await calls("search");
    expect(g.body.textQuery).toBe("plumber in 94110");
    expect(JSON.stringify(g.body)).not.toMatch(/10001|ChIJevil|location/);
  });

  test("the other fixture sets: ten clean results, one result, and no results (an empty list, not an error)", async () => {
    const t = await household();
    await placesFixtures("clean10");
    expect((await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).body.results.map((p) => p.place_id)).toEqual(CLEAN_IDS);
    await placesFixtures("one");
    expect((await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).body.results).toHaveLength(1);
    await placesFixtures("none");
    const none = await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
    expect([none.status, none.body]).toEqual([200, { results: [] }]);
  });
});

test.describe("search: refused before Google (no Google call, no cost)", () => {
  const untouched = async () => expect(await placesRequests()).toEqual([]);

  test("scenario 1: no ZIP is 409 zip_missing, and setting it makes the same call work", async () => {
    const t = await household({ zip: null });
    expect(await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).toMatchObject({ status: 409, body: { error: "zip_missing" } });
    await untouched();
    await mustRpc(t.alex, "set_household_zip", { p_household_id: t.hid, p_zip: "33701" });
    const ok = await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
    expect(ok.status).toBe(200);
    expect((await calls("search"))[0].body.textQuery).toBe("plumber in 33701");
  });

  test("scenario 2: a partner who clears the ZIP mid-visit makes the next search zip_missing", async () => {
    const t = await household();
    expect((await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).status).toBe(200);
    await mustRpc(t.alex, "set_household_zip", { p_household_id: t.hid, p_zip: null });
    expect(await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).toMatchObject({ status: 409, body: { error: "zip_missing" } });
  });

  test("a job that is not Needs a pro is 409 bad_state", async () => {
    const t = await household({ status: "open" });
    expect(await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).toMatchObject({ status: 409, body: { error: "bad_state" } });
    await untouched();
  });

  test("another household's member, a person with no household, and a made-up job all get the same 404 not_found", async () => {
    const t = await household();
    const other = await household();
    const loner = await person("loner");
    for (const who of [other.sam, loner]) expect(await proSearch(who, { chore_id: t.cid, trade: "plumber" })).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect(await proSearch(t.sam, { chore_id: "00000000-0000-4000-8000-000000000000", trade: "plumber" })).toMatchObject({ status: 404, body: { error: "not_found" } });
    await untouched();
  });

  test("bad input is 400 and never reaches the database or Google: unknown trade, markup in details, 61 characters, a non-UUID job, a body that is not an object", async () => {
    const t = await household();
    const bad = [
      { chore_id: t.cid, trade: "wizard" }, { chore_id: t.cid, trade: "plumber", details: "<script>alert(1)</script>" },
      { chore_id: t.cid, trade: "plumber", details: "x".repeat(61) }, { chore_id: "not-a-uuid", trade: "plumber" }, { trade: "plumber" }, "[1,2]", "not json",
    ];
    for (const b of bad) expect((await proSearch(t.sam, b)).status, JSON.stringify(b).slice(0, 60)).toBe(400);
    expect((await proSearch(t.sam, { chore_id: t.cid, trade: "plumber", details: "y".repeat(2000) })).status).toBe(400); // over 1 KB
    await untouched();
  });

  test("no token is 401, a foreign Origin is 403, and a GET is 405 with Allow: POST", async () => {
    const t = await household();
    expect((await proSearch({ token: "" }, { chore_id: t.cid, trade: "plumber" })).status).toBe(401);
    expect((await proSearch({ token: "not.a.jwt" }, { chore_id: t.cid, trade: "plumber" })).status).toBe(401);
    expect((await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" }, { origin: "https://evil.example" })).status).toBe(403);
    const get = await proSearch(t.sam, undefined, { method: "GET" });
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    await untouched();
  });
});

test.describe("search: every Google failure, one billed call each, never a retry", () => {
  const cases = [
    ["429", 503, "unavailable"], ["403", 500, "server_error"], ["500", 502, "upstream_error"], ["badjson", 502, "upstream_error"], ["bad_body", 502, "upstream_error"],
  ];
  for (const [mode, status, error] of cases) {
    test(`Google ${mode} becomes ${status} ${error}, with exactly one call to Google`, async () => {
      const t = await household();
      await scriptPlaces({ mode });
      const r = await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
      expect([r.status, r.body.error]).toEqual([status, error]);
      expect(r.body.reason).toBeUndefined(); // only "not configured" carries a reason
      expect(await calls("search")).toHaveLength(1);
    });
  }

  test("Google answering slower than 8 s is 504 upstream_timeout, still one call", async () => {
    test.setTimeout(40_000);
    const t = await household();
    await scriptPlaces({ mode: "timeout", delayMs: 12_000 });
    const t0 = Date.now();
    const r = await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
    expect([r.status, r.body.error]).toEqual([504, "upstream_timeout"]);
    expect(Date.now() - t0).toBeLessThan(11_000);
    expect(await calls("search")).toHaveLength(1);
  });

  test("Google's error text never reaches the browser", async () => {
    const t = await household();
    await scriptPlaces({ mode: "500" });
    const r = await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
    expect(JSON.stringify(r.body)).not.toMatch(/Internal error|mock|94110/i);
  });
});

test.describe("search: our own limits (10 an hour per person, 30 a day per household)", () => {
  test("the 11th search in an hour is 429 rate_limited with a wait, and does not touch Google; the partner is unaffected; failed Google calls still count", async () => {
    const t = await household();
    await scriptPlaces({ mode: "500" }); // each attempt fails at Google and still uses up the allowance (ADR 0006 section 2)
    for (let i = 0; i < 10; i++) expect((await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).status).toBe(502);
    expect(await calls("search")).toHaveLength(10);
    const limited = await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
    expect(limited.status).toBe(429);
    expect(limited.body.error).toBe("rate_limited");
    expect(Number.isInteger(limited.body.retry_after_seconds) && limited.body.retry_after_seconds >= 1 && limited.body.retry_after_seconds <= 3600).toBe(true);
    expect(Number(limited.headers.get("retry-after"))).toBe(limited.body.retry_after_seconds);
    expect(await calls("search"), "a rate-limited call never reaches Google").toHaveLength(10);
    await scriptPlaces({ mode: null });
    expect((await proSearch(t.alex, { chore_id: t.cid, trade: "plumber" })).status).toBe(200);
  });

  test("a search from the household uses no allowance of the saved-pro lookups (separate counters)", async () => {
    const t = await household();
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    for (let i = 0; i < 10; i++) await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" });
    expect((await proSearch(t.sam, { chore_id: t.cid, trade: "plumber" })).status).toBe(429);
    expect((await proSaved(t.sam, { chore_id: t.cid })).status).toBe(200);
  });
});

test.describe("saved pro: save, the partner reads it, change, remove", () => {
  test("scenario 8: the partner sees the saved pro through /api/pros/saved; Google gets the place id from the database, not from the request", async () => {
    const t = await household();
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    const r = await proSaved(t.alex, { chore_id: t.cid, place_id: "ChIJmixed_02" });
    expect(r.status).toBe(200);
    expect(r.body.pro).toMatchObject({ place_id: "ChIJmixed_01", name: "Example Plumbing 1", rating: 4.7, rating_count: 213, phone_href: "+14155550101" });
    const [g] = await calls("details");
    expect(g.maskOk).toBe(true);
    expect(g.keyPresent).toBe(true);
    expect(g.placeId).toBe("ChIJmixed_01");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  test("scenario 8: Change replaces the saved pro (one row per job), and Remove clears it so the next lookup is 409 bad_state", async () => {
    const t = await household();
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    await mustRpc(t.alex, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJclean-03" });
    expect((await proSaved(t.sam, { chore_id: t.cid })).body.pro.place_id).toBe("ChIJclean-03");
    await mustRpc(t.sam, "remove_chore_pro", { p_chore_id: t.cid });
    expect(await proSaved(t.alex, { chore_id: t.cid })).toMatchObject({ status: 409, body: { error: "bad_state" } });
  });

  test("scenario 9: a business Google no longer knows is 410 place_gone, and Remove is still possible", async () => {
    const t = await household();
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_02" });
    await placesGone(["ChIJmixed_02"]);
    expect(await proSaved(t.sam, { chore_id: t.cid })).toMatchObject({ status: 410, body: { error: "place_gone" } });
    expect((await rpc(t.sam, "remove_chore_pro", { p_chore_id: t.cid })).status).toBeLessThan(300);
  });

  test("scenario 9: every other saved-pro failure maps as in the API note (429 to 503, 500 to 502, timeout to 504)", async () => {
    test.setTimeout(40_000);
    const t = await household();
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    await scriptPlaces({ mode: "429" });
    expect(await proSaved(t.sam, { chore_id: t.cid })).toMatchObject({ status: 503, body: { error: "unavailable" } });
    await scriptPlaces({ mode: "500" });
    expect(await proSaved(t.sam, { chore_id: t.cid })).toMatchObject({ status: 502, body: { error: "upstream_error" } });
    await scriptPlaces({ mode: "timeout", delayMs: 12_000 });
    expect(await proSaved(t.sam, { chore_id: t.cid })).toMatchObject({ status: 504, body: { error: "upstream_timeout" } });
  });

  test("another household cannot read the saved pro (404 not_found, no Google call), and nothing is saved on a job that is not Needs a pro", async () => {
    const t = await household();
    const other = await household();
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    expect(await proSaved(other.sam, { chore_id: t.cid })).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect(await calls("details")).toHaveLength(0);
    const open = await household({ status: "open" });
    expect((await rpc(open.sam, "save_chore_pro", { p_chore_id: open.cid, p_place_id: "ChIJmixed_01" })).status).toBeGreaterThanOrEqual(400);
  });

  test("saved-pro input and guard: a bad job id is 400, no token 401, a GET 405", async () => {
    const t = await household();
    expect((await proSaved(t.sam, { chore_id: "x" })).status).toBe(400);
    expect((await proSaved({ token: "" }, { chore_id: t.cid })).status).toBe(401);
    expect((await proSaved(t.sam, undefined, { method: "GET" })).status).toBe(405);
  });
});

test.describe("scenario 10: nothing from Google is stored", () => {
  test("after a search and a saved-pro view, the database holds the place ID and nothing else from Google, and the quota log holds no ZIP, place or query", async () => {
    const t = await household();
    await proSearch(t.sam, { chore_id: t.cid, trade: "plumber", details: "water heater" });
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    await proSaved(t.alex, { chore_id: t.cid });
    const dump = async (sql) => JSON.stringify((await adminSql(sql)).rows ?? []);
    const everything = await dump("select to_jsonb(t)::text as r from (select * from public.chore_pros) t union all select to_jsonb(e)::text from (select * from public.chore_events) e union all select to_jsonb(c)::text from (select * from public.chores) c");
    expect(everything).not.toMatch(GOOGLE_WORDS);
    expect(everything).toContain("ChIJmixed_01"); // the place ID is the one thing that may be kept
    const lookups = await adminSql("select * from private.pro_lookups");
    expect(Object.keys(lookups.rows[0]).sort()).toEqual(["at", "household_id", "kind", "user_id"]);
    expect(JSON.stringify(lookups.rows)).not.toMatch(/94110|water heater|ChIJ/);
    // clients cannot read the quota log at all
    expect((await select(t.sam, "pro_lookups")).status).toBeGreaterThanOrEqual(400);
  });

  test("the saved row is readable by both members and carries only ids and the actor, no Google fields", async () => {
    const t = await household();
    await mustRpc(t.sam, "save_chore_pro", { p_chore_id: t.cid, p_place_id: "ChIJmixed_01" });
    for (const who of [t.sam, t.alex]) {
      const r = await select(who, "chore_pros");
      expect(r.status).toBe(200);
      expect(r.body).toHaveLength(1);
      expect(Object.keys(r.body[0]).sort()).toEqual(["chore_id", "household_id", "place_id", "saved_at", "saved_by"]);
    }
  });
});

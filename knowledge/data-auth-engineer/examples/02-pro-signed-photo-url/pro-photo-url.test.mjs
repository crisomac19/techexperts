import { test } from "node:test";
import assert from "node:assert/strict";
import { handleProPhotoUrl, SIGNED_URL_SECONDS } from "./pro-photo-url.mjs";

const H1 = "11111111-1111-4111-8111-111111111111", H2 = "22222222-2222-4222-8222-222222222222";
const C1 = "c1c1c1c1-0000-4000-8000-0000000000c1";
const PRO = "cccccccc-0000-4000-8000-000000000003", OTHER = "dddddddd-0000-4000-8000-000000000004";
const path = `household/${H1}/chore/${C1}/before.webp`;

// A fake that behaves like the RLS from example 01: a pro sees a chore/job only if linked.
function makeDeps({ links = [[C1, PRO]], signed = [], storagePolicy = true } = {}) {
  const tokens = { "tok-pro": PRO, "tok-other": OTHER };
  return {
    signed,
    verifyUser: async (t) => (tokens[t] ? { sub: tokens[t] } : null),
    userClient: (t) => {
      const uid = tokens[t];
      const visible = (cid) => links.some(([c, p]) => c === cid && p === uid);
      return { from: (table) => {
        const f = {};
        const q = { select: () => q, eq: (k, v) => ((f[k] = v), q), maybeSingle: async () => {
          if (table === "chores") return { data: visible(f.id) ? { id: f.id, household_id: H1 } : null };
          return { data: visible(f.chore_id) && f.pro_id === uid ? { id: "job1" } : null };
        } };
        return q;
      } };
    },
    // Storage as the caller: the fake storage policy lets a pro sign only photos of chores linked to them.
    userStorage: (t) => ({ from: (bucket) => ({ createSignedUrl: async (p, s) => {
      const uid = tokens[t];
      const cid = /\/chore\/([^/]+)\//.exec(p)?.[1];
      const allowed = storagePolicy && links.some(([c, pr]) => c === cid && pr === uid);
      if (!allowed) return { data: null, error: { statusCode: "404", message: "Object not found" } };
      signed.push({ bucket, p, s, bearer: t });
      return { data: { signedUrl: `https://example.supabase.co/storage/v1/object/sign/${bucket}/${p}?token=t` }, error: null };
    } }) }),
  };
}
const req = (body, token = "tok-pro", method = "POST") => new Request("https://x/api/pro-photo-url", {
  method, headers: token ? { authorization: `Bearer ${token}` } : {}, body: method === "POST" ? JSON.stringify(body) : undefined,
});

test("a linked pro gets a 300-second signed URL for the private bucket", async () => {
  const deps = makeDeps();
  const res = await handleProPhotoUrl(req({ path }), deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal((await res.json()).expiresIn, 300);
  assert.deepEqual(deps.signed, [{ bucket: "chore-photos", p: path, s: SIGNED_URL_SECONDS, bearer: "tok-pro" }]);
});

test("there is no secret-key client: the only storage client is the caller's, built from their token", async () => {
  const deps = makeDeps();
  assert.equal("adminStorage" in deps, false);
  await handleProPhotoUrl(req({ path }), deps);
  assert.ok(deps.signed.length === 1 && deps.signed[0].bearer === "tok-pro");
});

test("if the storage policy refuses the pro, the answer is the same 404 and no URL exists", async () => {
  const deps = makeDeps({ storagePolicy: false });
  const res = await handleProPhotoUrl(req({ path }), deps);
  assert.equal(res.status, 404);
  assert.equal(deps.signed.length, 0);
});

test("no token, unknown token, wrong method", async () => {
  assert.equal((await handleProPhotoUrl(req({ path }, null), makeDeps())).status, 401);
  assert.equal((await handleProPhotoUrl(req({ path }, "forged"), makeDeps())).status, 401);
  assert.equal((await handleProPhotoUrl(req(null, "tok-pro", "GET"), makeDeps())).status, 405);
});

test("an unlinked pro, or a path naming another household, gets 404 and nothing is signed", async () => {
  for (const [body, tok] of [[{ path }, "tok-other"], [{ path: `household/${H2}/chore/${C1}/before.webp` }, "tok-pro"]]) {
    const deps = makeDeps();
    assert.equal((await handleProPhotoUrl(req(body, tok), deps)).status, 404);
    assert.equal(deps.signed.length, 0);
  }
});

test("path tricks are rejected before any lookup", async () => {
  for (const p of [`household/${H1}/chore/${C1}/../../x.webp`, `household/${H1}/chore/${C1}/a.png`,
                   `/household/${H1}/chore/${C1}/a.webp`, "household/x/chore/y/a.webp", 42]) {
    const deps = makeDeps();
    assert.equal((await handleProPhotoUrl(req({ path: p }), deps)).status, 400, String(p));
    assert.equal(deps.signed.length, 0);
  }
});

// Proposals and Approve: T-APPROVE-HASH, immutability, fast-forward commit, stale (before and during), reconciliation,
// GitHub failure mapping, the Approve counter, Reject. In-process GitHub stub (tests/console/helpers.mjs), no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createProposalStore, canonicalize, sha256Hex } from "../../netlify/lib/console/proposals.mjs";
import { handleApprove, handleReject, handleProposals } from "../../netlify/lib/console/handlers.mjs";
import { memoryStores, githubStub, makeDeps, req, ADMIN, assertConsoleHeaders } from "./helpers.mjs";

const AGENT = "orchestrator";
async function setup({ files = { "docs/plan.md": "old plan\n", "docs/other.md": "other\n" }, proposalFiles } = {}) {
  const gh = githubStub({ files });
  const stores = memoryStores();
  const deps = makeDeps({ stores, gh });
  const ps = createProposalStore(stores.proposals, { now: deps.now });
  const blob = (t) => createHash("sha1").update(`blob ${Buffer.byteLength(t)}\0${t}`).digest("hex");
  const pf = proposalFiles ?? [
    { path: "docs/plan.md", action: "update", beforeSha: blob("old plan\n"), before: "old plan\n", content: "new plan\n" },
    { path: "docs/new.md", action: "create", beforeSha: null, before: null, content: "hello\n" },
  ];
  const p = await ps.create({ agent: AGENT, title: "Update the plan", summary: "Why", baseSha: gh.head, files: pf });
  const approveReq = (sha256 = p.sha256, id = p.id) => req(`/api/console/proposals/${id}/approve`, { method: "POST", body: { sha256 } });
  const approve = (r = approveReq()) => handleApprove(r, { user: ADMIN }, deps);
  const writes = () => gh.calls.filter((c) => c.method !== "GET");
  return { gh, stores, deps, ps, p, approve, approveReq, writes };
}

test("canonical text: fixed key order, no spaces, files sorted by byte order, nulls for create/delete; hash over those bytes", () => {
  const c = canonicalize({ id: "i", agent: "a", title: "t", summary: "s", baseSha: "b", createdAt: "c", files: [
    { path: "docs/b.md", action: "delete", beforeSha: "x", before: "old", content: "ignored" },
    { path: "docs/B.md", action: "create", beforeSha: "y", before: "ignored", content: "new" },
  ] });
  assert.equal(c, '{"v":1,"id":"i","agent":"a","title":"t","summary":"s","baseSha":"b","createdAt":"c","files":[{"path":"docs/B.md","action":"create","beforeSha":null,"before":null,"content":"new"},{"path":"docs/b.md","action":"delete","beforeSha":"x","before":"old","content":null}]}');
  assert.equal(sha256Hex(c), createHash("sha256").update(c, "utf8").digest("hex"));
});

test("proposals are immutable: p/ is written once with onlyIfNew; the store has no update for it", async () => {
  const { stores, ps, p } = await setup();
  const pWrites = stores.proposals.writes.filter((w) => w.key.startsWith("p/"));
  assert.deepEqual(pWrites, [{ key: `p/${p.id}`, opts: { onlyIfNew: true } }]);
  assert.equal(await ps.canonical(p.id), p.canonical);
  assert.deepEqual(Object.keys(ps).sort(), ["canonical", "create", "list", "status", "transition"]);
  // A second create with a colliding id must fail rather than overwrite.
  const clash = createProposalStore(stores.proposals, { uuid: () => p.id });
  await assert.rejects(clash.create({ agent: AGENT, title: "x", summary: "", baseSha: "b", files: [] }), /collision/);
  assert.equal(await ps.canonical(p.id), p.canonical);
});

test("happy path: one fast-forward commit with the stored content, the trailer, force:false; 200 carries commit, repo and branch", async () => {
  const { gh, p, approve, stores } = await setup();
  const before = gh.head;
  const res = await approve();
  assert.equal(res.status, 200);
  assertConsoleHeaders(assert, res, "approve 200");
  const body = await res.json();
  assert.equal(body.status, "approved");
  assert.equal(body.repo, "crisomac19/techexperts");
  assert.equal(body.branch, "main");
  assert.equal(body.commit.sha, gh.head);
  assert.equal(body.commit.url, `https://github.com/crisomac19/techexperts/commit/${gh.head}`);
  assert.deepEqual(gh.calls.map((c) => `${c.method} ${c.path}`), ["GET /git/ref/heads/main", `GET /git/commits/${before}`, "POST /git/trees", "POST /git/commits", "PATCH /git/refs/heads/main"]);
  const patch = gh.calls.at(-1).body;
  assert.deepEqual(patch, { sha: body.commit.sha, force: false });
  const commitBody = gh.calls.find((c) => c.path === "/git/commits" && c.method === "POST").body;
  assert.deepEqual(commitBody.parents, [before]);
  assert.match(commitBody.message, new RegExp(`^Update the plan\\n\\nProposed by agent orchestrator in the Agent Console; approved by owner\\.\\n\\nConsole-Proposal: ${p.id}\\nConsole-Proposal-SHA256: ${p.sha256}$`));
  assert.ok(gh.calls.every((c) => c.auth === "Bearer github_" + "pat_dummy_for_tests" && c.version === "2022-11-28"));
  assert.deepEqual(gh.filesAtHead(), { "docs/plan.md": "new plan\n", "docs/other.md": "other\n", "docs/new.md": "hello\n" });
  const st = await createProposalStore(stores.proposals).status(p.id);
  assert.equal(st.data.status, "approved");
  assert.equal(st.data.commitSha, body.commit.sha);
  const audits = [...stores.audit.data.values()].map((e) => JSON.parse(e.value));
  assert.equal(audits.at(-1).result, "approved");
  assert.equal(audits.at(-1).userId, ADMIN.id);
  assert.ok(!JSON.stringify(audits).includes("new plan"), "audit holds no file content");
  // A second click: not pending, no GitHub call.
  const n = gh.calls.length;
  const again = await approve();
  assert.equal(again.status, 409);
  assert.deepEqual(await again.json(), { error: "not_pending", status: "approved" });
  assert.equal(gh.calls.length, n);
});

test("T-APPROVE-HASH: a hash that differs from the stored bytes, or stored bytes that changed, is 409 with no GitHub call", async () => {
  const { gh, p, approve, approveReq, stores } = await setup();
  const wrong = p.sha256.replace(/^./, (c) => (c === "a" ? "b" : "a"));
  const r1 = await approve(approveReq(wrong));
  assert.equal(r1.status, 409);
  assert.deepEqual(await r1.json(), { error: "hash_mismatch" });
  // Tamper the stored text (an attacker with Blobs access): the creation hash no longer matches, even if the body hashes the new bytes.
  const tampered = p.canonical.replace("new plan", "evil plan");
  stores.proposals.data.set(`p/${p.id}`, { value: tampered, etag: '"x"' });
  const r2 = await approve(approveReq(sha256Hex(tampered)));
  assert.equal(r2.status, 409);
  assert.deepEqual(await r2.json(), { error: "hash_mismatch" });
  assert.equal(gh.calls.length, 0, "no GitHub call on a hash mismatch");
  const audits = [...stores.audit.data.values()].map((e) => JSON.parse(e.value).result);
  assert.deepEqual(audits, ["hash_mismatch", "hash_mismatch"]);
  assert.equal((await createProposalStore(stores.proposals).status(p.id)).data.status, "pending");
});

test("bad bodies are 400; unknown and malformed ids are 404; wrong method 405", async () => {
  const { approve, approveReq, deps, p } = await setup();
  for (const b of ["", "nope", "[]", "{}", JSON.stringify({ sha256: p.sha256, extra: 1 }), JSON.stringify({ sha256: p.sha256.toUpperCase() }), JSON.stringify({ sha256: "ab" })]) {
    const r = await handleApprove(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: b }), { user: ADMIN }, deps);
    assert.equal(r.status, 400, b);
  }
  assert.equal((await approve(approveReq(p.sha256, "22222222-2222-4222-8222-222222222222"))).status, 404);
  assert.equal((await approve(approveReq(p.sha256, "..%2fx"))).status, 404);
  const r = await handleApprove(req(`/api/console/proposals/${p.id}/approve`), { user: ADMIN }, deps);
  assert.equal(r.status, 405);
  assertConsoleHeaders(assert, r, "405");
});

test("stale before writing: main changed a touched file -> 409 stale, status stale, no write call", async () => {
  const { gh, approve, writes, stores, p } = await setup();
  gh.push({ "docs/plan.md": "someone else's plan\n" });
  const r = await approve();
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "stale" });
  assert.deepEqual(writes(), []);
  assert.equal((await createProposalStore(stores.proposals).status(p.id)).data.status, "stale");
});

test("stale before writing: a file the proposal creates now exists on main -> stale", async () => {
  const { gh, approve, writes } = await setup();
  gh.push({ "docs/new.md": "created elsewhere\n" });
  assert.equal((await approve()).status, 409);
  assert.deepEqual(writes(), []);
});

test("main moved but the touched files did not: commit on the new head, still fast-forward", async () => {
  const { gh, approve } = await setup();
  const moved = gh.push({ "docs/other.md": "changed\n" });
  const r = await approve();
  assert.equal(r.status, 200);
  const commitBody = gh.calls.find((c) => c.path === "/git/commits" && c.method === "POST").body;
  assert.deepEqual(commitBody.parents, [moved]);
  assert.equal(gh.filesAtHead()["docs/other.md"], "changed\n");
});

test("race: main moves between the read and the PATCH -> 422 from GitHub -> 409 stale; one PATCH only, never forced", async () => {
  const { gh, approve, stores, p } = await setup();
  gh.beforePatch = () => { gh.beforePatch = null; gh.push({ "docs/other.md": "race\n" }); };
  const r = await approve();
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "stale" });
  const patches = gh.calls.filter((c) => c.method === "PATCH");
  assert.equal(patches.length, 1);
  assert.equal(patches[0].body.force, false);
  assert.equal((await createProposalStore(stores.proposals).status(p.id)).data.status, "stale");
});

test("expired after 24 h -> 410 and status expired; the list reports it expired too", async () => {
  const { approve, deps, stores, p, gh } = await setup();
  deps.advance(24 * 3600 * 1000 + 1);
  const r = await approve();
  assert.equal(r.status, 410);
  assert.equal(gh.calls.length, 0);
  const list = await (await handleProposals(req("/api/console/proposals"), { user: ADMIN }, deps)).json();
  assert.equal(list.proposals[0].status, "expired");
  assert.equal((await createProposalStore(stores.proposals).status(p.id)).data.status, "expired");
});

test("policy re-check at Approve: a stored proposal that breaks today's rules is 422 policy_denied, failed, no GitHub call", async () => {
  // Written directly through the store (as an older, looser policy could have), then hashed honestly.
  const { gh, approve, approveReq, stores, deps } = await setup();
  const ps = createProposalStore(stores.proposals, { now: deps.now });
  const bad = await ps.create({ agent: AGENT, title: "x", summary: "", baseSha: gh.head, files: [{ path: "netlify.toml", action: "update", beforeSha: "a", before: "b", content: "c" }] });
  const r = await approve(approveReq(bad.sha256, bad.id));
  assert.equal(r.status, 422);
  const body = await r.json();
  assert.equal(body.error, "policy_denied");
  assert.equal(gh.calls.length, 0);
  assert.equal((await ps.status(bad.id)).data.status, "failed");
});

test("P6-3: GitHub 401 or a plain 403 -> 502 github_error and pending again; 404 and 422 -> failed; secondary rate limit -> 503 pending", async () => {
  for (const [status, msg] of [[401, "Bad credentials"], [403, "Resource not accessible by personal access token"]]) {
    const a = await setup();
    a.gh.failOn = (m, p) => (p === "/git/trees" ? new Response(JSON.stringify({ message: msg }), { status }) : null);
    const r1 = await a.approve();
    assert.equal(r1.status, 502, String(status));
    assert.deepEqual(await r1.json(), { error: "github_error" });
    assert.equal((await a.ps.status(a.p.id)).data.status, "pending", `${status}: the proposal is fine, the token is not`);
    a.gh.failOn = null;
    assert.equal((await a.approve()).status, 200, `${status}: approvable again once the token works`);
  }
  for (const status of [404, 422]) {
    const a = await setup();
    a.gh.failOn = (m, p) => (p === "/git/trees" ? new Response('{"message":"x"}', { status }) : null);
    const r = await a.approve();
    assert.equal(r.status, 502);
    assert.equal((await a.ps.status(a.p.id)).data.status, "failed", String(status));
  }

  const b = await setup();
  b.gh.failOn = (m, p) => (p === "/git/commits" && m === "POST" ? new Response('{"message":"You have exceeded a secondary rate limit"}', { status: 403, headers: { "retry-after": "42" } }) : null);
  const r2 = await b.approve();
  assert.equal(r2.status, 503);
  assert.equal(r2.headers.get("retry-after"), "42");
  assertConsoleHeaders(assert, r2, "503");
  assert.equal((await b.ps.status(b.p.id)).data.status, "pending");
});

test("half-finished Approve: PATCH outcome unknown leaves approving; after 2 minutes a read reconciles to approved or failed", async () => {
  // Landed: the PATCH went through but the answer was lost.
  const a = await setup();
  const realFetch = a.gh.fetchImpl;
  a.gh.fetchImpl = async (url, init) => {
    const res = await realFetch(url, init);
    if (init?.method === "PATCH") throw new TypeError("socket hang up");
    return res;
  };
  a.deps.fetchImpl = a.gh.fetchImpl;
  const r = await a.approve();
  assert.equal(r.status, 503);
  assert.equal((await a.ps.status(a.p.id)).data.status, "approving");
  const early = await (await handleProposals(req(`/api/console/proposals/${a.p.id}`), { user: ADMIN }, a.deps)).json();
  assert.equal(early.status, "approving", "not reconciled before 2 minutes");
  a.deps.advance(2 * 60 * 1000 + 1);
  const later = await (await handleProposals(req(`/api/console/proposals/${a.p.id}`), { user: ADMIN }, a.deps)).json();
  assert.equal(later.status, "approved");
  assert.equal(later.commitSha, a.gh.head);

  // Not landed: approving with no commit carrying the trailer -> failed.
  const b = await setup();
  const cur = await b.ps.status(b.p.id);
  await b.ps.transition({ id: b.p.id, etag: cur.etag, from: ["pending"], to: "approving" });
  b.deps.advance(3 * 60 * 1000);
  const res = await (await handleProposals(req("/api/console/proposals"), { user: ADMIN }, b.deps)).json();
  assert.equal(res.proposals[0].status, "failed");
});

test("compare-and-set: two parallel Approves of one proposal make exactly one commit", async () => {
  const { gh, approve, approveReq } = await setup();
  const [r1, r2] = await Promise.all([approve(approveReq()), approve(approveReq())]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  assert.equal(gh.calls.filter((c) => c.method === "PATCH").length, 1);
});

test("Approve counter: 10 attempts per user per hour, then 429 with Retry-After; the next hour opens again", async () => {
  const { deps, p } = await setup();
  const bad = () => handleApprove(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { sha256: "0".repeat(64) } }), { user: ADMIN }, deps);
  for (let i = 0; i < 10; i++) assert.equal((await bad()).status, 409);
  const r = await bad();
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: "rate_limited" });
  assert.ok(Number(r.headers.get("retry-after")) > 0);
  deps.advance(3600 * 1000);
  assert.equal((await bad()).status, 409);
});

test("missing GITHUB_TOKEN: Approve is 500 before the status changes", async () => {
  const gh = githubStub({ files: {} });
  const stores = memoryStores();
  const deps = makeDeps({ stores, gh, env: { GITHUB_TOKEN: "" } });
  const ps = createProposalStore(stores.proposals, { now: deps.now });
  const p = await ps.create({ agent: AGENT, title: "t", summary: "", baseSha: gh.head, files: [{ path: "docs/n.md", action: "create", content: "x" }] });
  const r = await handleApprove(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { sha256: p.sha256 } }), { user: ADMIN }, deps);
  assert.equal(r.status, 500);
  assert.equal((await ps.status(p.id)).data.status, "pending");
  assert.equal(gh.calls.length, 0);
});

test("Reject: pending -> rejected once, audited; body must be empty; then 409 not_pending", async () => {
  const { deps, p, stores } = await setup();
  const rj = (body) => handleReject(req(`/api/console/proposals/${p.id}/reject`, { method: "POST", body }), { user: ADMIN }, deps);
  assert.equal((await rj({ reason: "no" })).status, 400);
  const r = await rj("");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { status: "rejected" });
  assert.equal((await rj("{}")).status, 409);
  assert.ok([...stores.audit.data.values()].some((e) => JSON.parse(e.value).action === "reject"));
});

test("GET proposal returns the stored canonical text verbatim, with repo and branch", async () => {
  const { deps, p } = await setup();
  const r = await handleProposals(req(`/api/console/proposals/${p.id}`), { user: ADMIN }, deps);
  assertConsoleHeaders(assert, r, "get");
  const b = await r.json();
  assert.equal(b.canonical, p.canonical);
  assert.equal(sha256Hex(b.canonical), b.sha256);
  assert.equal(b.repo, "crisomac19/techexperts");
  assert.equal((await handleProposals(req("/api/console/proposals/not-a-uuid"), { user: ADMIN }, deps)).status, 404);
});

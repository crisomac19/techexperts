// Approve end to end against Quinn's GitHub mock (tests/mocks/github.mjs, started in-process on 127.0.0.1), through the real
// fetch and the dev override (CONTEXT=dev, loopback). Fast-forward commit lands; a move-main on a touched file makes it stale.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startGithubMock } from "../mocks/github.mjs";
import { createProposalStore } from "../../netlify/lib/console/proposals.mjs";
import { handleApprove } from "../../netlify/lib/console/handlers.mjs";
import { memoryStores, makeDeps, req, ADMIN, ROOT } from "./helpers.mjs";

let gh;
before(async () => { gh = await startGithubMock({ root: ROOT, port: 0 }); });
after(() => gh.close());

const head = async () => (await (await fetch(`${gh.url}/repos/crisomac19/techexperts/git/ref/heads/main`, { headers: { authorization: "Bearer x" } })).json()).object.sha;
function deps() {
  const d = makeDeps({ stores: memoryStores(), env: { DEV_GITHUB_API_URL: gh.url } });
  d.fetchImpl = (...a) => fetch(...a);
  return d;
}

test("Quinn's mock: Approve lands one fast-forward commit with the trailer; force is never sent", async () => {
  gh.reset();
  const d = deps();
  const ps = createProposalStore(d.stores.proposals, { now: d.now });
  const p = await ps.create({ agent: "orchestrator", title: "Mock commit", summary: "", baseSha: await head(),
    files: [{ path: "docs/console-mock-test.md", action: "create", beforeSha: null, before: null, content: "landed\n" }] });
  const r = await handleApprove(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { sha256: p.sha256 } }), { user: ADMIN }, d);
  assert.equal(r.status, 200, await r.clone().text());
  const body = await r.json();
  const state = await (await fetch(`${gh.url}/__mock/commits`)).json();
  assert.equal(state.head, body.commit.sha);
  const c = state.commits.find((x) => x.sha === body.commit.sha);
  assert.equal(c.landed, true);
  assert.match(c.message, new RegExp(`Console-Proposal: ${p.id}`));
  assert.deepEqual(c.files.map((f) => [f.path, f.status, f.content]), [["docs/console-mock-test.md", "added", "landed\n"]]);
  const patches = (await (await fetch(`${gh.url}/__mock/requests`)).json()).filter((x) => x.method === "PATCH");
  assert.equal(patches.length, 1);
  assert.equal(patches[0].body.force, false);
});

test("Quinn's mock: someone else changes a touched file first -> 409 stale, nothing committed", async () => {
  gh.reset();
  const d = deps();
  const ps = createProposalStore(d.stores.proposals, { now: d.now });
  const p = await ps.create({ agent: "orchestrator", title: "Will be stale", summary: "", baseSha: await head(),
    files: [{ path: "docs/console-stale-test.md", action: "create", beforeSha: null, before: null, content: "mine\n" }] });
  await fetch(`${gh.url}/__mock/move-main`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "docs/console-stale-test.md", content: "theirs\n" }) });
  const r = await handleApprove(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { sha256: p.sha256 } }), { user: ADMIN }, d);
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "stale" });
  const writes = (await (await fetch(`${gh.url}/__mock/requests`)).json()).filter((x) => x.method !== "GET");
  assert.deepEqual(writes, []);
});

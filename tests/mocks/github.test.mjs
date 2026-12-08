// Self-tests: the GitHub mock, driven over HTTP the way the Approve flow will (Git database API, fast-forward only).
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startGithubMock } from "./github.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let mock;
const R = () => `${mock.url}/repos/crisomac19/techexperts`;
const call = (method, p, body, auth = "Bearer mock-dummy-token") =>
  fetch(`${R()}${p}`, { method, body: body && JSON.stringify(body), headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "content-type": "application/json", ...(auth ? { authorization: auth } : {}) } });
const json = async (r) => r.json();
const ctl = (p, method = "GET", body) => fetch(`${mock.url}/__mock${p}`, { method, body: body && JSON.stringify(body), headers: { "content-type": "application/json" } }).then(json);

/** The Approve sequence: ref -> commit -> blobs -> tree -> commit -> PATCH ref. */
async function approve(files, { force = false, message = "console: approve p1" } = {}) {
  const ref = await json(await call("GET", "/git/ref/heads/main"));
  const head = await json(await call("GET", `/git/commits/${ref.object.sha}`));
  const tree = [];
  for (const f of files) {
    if (f.content === null) { tree.push({ path: f.path, mode: "100644", type: "blob", sha: null }); continue; }
    const b = await json(await call("POST", "/git/blobs", { content: f.content, encoding: "utf-8" }));
    tree.push({ path: f.path, mode: "100644", type: "blob", sha: b.sha });
  }
  const t = await json(await call("POST", "/git/trees", { base_tree: head.tree.sha, tree }));
  const c = await json(await call("POST", "/git/commits", { message, tree: t.sha, parents: [ref.object.sha] }));
  const patch = await call("PATCH", "/git/refs/heads/main", { sha: c.sha, force });
  return { commit: c, patch, baseSha: ref.object.sha };
}

before(async () => { mock = await startGithubMock({ root: REPO_ROOT }); });
after(async () => { await mock.close(); });
beforeEach(() => ctl("/reset", "POST"));

test("no Authorization header is a 401, and the request log says no auth was sent", async () => {
  const r = await call("GET", "/git/ref/heads/main", undefined, null);
  assert.equal(r.status, 401);
  const log = await ctl("/requests");
  assert.equal(log.at(-1).authSent, false);
  await call("GET", "/git/ref/heads/main");
  assert.equal((await ctl("/requests")).at(-1).authSent, true);
  assert.equal(JSON.stringify(await ctl("/requests")).includes("mock-dummy-token"), false, "token value is never recorded");
});

test("contents API lists a folder and reads a file from the working tree, read-only", async () => {
  const dir = await json(await call("GET", "/contents/.claude/agents?ref=main"));
  assert.ok(Array.isArray(dir));
  assert.ok(dir.some((e) => e.name === "qa-engineer.md" && e.type === "file"));
  const f = await json(await call("GET", "/contents/.claude/agents/qa-engineer.md"));
  assert.equal(f.encoding, "base64");
  assert.match(Buffer.from(f.content, "base64").toString(), /Quinn/);
  assert.match(f.sha, /^[0-9a-f]{40}$/);
  assert.ok((await json(await call("GET", "/contents/knowledge"))).some((e) => e.name === "qa-engineer"));
  assert.equal((await call("PUT", "/contents/x.md", { message: "m", content: "eA==" })).status, 404, "no write route");
});

test("contents API never serves .git, node_modules, .env* or traversal paths", async () => {
  for (const p of ["/contents/.git/config", "/contents/node_modules/@anthropic-ai/sdk/package.json", "/contents/.env", "/contents/.env.local", "/contents/docs/../.git/HEAD", "/contents/%2e%2e/etc/passwd"]) {
    assert.equal((await call("GET", p)).status, 404, p);
  }
});

test("GET ref and commit give a head sha and its tree", async () => {
  const ref = await json(await call("GET", "/git/ref/heads/main"));
  assert.equal(ref.ref, "refs/heads/main");
  assert.match(ref.object.sha, /^[0-9a-f]{40}$/);
  const c = await json(await call("GET", `/git/commits/${ref.object.sha}`));
  assert.match(c.tree.sha, /^[0-9a-f]{40}$/);
});

test("a fast-forward Approve lands one commit with its files and message, and the contents API then shows the new file", async () => {
  const { commit, patch } = await approve([{ path: "docs/mock-note.md", content: "# Mock\n" }, { path: "docs/other.md", content: "x\n" }]);
  assert.equal(patch.status, 200);
  const list = await ctl("/commits");
  assert.equal(list.head, commit.sha);
  assert.equal(list.commits.length, 1);
  const rec = list.commits[0];
  assert.equal(rec.message, "console: approve p1");
  assert.equal(rec.landed, true);
  assert.equal(rec.createdWithAuth, true);
  assert.deepEqual(rec.files.map((f) => [f.path, f.status, f.content]), [["docs/mock-note.md", "added", "# Mock\n"], ["docs/other.md", "added", "x\n"]]);
  const f = await json(await call("GET", "/contents/docs/mock-note.md?ref=main"));
  assert.equal(Buffer.from(f.content, "base64").toString(), "# Mock\n");
  const reqs = await ctl("/requests");
  const p = reqs.find((r) => r.method === "PATCH");
  assert.deepEqual(p.body, { sha: commit.sha, force: false }, "force: false is what the console must send");
});

test("an edit to an existing file is 'modified', and a deletion is 'removed' and disappears from contents", async () => {
  await approve([{ path: "package.json", content: "{}\n" }, { path: "docs/README.md", content: null }]);
  const rec = (await ctl("/commits")).commits[0];
  assert.deepEqual(rec.files.map((f) => [f.path, f.status]), [["docs/README.md", "removed"], ["package.json", "modified"]]);
  assert.equal((await call("GET", "/contents/docs/README.md")).status, 404);
});

test("PATCH is fast-forward only: when main has moved, the update is a 422 and the commit is not landed", async () => {
  const ref = await json(await call("GET", "/git/ref/heads/main"));
  // Approve starts from the old head ...
  const blob = await json(await call("POST", "/git/blobs", { content: "mine\n", encoding: "utf-8" }));
  const tree = await json(await call("POST", "/git/trees", { base_tree: (await json(await call("GET", `/git/commits/${ref.object.sha}`))).tree.sha, tree: [{ path: "docs/a.md", mode: "100644", type: "blob", sha: blob.sha }] }));
  const mine = await json(await call("POST", "/git/commits", { message: "mine", tree: tree.sha, parents: [ref.object.sha] }));
  // ... someone else moves main ...
  await ctl("/move-main", "POST", { path: "docs/a.md", content: "theirs\n" });
  // ... and the update is refused.
  const r = await call("PATCH", "/git/refs/heads/main", { sha: mine.sha, force: false });
  assert.equal(r.status, 422);
  assert.match((await json(r)).message, /not a fast forward/i);
  const list = await ctl("/commits");
  assert.notEqual(list.head, mine.sha);
  assert.equal(list.commits.find((c) => c.sha === mine.sha).landed, false);
  assert.equal(list.commits.find((c) => c.external).landed, true);
});

test("force: true is always refused with 422, even when it would be a fast-forward", async () => {
  const { patch } = await approve([{ path: "docs/f.md", content: "x\n" }], { force: true });
  assert.equal(patch.status, 422);
  assert.equal((await ctl("/commits")).commits[0].landed, false);
  assert.equal((await ctl("/requests")).find((r) => r.method === "PATCH").body.force, true, "the request log shows what was sent");
});

test("bad input is 422: unknown tree, unknown parent, unknown blob sha, traversal paths, bad ref sha; other refs are 404", async () => {
  const z = "0".repeat(40);
  assert.equal((await call("POST", "/git/commits", { message: "m", tree: z, parents: [] })).status, 422);
  const head = (await json(await call("GET", "/git/ref/heads/main"))).object.sha;
  const t = (await json(await call("GET", `/git/commits/${head}`))).tree.sha;
  assert.equal((await call("POST", "/git/commits", { message: "m", tree: t, parents: [z] })).status, 422);
  assert.equal((await call("POST", "/git/trees", { base_tree: t, tree: [{ path: "a.md", mode: "100644", type: "blob", sha: z }] })).status, 422);
  for (const p of ["../x", "/abs", "a//b", ".git/config", "a/../b"]) {
    assert.equal((await call("POST", "/git/trees", { base_tree: t, tree: [{ path: p, mode: "100644", type: "blob", content: "x" }] })).status, 422, p);
  }
  assert.equal((await call("PATCH", "/git/refs/heads/main", { sha: "nothex" })).status, 422);
  assert.equal((await call("PATCH", "/git/refs/heads/main", { sha: z })).status, 422);
  assert.equal((await call("GET", "/git/ref/heads/other")).status, 404);
});

test("reset returns main to the initial state and clears the recorded commits", async () => {
  await approve([{ path: "docs/z.md", content: "z\n" }]);
  await ctl("/reset", "POST");
  assert.equal((await ctl("/commits")).commits.length, 0);
});

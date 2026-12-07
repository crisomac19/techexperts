import { test } from "node:test";
import assert from "node:assert/strict";
import { commitProposal, ConflictError } from "./commit-proposal.mjs";

// Minimal in-memory GitHub: just enough of the Git database API to check the call sequence.
function fakeGitHub({ head = "c0", moveMainBeforePatch = false } = {}) {
  const calls = [];
  let main = head;
  const fetchImpl = async (url, { method, headers, body }) => {
    const path = new URL(url).pathname.replace("/repos/hearth/techexperts/git/", "");
    const json = body ? JSON.parse(body) : undefined;
    calls.push({ method, path, json, auth: headers.Authorization });
    const ok = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (method === "GET" && path === "ref/heads/main") return ok({ ref: "refs/heads/main", object: { sha: main, type: "commit" } });
    if (method === "GET" && path === `commits/${main}`) return ok({ sha: main, tree: { sha: `t-${main}` } });
    if (method === "POST" && path === "trees") return ok({ sha: "t-new" }, 201);
    if (method === "POST" && path === "commits") return ok({ sha: "c1", parents: json.parents }, 201);
    if (method === "PATCH" && path === "refs/heads/main") {
      if (moveMainBeforePatch) main = "c-other";
      if (json.force !== false || json.sha !== "c1" || main !== head) return ok({ message: "Update is not a fast forward" }, 422);
      main = json.sha;
      return ok({ ref: "refs/heads/main", object: { sha: main } });
    }
    return ok({ message: "Not Found" }, 404);
  };
  return { fetchImpl, calls, get main() { return main; } };
}

const args = { owner: "hearth", repo: "techexperts", token: "github_pat_test", message: "Console: fix heading" };

test("one commit on top of main, fast-forward only", async () => {
  const gh = fakeGitHub();
  const out = await commitProposal({ ...args, fetchImpl: gh.fetchImpl, expectedHead: "c0",
    files: [{ path: "site/app/index.html", content: "<h1>Your jobs</h1>" }, { path: "site/app/old.js", delete: true }] });
  assert.deepEqual(out, { commitSha: "c1", parent: "c0" });
  assert.deepEqual(gh.calls.map((c) => `${c.method} ${c.path}`),
    ["GET ref/heads/main", "GET commits/c0", "POST trees", "POST commits", "PATCH refs/heads/main"]);
  assert.equal(gh.calls[2].json.base_tree, "t-c0");
  assert.deepEqual(gh.calls[2].json.tree[1], { path: "site/app/old.js", mode: "100644", type: "blob", sha: null });
  assert.deepEqual(gh.calls[3].json.parents, ["c0"]);
  assert.deepEqual(gh.calls[4].json, { sha: "c1", force: false });
  assert.ok(gh.calls.every((c) => c.auth === "Bearer github_pat_test"));
  assert.equal(gh.main, "c1");
});

test("main moved after approval: refuse before writing anything", async () => {
  const gh = fakeGitHub({ head: "c5" });
  await assert.rejects(commitProposal({ ...args, fetchImpl: gh.fetchImpl, expectedHead: "c0", files: [{ path: "a", content: "b" }] }), ConflictError);
  assert.deepEqual(gh.calls.map((c) => c.method), ["GET"]);
});

test("race: main moves between read and PATCH -> ConflictError, no force retry", async () => {
  const gh = fakeGitHub({ moveMainBeforePatch: true });
  await assert.rejects(commitProposal({ ...args, fetchImpl: gh.fetchImpl, files: [{ path: "a", content: "b" }] }), ConflictError);
  assert.equal(gh.calls.filter((c) => c.method === "PATCH").length, 1);
  assert.equal(gh.main, "c-other");
});

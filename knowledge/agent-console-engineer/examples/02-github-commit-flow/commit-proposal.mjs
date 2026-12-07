// Commit an approved proposal to main as ONE commit, fast-forward only (decision D6).
// Git database flow: ref -> commit -> tree -> commit -> update ref with force:false.
export class ConflictError extends Error {}

export async function commitProposal({ owner, repo, token, message, files, expectedHead, branch = "main", fetchImpl = fetch, api = "https://api.github.com" }) {
  const base = `${api}/repos/${owner}/${repo}/git`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "hearthlist-console",
    "Content-Type": "application/json",
  };
  const call = async (method, path, body) => {
    const res = await fetchImpl(`${base}/${path}`, { method, headers, body: body && JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (method === "PATCH" && (res.status === 422 || res.status === 409)) throw new ConflictError(`main moved: ${data.message ?? res.status}`);
      throw new Error(`GitHub ${method} ${path} -> ${res.status} ${data.message ?? ""}`.trim());
    }
    return data;
  };

  const ref = await call("GET", `ref/heads/${branch}`);
  const head = ref.object.sha;
  // The owner approved a diff computed against expectedHead; if main moved, re-diff instead of committing.
  if (expectedHead && expectedHead !== head) throw new ConflictError(`main is at ${head}, proposal was made on ${expectedHead}`);
  const headCommit = await call("GET", `commits/${head}`);
  const tree = await call("POST", "trees", {
    base_tree: headCommit.tree.sha,
    tree: files.map((f) =>
      f.delete ? { path: f.path, mode: "100644", type: "blob", sha: null } : { path: f.path, mode: "100644", type: "blob", content: f.content }
    ),
  });
  const commit = await call("POST", "commits", { message, tree: tree.sha, parents: [head] });
  await call("PATCH", `refs/heads/${branch}`, { sha: commit.sha, force: false }); // never force
  return { commitSha: commit.sha, parent: head };
}

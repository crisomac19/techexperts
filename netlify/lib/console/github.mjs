// GitHub REST client for the console: contents reads and the Git database commit flow (github-commits skill; knowledge 05, 06).
// Serial calls, 8 s timeout each, the documented headers, never force. The token is a parameter; it is never logged or returned.
export class GitHubError extends Error {
  constructor(status, message, { retryAfter, rateLimited = false, githubMessage = "" } = {}) {
    super(message);
    this.name = "GitHubError";
    this.status = status; // 0 = network error or timeout
    this.retryAfter = retryAfter;
    this.rateLimited = rateLimited;
    this.githubMessage = githubMessage; // GitHub's own short "message" (first 200 chars), used only to classify; never logged or returned
  }
}
export class ConflictError extends Error { constructor(m) { super(m); this.name = "ConflictError"; } }

const SHA = /^[0-9a-f]{40}$/;
export const NOT_FAST_FORWARD = /not a fast[- ]forward/i; // GitHub's text: "Update is not a fast forward"
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");

export function createGitHub({ token, owner, repo, branch, api, fetchImpl = fetch, timeoutMs = 8000 }) {
  const base = `${api}/repos/${owner}/${repo}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "hearthlist-console",
  };
  async function call(method, path, body) {
    let res;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new GitHubError(0, `GitHub ${method} unreachable (${err?.name ?? "Error"})`);
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    const ra = Number(res.headers.get("retry-after"));
    const remaining = res.headers.get("x-ratelimit-remaining");
    const msg = String(data?.message ?? "");
    const rateLimited = res.status === 429 || (res.status === 403 && (remaining === "0" || /rate limit/i.test(msg)));
    throw new GitHubError(res.status, `GitHub ${method} ${path.split("?")[0].replace(/\/contents\/.*/, "/contents/…")} -> ${res.status}`,
      { retryAfter: Number.isFinite(ra) && ra > 0 ? ra : undefined, rateLimited, githubMessage: msg.slice(0, 200) });
  }

  return {
    owner, repo, branch,
    async head() {
      const ref = await call("GET", `/git/ref/heads/${enc(branch)}`);
      const sha = ref?.object?.sha;
      if (!SHA.test(String(sha))) throw new GitHubError(502, "GitHub ref without a commit sha");
      return sha;
    },
    async commit(sha) { return call("GET", `/git/commits/${sha}`); },
    // { type: "file", sha, size, bytes } | { type: "dir", entries: [{ name, path, type, size }] } | null (absent)
    async contents(path, ref) {
      try {
        const data = await call("GET", `/contents/${path ? enc(path) : ""}?ref=${encodeURIComponent(ref)}`);
        if (Array.isArray(data)) return { type: "dir", entries: data.map((e) => ({ name: e.name, path: e.path, type: e.type, size: e.size ?? 0 })) };
        if (data?.type !== "file") return { type: data?.type ?? "unknown" };
        let bytes = null;
        if (data.encoding === "base64" && typeof data.content === "string") bytes = Buffer.from(data.content.replace(/\s/g, ""), "base64");
        return { type: "file", sha: data.sha, size: data.size, bytes };
      } catch (err) {
        if (err instanceof GitHubError && err.status === 404) return null;
        throw err;
      }
    },
    async createTree(baseTree, tree) { return call("POST", "/git/trees", { base_tree: baseTree, tree }); },
    async createCommit(message, tree, parents) { return call("POST", "/git/commits", { message, tree, parents }); },
    // Fast-forward only, never retried with force. Only "the branch moved" is a ConflictError (stale): a 409, or a 422 whose message
    // says "not a fast forward" (Rafa P6-5). Any other 422 (bad sha, protected branch rule, ...) stays a GitHubError: github_error.
    async updateRef(sha) {
      try {
        return await call("PATCH", `/git/refs/heads/${enc(branch)}`, { sha, force: false });
      } catch (err) {
        if (err instanceof GitHubError && (err.status === 409 || (err.status === 422 && NOT_FAST_FORWARD.test(err.githubMessage)))) throw new ConflictError("branch moved");
        throw err;
      }
    },
  };
}

export const commitUrl = (owner, repo, sha) => `https://github.com/${owner}/${repo}/commit/${sha}`;

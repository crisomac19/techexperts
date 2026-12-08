// GitHub REST mock for the console's read and Approve flows. Test use only.
//
// - contents API: read-only, served from a directory on disk (the working tree), overlaid with
//   whatever mock commits have changed. Never serves .git, node_modules or .env*.
// - Git database API: blobs, trees, commits, refs/heads/main. PATCH is fast-forward only and
//   refuses `force: true` outright (422), so a force push is always a visible test failure.
// - GET /__mock/commits lists recorded commits with files and messages.
// - Requires an Authorization header (any non-empty dummy token); records whether one was sent.
// Token values are never stored.

import crypto from "node:crypto";
import "./lib/tripwire.mjs";
import fs from "node:fs";
import path from "node:path";
import { listen, readJson, sendJson } from "./lib/http.mjs";

const sha1 = (b) => crypto.createHash("sha1").update(b).digest("hex");
const blobSha = (buf) => sha1(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf]));
const INITIAL_COMMIT = sha1("mock-initial-main");
const INITIAL_TREE = sha1("mock-initial-tree");
const MODES = new Set(["100644", "100755", "120000", "040000", "160000"]);
const HIDDEN = (name) => name === ".git" || name === "node_modules" || name.startsWith(".env");

export async function startGithubMock(opts = {}) {
  const root = path.resolve(opts.root ?? process.cwd());
  const owner = opts.owner ?? "crisomac19";
  const repo = opts.repo ?? "techexperts";
  const R = `/repos/${owner}/${repo}`;

  let blobs, trees, commits, head, requestLog;
  function reset() {
    blobs = new Map();
    trees = new Map([[INITIAL_TREE, new Map()]]); // tree sha -> Map(path -> blob sha | null)  (cumulative overlay on disk)
    commits = new Map([[INITIAL_COMMIT, { sha: INITIAL_COMMIT, message: "mock initial state (working tree)", parents: [], tree: INITIAL_TREE, landed: true, initial: true }]]);
    head = INITIAL_COMMIT;
    requestLog = [];
  }
  reset();

  const err = (res, status, message) => sendJson(res, status, { message, documentation_url: "https://docs.github.com/rest (mock)" });
  const apiUrl = (p) => `${server.url}${R}${p}`;

  // ---------- disk + overlay ----------
  function safeRel(p) {
    const rel = decodeURIComponent(p).replace(/^\/+|\/+$/g, "");
    const parts = rel.split("/").filter((x) => x !== "");
    if (parts.some((x) => x === ".." || x === "." || x.includes("\0") || x.includes("\\") || HIDDEN(x))) return null;
    return parts.join("/");
  }
  const overlayFor = (ref) => {
    const sha = ref === "main" || !ref ? head : commits.has(ref) ? ref : null;
    return sha ? trees.get(commits.get(sha).tree) : null;
  };
  function readAt(rel, overlay) {
    if (overlay.has(rel)) return overlay.get(rel) === null ? null : blobs.get(overlay.get(rel));
    const abs = path.join(root, rel);
    try {
      const st = fs.statSync(abs);
      return st.isFile() ? fs.readFileSync(abs) : undefined; // undefined = not a file
    } catch { return null; }
  }
  function listDir(rel, overlay) {
    const entries = new Map(); // name -> {type, size, sha}
    const abs = path.join(root, rel);
    try {
      for (const d of fs.readdirSync(abs, { withFileTypes: true })) {
        if (HIDDEN(d.name)) continue;
        const child = rel ? `${rel}/${d.name}` : d.name;
        if (overlay.get(child) === null) continue;
        if (d.isDirectory()) entries.set(d.name, { type: "dir", size: 0, sha: sha1(`dir:${child}`) });
        else if (d.isFile()) { const b = fs.readFileSync(path.join(abs, d.name)); entries.set(d.name, { type: "file", size: b.length, sha: blobSha(b) }); }
      }
    } catch { /* not a directory on disk */ }
    const prefix = rel ? `${rel}/` : "";
    for (const [p, sha] of overlay) {
      if (!p.startsWith(prefix) || sha === null) continue;
      const rest = p.slice(prefix.length);
      const [first, ...more] = rest.split("/");
      if (more.length) entries.set(first, { type: "dir", size: 0, sha: sha1(`dir:${prefix}${first}`) });
      else { const b = blobs.get(sha); entries.set(first, { type: "file", size: b.length, sha }); }
    }
    return entries;
  }
  const entryJson = (rel, name, e) => {
    const p = rel ? `${rel}/${name}` : name;
    return { name, path: p, sha: e.sha, size: e.size, type: e.type, url: `${apiUrl(`/contents/${p}`)}`, download_url: e.type === "file" ? `${server.url}/raw/${p}` : null };
  };

  function contents(res, url, rel) {
    const ref = url.searchParams.get("ref") || "main";
    const overlay = overlayFor(ref);
    if (!overlay) return err(res, 404, "No commit found for the ref " + ref);
    if (rel === null) return err(res, 404, "Not Found");
    const file = readAt(rel, overlay);
    if (file === undefined || (file === null && rel !== "")) {
      const entries = listDir(rel, overlay);
      if (entries.size === 0 && rel !== "") return err(res, 404, "Not Found");
      return sendJson(res, 200, [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([n, e]) => entryJson(rel, n, e)));
    }
    if (rel === "") return sendJson(res, 200, [...listDir("", overlay)].map(([n, e]) => entryJson("", n, e)));
    const b64 = file.toString("base64").replace(/(.{60})/g, "$1\n");
    return sendJson(res, 200, { type: "file", encoding: "base64", name: path.posix.basename(rel), path: rel, sha: blobSha(file), size: file.length, content: b64, url: apiUrl(`/contents/${rel}`) });
  }

  // ---------- git database ----------
  const commitJson = (c) => ({
    sha: c.sha, url: apiUrl(`/git/commits/${c.sha}`), message: c.message,
    author: { name: "Mock Author", email: "mock@example.invalid", date: c.date ?? "2026-01-01T00:00:00Z" },
    committer: { name: "Mock Author", email: "mock@example.invalid", date: c.date ?? "2026-01-01T00:00:00Z" },
    tree: { sha: c.tree, url: apiUrl(`/git/trees/${c.tree}`) },
    parents: c.parents.map((p) => ({ sha: p, url: apiUrl(`/git/commits/${p}`) })),
  });
  const isAncestor = (anc, from) => {
    const seen = new Set();
    const stack = [from];
    while (stack.length) {
      const s = stack.pop();
      if (s === anc) return true;
      if (seen.has(s)) continue;
      seen.add(s);
      stack.push(...(commits.get(s)?.parents ?? []));
    }
    return false;
  };

  function makeBlob(buf) { const s = blobSha(buf); blobs.set(s, buf); return s; }

  function filesOf(c) {
    const parentMap = c.parents[0] ? trees.get(commits.get(c.parents[0]).tree) : new Map();
    const map = trees.get(c.tree);
    const out = [];
    for (const [p, sha] of map) {
      if (parentMap.get(p) === sha) continue; // unchanged since parent
      if (sha === null) { out.push({ path: p, status: "removed" }); continue; }
      const existed = (parentMap.has(p) && parentMap.get(p) !== null) || (!parentMap.has(p) && fs.existsSync(path.join(root, p)));
      out.push({ path: p, status: existed ? "modified" : "added", sha, content: blobs.get(sha).toString("utf8") });
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  async function api(req, res, url) {
    const authSent = /^(Bearer|token)\s+\S+/i.test(String(req.headers.authorization || ""));
    const entry = { method: req.method, path: url.pathname + url.search, authSent, accept: req.headers.accept ?? null, apiVersion: req.headers["x-github-api-version"] ?? null, at: new Date().toISOString() };
    requestLog.push(entry);
    if (!authSent) return err(res, 401, "Requires authentication");
    res.setHeader("x-ratelimit-limit", "5000");
    res.setHeader("x-ratelimit-remaining", "4999");
    const rest = url.pathname.startsWith(R) ? url.pathname.slice(R.length) : null;
    if (rest === null) return err(res, 404, "Not Found");

    let m;
    if ((m = /^\/contents(\/.*)?$/.exec(rest)) && req.method === "GET") return contents(res, url, safeRel(m[1] ?? ""));

    if (/^\/git\/ref(s)?\/heads\/main$/.test(rest)) {
      if (req.method === "GET") return sendJson(res, 200, { ref: "refs/heads/main", url: apiUrl("/git/refs/heads/main"), object: { type: "commit", sha: head, url: apiUrl(`/git/commits/${head}`) } });
      if (req.method === "PATCH") {
        const b = await readJson(req);
        entry.body = { sha: b.sha, force: b.force ?? false };
        if (!/^[0-9a-f]{40}$/.test(String(b.sha))) return err(res, 422, "Invalid request: sha is not a valid object id");
        if (!commits.has(b.sha)) return err(res, 422, "Object does not exist");
        if (b.force === true) return err(res, 422, "Update is not a fast forward (mock: force updates are never allowed)");
        if (!isAncestor(head, b.sha)) return err(res, 422, "Update is not a fast forward");
        // land every commit on the path head..sha
        for (let s = b.sha; s !== head && s; s = commits.get(s).parents[0]) commits.get(s).landed = true;
        head = b.sha;
        return sendJson(res, 200, { ref: "refs/heads/main", object: { type: "commit", sha: head, url: apiUrl(`/git/commits/${head}`) } });
      }
      return err(res, 405, "Method not allowed");
    }
    if (/^\/git\/refs?\//.test(rest)) return err(res, 404, "Not Found (mock only serves refs/heads/main)");

    if ((m = /^\/git\/commits\/([0-9a-f]{40})$/.exec(rest)) && req.method === "GET") {
      const c = commits.get(m[1]);
      return c ? sendJson(res, 200, commitJson(c)) : err(res, 404, "Not Found");
    }

    if (rest === "/git/blobs" && req.method === "POST") {
      const b = await readJson(req);
      if (typeof b.content !== "string") return err(res, 422, "Invalid request: content is required");
      const enc = b.encoding ?? "utf-8";
      if (enc !== "utf-8" && enc !== "base64") return err(res, 422, "Invalid request: encoding must be utf-8 or base64");
      const sha = makeBlob(Buffer.from(b.content, enc === "base64" ? "base64" : "utf8"));
      return sendJson(res, 201, { sha, url: apiUrl(`/git/blobs/${sha}`) });
    }

    if (rest === "/git/trees" && req.method === "POST") {
      const b = await readJson(req);
      if (!Array.isArray(b.tree) || b.tree.length === 0) return err(res, 422, "Invalid request: tree is required");
      let base = new Map();
      if (b.base_tree !== undefined) {
        if (!trees.has(b.base_tree)) return err(res, 422, "Tree SHA does not exist: base_tree");
        base = new Map(trees.get(b.base_tree));
      }
      const outEntries = [];
      for (const t of b.tree) {
        const p = typeof t.path === "string" ? t.path : "";
        const parts = p.split("/");
        if (!p || p.startsWith("/") || parts.some((x) => x === "" || x === ".." || x === "." || x === ".git" || x.includes("\0"))) return err(res, 422, `Invalid tree path: ${JSON.stringify(p)}`);
        if (!MODES.has(t.mode ?? "100644")) return err(res, 422, "Invalid tree mode");
        if ((t.type ?? "blob") !== "blob") return err(res, 422, "mock supports blob entries only");
        let sha;
        if (t.sha === null) sha = null;
        else if (typeof t.content === "string") sha = makeBlob(Buffer.from(t.content, "utf8"));
        else if (typeof t.sha === "string") { if (!blobs.has(t.sha)) return err(res, 422, `tree.sha ${t.sha} does not exist`); sha = t.sha; }
        else return err(res, 422, "Invalid tree entry: sha or content required");
        base.set(p, sha);
        outEntries.push({ path: p, mode: t.mode ?? "100644", type: "blob", sha, url: sha ? apiUrl(`/git/blobs/${sha}`) : null });
      }
      const treeSha = sha1(JSON.stringify([...base].sort(([a], [b2]) => (a < b2 ? -1 : 1))));
      trees.set(treeSha, base);
      return sendJson(res, 201, { sha: treeSha, url: apiUrl(`/git/trees/${treeSha}`), tree: outEntries, truncated: false });
    }

    if (rest === "/git/commits" && req.method === "POST") {
      const b = await readJson(req);
      if (typeof b.message !== "string" || !b.message) return err(res, 422, "Invalid request: message is required");
      if (!trees.has(b.tree)) return err(res, 422, "Tree SHA does not exist");
      if (!Array.isArray(b.parents) || b.parents.some((p) => !commits.has(p))) return err(res, 422, "Parent SHA does not exist");
      const date = new Date().toISOString();
      const sha = sha1(JSON.stringify({ m: b.message, t: b.tree, p: b.parents, d: date, n: crypto.randomBytes(4).toString("hex") }));
      const c = { sha, message: b.message, parents: b.parents, tree: b.tree, landed: false, date, createdWithAuth: authSent };
      commits.set(sha, c);
      return sendJson(res, 201, commitJson(c));
    }

    return err(res, 404, `Not Found (mock: ${req.method} ${rest})`);
  }

  const server = await listen(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname.startsWith("/__mock/")) {
      const p = url.pathname.slice(7);
      if (p === "/commits" && req.method === "GET") {
        const list = [...commits.values()].filter((c) => !c.initial).map((c) => ({
          sha: c.sha, message: c.message, parents: c.parents, landed: c.landed, external: !!c.external, createdWithAuth: !!c.createdWithAuth, files: filesOf(c),
        }));
        return sendJson(res, 200, { head, commits: list });
      }
      if (p === "/requests" && req.method === "GET") return sendJson(res, 200, requestLog);
      if (p === "/reset" && req.method === "POST") { reset(); return sendJson(res, 200, { head }); }
      if (p === "/move-main" && req.method === "POST") {
        // Someone else pushes to main: used to make a proposal stale.
        const b = await readJson(req);
        const rel = safeRel(String(b.path ?? ""));
        if (!rel) return sendJson(res, 400, { message: "bad path" });
        const sha = makeBlob(Buffer.from(String(b.content ?? "changed elsewhere\n"), "utf8"));
        const map = new Map(trees.get(commits.get(head).tree));
        map.set(rel, sha);
        const treeSha = sha1(JSON.stringify([...map]));
        trees.set(treeSha, map);
        const csha = sha1(`external:${Date.now()}:${crypto.randomBytes(4).toString("hex")}`);
        commits.set(csha, { sha: csha, message: b.message ?? "external commit (mock move-main)", parents: [head], tree: treeSha, landed: true, external: true, createdWithAuth: true });
        head = csha;
        return sendJson(res, 200, { head });
      }
      return sendJson(res, 404, { message: "mock: no control route" });
    }
    if (url.pathname.startsWith("/repos/")) return api(req, res, url);
    return err(res, 404, "Not Found");
  }, opts.port ?? 0);

  return { url: server.url, port: server.port, owner, repo, root, requests: () => requestLog, head: () => head, reset, close: server.close };
}

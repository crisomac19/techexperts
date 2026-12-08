// Test helpers for the console: an in-memory Blobs store with the @netlify/blobs 11.1.12 semantics the console relies on
// (onlyIfNew, onlyIfMatch with ETags, strong reads, list by prefix), an in-process GitHub stub, and a deps builder.
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { createDevOverride } from "../../netlify/lib/auth/dev-override.mjs";
import { createAgentSource } from "../../netlify/lib/console/agents.mjs";
import Anthropic from "@anthropic-ai/sdk";
import { makeClaudeClient } from "../../netlify/lib/console/claude.mjs";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const ADMIN = { id: "11111111-1111-4111-8111-111111111111", role: "super_admin" };

export function memoryStore() {
  const data = new Map(); // key -> { value: string, etag }
  let n = 0;
  const tag = () => `"e${++n}"`;
  const decode = (v, type) => (v === undefined ? null : type === "json" ? JSON.parse(v) : v);
  return {
    data,
    writes: [],
    async get(key, { type } = {}) { return decode(data.get(key)?.value, type); },
    async getWithMetadata(key, { type } = {}) {
      const e = data.get(key);
      return e ? { data: decode(e.value, type), etag: e.etag, metadata: {} } : null;
    },
    async set(key, value, opts = {}) {
      this.writes.push({ key, opts });
      const cur = data.get(key);
      if (opts.onlyIfNew && cur) return { modified: false };
      // As @netlify/blobs 11.1.12 (dist/main.js:379): a falsy onlyIfMatch is silently dropped, so the write is unconditional.
      if (opts.onlyIfMatch && (!cur || cur.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = tag();
      data.set(key, { value: String(value), etag });
      return { modified: true, etag };
    },
    async delete(key) { data.delete(key); },
    async list({ prefix = "" } = {}) { return { blobs: [...data].filter(([k]) => k.startsWith(prefix)).map(([key, e]) => ({ key, etag: e.etag })), directories: [] }; },
  };
}
export const memoryStores = () => ({ proposals: memoryStore(), jobs: memoryStore(), counters: memoryStore(), audit: memoryStore() });

const sha1 = (s) => createHash("sha1").update(s).digest("hex");
const blobSha = (text) => sha1(`blob ${Buffer.byteLength(text)}\0${text}`);

// In-process GitHub: files per commit, Git database calls, fast-forward-only PATCH. Hooks let a test move main at chosen moments.
export function githubStub({ files = {}, owner = "crisomac19", repo = "techexperts" } = {}) {
  const commits = new Map();
  const trees = new Map();
  const mk = (map, parents, message) => {
    const tsha = sha1(`tree:${JSON.stringify([...map])}:${Math.random()}`);
    trees.set(tsha, new Map(map));
    const csha = sha1(`commit:${message}:${tsha}:${Math.random()}`);
    commits.set(csha, { sha: csha, tree: tsha, parents, message });
    return csha;
  };
  const s = { head: null, calls: [], beforePatch: null, failOn: null, ref: "main" };
  s.head = mk(new Map(Object.entries(files)), [], "initial");
  const filesAt = (sha) => trees.get(commits.get(sha).tree);
  s.push = (changes, message = "external") => { // someone else commits to main
    const map = new Map(filesAt(s.head));
    for (const [p, c] of Object.entries(changes)) (c === null ? map.delete(p) : map.set(p, c));
    s.head = mk(map, [s.head], message);
    return s.head;
  };
  s.filesAtHead = () => Object.fromEntries(filesAt(s.head));
  s.commits = commits;
  const res = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  s.fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const p = u.pathname.replace(`/repos/${owner}/${repo}`, "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    s.calls.push({ method, path: p, query: u.search, body, auth: init.headers?.Authorization, version: init.headers?.["X-GitHub-Api-Version"], host: u.host });
    if (s.failOn && s.failOn(method, p)) return s.failOn(method, p);
    let m;
    if (method === "GET" && p === `/git/ref/heads/${s.ref}`) return res(200, { object: { sha: s.head, type: "commit" } });
    if (method === "GET" && (m = /^\/git\/commits\/([0-9a-f]{40})$/.exec(p))) {
      const c = commits.get(m[1]);
      return c ? res(200, { sha: c.sha, message: c.message, tree: { sha: c.tree }, parents: c.parents.map((x) => ({ sha: x })) }) : res(404, { message: "Not Found" });
    }
    if (method === "GET" && (m = /^\/contents\/?(.*)$/.exec(p))) {
      const ref = u.searchParams.get("ref");
      if (!commits.has(ref)) return res(404, { message: "No commit found" });
      const map = filesAt(ref);
      const rel = decodeURIComponent(m[1]);
      if (map.has(rel)) { const t = map.get(rel); return res(200, { type: "file", encoding: "base64", sha: blobSha(t), size: Buffer.byteLength(t), content: Buffer.from(t).toString("base64") }); }
      const pre = rel ? `${rel}/` : "";
      const names = new Map();
      for (const k of map.keys()) if (k.startsWith(pre)) { const [first, ...rest] = k.slice(pre.length).split("/"); names.set(first, rest.length ? "dir" : "file"); }
      if (!names.size) return res(404, { message: "Not Found" });
      return res(200, [...names].map(([name, type]) => ({ name, path: pre + name, type, size: type === "file" ? Buffer.byteLength(map.get(pre + name)) : 0 })));
    }
    if (method === "POST" && p === "/git/trees") {
      const base = [...commits.values()].find((c) => c.tree === body.base_tree);
      if (!base) return res(422, { message: "base_tree" });
      const map = new Map(trees.get(body.base_tree));
      for (const e of body.tree) {
        if (e.sha === null) { if (!map.has(e.path)) return res(422, { message: "delete of missing path" }); map.delete(e.path); }
        else map.set(e.path, e.content);
      }
      const tsha = sha1(`tree:${JSON.stringify([...map])}:${Math.random()}`);
      trees.set(tsha, map);
      return res(201, { sha: tsha });
    }
    if (method === "POST" && p === "/git/commits") {
      const csha = sha1(`commit:${body.message}:${body.tree}:${Math.random()}`);
      commits.set(csha, { sha: csha, tree: body.tree, parents: body.parents, message: body.message });
      return res(201, { sha: csha });
    }
    if (method === "PATCH" && p === `/git/refs/heads/${s.ref}`) {
      if (s.beforePatch) s.beforePatch();
      if (body.force !== false) return res(422, { message: "force is never allowed" });
      const c = commits.get(body.sha);
      if (!c || c.parents[0] !== s.head) return res(422, { message: "Update is not a fast forward" });
      s.head = body.sha;
      return res(200, { object: { sha: s.head } });
    }
    return res(404, { message: `stub: ${method} ${p}` });
  };
  return s;
}

const agentSource = createAgentSource({ root: ROOT });
export function makeDeps({ stores = memoryStores(), gh, env = {}, anthropicUrl, nowMs, uuid } = {}) {
  const fullEnv = { GITHUB_TOKEN: "github_" + "pat_dummy_for_tests", ANTHROPIC_API_KEY: "sk-" + "ant-dummy-for-tests", CONTEXT: "dev",
    DEV_GITHUB_API_URL: "http://127.0.0.1:9", ...(anthropicUrl ? { DEV_ANTHROPIC_BASE_URL: anthropicUrl } : {}), ...env };
  let t = nowMs ?? Date.parse("2026-12-08T10:00:00Z");
  return {
    env: fullEnv,
    devBaseUrl: createDevOverride({ env: fullEnv, log: () => {} }).devBaseUrl,
    stores,
    agents: agentSource,
    makeClaude: makeClaudeClient,
    fetchImpl: gh ? gh.fetchImpl : async () => { throw new Error("no network in tests"); },
    now: () => new Date(t),
    nowMs: () => t,
    advance(ms) { t += ms; },
    uuid: uuid ?? randomUUID,
  };
}

export const req = (pathname, { method = "GET", body, headers = {} } = {}) =>
  new Request(`http://localhost:8888${pathname}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });

export async function readNdjson(res) {
  const text = await res.text();
  return text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export function assertConsoleHeaders(assert, res, label = "") {
  assert.equal(res.headers.get("cache-control"), "no-store", `${label} cache-control`);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff", `${label} nosniff`);
  assert.equal(res.headers.get("x-robots-tag"), "noindex", `${label} noindex`);
  for (const [k] of res.headers) assert.ok(!k.toLowerCase().startsWith("access-control-"), `${label} has ${k}`);
}

// A store whose records and writes carry no ETag, as @netlify/blobs 11.1.12 reports when the header is missing (etag: "").
// Writes still go through the base store with Blobs' rule (a falsy onlyIfMatch is dropped), so a missed check shows as a write.
export function noEtagStore(base = memoryStore()) {
  return {
    data: base.data, writes: base.writes,
    get: (...a) => base.get(...a),
    list: (...a) => base.list(...a),
    delete: (...a) => base.delete(...a),
    async getWithMetadata(key, o) { const r = await base.getWithMetadata(key, o); return r ? { ...r, etag: "" } : null; },
    async set(key, value, opts = {}) { const r = await base.set.call(base, key, value, opts); return { ...r, etag: "" }; },
  };
}

// A scripted Claude client for timing tests (no HTTP). rounds[i] = { text?, tool_use?: [{ name, input }], stop_reason?, hang?, gate?,
// error? }. `hang` waits until the request's signal aborts, then throws APIUserAbortError as the SDK does; `gate` is a promise the
// round waits on; `error` is thrown instead of a reply. onRound(i, phase) runs at "start" and at "final".
export function fakeClaude(rounds, { onRound } = {}) {
  const calls = [];
  const client = {
    messages: {
      stream(params, opts = {}) {
        const i = calls.length;
        calls.push({ messages: params.messages.length, lastRole: params.messages.at(-1)?.role, opts });
        const r = rounds[Math.min(i, rounds.length - 1)];
        const content = [];
        if (r.text) content.push({ type: "text", text: r.text });
        for (const [k, tu] of (r.tool_use ?? []).entries()) content.push({ type: "tool_use", id: `toolu_fake_${i}_${k}`, name: tu.name, input: tu.input });
        const final = { content, stop_reason: r.stop_reason ?? (r.tool_use ? "tool_use" : "end_turn"), usage: { input_tokens: 1, output_tokens: 1 } };
        async function* events() {
          onRound?.(i, "start");
          yield { type: "message_start" };
          if (r.text) yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: r.text } };
          if (r.gate) await r.gate;
          if (r.hang) {
            if (!opts.signal) throw new Error("fakeClaude: a hanging round was called without an AbortSignal");
            await new Promise((_, reject) => {
              const fail = () => reject(new Anthropic.APIUserAbortError());
              if (opts.signal?.aborted) fail(); else opts.signal?.addEventListener("abort", fail, { once: true });
            });
          }
          if (r.error) throw r.error;
        }
        const it = events();
        return { [Symbol.asyncIterator]: () => it, async finalMessage() { onRound?.(i, "final"); return final; } };
      },
    },
  };
  return { client, calls };
}

// Wait until cond() is true, yielding to the event loop (bounded).
export async function until(cond, ms = 5000) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 2));
  if (!cond()) throw new Error("condition not reached");
}

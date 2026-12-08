// Approve, Reject and the half-finished-Approve reconciliation (docs/04-agent-console.md section 6.4; github-commits skill).
// Approve commits exactly the stored proposal, re-validated, as ONE fast-forward commit. Never force; stale on conflict.
import { checkProposalFiles, proposalTextReason } from "./policy.mjs";
import { sha256Hex, isExpired, needsReconcile } from "./proposals.mjs";
import { GitHubError, ConflictError, commitUrl } from "./github.mjs";
import { audit, auditRequired } from "./audit.mjs";

export const RECONCILE_DEPTH = 20;
export const STALE_CHECK_CONCURRENCY = 10;  // Rafa P6-4: contents reads in parallel, 10 at a time
export const STALE_CHECK_MS = 15_000;       // overall deadline for the stale check; hitting it answers 409 stale
const HEX64 = /^[0-9a-f]{64}$/;

export function commitMessage(p, sha256) {
  const title = p.title.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  return `${title}\n\nProposed by agent ${p.agent} in the Agent Console; approved by owner.\n\nConsole-Proposal: ${p.id}\nConsole-Proposal-SHA256: ${sha256}`;
}

// Look for the proposal's trailer in the newest commits of the branch. Returns the commit sha or null.
export async function findLandedCommit(gh, id, depth = RECONCILE_DEPTH) {
  const needle = `Console-Proposal: ${id}`;
  let sha = await gh.head();
  for (let i = 0; i < depth && sha; i++) {
    const c = await gh.commit(sha);
    if (String(c?.message ?? "").split("\n").some((l) => l.trim() === needle)) return sha;
    sha = c?.parents?.[0]?.sha ?? null;
  }
  return null;
}

// Bring a status record up to date: expire old pending ones, reconcile stuck approving ones. Returns { data, etag }.
export async function refreshStatus({ proposals, id, cur, gh, auditStore, nowMs }) {
  if (cur.data.status === "pending" && isExpired(cur.data, nowMs)) {
    const next = await proposals.transition({ id, etag: cur.etag, from: ["pending"], to: "expired" });
    return next ?? (await proposals.status(id));
  }
  if (needsReconcile(cur.data, nowMs) && gh) {
    let landed;
    try { landed = await findLandedCommit(gh, id); } catch { return cur; } // GitHub unreachable: try again on the next read
    const next = landed
      ? await proposals.transition({ id, etag: cur.etag, from: ["approving"], to: "approved", patch: { commitSha: landed } })
      : await proposals.transition({ id, etag: cur.etag, from: ["approving"], to: "failed", patch: { reason: "approval did not finish" } });
    if (next) await audit(auditStore, { action: "reconcile", proposalId: id, result: next.data.status, commitSha: next.data.commitSha ?? null });
    return next ?? (await proposals.status(id));
  }
  return cur;
}

// Compare every touched file at `head` with its blob sha at the proposal's base. Returns "same", "changed" or "deadline".
// Reads run STALE_CHECK_CONCURRENCY at a time; a GitHub error rejects (handled by approve's catch like any other GitHub error).
export async function staleCheck(gh, files, head, { concurrency = STALE_CHECK_CONCURRENCY, deadlineMs = STALE_CHECK_MS } = {}) {
  let next = 0, changed = false;
  const worker = async () => {
    while (!changed && next < files.length) {
      const f = files[next++];
      const now = await gh.contents(f.path, head);
      const nowSha = now && now.type === "file" ? now.sha : now ? "not-a-file" : null;
      if (nowSha !== (f.beforeSha ?? null)) changed = true;
    }
  };
  const work = Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker)).then(() => (changed ? "changed" : "same"));
  work.catch(() => {}); // if the deadline wins, a later failure must not become an unhandled rejection
  let timer;
  const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve("deadline"), deadlineMs); });
  try { return await Promise.race([work, deadline]); } finally { clearTimeout(timer); }
}

// Returns { status, body, headers? } for respond.json. user: { id }. gh may be null (settings missing -> 500 before any state change).
export async function approve({ id, rawBody, user, proposals, gh, ghSettings, stores, nowMs, staleCheckMs = STALE_CHECK_MS }) {
  const A = (entry) => audit(stores.audit, { userId: user.id, proposalId: id, ...entry });

  let body;
  try { body = JSON.parse(rawBody); } catch { return { status: 400, body: { error: "bad_request", message: "Send JSON: { sha256 }." } }; }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || !HEX64.test(String(body.sha256))) {
    return { status: 400, body: { error: "bad_request", message: "Send exactly { sha256 } as 64 lowercase hex characters." } };
  }

  let cur = await proposals.status(id);
  const canonical = await proposals.canonical(id);
  if (!cur || typeof canonical !== "string") return { status: 404, body: { error: "not_found" } };
  cur = await refreshStatus({ proposals, id, cur, gh, auditStore: stores.audit, nowMs });
  if (cur.data.status === "expired") return { status: 410, body: { error: "expired" } };
  if (cur.data.status !== "pending") return { status: 409, body: { error: "not_pending", status: cur.data.status } };

  // Hash (A44, V7): stored bytes == creation hash == what the page hashed. No GitHub call on a mismatch.
  const actual = sha256Hex(canonical);
  if (actual !== cur.data.sha256 || actual !== body.sha256) {
    await A({ action: "approve", result: "hash_mismatch", sha256: body.sha256 });
    return { status: 409, body: { error: "hash_mismatch" } };
  }

  const p = JSON.parse(canonical);
  const textWhy = proposalTextReason(p); // enforced twice: title and summary too
  const policy = textWhy ? { ok: false, reason: textWhy } : checkProposalFiles(p.files, p.agent);
  if (!policy.ok || p.id !== id) {
    const t = await proposals.transition({ id, etag: cur.etag, from: ["pending"], to: "failed", patch: { reason: "policy_denied" } });
    await A({ action: "approve", result: "policy_denied", sha256: actual, files: p.files.map((f) => f.path) });
    if (!t) return { status: 409, body: { error: "not_pending", status: (await proposals.status(id))?.data.status ?? "unknown" } };
    return { status: 422, body: { error: "policy_denied", message: policy.reason ?? "proposal id mismatch", ...(policy.path ? { path: policy.path } : {}) } };
  }
  if (!gh) return { status: 500, body: { error: "server_error" } };

  // Audit first (Vera P2-7). Order: hash and policy checks -> required `approve_started` entry -> pending->approving -> GitHub.
  // If the audit store can't take the entry, nothing has changed yet: answer 503 and leave the proposal pending.
  const started = await auditRequired(stores.audit, { action: "approve_started", userId: user.id, proposalId: id, sha256: actual, files: p.files.map((f) => f.path) });
  if (!started.ok) return { status: 503, body: { error: "audit_unavailable" }, headers: { "Retry-After": "30" } };

  // pending -> approving with compare-and-set: a second click or a parallel request loses here.
  const approving = await proposals.transition({ id, etag: cur.etag, from: ["pending"], to: "approving" });
  if (!approving) return { status: 409, body: { error: "not_pending", status: (await proposals.status(id))?.data.status ?? "unknown" } };
  let etag = approving.etag;
  const setStatus = async (to, patch = {}) => {
    const r = await proposals.transition({ id, etag, from: ["approving"], to, patch });
    if (r) etag = r.etag;
    return r;
  };
  const files = p.files.map((f) => f.path);
  let patchSent = false;

  try {
    const head = await gh.head();
    if (head !== p.baseSha) {
      const check = await staleCheck(gh, p.files, head, { deadlineMs: staleCheckMs });
      if (check !== "same") {
        await setStatus("stale", { reason: check === "deadline" ? "main changed; the file check timed out" : "main changed" });
        await A({ action: "approve", result: "stale", sha256: actual, files, ...(check === "deadline" ? { detail: "stale_check_deadline" } : {}) });
        return { status: 409, body: { error: "stale" } };
      }
    }
    const headCommit = await gh.commit(head);
    const tree = await gh.createTree(headCommit.tree.sha, p.files.map((f) =>
      f.action === "delete"
        ? { path: f.path, mode: "100644", type: "blob", sha: null }
        : { path: f.path, mode: "100644", type: "blob", content: f.content }));
    const commit = await gh.createCommit(commitMessage(p, actual), tree.sha, [head]);
    patchSent = true;
    await gh.updateRef(commit.sha);
    await setStatus("approved", { commitSha: commit.sha });
    await A({ action: "approve", result: "approved", sha256: actual, commitSha: commit.sha, files });
    const repo = `${ghSettings.owner}/${ghSettings.repo}`;
    return { status: 200, body: { status: "approved", commit: { sha: commit.sha, url: commitUrl(ghSettings.owner, ghSettings.repo, commit.sha) }, repo, branch: ghSettings.branch } };
  } catch (err) {
    if (err instanceof ConflictError) {
      await setStatus("stale", { reason: "main moved during approve" });
      await A({ action: "approve", result: "stale", sha256: actual, files });
      return { status: 409, body: { error: "stale" } };
    }
    const status = err instanceof GitHubError ? err.status : 0;
    console.error(`[console] approve GitHub failure: ${err?.name ?? "Error"} status=${status} patchSent=${patchSent}`);
    if (patchSent && !(err instanceof GitHubError && status >= 400 && status < 500)) {
      // Outcome of the PATCH unknown: leave "approving"; a read after 2 minutes reconciles it.
      await A({ action: "approve", result: "unknown", sha256: actual, files });
      return { status: 503, body: { error: "github_busy" }, headers: { "Retry-After": "120" } };
    }
    if (err instanceof GitHubError && err.rateLimited) {
      await setStatus("pending");
      await A({ action: "approve", result: "github_rate_limited", sha256: actual, files });
      return { status: 503, body: { error: "github_busy" }, headers: { "Retry-After": String(err.retryAfter ?? 60) } };
    }
    if (err instanceof GitHubError && (status === 401 || status === 403)) {
      // Token expired, revoked or short of permission (Rafa P6-3): the proposal itself is fine. Back to pending, so the owner can
      // approve it again once the token is fixed. A rate-limit 403 was handled above.
      await setStatus("pending");
      await A({ action: "approve", result: "github_auth", sha256: actual, files, detail: status });
      console.error(`[console] GitHub refused the token (status=${status}): check the GitHub token setting on the console site`);
      return { status: 502, body: { error: "github_error" } };
    }
    if (err instanceof GitHubError && status >= 400 && status < 500) {
      // 404, 422 (other than "not a fast forward", which is a ConflictError) and the rest: the proposal can't be applied as is.
      await setStatus("failed", { reason: `github ${status}` });
      await A({ action: "approve", result: "github_error", sha256: actual, files, detail: status });
      return { status: 502, body: { error: "github_error" } };
    }
    // Network error, timeout or 5xx before the PATCH: nothing landed, back to pending.
    await setStatus("pending");
    await A({ action: "approve", result: "github_unavailable", sha256: actual, files });
    return { status: 503, body: { error: "github_busy" }, headers: { "Retry-After": "30" } };
  }
}

export async function reject({ id, rawBody, user, proposals, gh, stores, nowMs }) {
  const trimmed = rawBody.trim();
  if (trimmed !== "" && trimmed !== "{}") return { status: 400, body: { error: "bad_request", message: "Reject takes no body." } };
  let cur = await proposals.status(id);
  if (!cur) return { status: 404, body: { error: "not_found" } };
  cur = await refreshStatus({ proposals, id, cur, gh, auditStore: stores.audit, nowMs });
  if (cur.data.status !== "pending") return { status: 409, body: { error: "not_pending", status: cur.data.status } };
  const t = await proposals.transition({ id, etag: cur.etag, from: ["pending"], to: "rejected" });
  if (!t) return { status: 409, body: { error: "not_pending", status: (await proposals.status(id))?.data.status ?? "unknown" } };
  await audit(stores.audit, { action: "reject", userId: user.id, proposalId: id, sha256: cur.data.sha256, result: "rejected" });
  return { status: 200, body: { status: "rejected" } };
}

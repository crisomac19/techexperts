// Console endpoint handlers. Each runs only after the guard passed (requireConsoleAdmin in netlify/functions-console/*).
// handleX(req, ctx, deps) takes its dependencies explicitly so tests inject stubs; the functions pass liveDeps().
// ctx.user = { id, role } from the guard. Responses only through respond.mjs (A50).
import { json, stream, error, methodNotAllowed, badRequest, notFound, serverError, readCappedText } from "./respond.mjs";
import { publicAgent, buildSystem } from "./agents.mjs";
import { githubSettings, anthropicSettings } from "./settings.mjs";
import { createGitHub, GitHubError } from "./github.mjs";
import { createProposalStore, UUID_V4 } from "./proposals.mjs";
import { makeClaudeClient, runTurn, mapClaudeError, validateMessages, MAX_ROUNDS } from "./claude.mjs";
import { createJobLog, readEvents, saveState, loadState, deleteState, msSinceLast, jobExpired, purgeJob, RUN_STALE_MS, RUN_DEAD_MS } from "./jobs.mjs";
import { approve, reject, refreshStatus } from "./approval.mjs";
import { takeApproveSlot } from "./counters.mjs";
import { audit } from "./audit.mjs";

export const CHAT_BODY_MAX = 256 * 1024;
// Chat time budget (Rafa P6-2; the platform's streaming limit is 60 s): a new round starts only while elapsed < 20 s, a round's
// request times out at 25 s with no retry, and whatever is still streaming at 55 s is aborted. Both end in a handoff.
export const CHAT_HANDOFF_MS = 20_000;        // no new round after this
export const CHAT_ABORT_MS = 55_000;          // abort the round in flight and hand off
export const CHAT_CLIENT = Object.freeze({ timeout: 25_000, maxRetries: 0 });
export const RUN_CLIENT = Object.freeze({ timeout: 5 * 60_000, maxRetries: 2 }); // the background run keeps its own settings
export const RUN_HEARTBEAT_MS = 60_000;       // a "progress: working" event when the run wrote nothing for a minute
export const CHAT_MAX_TOKENS = 4096;          // a reply that finishes inside the 60 s stream
export const RUN_MAX_TOKENS = 16_000;
export const RUN_BUDGET_MS = 12 * 60 * 1000;  // long-running-jobs: stop at 12 minutes, resumable
export const RUN_LAST_ROUND_MS = 11 * 60 * 1000;
const UUID_ANY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const missing = (names) => { console.error(`[console] not configured: ${names.join(", ")}`); return serverError(); };
const idFrom = (req, re) => { const m = re.exec(new URL(req.url).pathname); return m ? m[1] : null; };
const ghFrom = (deps) => {
  const s = githubSettings(deps.env, deps.devBaseUrl);
  return s.ok ? { settings: s.value, gh: createGitHub({ ...s.value, fetchImpl: deps.fetchImpl }) } : { missing: s.missing };
};

// ---- GET /api/console/agents ----------------------------------------------------------------------------------------
export async function handleAgents(req, ctx, deps) {
  if (req.method !== "GET") return methodNotAllowed("GET");
  let all;
  try { all = await deps.agents.all(); } catch (err) { console.error(`[console] agents unavailable: ${err?.message}`); return serverError(); }
  const s = githubSettings(deps.env, deps.devBaseUrl);
  return json({
    agents: all.agents.map(publicAgent),
    repo: s.ok ? `${s.value.owner}/${s.value.repo}` : null,
    branch: s.ok ? s.value.branch : null,
    source: "deploy",
    loadedAt: all.loadedAt,
  });
}

// ---- shared by chat and run ------------------------------------------------------------------------------------------
async function prepareTurn(deps, { agentName }) {
  const agent = await deps.agents.get(agentName);
  if (!agent) return { fail: notFound() };
  const a = anthropicSettings(deps.env, deps.devBaseUrl);
  const g = ghFrom(deps);
  if (!a.ok || g.missing) return { fail: missing([...(a.ok ? [] : a.missing), ...(g.missing ?? [])]) };
  return { agent, anthropic: a.value, gh: g.gh };
}

async function parseConversationBody(req) {
  const raw = await readCappedText(req, CHAT_BODY_MAX);
  if (raw === null) return { fail: badRequest("That request is too large.") };
  try { return { body: JSON.parse(raw) }; } catch { return { fail: badRequest("Send JSON.") }; }
}

// ---- POST /api/console/chat (streaming) -----------------------------------------------------------------------------
export async function handleChat(req, ctx, deps) {
  if (req.method !== "POST") return methodNotAllowed("POST");
  const { body, fail } = await parseConversationBody(req);
  if (fail) return fail;
  if (!body || typeof body !== "object" || Object.keys(body).sort().join(",") !== "agent,messages" || typeof body.agent !== "string") {
    return badRequest("Send exactly { agent, messages }.");
  }
  const problem = validateMessages(body.messages);
  if (problem) return badRequest(problem);
  const prep = await prepareTurn(deps, { agentName: body.agent });
  if (prep.fail) return prep.fail;
  const { agent, anthropic, gh } = prep;
  const started = deps.nowMs();
  const encoder = new TextEncoder();
  const abortMs = deps.chatAbortMs ?? CHAT_ABORT_MS; // tests shorten it

  const out = new ReadableStream({
    async start(controller) {
      const send = (e) => controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), abortMs);
      try {
        let baseSha;
        try { baseSha = await gh.head(); } catch (err) { send(githubEvent(err)); return; }
        const { blocks } = await buildSystem(deps.agents, agent);
        send({ type: "start", model: agent.model, baseSha });
        const messages = body.messages.map((m) => ({ role: m.role, content: m.content }));
        const client = deps.makeClaude(anthropic, { ...CHAT_CLIENT });
        const proposals = createProposalStore(deps.stores.proposals, { now: deps.now });
        const result = await runTurn({
          client, model: agent.model, effort: agent.effort ?? undefined, system: blocks, messages, maxTokens: CHAT_MAX_TOKENS,
          toolCtx: { agent, baseSha, gh, proposals, onEvent: async (e) => send(e), state: { proposals: 0 } },
          emit: async (e) => send(e),
          shouldHandoff: () => deps.nowMs() - started >= CHAT_HANDOFF_MS,
          signal: ac.signal,
          handoffOnAbort: true,
        });
        if (result.kind === "handoff") {
          const resumeFrom = deps.uuid();
          const ok = await saveState(deps.stores.jobs, resumeFrom, { owner: ctx.user.id, agent: agent.name, baseSha, messages, rounds: result.rounds }, deps.now);
          // aborted: the round in flight was dropped, so text streamed since the last tool line is produced again by the run.
          send(ok ? { type: "handoff", resumeFrom, ...(result.aborted ? { aborted: true } : {}) } : { type: "error", code: "server_error" });
        } else {
          send({ type: "done", stopReason: result.stopReason, usage: result.usage });
        }
      } catch (err) {
        send(err instanceof GitHubError ? githubEvent(err) : { type: "error", ...mapClaudeError(err) });
      } finally {
        clearTimeout(timer);
        controller.close();
      }
    },
  });
  return stream(out);
}

function githubEvent(err) {
  console.error(`[console] GitHub read failed: status=${err?.status ?? "?"}`);
  return err?.rateLimited ? { type: "error", code: "busy", retryAfter: err.retryAfter ?? 60 } : { type: "error", code: "server_error" };
}

// ---- POST /api/console/run (background; the 202 is sent by Netlify before this runs) ------------------------------------
export async function handleRun(req, ctx, deps) {
  if (req.method !== "POST") return methodNotAllowed("POST");
  const { body, fail } = await parseConversationBody(req);
  if (fail) return fail;
  if (!body || typeof body !== "object" || !UUID_V4.test(String(body.jobId))) return badRequest("jobId must be a UUID v4.");
  const keys = Object.keys(body).sort().join(",");
  let start;
  if (keys === "agent,jobId,messages") {
    const problem = typeof body.agent === "string" ? validateMessages(body.messages) : "agent must be a string.";
    if (problem) return badRequest(problem);
    start = { agentName: body.agent, messages: body.messages.map((m) => ({ role: m.role, content: m.content })), rounds: 0, baseSha: null };
  } else if (keys === "jobId,resumeFrom" && UUID_ANY.test(String(body.resumeFrom))) {
    const st = await loadState(deps.stores.jobs, body.resumeFrom, ctx.user.id, deps.nowMs());
    if (!st) return notFound();
    start = { agentName: st.agent, messages: st.messages, rounds: st.rounds ?? 0, baseSha: st.baseSha, resumedFrom: body.resumeFrom };
  } else {
    return badRequest("Send { jobId, agent, messages } or { jobId, resumeFrom }.");
  }

  const log = createJobLog(deps.stores.jobs, body.jobId, { now: deps.now });
  // Idempotent start: if event 0 exists this jobId already ran (or Netlify retried us). Never run twice.
  if (!(await log.append("start", { owner: ctx.user.id, agent: start.agentName, resumedFrom: start.resumedFrom ?? null }))) {
    const existing = await readEvents(deps.stores.jobs, body.jobId, -1, 1);
    // Iris P5-1: a duplicate POST while the first run is alive must not end it. Only a run with no event for 2 minutes
    // (a crashed invocation that Netlify retried) is closed with "interrupted".
    if (!existing.finished && existing.start?.data?.owner === ctx.user.id && msSinceLast(existing, deps.nowMs()) >= RUN_STALE_MS) {
      await log.resumeAfterExisting();
      await log.append("error", { code: "interrupted" });
    }
    return json({ ok: false }, 409);
  }
  const prep = await prepareTurn(deps, { agentName: start.agentName });
  if (prep.fail) { await log.append("error", { code: prep.fail.status === 404 ? "not_found" : "config" }); return prep.fail; }
  const { agent, anthropic, gh } = prep;
  const started = deps.nowMs();

  // Text is written in chunks (one Blobs write per ~2 s or 2,000 characters), not per token. Every write moves lastWrite, and a
  // heartbeat goes out when nothing was written for a minute (long thinking), so a live run never looks stale to P5-1's check.
  let buf = "", lastFlush = started, lastWrite = started;
  const append = async (type, data) => { const ok = await log.append(type, data); lastWrite = deps.nowMs(); return ok; };
  const flush = async () => { if (buf) { const t = buf; buf = ""; lastFlush = deps.nowMs(); await append("text", { text: t }); } };
  const emit = async (e) => {
    if (e.type === "text") { buf += e.text; if (buf.length >= 2000 || deps.nowMs() - lastFlush > 2000) await flush(); return; }
    await flush();
    const { type, ...data } = e;
    await append(type, data);
  };
  const onStreamEvent = async () => { if (deps.nowMs() - lastWrite >= RUN_HEARTBEAT_MS) await append("progress", { step: "working" }); };

  try {
    const baseSha = start.baseSha ?? (await gh.head());
    await append("progress", { step: "started", model: agent.model, baseSha });
    const { blocks } = await buildSystem(deps.agents, agent);
    const client = deps.makeClaude(anthropic, { ...RUN_CLIENT });
    const proposals = createProposalStore(deps.stores.proposals, { now: deps.now });
    const messages = start.messages;
    const result = await runTurn({
      client, model: agent.model, effort: agent.effort ?? undefined, system: blocks, messages, maxTokens: RUN_MAX_TOKENS, rounds: start.rounds,
      toolCtx: { agent, baseSha, gh, proposals, onEvent: emit, state: { proposals: 0 } },
      emit,
      shouldHandoff: () => deps.nowMs() - started > RUN_LAST_ROUND_MS,
      onStreamEvent,
    });
    await flush();
    if (result.kind === "handoff") {
      const resumeFrom = deps.uuid();
      const ok = await saveState(deps.stores.jobs, resumeFrom, { owner: ctx.user.id, agent: agent.name, baseSha, messages, rounds: result.rounds }, deps.now);
      await append("done", ok ? { stopReason: "budget", resumable: true, resumeFrom, usage: result.usage } : { stopReason: "budget", resumable: false });
    } else {
      await append("done", { stopReason: result.stopReason, usage: result.usage, roundsLimit: MAX_ROUNDS });
    }
    // Vera P2-8: a resume state is deleted once the run it started has finished (an error keeps it, so the owner can retry).
    if (start.resumedFrom) await deleteState(deps.stores.jobs, start.resumedFrom).catch(() => {});
  } catch (err) {
    await flush().catch(() => {});
    const e = err instanceof GitHubError ? githubEvent(err) : { type: "error", ...mapClaudeError(err) };
    const { type, ...data } = e;
    await append(type, data);
  }
  return json({ ok: true }, 202);
}

// ---- GET /api/console/jobs/:id?after=n -----------------------------------------------------------------------------------
export async function handleJob(req, ctx, deps) {
  if (req.method !== "GET") return methodNotAllowed("GET");
  const id = idFrom(req, /^\/api\/console\/jobs\/([^/]+)$/);
  if (!id || !UUID_V4.test(id)) return badRequest("Unknown job id format.");
  const afterRaw = new URL(req.url).searchParams.get("after");
  const after = afterRaw === null ? -1 : Number(afterRaw);
  if (!Number.isInteger(after) || after < -1 || after > 100_000) return badRequest("after must be an integer.");
  let r = await readEvents(deps.stores.jobs, id, after);
  // Another user's job answers exactly like a job that doesn't exist (200 empty, or 410 when after >= 0): no existence oracle.
  if (r.start && r.start.data?.owner !== ctx.user.id) return after >= 0 ? error(410, "gone") : json({ events: [], next: after, finished: false });
  const nowMs = deps.nowMs();
  // Gone: the page saw this job's start before (after >= 0) and it no longer exists, or it expired and is deleted now (P2-8).
  if ((!r.start && after >= 0) || (r.start && jobExpired(r, nowMs))) {
    if (r.start) await purgeJob(deps.stores.jobs, id);
    return error(410, "gone");
  }
  // A run with no event for 16 minutes can't be alive (15-minute platform limit): close it so the page stops polling.
  if (r.start && !r.finished && msSinceLast(r, nowMs) >= RUN_DEAD_MS) {
    const log = createJobLog(deps.stores.jobs, id, { now: deps.now });
    await log.resumeAfterExisting();
    await log.append("error", { code: "interrupted" });
    r = await readEvents(deps.stores.jobs, id, after);
  }
  const events = r.start ? r.events.map((e) => (e.type === "start" ? { ...e, data: { agent: e.data.agent, resumedFrom: e.data.resumedFrom } } : e)) : [];
  return json({ events, next: r.start ? r.next : after, finished: r.start ? r.finished : false });
}

// ---- GET /api/console/proposals and /api/console/proposals/:id ---------------------------------------------------------
export async function handleProposals(req, ctx, deps) {
  if (req.method !== "GET") return methodNotAllowed("GET");
  const proposals = createProposalStore(deps.stores.proposals, { now: deps.now });
  const g = ghFrom(deps);
  const nowMs = deps.nowMs();
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  if (path === "/api/console/proposals") {
    const list = await proposals.list(50);
    const out = [];
    for (const item of list) {
      const { id, etag, ...data } = item;
      const fresh = await refreshStatus({ proposals, id, cur: { data, etag }, gh: g.gh ?? null, auditStore: deps.stores.audit, nowMs });
      out.push(summary(id, fresh.data));
    }
    return json({ proposals: out });
  }
  const id = idFrom(req, /^\/api\/console\/proposals\/([^/]+)$/);
  if (!id || !UUID_V4.test(id)) return notFound();
  let cur = await proposals.status(id);
  const canonical = await proposals.canonical(id);
  if (!cur || typeof canonical !== "string") return notFound();
  cur = await refreshStatus({ proposals, id, cur, gh: g.gh ?? null, auditStore: deps.stores.audit, nowMs });
  return json({
    id, status: cur.data.status, sha256: cur.data.sha256, commitSha: cur.data.commitSha ?? null, reason: cur.data.reason ?? null,
    repo: g.settings ? `${g.settings.owner}/${g.settings.repo}` : null, branch: g.settings?.branch ?? null, canonical,
  });
}
const summary = (id, d) => ({
  id, agent: d.agent, title: d.title, status: d.status, createdAt: d.createdAt, updatedAt: d.updatedAt,
  files: d.files?.length ?? 0, paths: d.files ?? [], sha256: d.sha256, commitSha: d.commitSha ?? null,
});

// ---- POST /api/console/proposals/:id/approve ---------------------------------------------------------------------------
export async function handleApprove(req, ctx, deps) {
  if (req.method !== "POST") return methodNotAllowed("POST");
  const id = idFrom(req, /^\/api\/console\/proposals\/([^/]+)\/approve$/);
  // Counted before anything else, so hash or id guessing is limited too.
  const slot = await takeApproveSlot(deps.stores.counters, ctx.user.id, deps.now);
  if (!slot.ok) {
    await audit(deps.stores.audit, { action: "approve", userId: ctx.user.id, proposalId: id ?? null, result: "rate_limited" }, deps.now);
    return error(429, "rate_limited", {}, { "Retry-After": String(slot.retryAfter) });
  }
  if (!id || !UUID_V4.test(id)) return notFound();
  const rawBody = await readCappedText(req, 1024);
  if (rawBody === null) return badRequest("That request is too large.");
  const g = ghFrom(deps);
  if (g.missing) console.error(`[console] not configured: ${g.missing.join(", ")}`);
  const r = await approve({
    id, rawBody, user: ctx.user, proposals: createProposalStore(deps.stores.proposals, { now: deps.now }),
    gh: g.gh ?? null, ghSettings: g.settings ?? null, stores: deps.stores, nowMs: deps.nowMs(), staleCheckMs: deps.staleCheckMs, // tests shorten it
  });
  return json(r.body, r.status, r.headers ?? {});
}

// ---- POST /api/console/proposals/:id/reject ----------------------------------------------------------------------------
export async function handleReject(req, ctx, deps) {
  if (req.method !== "POST") return methodNotAllowed("POST");
  const id = idFrom(req, /^\/api\/console\/proposals\/([^/]+)\/reject$/);
  if (!id || !UUID_V4.test(id)) return notFound();
  const rawBody = await readCappedText(req, 1024);
  if (rawBody === null) return badRequest("That request is too large.");
  const g = ghFrom(deps);
  const r = await reject({ id, rawBody, user: ctx.user, proposals: createProposalStore(deps.stores.proposals, { now: deps.now }), gh: g.gh ?? null, stores: deps.stores, nowMs: deps.nowMs() });
  return json(r.body, r.status);
}


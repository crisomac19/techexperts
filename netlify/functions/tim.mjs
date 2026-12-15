// POST /api/tim: Ask Tim, the home-repair helper (D38, D39; ADR 0008; spec docs/api/tim.md).
// User route (requireUser). Order: guard, POST only, kill switch (ASK_TIM_ENABLED === "true"), ANTHROPIC_API_KEY present,
// body checks, emergency backstop, ask_tim_begin RPC as the caller (counts the question, checks membership, returns the job's text),
// then a 200 NDJSON stream: level, [emergency], text..., [video_search], done | error. From the stream on, failures are lines, not statuses.
// Nothing is stored. Logs hold no question, answer, job text, phrase, job id, user id or household id.
import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { requireUser } from "../lib/auth/index.mjs";
import { createAnthropicClient } from "../lib/anthropic-client.mjs";
import { TIM_SYSTEM_PROMPT, SUGGEST_VIDEO_SEARCH_TOOL } from "../lib/tim-prompt.mjs";
import { fromRpcError, retrySeconds } from "../lib/pros-common.mjs";
import {
  jsonResponse, NDJSON_HEADERS, readJsonBody, validateBody, pickModel, emergencyMatches, emergencyMatchesAny, EMERGENCY_MESSAGE,
  buildClaudeMessages, createLevelParser, validVideoQuery, line, streamErrorCode, logLine,
  RPC_TIMEOUT_MS, MAX_OUTPUT_TOKENS, EFFORT, timing,
} from "../lib/tim-common.mjs";

async function handler(req, ctx) {
  const started = Date.now();
  const rid = ctx?.requestId ?? randomUUID();
  let emergency = false;
  let modelNotAllowed;
  const fail = (status, body, { headers, reason } = {}) => {
    logLine({ rid, status, ms: Date.now() - started, emergency, reason, model_not_allowed: modelNotAllowed });
    return jsonResponse(status, emergency && status >= 400 && body.error !== "unavailable" ? { ...body, emergency: { message: EMERGENCY_MESSAGE } } : body, headers);
  };

  if (req.method !== "POST") return fail(405, { error: "method_not_allowed" }, { headers: { Allow: "POST" } });

  // Kill switch: only the exact value "true" turns Tim on. Unset or anything else is off. No RPC, no Claude call.
  if (process.env.ASK_TIM_ENABLED !== "true") return fail(503, { error: "unavailable" }, { reason: "disabled" });
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("tim: ANTHROPIC_API_KEY is not set in the Netlify environment."); // the name only
    return fail(503, { error: "unavailable", reason: "not_configured" }, { reason: "not_configured" });
  }

  const raw = await readJsonBody(req);
  const checked = raw === undefined ? { error: "bad_input" } : validateBody(raw);
  if (checked.error) return fail(400, { error: checked.error }, { reason: checked.error });
  const { jobId, messages } = checked.input;
  const lastUser = messages[messages.length - 1].content;

  // Backstop on the newest question, before the RPC: every later JSON error carries the message too.
  emergency = emergencyMatches(lastUser);

  const db = ctx?.db;
  if (!db || typeof db.rpc !== "function") return fail(500, { error: "server_error" }, { reason: "no_db" });
  let rpc;
  try {
    rpc = await db.rpc("ask_tim_begin", { p_chore_id: jobId }).abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS));
  } catch {
    return fail(500, { error: "server_error" }, { reason: "rpc_failed" });
  }
  if (rpc.error) {
    const f = fromRpcError(rpc.error);
    return fail(f.status, f.body, { reason: f.reason });
  }
  const data = rpc.data;
  if (!data || typeof data !== "object" || typeof data.ok !== "boolean") return fail(500, { error: "server_error" }, { reason: "rpc_bad_shape" });
  if (data.ok === false) {
    if (data.error === "no_household") return fail(403, { error: "no_household" }, { reason: "no_household" });
    if (data.error === "not_found") return fail(404, { error: "not_found" }, { reason: "not_found" });
    if (data.error === "rate_limited") {
      const s = retrySeconds(data.retry_after_seconds);
      return fail(429, { error: "rate_limited", retry_after_seconds: s }, { headers: { "Retry-After": String(s) }, reason: "rate_limited" });
    }
    return fail(500, { error: "server_error" }, { reason: "rpc_unknown" });
  }
  // The job text comes ONLY from the RPC. A job id with no job back, or a job back with no job id, is a bad shape.
  const job = jobId ? data.job : null;
  if (jobId && (job === null || typeof job !== "object")) return fail(500, { error: "server_error" }, { reason: "rpc_bad_shape" });
  // First question of a job chat: the title and room are checked too, one string at a time, on the raw text.
  if (job && messages.length === 1 && emergencyMatchesAny(job.title, job.room)) emergency = true;

  const { model, rejected } = pickModel(process.env.ASK_TIM_MODEL);
  modelNotAllowed = rejected ? true : undefined;

  const params = {
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    output_config: { effort: EFFORT },
    cache_control: { type: "ephemeral" },
    system: TIM_SYSTEM_PROMPT,
    tools: [{ ...SUGGEST_VIDEO_SEARCH_TOOL }],
    tool_choice: { type: "auto" },
    messages: buildClaudeMessages(messages, job),
  };

  const deadline = new AbortController();
  let deadlineFired = false;
  const timer = setTimeout(() => { deadlineFired = true; deadline.abort(); }, Math.max(0, timing.claudeDeadlineMs - (Date.now() - started)));
  const signal = AbortSignal.any([deadline.signal, req.signal]);
  const enc = new TextEncoder();
  let closed = false;

  const body = new ReadableStream({
    async start(controller) {
      const send = (obj) => { if (closed) return; try { controller.enqueue(enc.encode(line(obj))); } catch { closed = true; } };
      const log = { rid, status: 200, model, emergency, model_not_allowed: modelNotAllowed, video: "none" };
      let level; // the level line is sent once
      // fallback: true only when the server chose pro because the LEVEL header was missing or unreadable. The backstop's emergency is a
      // deliberate raise, not a fallback, so it never carries the field (docs/api/tim.md). A real "LEVEL: pro" never carries it either.
      const sendLevel = (l, fallback = false) => {
        if (level !== undefined) return;
        level = emergency ? "emergency" : l; log.level = level;
        send(fallback && !emergency ? { type: "level", level, fallback: true } : { type: "level", level });
      };
      const apply = (r) => {
        if (r.level !== undefined) { sendLevel(r.level, !!r.missing); if (r.missing) log.level_missing = true; }
        if (r.text) send({ type: "text", text: r.text });
      };
      try {
        if (emergency) { // before Claude is called, so a model failure can't hide it
          sendLevel("emergency");
          send({ type: "emergency", message: EMERGENCY_MESSAGE });
        }
        const client = createAnthropicClient({ maxRetries: 0 });
        const stream = client.messages.stream(params, { signal });
        const parser = createLevelParser();
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") apply(parser.push(event.delta.text));
        }
        apply(parser.end());
        const final = await stream.finalMessage();
        const u = final.usage ?? {};
        Object.assign(log, { stop: final.stop_reason, in: u.input_tokens, out: u.output_tokens, cache_write: u.cache_creation_input_tokens, cache_read: u.cache_read_input_tokens });

        if (final.stop_reason === "refusal") {
          log.reason = "declined";
          send({ type: "error", code: "declined" });
        } else {
          sendLevel("pro", true); // a stream that ends in done always has a level line; reaching here means no header was read
          const tools = (final.content ?? []).filter((b) => b.type === "tool_use");
          if (tools.length > 0) {
            const q = tools.length === 1 && tools[0].name === SUGGEST_VIDEO_SEARCH_TOOL.name && (level === "diy" || level === "diy_careful") &&
              (final.stop_reason === "tool_use" || final.stop_reason === "end_turn") ? validVideoQuery(tools[0].input?.query) : null;
            if (q) { log.video = "sent"; send({ type: "video_search", query: q }); } else log.video = "dropped";
          }
          send({ type: "done", truncated: final.stop_reason === "max_tokens" });
        }
      } catch (err) {
        const code = streamErrorCode(err, { deadlineFired, Anthropic });
        log.reason = code;
        if (!deadlineFired) { log.error_class = err?.constructor?.name; log.upstream_status = err?.status; } // never err.message: it can echo input
        send({ type: "error", code });
      } finally {
        clearTimeout(timer);
        if (!closed) { closed = true; try { controller.close(); } catch { /* already closed */ } }
        logLine({ ...log, ms: Date.now() - started });
      }
    },
    cancel() { closed = true; deadline.abort(); }, // the browser went away: stop spending
  });

  return new Response(body, { status: 200, headers: NDJSON_HEADERS });
}

export default requireUser(handler);

// No config.rateLimit: both Free-plan rate-limit rules are used (/api/chat, /api/public-config). The ask_tim_begin RPC is the limit.
// No config.method: with it Netlify's router answers 404 for a wrong method before this code runs. Without it the handler's own check
// answers 405 + Allow: POST (as notify.mjs and pros-search.mjs do). The guard still runs first; the method check comes right after it.
export const config = { path: "/api/tim" };

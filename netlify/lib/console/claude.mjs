// Claude client and the console's tool loop (messages-api-functions skill; knowledge 01, 03, 04).
// At most 8 tool rounds per user turn, counted across a chat and the background run it hands off to.
import Anthropic from "@anthropic-ai/sdk";
import { TOOLS, runTool, redactProposalInput } from "./tools.mjs";

export const MAX_ROUNDS = 8;

// ADR 0003 section 3 and Vera P1-8: explicit apiKey and baseURL, logLevel "warn". settings comes from settings.mjs.
export function makeClaudeClient(settings, { timeout, maxRetries }) {
  return new Anthropic({ apiKey: settings.apiKey, baseURL: settings.baseURL, logLevel: "warn", timeout, maxRetries });
}

// The API's error type from the body ({ type: "error", error: { type, message } }), e.g. "invalid_request_error". Only a short
// [a-z_] token is kept; the message is never read, logged or returned (Rafa P6-6).
export function claudeErrorType(err) {
  const t = err?.error?.error?.type;
  return typeof t === "string" && /^[a-z_]{1,40}$/.test(t) ? t : "unknown";
}

// Map an SDK error to the event the page handles (docs/api/console.md section 3). Never includes the provider message.
export function mapClaudeError(err) {
  const status = err?.status;
  const ra = Number(err?.headers?.get?.("retry-after") ?? err?.headers?.["retry-after"]);
  const type = claudeErrorType(err);
  const log = () => console.error(`[console] Anthropic error status=${status ?? err?.name ?? "unknown"} type=${type}`);
  if (err instanceof Anthropic.RateLimitError || status === 429) {
    log();
    return Number.isFinite(ra) && ra > 0 ? { code: "busy", retryAfter: ra } : { code: "spend_limit" };
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || status === 401 || status === 403) {
    console.error("[console] Anthropic rejected the key: check ANTHROPIC_API_KEY on the console site");
    return { code: "config" };
  }
  if (status === 400) {
    log();
    // A malformed request (bad model id, a schema the API refuses, ...) is our configuration, not something a retry fixes.
    return type === "invalid_request_error" ? { code: "config" } : { code: "server_error" };
  }
  if (status === 529 || status === 503) { log(); return { code: "busy", retryAfter: Number.isFinite(ra) && ra > 0 ? ra : 10 }; }
  if (typeof status === "number" && status >= 500) { log(); return { code: "server_error" }; }
  console.error(`[console] Anthropic error status=${status ?? err?.name ?? "unknown"}`);
  return { code: "server_error" };
}

// True when the error is our own abort (signal) or the client's timeout: the chat hands off instead of failing (Rafa P6-2).
export const isAbortOrTimeout = (err) => err instanceof Anthropic.APIUserAbortError || err instanceof Anthropic.APIConnectionTimeoutError;

// messages: API-form conversation ending with a user message. It is extended in place, one whole round at a time, so it always
// ends with a user message (the prompt or a tool_result turn) when a handoff is returned.
// shouldHandoff() is asked before every model call: true means don't start that round. `signal` aborts a round in flight; with
// handoffOnAbort the aborted (or timed-out) round is dropped and a handoff returned, so the background run starts it again.
// Returns { kind: "done", stopReason, usage, rounds } or { kind: "handoff", rounds, usage, aborted? }.
export async function runTurn({ client, model, effort, system, messages, maxTokens, toolCtx, emit, rounds = 0, shouldHandoff = () => false, signal, handoffOnAbort = false, onStreamEvent }) {
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  for (;;) {
    if (shouldHandoff() || signal?.aborted) return { kind: "handoff", rounds, usage };
    const params = {
      model, max_tokens: maxTokens, system, tools: TOOLS, messages,
      cache_control: { type: "ephemeral" }, // automatic caching of the growing conversation, on top of the system breakpoint
      ...(effort ? { output_config: { effort } } : {}),
    };
    let final;
    try {
      const s = client.messages.stream(params, signal ? { signal } : undefined);
      for await (const e of s) {
        if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) await emit({ type: "text", text: e.delta.text });
        if (onStreamEvent) await onStreamEvent();
      }
      final = await s.finalMessage();
    } catch (err) {
      if (handoffOnAbort && (signal?.aborted || isAbortOrTimeout(err))) return { kind: "handoff", rounds, usage, aborted: true };
      throw err;
    }
    for (const k of Object.keys(usage)) usage[k] += final.usage?.[k] ?? 0;
    messages.push({ role: "assistant", content: final.content }); // as returned, thinking blocks included; tool_use blocks are shared objects
    if (final.stop_reason !== "tool_use") return { kind: "done", stopReason: final.stop_reason, usage, rounds };
    if (rounds >= MAX_ROUNDS) {
      messages.pop(); // its tool calls will never get results; nothing reuses this conversation
      return { kind: "done", stopReason: "max_rounds", usage, rounds };
    }
    rounds += 1;
    const results = [];
    for (const block of final.content.filter((b) => b.type === "tool_use")) {
      let r;
      try {
        r = await runTool(block.name, block.input, toolCtx);
      } catch (err) {
        console.error(`[console] tool ${block.name} failed: ${err?.name ?? "Error"} ${err?.status ?? ""}`.trim());
        r = { content: "The tool failed on the server. Try again or carry on without it.", is_error: true };
      }
      if (r.redactInput) block.input = redactProposalInput(block.input); // same id, same shape: the pairing stays valid
      results.push({ type: "tool_result", tool_use_id: block.id, content: r.content, ...(r.is_error ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
  }
}

// Validate a conversation from the page: plain text turns only (docs/api/console.md section 3). Returns an error message or null.
export const MAX_TURNS = 40, MAX_MSG_CHARS = 20_000, MAX_TOTAL_CHARS = 100_000;
export function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return "Send at least one message.";
  if (messages.length > MAX_TURNS) return "This conversation is too long. Start a new chat.";
  let total = 0;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m || typeof m !== "object" || Object.keys(m).sort().join(",") !== "content,role") return "Invalid conversation format.";
    if (m.role !== (i % 2 === 0 ? "user" : "assistant") || typeof m.content !== "string") return "Invalid conversation format.";
    if (!m.content.trim()) return "Messages can't be empty.";
    if (m.content.length > MAX_MSG_CHARS) return "A message is too long.";
    total += m.content.length;
  }
  if (total > MAX_TOTAL_CHARS) return "This conversation is too long. Start a new chat.";
  if (messages[messages.length - 1].role !== "user") return "The last message must come from you.";
  return null;
}

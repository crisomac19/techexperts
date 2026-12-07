---
name: messages-api-functions
description: "Using the Claude API in Hearthlist's Netlify Functions: official @anthropic-ai/sdk, model IDs and default model, streaming, the tool-use loop with strict tools, effort, prompt caching, stop reasons, errors, rate and spend limits. Use when writing or changing any code that calls Claude."
metadata:
  roster-id: S15
---

# Claude API

Reference implementation: `netlify/functions/chat.mjs`. Official docs: platform.claude.com/docs.

## Non-negotiable
- Server-side only (Netlify Functions). Key in `ANTHROPIC_API_KEY` (production-context value only; a different key and spend limit per site). Never in the browser or the repo.
- Official SDK `@anthropic-ai/sdk`.

## Models
Default `claude-opus-5-5`. Agent aliases map: `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`, `fable` → `claude-fable-5-2`, `inherit`/missing → `claude-opus-5-5`.

## Streaming (as in chat.mjs)
```js
const stream = client.beta.messages.stream({ model, max_tokens, system, messages,
  output_config: { effort: "low" }, cache_control: { type: "ephemeral" },
  betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") send(e.delta.text);
const final = await stream.finalMessage();
```
Size `max_tokens` and effort so a reply finishes inside Netlify's 60 s streaming limit.

## Tool use
- Tools: `name`, `description`, `input_schema` (JSON Schema), `strict: true`.
- Loop: while `stop_reason === "tool_use"`: run each `tool_use` block server-side, reply with a `user` message of `tool_result` blocks (same `tool_use_id`), call again. Cap rounds (console: 8 per turn).
- Treat tool inputs as untrusted: validate again on the server (allow-lists, sizes).

## Stop reasons and errors
`refusal` → short friendly message. `max_tokens` → mark as cut off. `Anthropic.RateLimitError` → "busy, retry" (429 with `retry-after`). `AuthenticationError` → log config error. Other `APIError` → generic message, log status.

## Cost control
Prompt caching for stable system prompts; a monthly spend limit in the Claude Console; per-IP rate limits on public endpoints.

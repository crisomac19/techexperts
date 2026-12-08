# Claude Messages API

Sources (fetched 2026-12-07):
- API reference, Messages: https://platform.claude.com/docs/en/api/messages
- Working with the Messages API: https://platform.claude.com/docs/en/build-with-claude/working-with-messages
- Errors: https://platform.claude.com/docs/en/api/errors
- Rate limits: https://platform.claude.com/docs/en/api/rate-limits
- Prompt caching: https://platform.claude.com/docs/en/build-with-claude/prompt-caching

## Request

- `POST https://api.anthropic.com/v1/messages`, with the headers `x-api-key` and `anthropic-version` (the reference's curl example uses `2026-10-21`). The official SDK sets the version and the key for you (observed with `@anthropic-ai/sdk` 1.17.0: it sends `Authorization: Bearer <key>` and `anthropic-version: 2026-10-21`). Hearthlist always uses `@anthropic-ai/sdk` from a Netlify Function, never from the browser.
- Required: `model`, `max_tokens`, `messages` (alternating `user` and `assistant` turns; content is a string or an array of content blocks).
- Common optional fields:
  - `system` (string or text blocks);
  - `tools` and `tool_choice`;
  - `stream`;
  - `metadata`;
  - `thinking`;
  - `output_config` (`effort`: `"low"`, `"medium"`, `"high"`, and two more levels; `format` for structured outputs; `task_budget` as an advisory budget across an agent loop).

## Response

- `content` is an array of blocks (`text`, `tool_use`, `thinking`, ...).
- `usage` holds the input, output and cache token counts. Thinking tokens are billed as output tokens.
- `stop_reason` is one of:
  - `end_turn`
  - `max_tokens`
  - `stop_sequence`
  - `tool_use`
  - `pause_turn`
  - `refusal`
  - `model_context_window_exceeded`

  Always branch on it. Treat `max_tokens` and `refusal` as "no usable proposal".

## Errors and retries (Errors page)

| Status | Type | What to do |
|---|---|---|
| 400 | `invalid_request_error` | Fix the request; don't retry |
| 401 / 403 | auth / permission | Check the env var; don't retry |
| 429 | `rate_limit_error` | Rate limit **or** monthly spend cap. A spend-cap 429 has no `retry-after` and keeps failing until access resumes. |
| 500 | `api_error` | Retry unless `x-should-retry: false` |
| 504 | `timeout_error` | Retry with backoff |
| 529 | `overloaded_error` | Retry with backoff |

- The SDK retries **twice by default** (three attempts), following `x-should-retry` and `retry-after`. Otherwise it backs off exponentially from 0.5 to 8 s. Set `maxRetries` and `timeout` on the client.
- Errors can also arrive **inside a stream** (`event: error`, e.g. `overloaded_error`). The SDK turns these into a thrown error.
- Log the `request-id` header (the SDK exposes `_request_id`) with every failure.

## Rate limits

- Limits are per organization, by usage tier: RPM, ITPM and OTPM per model class, enforced with a token bucket. "60 RPM may be enforced as 1 request per second", so bursts can hit 429.
- ITPM counts only **uncached** input tokens. Prompt caching raises effective throughput.

## Prompt caching

- Opt in with `cache_control: {type: "ephemeral"}`, either at the top level (automatic) or on individual blocks (explicit breakpoints). The TTL is 5 minutes or 1 hour.
- Put stable content first: system prompt, tool definitions, the repo file list. Put the user's request last.

## What this means for the Agent Console

- Model: `claude-opus-5-5` (the CLAUDE.md rule), set in one constant.
- Every run is a background function (see `netlify-engineer` knowledge). Budget for `max_tokens`, `maxRetries: 2` and an overall wall-clock deadline below 15 minutes.
- Show the owner `stop_reason` and `usage` on each run, so cost is visible.

## Hearthlist client construction (ADR 0003 §3, D26)
- Build every client with an explicit `apiKey: process.env.ANTHROPIC_API_KEY` and `baseURL: devBaseUrl("DEV_ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com"` (never `undefined` or empty). Without them the SDK falls back to `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` and profile files.
- `devBaseUrl` (in `netlify/lib/auth/dev-override.mjs`) accepts only `DEV_ANTHROPIC_BASE_URL` and `DEV_GITHUB_API_URL`, and only under `CONTEXT=dev` for `127.0.0.1` or `localhost`. Local mocks: Anthropic `:54331`, GitHub `:54332`.

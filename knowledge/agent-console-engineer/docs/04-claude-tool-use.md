# Tool use (client tools and the agent loop)

Sources (fetched 2026-12-07):
- Tool use overview: https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
- Implement tool use: https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use

## Definitions

- Each tool has a `name`, a `description` and an `input_schema` (JSON Schema). Optional properties: `cache_control`, `strict`, `defer_loading`, `allowed_callers`.
- `tool_choice`: `auto` (default), `any`, `tool` (a specific named tool) or `none`. Per the docs, "combine `tool_choice: {"type": "any"}` with strict tool use to guarantee" a schema-valid tool call on models that support forced tool use.
- Client tools (your own, plus Anthropic-schema tools such as `bash` and `text_editor`) run **in your code**. Server tools run on Anthropic's side.

## The loop

1. Send `messages` plus `tools`.
2. If `stop_reason === "tool_use"`, the response `content` holds one or more `tool_use` blocks (`id`, `name`, `input`).
3. Append the assistant message **as returned**. Then append one user message whose content has a `tool_result` block for every `tool_use`: `{ type: "tool_result", tool_use_id, content, is_error? }`.
4. Repeat until `stop_reason` is `end_turn`, or another terminal reason.
5. `pause_turn` means a server-side loop paused. Send the conversation back to continue.

## Rules that keep the loop safe

- Validate `input` against your own schema before acting, even with `strict`. Treat tool inputs as untrusted.
- Return errors as `tool_result` with `is_error: true` and a short message, so the model can recover. Don't throw away the turn.
- Cap the iterations (for example 12) and the wall-clock time.

## What this means for the Agent Console

- Tools are **read-only** plus one `propose_change`:
  - `list_files(path)`;
  - `read_file(path)`;
  - `propose_change({ files: [{ path, content }], message })`.
- The function never writes to GitHub during the loop. Approve does the commit later, after the owner has seen the full diff (decision D6, `agent-security`).
- Every path in `read_file` and `propose_change` goes through the server-side allow-list before use. See `security-expert/examples/01-path-allow-list`.
- Example: `examples/01-claude-tool-loop/` runs this loop against a local mock of the Messages API, using the real SDK.

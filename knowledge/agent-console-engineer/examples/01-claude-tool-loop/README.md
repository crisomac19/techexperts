# Example 1: the Agent Console tool loop

`agent-loop.mjs` implements the loop from the tool-use docs:
- send `tools`;
- while `stop_reason === "tool_use"`, append the assistant message as returned, then one user message with a `tool_result` per `tool_use`;
- stop on any other `stop_reason`, or at `maxTurns`.

What makes it good:
- **Read-only tools plus `propose_change`.** Nothing is committed in the loop.
- **Server-side allow-list** on every path the model sends. A blocked path comes back as `is_error: true`, so the model can recover.
- **Strict input schemas** (`additionalProperties: false`, max file count).
- **Bounded turns.**
- **One model constant**, `claude-opus-5-5`.

The test runs the real `@anthropic-ai/sdk` against a local HTTP mock of `POST /v1/messages`. No network calls and no real key: the key is a dummy string, which is fine because the mock doesn't check it. The test checks:
- the SDK's request shape (path, model, the API key header, `anthropic-version`);
- the exact `tool_result` blocks sent back;
- that `.env` is refused;
- the turn cap.

Run:

```bash
npm i @anthropic-ai/sdk
node --test knowledge/agent-console-engineer/examples/01-claude-tool-loop/*.test.mjs
```

Verified 2026-12-07 with `@anthropic-ai/sdk` 1.17.0 on Node 22: 2 of 2 tests pass. Observed: this SDK version sends the key as `Authorization: Bearer <key>` and `anthropic-version: 2026-10-21`.

The live API was not called. The model's real behavior is outside this test; the mock scripts the replies.

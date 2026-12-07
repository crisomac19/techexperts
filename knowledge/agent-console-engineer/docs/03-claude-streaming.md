# Streaming Messages

Source (fetched 2026-12-07): Streaming: https://platform.claude.com/docs/en/build-with-claude/streaming

## Event flow (server-sent events, `stream: true`)

1. `message_start`: a `Message` with empty `content`.
2. For each content block: `content_block_start`, then any number of `content_block_delta`, then `content_block_stop`. Each block has an `index`.
3. `message_delta`: top-level changes, including `stop_reason` and cumulative `usage`.
4. `message_stop`.

Any number of `ping` events can appear. An `error` event (for example `overloaded_error`) can arrive mid-stream.

## Delta types

- `text_delta`: `{ type: "text_delta", text }`.
- `input_json_delta`: `{ partial_json }` for a `tool_use` block. Concatenate the pieces and parse once at `content_block_stop`. By default the API buffers each key and value until it's complete, so there can be gaps between tool-input events.
- `thinking_delta` and `signature_delta` for thinking blocks.

## SDK (TypeScript)

```js
const stream = client.messages.stream({ model, max_tokens, messages });
stream.on("text", (text) => send(text));
const message = await stream.finalMessage(); // full Message, including stop_reason and usage
```

If you use the SDK, your code doesn't see a stream `error` event. The SDK ends the stream and the reader gets an error.

## What this means for Hearthlist

- The **site chat** (`/api/chat`) streams text deltas straight through a `ReadableStream` Response. Netlify streaming functions have a 60 s limit and a 20 MB response limit.
- The **Agent Console** runs in a **background function**, which can't stream to the client. It uses `stream` internally (useful for long outputs) and writes progress events to Netlify Blobs. The console page polls every 3 s (decision D5).

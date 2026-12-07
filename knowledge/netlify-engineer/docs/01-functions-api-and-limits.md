# Netlify Functions: handler, config and limits

Sources (fetched 2026-12-07):
- Get started with functions: https://docs.netlify.com/build/functions/get-started/
- Functions API reference: https://docs.netlify.com/build/functions/api/
- Configuration for functions (default values): https://docs.netlify.com/build/functions/configuration/
- Functions overview: https://docs.netlify.com/build/functions/overview/

## Shape

- Put files in `netlify/functions/`: `name.mjs`, `name/name.mjs` or `name/index.mjs`. If a `.js` and a `.ts` file share a name, the JS one deploys.
- `export default async (req, context) => Response`. The handler gets a web `Request` and returns a web `Response`. `@netlify/functions` is optional for JavaScript (types and helpers only).
- `export const config = { ... }`. Fields:

| Field | What it does |
|---|---|
| `path` | String or array; supports `:params` |
| `excludedPath` | Paths to skip |
| `method` | Restrict HTTP methods |
| `preferStatic` | Only run when no static file matches |
| `rateLimit` | Code-based rate limit |
| `background: true` | Run as a background function |
| `schedule` | Cron; can't be combined with `path` |
| `memory` or `vcpu` | Size the function |
| `region` | Where it runs |

- The `Context` object has:
  - `ip`, `geo`, `params`, `requestId`;
  - `cookies.get/set/delete`;
  - `deploy.context` and `deploy.published`;
  - `site.url`;
  - `waitUntil(promise)`: work after the response is sent, counted toward the time limit.
- `netlify.app` is on the Public Suffix List, so cookies can't span subdomains there.

## Default limits (Configuration, "default values")

| Limit | Value | Configurable |
|---|---|---|
| Memory | 1024 MB (range 1024 to 4096, or `vcpu` 0.5 to 2) | Yes (billing scales with size) |
| Synchronous execution | **60 s** | No |
| Scheduled execution | **30 s** | No |
| Background execution | **15 min** | No |
| Buffered request/response payload | **6 MB** (binary request bodies are Base64-encoded, about 4.5 MB effective) | No |
| Streamed response payload | **20 MB** (streaming functions also have the 60 s limit) | No |
| Background request/response payload | **256 KB** | No |

## Streaming

Return `new Response(readableStream)`. To pass an upstream SSE stream through, return `new Response(upstream.body, { headers: { "content-type": "text/event-stream" } })`.

## What this means for Hearthlist

- `/api/chat` (sync, streaming) has to finish within 60 s. Cap `max_tokens` so it does.
- Agent Console runs: a sync `POST /api/console/run` validates the request and starts a **background** function. That function gets 15 min, takes at most 256 KB of request body, and writes progress to Blobs.
- Photos never go through functions: 6 MB, Base64 overhead. Browsers upload straight to Supabase Storage with signed upload URLs.
- Functions set their own security headers. `netlify.toml` headers don't apply to function responses (see 04).

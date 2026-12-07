---
name: netlify-functions
description: "Writing Hearthlist Netlify Functions: the modern handler and config shape, paths, time limits (60 s sync and streaming, 15 min background, 30 s scheduled), streaming responses, background and scheduled functions, rate limiting in code, env vars, errors and headers. Use when creating or changing anything in netlify/functions or netlify/lib."
metadata:
  roster-id: S8
---

# Netlify Functions

Reference implementation in this repo: `netlify/functions/chat.mjs`.

## Shape
```js
export default async (req, context) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed." }, { status: 405 });
  // validate → authorize → do work → respond
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
};
export const config = { path: "/api/example" };
```
- Shared code goes in `netlify/lib/` (anything in `netlify/functions/` is treated as a function).
- ESM only (`"type": "module"`), Node 20+.

## Limits (docs.netlify.com, Dec 2026)
| Kind | Limit | Config |
|---|---|---|
| Synchronous | 60 s | `config.path` |
| Streaming response | 60 s, 20 MB | return a `ReadableStream` body |
| Background | 15 min, caller gets 202 | `config: { background: true, path }` |
| Scheduled | 30 s | `config: { schedule: "*/5 * * * *" }` |
Background functions are available on the Free plan. Free plan: about 125,000 function invocations a month (Netlify's Nov 2024 Free plan announcement; possibly outdated, Netlify now appears to show a 300-credit pool, unverified, check the pricing page); polling clients count, so poll every 3 s or slower.

## Rate limiting (in code, all plans)
```js
export const config = { path: "/api/chat",
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] } };
```

## Rules
- Validate every input (types, lengths, allowed values) before any external call. Return 400 with a plain message.
- Authorize with the guards in `netlify/lib/auth/` (`function-auth-guard`): `requireUser` for app endpoints, `requireConsoleAdmin` for console endpoints, `publicRoute` only for listed public ones. Publishable key only; never a Supabase secret key.
- Read secrets from `process.env`; if missing, log the name (never the value) and return 500 "not configured".
- `Cache-Control: no-store` on anything user-specific; `X-Content-Type-Options: nosniff`.
- Timeouts on outbound calls (`AbortSignal.timeout(ms)`) shorter than the function limit.
- Log errors with context, never secrets or personal data.
- After adding env vars: redeploy (functions read them at deploy time).

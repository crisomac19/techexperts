# public-config  (owner: api-integration-expert)
Path / table: `GET /api/public-config` (main site only; `netlify/functions/public-config.mjs`). Requirement AU-11.
Auth: none. Public route: wrapped in `publicRoute(handler)` from `netlify/lib/auth/index.mjs` (Iris's guard). The guard does the `Sec-Fetch-Site` and Origin checks (`docs/api/auth.md` §4); a cross-site browser request gets 403 before the handler runs.
Input: no body, no query. Method must be GET.
Output:
- 200 `{ "supabaseUrl": "<origin, no trailing slash>", "publishableKey": "sb_publishable_...", "onesignalAppId": "<uuid>" | null }`. Exactly these three fields, nothing else (v2.3, ADR 0007 section 5, NT-SEC-10 c). `onesignalAppId` is `ONESIGNAL_APP_ID` when it is a UUID and `NOTIFY_ENABLED` is not `"false"`, else `null`; with `null` the app offers no notifications. A bad App ID never causes an error. **Browser consumers must accept the third key:** `validateConfig` in `site/app/js/auth/config.js` still refuses anything but two keys and must change (Iris) before this ships, or the app shows "can't start". The console config route stays at two keys.
- 405 `{ "error": "method_not_allowed" }` with `Allow: GET`.
- 403 `{ "error": "forbidden" }` from the guard (cross-site).
- 500 `{ "error": "server_error" }` when configuration is wrong (see Errors).
Every response: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, no CORS headers.
Errors: the browser module (`site/app/js/auth/config.js`) treats anything but a 200 with exactly the two fields as `config_unavailable` and shows one generic "can't load, try again" screen. 500 means the deploy is misconfigured: it is returned when
- `supabaseUrl()` (from `netlify/lib/auth/dev-override.mjs`) gives `undefined`: `SUPABASE_URL` missing, malformed, has user info, a path, a query or fragment, is `http:` outside `CONTEXT=dev`, or is not loopback in dev;
- `SUPABASE_PUBLISHABLE_KEY` is missing, starts with `sb_secret_` or `eyJ` (legacy JWT keys), or does not start with `sb_publishable_`.
The log line names the variable, never the value.
Limits: two env reads, no outbound calls, well under 1 s. Rate limit in code: 60 requests per 60 s per IP and domain (`config.rateLimit`). The browser module calls it once per page load.
Side effects: none.
Env read: `SUPABASE_URL` (only through `supabaseUrl()`), `SUPABASE_PUBLISHABLE_KEY`, `ONESIGNAL_APP_ID` and `NOTIFY_ENABLED`. Nothing else (never the REST or identity key). No Supabase secret key, `service_role` key or JWT secret is read or accepted. Both values are public by design (`secrets-management`).
Example:
```
GET /api/public-config
200 {"supabaseUrl":"https://<project-ref>.supabase.co","publishableKey":"sb_publishable_..."}
```
Local runs: with `CONTEXT=dev` and `SUPABASE_URL=http://127.0.0.1:54321` (the Supabase mock), the same call returns that URL (ADR 0003 §2). There is no `DEV_SUPABASE_URL`.
Tests: `tests/functions/public-config.test.mjs` (guard wiring, shape, key and URL refusals, dev gate, 405, cross-site 403).
Changed: 2026-12-09 added `onesignalAppId` (card N3). 2026-12-08 first version (card W1-R). Also: `/api/chat` now builds its Anthropic client with an explicit `apiKey` and `baseURL = devBaseUrl("DEV_ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com"` (ADR 0003 §3); tests in `tests/functions/chat-client.test.mjs`.

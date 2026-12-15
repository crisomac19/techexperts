# 04 · Agent Console: design and security

Research date: December 2026. Updated 2026-12-07 for decisions D11 to D13 ([decisions.md](decisions.md)), [ADR 0002](adr/0002-supabase-auth-and-roles.md) and [Vera's auth and console review](security/auth-and-console-review.md) (rules A1 to A51, vetoes V1 to V9, tests §15 and §17.6): the console's password gate is replaced by Supabase sign-in, the `super_admin` role and required TOTP MFA, on a **separate Netlify site and origin**. Updated again 2026-12-07 for the owner's decisions on that review: **layout Option A** (console at the root of its own host), **no Google sign-in on the console**, an owner-created console account, the canonical guard form `requireConsoleAdmin(handler, { approve })`, and Vera's §17 rulings (A41 to A51, V6 widened, V7 to V9). Updated again 2026-12-07 for the owner's round-2 decisions and Vera's §18 rulings: **A33 adopted** (`CONSOLE_ADMIN_USER_IDS`, fail closed), **A53** (the console refuses a session whose primary sign-in was `oauth`), **A52** (service worker and vendored code never console-writable), **D4** (two more documents never console-writable) and **D23** (auto publish stays on for both sites). Updated 2026-12-08 (card W1-IS, Ines) for the build: the endpoint contract is in [docs/api/console.md](api/console.md) (it wins on wire details); agent files are read from the console bundle (§3); `GITHUB_TOKEN` per D28 (§7.1); compare-and-set on Approve (§6.4 step 6); the §7.2 deny-list adds `site/app/js/core/**`, `site/push/**`, `tests/console/**`, `CLAUDE.md` at any depth and hidden paths (ADR 0003 §7, block F).

The Agent Console is the Agents page at **`https://<console-host>/`**, the root of **its own Netlify site** (its own `*.netlify.app` host, name chosen by the owner when creating the site; deployed from this repo), not on the landing page and app's site (`https://<main-host>`). Under Option A ([deployment-netlify.md](deployment-netlify.md) §2.3) the console's pages live in **`console-site/`** and its functions in **`netlify/functions-console/`**; the main site (`site/` + `netlify/functions/`) contains no console files and serves no console functions. Only `super_admin` can use it. It does three things:

- lists every agent defined in `.claude/agents/`, with its name, model and personality;
- lets the owner chat with any of them;
- lets an agent **propose** code changes that are committed to GitHub only when the owner clicks **Approve**, which then redeploys the main site on Netlify.

It reuses the pattern of the existing `/api/chat` function: the Claude API is called only from a Netlify Function, and the key lives in a Netlify env var (the console site has its own `ANTHROPIC_API_KEY` with its own spend limit).

**Production use stays vetoed** by security-expert until V1 to V9 are met and the §15 and §17.6 tests pass (D13, review §17.2).

## 1. Threat model in one paragraph

The console holds two powerful secrets: a Claude API key, which spends money, and a GitHub token that can **write code that gets deployed**. Anyone who gets into the console, or tricks an agent, can try to ship code to production. The protections are layered:

- Supabase sign-in with email and password (never Google, A53), the `super_admin` role read from `profiles` on every request, the caller's id in the owner-set `CONSOLE_ADMIN_USER_IDS` list (A33), and required TOTP MFA (`aal2`), all checked on the server, with a fresh TOTP before Approve;
- a separate origin, so no app code, agent-proposed file or third-party script shares storage or windows with the console session;
- console functions that answer only on the console's canonical host, so old deploy permalinks are dead (V8);
- a GitHub token that can touch only this repository and only its contents, with a value only in the console site's production context (V9);
- a server-side allow-list of paths agents may change, which excludes all console code, all auth code, the app's service worker and vendored libraries, all of `supabase/**` and the documents agents and the owner act on (V6, A52);
- a human who sees the full diff before anything is committed, and an Approve that commits only the exact, immutable proposal whose hash the page showed (V7);
- rate limits and spend limits;
- no secret ever reaches the browser.

Agents also read repository files, and those can contain prompt-injection text. That's why approval is a human step on a full diff, and why the allow-list is enforced in the Approve function, not just in the prompt.

## 2. Pages and endpoints

All paths below are on `https://<console-host>`. Nothing console-related exists on `<main-host>`: `https://<main-host>/console/` returns 404 (deployment checklist step 18).

| Path | Kind | Purpose |
|---|---|---|
| `/` | static page (`console-site/index.html`) | The Agents page. Runs the MFA challenge for an `aal1` session, then shows the agent list, chat pane and proposals pane. Holds no secrets or data; renders nothing but a neutral shell until `GET /api/console/agents` returns 200. No session → `/login/` |
| `/login/` | static page (`console-site/login/index.html`) | Email and password sign-in only: no sign-up link (the owner creates the account in the Supabase dashboard), **no Google**. If CAPTCHA (Turnstile, non-interactive) is enabled it loads only on this document, so the CAPTCHA script never runs where the `aal2` session lives (A15). On success → `/` |
| `/forgot/` | static page (`console-site/forgot/index.html`) | `resetPasswordForEmail(email, { redirectTo: "https://<console-host>/reset/" })`. Always the same message, whether or not the address has an account |
| `/reset/` | static page (`console-site/reset/index.html`) | Recovery link `?token_hash=…&type=recovery`. Order (Vera Q12): `verifyOtp({ token_hash, type: "recovery" })`, then the **TOTP challenge** (`aal2`), then `updateUser({ password })`, then `signOut({ scope: "others" })` and the local sign-out, then `/login/`. Removes `token_hash` from the address bar after reading it; `Referrer-Policy: no-referrer` header plus `<meta name="referrer" content="no-referrer">` |
| `GET /api/console/config` | sync, **`publicRoute`** (the one unguarded console endpoint) | Returns exactly `{ supabaseUrl, publishableKey }` for the browser client. Conditions below |
| `GET /api/console/agents` | sync | Lists `.claude/agents/*.md`: name, model, description, personality excerpt |
| `POST /api/console/chat` | streaming function (≤60 s) | One chat turn with one agent; tools: `read_file`, `list_files`, `propose_change` |
| `POST /api/console/run` | **background** function (≤15 min) | Long agent jobs (multi-step tool loops) |
| `GET /api/console/jobs/:id?after=n` | sync | Polls a background job's progress from Netlify Blobs |
| `GET /api/console/proposals`, `GET …/:id` | sync | Pending proposals with diffs; `…/:id` returns the canonical proposal text the page hashes (§6) |
| `POST /api/console/proposals/:id/approve` | sync | Body `{ sha256 }`. Re-validates, checks the hash, commits to GitHub, triggers the deploy |
| `POST /api/console/proposals/:id/reject` | sync | Marks it rejected |

There is **no** `POST /api/console/login` or `/logout`, no sign-up page, and **no OAuth callback page**: sign-in and sign-out are Supabase Auth calls in the browser (`signOut()` ends the Supabase session, A2), and Google is off on the console (owner decision; Vera Q10). The Supabase production redirect allow-list holds exactly one console URL, `https://<console-host>/reset/`, and the email templates build links from `{{ .RedirectTo }}`, never `{{ .SiteURL }}`, so a console reset lands on the console (A47; owners Ada and Iris).

### 2.1 The guard on every console function

Every file in `netlify/functions-console/` except the config function has this shape:

```js
import { requireConsoleAdmin } from "../lib/auth/<module>.mjs"; // supabase-auth-engineer's module (file name hers), imported read-only
async function handler(req, context, { user, db }) { /* … */ }
export default requireConsoleAdmin(handler);                 // Approve: requireConsoleAdmin(handler, { approve: true })
export const config = { path: "/api/console/agents" };
```

`requireConsoleAdmin(handler, { approve })` from `netlify/lib/auth/` is the **canonical form** (Vera §17.4, F7a; owner: supabase-auth-engineer; ADR 0002 §4). The handler can't run unless every check passes, so there is no return value to forget. Only the Approve function passes `{ approve: true }`, written literally. On every request, in this order:

1. **Canonical host (A46, V8).** The request host (`new URL(req.url).host`) must equal the host of `process.env.URL` (`localhost:8888` only when `CONTEXT=dev`), else **404**. See §6.1.
2. **Kill switch (A20).** `CONSOLE_ENABLED !== "true"` → **404**.
3. **Cross-site checks (A16-A18, A54).** Both apply; failing either → **403**.
   - **`Sec-Fetch-Site`, on every method**, when the header is present: `same-origin` passes; `none` passes on `GET` and `HEAD` only; `same-site`, `cross-site` and any other value → 403. When the header is **absent**, the Origin rule below decides alone (mandatory fallback, OWASP). It never applies to machine routes (the console has none) or to static pages (an email link reaches `/reset/` as a `cross-site` navigation).
   - **Origin**, on any method other than `GET`/`HEAD`: must equal the console site's own origin (from `URL`). `Sec-Fetch-Site` is in addition to this check, never a replacement: a request that passes it still needs a matching Origin.
4. **Token.** Only from `Authorization: Bearer` (never a cookie, query or body, A1); verified with `getClaims()` and the publishable key (`iss`, `aud`, `role`, `is_anonymous`, `exp`, `sub`; A22, A23). Missing, malformed or invalid → **401**.
5. **`aal2` before the role (A49).** `aal !== "aal2"` → **403** `mfa_required`, for every caller, so an `aal1` caller can't learn whether the account is an admin. The page then shows the TOTP challenge.
6. **Role.** `profiles.role` read as the caller must be `super_admin` (A25); anything else, including no row or a failed lookup → **403** (one body).
7. **Admin list (A33, owner decision 9).** The caller's `sub` must be one of the UUIDs in `CONSOLE_ADMIN_USER_IDS` (comma-separated; entries trimmed, compared in lower case; read on every request, no cache). Unset, empty or holding no valid UUID → **403** for every caller (**fail closed**; same body as step 6, no `code`, so the list's state isn't revealed). Both conditions are required: the role in `profiles` **and** membership in the list. The list is not secret, but only the owner sets it (production context only). `GET /api/console/config` (`publicRoute`) is exempt and does not read it.
8. **Sign-in method and 12 h limit (A53, V1; A3, A7).** No `amr` entry may be `oauth` (Google) and one must be **`password`** (review §19.2 a); otherwise **403**, no `code`. The 12 h limit runs from the newest `password` entry (not `iat`, which resets on refresh). This holds even if Google gets linked to the console account by automatic linking on the main site: such a session can never use the console. Then that `password` sign-in must be under 12 hours old, else **403** `session_too_old`. Also required by A53, outside this file: Ada's promotion block refuses an account with any identity other than `email`, and the console account's address is not a Google account (runbook `docs/auth/console-account.md`, Iris). Test T-OAUTH-5.
9. **Live session.** Ada's `public.session_is_live()` RPC ([data-profiles.md](api/data-profiles.md) §10) returns true (A24), else **401**.
10. **Approve only:** the newest `totp` entry in `amr` at most **5 minutes** old, else **403** `fresh_mfa_required` (A8).
11. **Approve only:** one `auth.getUser(token)` call whose id must equal `sub`, else **401** (A9). Never `getUser` on other console requests (it shares the 30 per 5 min per IP bucket, and the console polls every 3 s).

This is the same order as [docs/api/auth.md](api/auth.md) §4.2 (Iris's steps 1 to 12, then the handler). Numbering differs by one from step 4 on, because her steps 4 (Bearer token) and 5 (`getClaims` and claims) are one step here. If the two ever differ, `docs/api/auth.md` wins.

Status codes (owner's canonical list): **401** not signed in, bad token or dead session; **403** signed in but wrong role or `aal`; **404** console disabled or wrong host. Bodies are the skill's single `{"error":"unauthorized"}` and `{"error":"forbidden"}`, with a `code` only where listed above; misconfiguration is 500 `server_error` (A26, F7d). The background `console-run` runs inside the same wrapper, so the whole check repeats when the job starts, after its 202 has already been returned (§8). A 30-minute idle limit runs in the page (§4 item 10).

**`GET /api/console/config` (Vera §17.4 conditions).** Exported as `publicRoute(handler)`, the only `publicRoute` on the console site. It answers `GET` only (405 otherwise); returns 404 unless the canonical host check (step 1) and `CONSOLE_ENABLED === "true"` pass; reads exactly two env vars, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; returns 500 `server_error` if the key starts with `sb_secret_`; returns exactly `{ supabaseUrl, publishableKey }` with the §2.2 headers and no CORS headers. The console CSP's exact `connect-src` host is the backstop: a tampered URL can't send tokens anywhere else. T-GUARD-1 allows this one file by name and asserts the two keys; an env-read test asserts the two variables.

### 2.2 Function response headers (A50)

Netlify's `[[headers]]` rules don't apply to function responses. Every console function response, including errors, the streaming chat response, the background 202 and the config response, carries:

```
Cache-Control: no-store
X-Content-Type-Options: nosniff
X-Robots-Tag: noindex
```

and no `Access-Control-*` header (A18). They come from one helper, `netlify/lib/console/respond.mjs` (`json(body, status)`, `stream(body)`, `CONSOLE_HEADERS`), so no function sets headers by hand. The guard's own deny responses (401, 403, 404, 405, 500) are built inside `netlify/lib/auth/`, so the same three headers must be set there too (request to supabase-auth-engineer). A function test asserts the three headers on every status each function can return.

## 3. Listing agents from `.claude/agents`

Claude Code subagents are Markdown files with YAML frontmatter. `name` and `description` are required. Optional fields include `tools`, `disallowedTools`, `model`, `permissionMode`, `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `background`, `effort`, `isolation`, `color` and `initialPrompt`. **The body is the agent's system prompt** ([Claude Code: subagents](https://code.claude.com/docs/en/sub-agents)).

```markdown
---
name: backend-auth
description: Owns the Supabase schema, RLS and auth. Use for any table or policy change.
model: opus
color: blue
---
You are the Backend & Auth engineer for Hearthlist…
```

How the console shows them:

| Console column | From |
|---|---|
| Name | `name` |
| Model | `model` mapped to an API model ID: `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`, `fable` → `claude-fable-5-2`, a full ID as-is, `inherit` or missing → `claude-opus-5-5` (the repo default in `CLAUDE.md`) |
| Personality | `description`, plus the first paragraph of the body; the full body behind "Show prompt" |
| Color | `color`, if set |

**Where the function reads the files (decided 2026-12-08, card W1-IS).** The console reads `.claude/agents/**`, `.claude/skills/**`, `knowledge/**`, `docs/agent-brains.md` and `CLAUDE.md` **from the files bundled with the console deploy** (`included_files` in `console-site/netlify.toml`, netlify-engineer), cached per function instance. Reasons: one agents page through the GitHub contents API would cost about 130 requests (13 agents, their skills and knowledge) against the 5,000 per hour and secondary limits; bundled reads need no token; the prompt in use is the one deployed and reviewed with the console; and it works in the local run. Cost: a change to those paths reaches the console only when the console site redeploys, so they must be among the console site's watched paths. Persona name and personality come from `docs/agent-brains.md`, falling back to the first sentence of `description`. Repository reads in chat (`read_file`, `list_files`, the before-text of a proposal) still use the GitHub contents API at the turn's base commit. Details: [docs/api/console.md](api/console.md) §2 and §9. Unverified: where Netlify places included files relative to the function at run time (the loader tries the working directory, then the repo root relative to the bundle); the first deploy check must load `/api/console/agents`.

Parse the frontmatter with a maintained YAML library (`yaml` on npm). Treat agent files as data: escape everything shown in the UI (`textContent`, never `innerHTML`).

**Claude Code fields vs. the console.** Fields like `tools`, `permissionMode`, `mcpServers` and `hooks` describe the agent inside **Claude Code**. The console doesn't run Claude Code; it calls the Messages API with its own fixed tool set (section 5). Show these fields read-only so it's clear they don't apply in the console.

## 4. Sign-in, role and MFA gate (replaces the password gate)

We're on the Netlify **Free plan** (decision D5), so there is no Netlify site password protection; the gate lives in the functions. Since D13 that gate is **Supabase Auth**, not a console password. `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, the HMAC cookie, `netlify/lib/console/auth.mjs`'s `requireSession` and the login/logout endpoints are removed.

1. **Separate site and origin (A12, A45, V1): Option A.** The console is a second Netlify site from this repo, package directory `console-site/`, whose `console-site/netlify.toml` sets `command = ""`, `publish = "console-site"`, `functions = "netlify/functions-console"` ([deployment-netlify.md](deployment-netlify.md) §2.3, §7.2; owner: netlify-engineer). The main site contains no console page and bundles no console function. `netlify/lib/` stays shared, but console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages (A43c, T-GUARD-2). Deploy Previews are off for the console site.
2. **Dedicated `super_admin` account (A13; owner decision 7).** The owner creates it in the Supabase dashboard (there is no sign-up on the console) and uses it only on the console origin; the owner keeps a separate ordinary account for the household app. Before promotion the owner completes one password reset from `https://<console-host>/forgot/`, which proves the mailbox and that the link lands on the console (Vera Q9, A47). The app has no link to the console; the owner bookmarks it.
3. **Role.** `profiles.role = 'super_admin'`, set by the owner in the Supabase SQL editor with Ada's **guarded promotion block** ([data-profiles.md](api/data-profiles.md) §4), not a bare `update`, only after the account has a confirmed email and a verified TOTP factor (A10, A32). Never by migration, seed, function, console proposal or UI. Removal uses the same path and works on the next request.
4. **MFA (A5, A6, V2).** A verified **TOTP** factor is required (no SMS). Every console request needs `aal2`; an `aal1` user is sent to the challenge on `/`. **Recovery (owner decision 7, Vera Q13):** a second authenticator enrolled from an `aal2` session on a separate device, and the setup key kept offline, not in the password manager that holds the console password. Break-glass: the owner removes the factor in the Supabase dashboard (whose login has 2-step verification). Factor enrolments and removals are written to the audit log by user ID, with a banner until acknowledged (A11, Q14); the banner is UX only until Ada's factor-list RPC exists. Runbook: supabase-auth-engineer, `docs/auth/`.
5. **Client.** supabase-js vendored and pinned under `console-site/vendor/` (version in the file name), `flowType: 'pkce'`, `detectSessionInUrl: false`, `storage: window.sessionStorage` with its own `storageKey` (A12a, A14). Its URL and key come from `GET /api/console/config` (§2.1). No third-party scripts after sign-in.
6. **Cross-site checks (A16-A18, A54).** `Sec-Fetch-Site` on every method (`same-origin` passes, `none` only on `GET`/`HEAD`, anything else 403; absent → Origin rule alone), plus `Origin` equal to the console site's own `URL` on every request that isn't `GET`/`HEAD` (§2.1 step 3). No console function sets CORS headers. `X-Hearthlist-Console: 1` is optional.
7. **Canonical host and kill switch (A20, A46).** Inside `requireConsoleAdmin`, first, so no function can forget them (L4): a request on any host but the canonical console host gets 404 (§6.1); then if `CONSOLE_ENABLED` isn't `"true"`, 404. `CONSOLE_ENABLED` is set only on the console site's production context.
8. **Headers.** Static files: `console-site/netlify.toml` serves `/*` with `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`, `Cross-Origin-Opener-Policy: same-origin` and the CSP `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, with the **exact** project host, never `https:` or `*.supabase.co` (A14, N7; `object-src 'none'` per Vera §17.4; `img-src data:` is for the TOTP QR code). `/reset/` gets `Referrer-Policy: no-referrer` (it replaces the `/auth/callback` rule, which no longer exists). Function responses: §2.2.
9. **Emergency runbook, fastest first (A21 as reordered in review §17.3 and A46):**
   1. set the account's `role = 'user'` in the SQL editor (works on the next request);
   2. revoke `GITHUB_TOKEN` on GitHub (D28; earlier drafts called it `CONSOLE_GITHUB_TOKEN`) (this also disarms old deploy permalinks, which keep the token value they were deployed with);
   3. unset `CONSOLE_ENABLED` on the console site and use **Trigger deploy**, then check that the build was not skipped by the `ignore` rule and that every console function returns 404 (T-KILL-2).
10. **Idle limit (A4, Vera Q17), a *should*.** After 30 minutes with no pointer, key, scroll or focus event (polling doesn't count) the page calls `signOut({ scope: "local" })`, which revokes the session on the server, so the liveness RPC refuses it next. A chat draft may be kept in `sessionStorage` (only the owner's own unsent text, never agent output or proposal content), cleared on sign-out and when the tab closes (Q16).

## 5. Chatting with an agent

`POST /api/console/chat { agent, messages }` →

- `system` = the agent's body, **plus the content of every skill in its `skills:` list** (from `.claude/skills/<name>/SKILL.md`, frontmatter removed), **plus every file in `knowledge/<agent-name>/`** (each wrapped and labelled as reference data, per OWASP LLM01 "segregate and identify external content"; agent files tell agents to read their knowledge first), plus a fixed console preamble. Use the agent's `model:` field as the model for its runs. `knowledge/` stays on the proposal deny-list: console agents read it but can't change it. The preamble covers: this is the Hearthlist repo; the rules in `CLAUDE.md`; you can only **propose** changes; paths outside the allow-list will be refused.
- `model` = the mapped model; `max_tokens` sized so a reply fits within 60 s; `output_config.effort` from the agent's `effort` if set.
- Stream text back exactly like `chat.mjs` does (`client.beta.messages.stream`, forwarding `text_delta` events), with the §2.2 headers.

**Tools** (custom tools with JSON Schema input; `strict: true` so the input matches the schema):

| Tool | Input | Server does |
|---|---|---|
| `list_files` | `{ path }` | GitHub contents API listing; read allow-list applies |
| `read_file` | `{ path }` | GitHub contents API GET; refuses `.env*` and anything outside the read allow-list; truncates big files |
| `propose_change` | `{ title, summary, files: [{ path, action: "create" \| "update" \| "delete", content? }] }` | Validates against the **write allow-list** (§7.2), size limits and content checks (§7.3); reads each file's current content and blob SHA at the base commit; stores a **new, immutable** proposal with a server-generated id (§6); returns the id. Never commits, never takes an id from the model, never edits an existing proposal |

The loop follows the Messages API tool-use contract. When `stop_reason` is `tool_use`, run each tool, send back `tool_result` blocks in a `user` message, and call again until `end_turn`. Cap it at 8 tool rounds per turn ([tool use overview](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview)).

**Chat time budget (Rafa P6-2; the stream's platform limit is 60 s).** Decided before each round: a new model round starts only while less than **20 s** have passed since the request began; otherwise the turn hands off to `run` (section 8). The chat client uses `timeout: 25 s` and `maxRetries: 0`, so one round can't eat the budget with retries; a timed-out round hands off too. A round still streaming at **55 s** is aborted through an `AbortSignal` passed to `messages.stream(params, { signal })`, dropped from the saved conversation, and handed off (`handoff` event with `aborted: true`; the run produces that round again, so text streamed since the last tool line can repeat). The saved conversation always ends with a user turn (the prompt or a tool-result turn). The background run keeps `timeout: 5 min` and `maxRetries: 2`.

Handle `stop_reason: "refusal"` and `"max_tokens"` the way `chat.mjs` already does. Map SDK errors: `RateLimitError` → "busy, retry shortly"; `AuthenticationError` → configuration error logged server-side; a 400 `invalid_request_error` → configuration error (a bad model id or a schema the API refuses won't be fixed by a retry). For 400, 429 and 5xx the log line carries the status and the API's error `type` (`err.error.error.type`, only a short `[a-z_]` token), never the message (Rafa P6-6).

## 6. Proposals and the Approve flow

### 6.1 Canonical host (A46, V8)

Every Netlify deploy keeps a permanent URL (`<deploy-id>--<site>.netlify.app`) that serves that deploy's functions with the env values fixed at its deploy time. After the owner unsets `CONSOLE_ENABLED` and redeploys, an old permalink could still answer with `CONSOLE_ENABLED = "true"` and the old token value. So **console functions answer only on the console's canonical host**: `requireConsoleAdmin` (step 1 in §2.1) and the config function compare the request host with the host of `process.env.URL` (the site's main address, `https://<console-host>`) and return **404** on any other host, before anything else, including the kill switch. `localhost:8888` is accepted only when `CONTEXT=dev`. A missing `URL` fails closed (404). Unverified: that a permalink invocation sees that deploy's env snapshot; T-KILL-3 settles it, and the rule stays either way.

### 6.2 Stored proposals are immutable (A44, V7)

Blobs store `console-proposals`, two keys per proposal:

- `p/{id}`: the **canonical proposal text**, written once by `propose_change` and never again. A revision is a new proposal with a new id; the old one can only be rejected.
- `s/{id}`: the mutable status record `{ status, updatedAt, commitSha?, reason? }`, with `status` one of `pending`, `approving`, `approved`, `rejected`, `stale`, `failed`, `expired`.

The id is a server-generated UUID v4. The write to `p/{id}` uses the create-only write `onlyIfNew: true` (present in `@netlify/blobs` 11.1.12, read from its type definitions 2026-12-08; behaviour on hosted Blobs unverified); in addition `netlify/lib/console/proposals.mjs` is the only module that writes `p/` keys, it has no update function, and a static test asserts that.

**Canonical text.** UTF-8 `JSON.stringify` (no spaces) of an object built in exactly this key order:

```json
{"v":1,"id":"…","agent":"…","title":"…","summary":"…","baseSha":"<main head at propose time>","createdAt":"<ISO 8601>",
 "files":[{"path":"…","action":"create|update|delete","beforeSha":"<blob sha or null>","before":"<old text or null>","content":"<new text or null>"}]}
```

`files` sorted by `path` (byte order). `before` is the file's text at `baseSha` (null for `create`), so the hash covers both sides of the diff the owner reads. `content` is null for `delete`. The proposal's SHA-256 (lowercase hex) is computed over these exact bytes at creation and kept in `s/{id}` as `sha256`.

**What the page does.** `GET /api/console/proposals/:id` returns `{ status, canonical }`, with `canonical` the stored text verbatim. The page parses `canonical`, renders the diff from that parsed object only, computes `crypto.subtle.digest("SHA-256", utf8(canonical))` over the same string, and sends it with Approve. It never re-fetches between rendering and hashing.

### 6.3 UI

Show a unified diff per file (computed in the browser from `before` and `content`), the agent's summary, the base SHA and the first 12 characters of the hash. Approve and Reject buttons sit beside the diff, never in the chat stream. Added and removed lines are marked with text (`+`/`-` and a visually hidden label), not colour alone. The page's CSS is not console-writable (A41), so a proposal can't hide lines of a later diff.

### 6.4 Approve

`POST /api/console/proposals/:id/approve` with body `{ "sha256": "<64 lowercase hex>" }`. Nothing is trusted from the browser except the id and the hash.

1. `export default requireConsoleAdmin(handler, { approve: true })`: canonical host, kill switch, Origin, token, `aal2`, role, admin list (A33), `password` primary sign-in and 12 h (A53), liveness, then the fresh TOTP (newest `totp` in `amr` at most **5 minutes** old) and one `getUser(token)` (§2.1; A8, A9, A24). The page runs `mfa.challenge()` + `mfa.verify()` before enabling the button. If T-MFA-2 shows `verify()` doesn't refresh the `totp` timestamp on an `aal2` session, Approve requires a fresh primary sign-in (≤ 5 min) followed by TOTP. Then the Approve rate limit (§7.5).
2. Validate the body: exactly one field, `sha256`, 64 lowercase hex characters, else 400.
3. Load `s/{id}` and `p/{id}`: unknown id → 404; status not `pending` → 409 `not_pending`; `createdAt` older than 24 h → mark `expired`, 410 `expired`.
4. **Hash (A44, V7).** Recompute SHA-256 over the stored `p/{id}` bytes. It must equal the `sha256` stored at creation **and** the one in the body, else **409 `hash_mismatch`**, an audit entry, and **no GitHub call** (T-APPROVE-HASH).
5. Re-run the **path allow-list** and **content checks** (section 7) on the stored proposal. Failure → 422 `policy_denied`, mark `failed`, no GitHub call.
5a. **Audit first (Vera P2-7).** Write a required `approve_started` audit entry (user id, proposal id, hash, files). If the audit store refuses it, answer **503 `audit_unavailable`** with `Retry-After: 30`; nothing has changed and the proposal stays `pending`. Order chosen: every check that needs no state change → the audit entry → the status change → GitHub. So no commit can land without an audit record, and a failed audit leaves nothing to undo. (Auditing after the status change would need a rollback write that could itself fail.)
6. Set status `approving` with a **compare-and-set**: `set("s/{id}", …, { onlyIfMatch: <etag read in step 3> })` (`@netlify/blobs` 11.1.12 type definitions; hosted behaviour unverified). A second click or a parallel request loses and gets 409 `not_pending`. **Fail closed without an etag (Vera P2-2):** Blobs 11.1.12 drops the condition when `onlyIfMatch` is empty (`dist/main.js:379`) and reports a missing ETag header as `""` (`main.js:272`). So every compare-and-set (status transitions and the Approve counter) refuses to write when the etag it would match on is not a non-empty string, and treats a write that comes back without an etag as failed. The fast-forward and file re-check in step 7 remain the backstop against a double commit.
7. Commit with the **Git database API**, so a multi-file change lands as one commit (`github-commits`; [knowledge example 02](../knowledge/agent-console-engineer/examples/02-github-commit-flow/README.md)):
   1. `GET /repos/{owner}/{repo}/git/ref/heads/main` → the current head SHA.
   2. If head ≠ `baseSha`, re-check every touched file's blob SHA against `beforeSha` (absent counts as `null`). The reads run **10 at a time under a 15 s overall deadline** (Rafa P6-4). If any changed, or the deadline is hit, mark `stale` and return 409 `stale` ("main changed, ask the agent to redo it"). A duplicate Approve ends here too, because the first commit changed the files.
   3. `GET /repos/{owner}/{repo}/git/commits/{head}` → base tree SHA.
   4. `POST /repos/{owner}/{repo}/git/trees` with `base_tree` and one entry per file. Inline `content` for text; deletions use `sha: null`.
   5. `POST /repos/{owner}/{repo}/git/commits` with message `"<title>\n\nProposed by agent <name> in the Agent Console; approved by owner.\n\nConsole-Proposal: <id>\nConsole-Proposal-SHA256: <hash>"`, the parent and the tree.
   6. `PATCH /repos/{owner}/{repo}/git/refs/heads/main` with `{ sha, force: false }`. A 409, or a 422 whose message says "not a fast forward", means main moved: mark `stale`, return 409 `stale`. Any other 422 here (Rafa P6-5) is `failed`, 502 `github_error`. Never forced, never retried blindly.

   GitHub's docs describe exactly this tree → commit → update-ref sequence ([Git trees](https://docs.github.com/rest/git/trees), [Git commits](https://docs.github.com/en/rest/git/commits), [Git refs](https://docs.github.com/en/rest/git/refs)). The console uses this one path for single-file proposals too.
8. **Redeploy.** The main site is Git-linked to `main`, so the push starts its deploy ([deployment-netlify.md](deployment-netlify.md) §2). **Auto publish stays on for both sites (D23, owner decision 2026-12-07):** "Stop auto publishing" is off on the main site and on the console site, so a successful build goes live without a second click; the Approve, after a fresh TOTP, is the owner's publish action. Approve therefore returns 200 once the commit lands, and the page says the deploy is building on Netlify, not that it is live. Approve can only commit paths outside `console-site/`, `netlify/functions-console/` and `netlify/lib/`, which are the console site's watched paths, so an Approve should not rebuild the console (this depends on the unverified `ignore` semantics). `NETLIFY_BUILD_HOOK_URL` is an optional backup ([Build hooks](https://docs.netlify.com/build/configure-builds/build-hooks/)). This still fits "deployed manually by the owner": nothing deploys until the owner clicks Approve after a fresh TOTP.
9. Mark it `approved` with the commit SHA; write an audit entry (user id, time, proposal id, hash, commit SHA, files). Return 200 `{ status: "approved", commit }`.

**Half-finished Approve.** If the function dies after step 7.6 but before step 9, the status stays `approving`. Any later read of a proposal that has been `approving` for over 2 minutes reconciles it: it looks for `Console-Proposal: <id>` in the last 20 commits on `main` and sets `approved` with that SHA, or else `failed`. Other failures: GitHub 401 or a non-rate-limit 403 (token revoked, expired or short of permission) → `pending` again (the proposal is fine; approve it once the token is fixed), 502 `github_error`, audit `github_auth` (Rafa P6-3); 404 and 422 → `failed`, 502 `github_error`; 403/429 secondary rate limit → `pending` again, 503 with `retry-after`; network error or 5xx before the PATCH → `pending`, 503.

**Approve status codes the page must handle:** 200; 400 `bad_request`; 401 (sign in again); 403 `mfa_required`, `session_too_old` (sign in again), `fresh_mfa_required` (run the TOTP step again), plain 403; 404 (unknown id, console disabled or wrong host); 405; 409 `hash_mismatch` (reload the proposal and read it again), `not_pending`, `stale`; 410 `expired`; 422 `policy_denied`; 429 rate limited; 500 `server_error`; 502 `github_error`; 503 `audit_unavailable` or `github_busy`, with `retry-after`.

**Proposals are not bound to the admin who created them (Iris P5-7).** Any `super_admin` on `CONSOLE_ADMIN_USER_IDS` can see, approve or reject any proposal; the audit log records who did what. With one admin (today) that is the intended behaviour. **Before a second admin is added**, decide whether Approve must be done by someone other than the creator (four-eyes) or only by the creator, and add the creator's id to the status record (`s/{id}`) and the check to Approve.

**Decided (D6 in [decisions.md](decisions.md)): every Approve commits straight to `main`.** The branch-and-deploy-preview variant is not used, so the token needs no Pull requests permission. Because nothing else stands between Approve and production, the allow-list, content checks, the hash and a careful read of the diff matter most.

## 7. Least privilege

### 7.1 Fine-grained personal access token (`GITHUB_TOKEN`, D28)

Create it at GitHub → Settings → Developer settings → Fine-grained tokens ([Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)):

- **Resource owner:** the account that owns `techexperts`.
- **Repository access: "Only select repositories"** → `crisomac19/techexperts` only. GitHub says to choose the minimal repository access; every token can still read public repos.
- **Repository permissions:** **Contents: Read and write** (needed for the Git database endpoints). Metadata: Read-only is mandatory. **Do not** grant Workflows (writing `.github/workflows/*` needs it, and agents must not change CI), Administration, Secrets or Actions. No Pull requests permission (Approve commits straight to `main`, decision D6).
- **Expiration:** 90 days or less, with a calendar reminder to rotate.
- **Where it lives (A48, V9).** Only as the env var `GITHUB_TOKEN` on the **console site** (D28: the owner's name for it, replacing `CONSOLE_GITHUB_TOKEN`; code reads `GITHUB_TOKEN` only, in one module, `netlify/lib/console/settings.mjs`; repo and branch from `CONSOLE_GITHUB_REPO` and `CONSOLE_GITHUB_BRANCH`, defaults `crisomac19/techexperts` and `main`), marked secret where Netlify offers that, with a value in the **Production context only**: Deploy Previews, Branch deploys and Local development stay unset. It never exists on the main site. On the Free plan the Functions-only scope is not available, so every variable is visible to the build too; that is why the control is the production-only context, no build command, `NPM_FLAGS=--ignore-scripts` on both sites, Deploy Previews off on the console site, and a check of the env table at every change (T-ENV-1; [deployment-netlify.md](deployment-netlify.md) §3.1, owner: netlify-engineer). The same rule applies to the console's `ANTHROPIC_API_KEY` and `NETLIFY_BUILD_HOOK_URL`.
- If the repo is ever moved into an organization, the organization's token policy may require admin approval for fine-grained tokens ([PAT policy for organizations](https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization)).

A GitHub App is the stronger long-term option: installation tokens are short-lived and scoped. Move to one if more people use the console.

### 7.2 Path allow-list (enforced in `propose_change` and again in Approve)

Normalise first: reject absolute paths, `..`, backslashes, empty segments, NUL bytes, URL-encoded separators and non-ASCII look-alikes. **Refuse any uppercase letter in a folder segment** (folder names are lowercase, `CLAUDE.md`; Vera P2-5, T-PATH-2 `SITE/APP/x.js`), so two spellings of one folder can't collide on a case-insensitive checkout; file names may keep case (`README.md`). Then compare lower-cased. A path is writable only if it matches the left column **and** nothing in the right column. Folder rules (`dir/**`) match the folder and everything under it; file-name rules match at any depth.

| Allowed to write | Never allowed |
|---|---|
| `site/app/**` and `docs/**`, each minus the never-allowed paths on the right. Nothing else: `supabase/**`, `netlify/**`, `console-site/**`, `tests/**` (Vera P2-1), `site/index.html` and `site/assets/**` (public claims under content integrity; no agent owns them in the console, Vera P2 ruling c) and the repo root are not in this column at all (A41, A42) | **Console code, CSS included (A41, V6):** `console-site/**` (every file, its `netlify.toml` and vendored libraries included), `netlify/functions-console/**`, `netlify/lib/console/**` (including `policy.mjs`), `site/console/**` (no console page may reappear on the main origin), `netlify/functions/console*` (the main site serves no console function). **Auth code and the sign-in path (N5, A43a, Vera P2-3):** `netlify/lib/auth/**`, `site/app/js/auth/**`, `site/app/auth/**`, `site/app/reset/**`, `site/app/login/**`, `site/app/signup/**`, `site/app/forgot/**`, and the page scripts `site/app/js/pages/{login,signup,forgot,reset,callback}.*` (by file stem, any extension, any letter case): one line in `login.mjs` could read the password field and send it out with a top-level navigation, which the CSP doesn't restrict. **Service worker and vendored code (A52, V6):** `site/app/sw.js`, and every `vendor/` folder at any depth anywhere in the repo (`**/vendor/**`, e.g. `site/app/vendor/**`, `site/assets/vendor/**`; `policy.mjs` is wider than `site/` on purpose), plus the file that registers the service worker: the whole folder `site/app/js/core/**` (ADR 0003 §7), and `site/push/**` (review §19.2 c). **Database (A42):** `supabase/**` (migrations, tests, seed, `config.toml`). **Documents agents or the owner act on (A43b):** `docs/decisions.md`, `docs/security/**`, `docs/api/**`, `docs/auth/**`, `docs/adr/**`, `docs/qa/**`, `docs/deployment-netlify.md`, `docs/04-agent-console.md`, `docs/03-architecture.md`, `docs/expert-roster.md`, `docs/chore-app-agent-build-plan.md` (the numbered rules agents follow), `docs/design/flows/auth.md` (the `safeNext` and console-screen rules the auth code is built from) (D4, A43's reasoning), `docs/agent-brains.md` (loaded into every agent's system prompt as its persona) and `docs/hearthlist-product-document.md` (the product source of truth, which must change together with `site/index.html` and `netlify/lib/system-prompt.mjs`, neither of them console-writable) (Vera P2-6). **Agents:** `.claude/**` (agents can't edit their own prompts), `knowledge/**`, `CLAUDE.md` at any depth (Claude Code reads nested ones). **All test code (Vera P2-1):** `tests/**`. Test code isn't sandboxed: `npm test` and the local runner execute it on the owner's machine and in every Claude Code session, with that user's files and credentials, so one buried line in an approved test is code execution (A41's reasoning). **Hidden paths:** any path segment starting with `.` (covers `.env*`, `.github/**`, `.claude/**`, `.gitignore`, `.mcp.json`). **Platform and dependencies:** `netlify.toml`, `_headers` and `_redirects` at any depth, `package.json`, `package-lock.json`, `.github/**`. **Secrets:** `.env*`, anything matching `*secret*`, `*.pem`, `*.key` |

The right column also covers paths the left column already leaves out, on purpose: if the allowed column is ever widened, the never-allowed paths stay closed.

**Service worker (A52).** A service worker controls every request from every page under `/app/`, including the denied `/app/auth/**` and `/app/reset/**` pages and the denied auth module, and it outlives a revert until the browser's next update check. A vendored library (pinned `supabase-js`) is the auth client itself, and a minified diff can't be reviewed (A41's argument). So:
- `site/app/sw.js` and every `vendor/` folder (any depth, `site/` included) are never writable.
- The **only** `navigator.serviceWorker.register(...)` call in the app lives in a never-writable file: `site/app/js/core/register-sw.mjs` (ADR 0003 §7), and the whole `site/app/js/core/**` folder is in the right column and in `policy.mjs`. No other app file may register a worker, because any app script could register a **different** file with `scope: "/app/"`.
- `site/push/**` (the OneSignal worker) is never writable (review §19.2 c).
- §7.3 refuses `serviceWorker`, `importScripts` and `respondWith` anywhere under `site/`, so a proposal can't add a second registration or pull code into a worker from an allowed path.
- `site/app/manifest.webmanifest` stays writable: its `start_url` and `scope` must be same-origin anyway (Vera §18.3).

Changes to the never-allowed paths still have owners (agent-console-engineer for the console, supabase-auth-engineer for the auth paths and `docs/auth/**`, data-auth-engineer for `supabase/**`, netlify-engineer for Netlify config, agent-builder for `.claude/**` and `knowledge/**`, the orchestrator for `docs/decisions.md`, security-expert for `docs/security/**`, qa-engineer for `docs/qa/**`). They are made in a Claude Code session, reviewed by security-expert and committed by the owner, never proposed through the console. Every migration already needs security-expert's review, so a console path for `supabase/**` would add risk and save nothing (A42).

Per-agent narrowing: each agent may write only to its own area **within** the allowed column (e.g. mobile-pwa-expert → `site/app/**` minus the auth and sign-in paths, `site/app/css/**` and `site/app/js/data/**`; orchestrator → `docs/**` minus the never-allowed documents, `docs/design/**` and `docs/repair/**`). Nine agents (qa-engineer, data-auth-engineer, supabase-auth-engineer, security-expert, agent-builder, api-integration-expert, netlify-engineer, agent-console-engineer, home-repair-expert) then have no console write area at all; their work goes through Claude Code. Keep the map in `netlify/lib/console/policy.mjs`, which is itself never-allowed. It follows the ownership map (with Iris's carve-outs from D14).

Read allow-list (for `list_files` and `read_file`): the whole repo except `.env*`, `*secret*`, `*.pem`, `*.key`. Agents may read what they can't write.

### 7.3 Content checks

- At most 20 files and 200 KB of new content per proposal; valid UTF-8 text only (no NUL, no binaries).
- **No hidden characters (Vera P2-14, P2-17, Trojan Source).** New content, the title and the summary must not contain any character the page flags as hidden, except tab, LF and CR: C0 and C1 controls (U+0085 included), U+2028 and U+2029 (JavaScript line terminators: code after one inside a `//` comment runs), bidi controls, isolates and marks, zero-width and invisible characters, and the tag block U+E0000 to U+E007F (full list in `docs/api/console.md`). They make the diff the owner reads differ from what the code does. A test keeps the server set a superset of the page's. The plain reason never quotes the text. The title and summary also get the secret scan below.
- Reject content matching secret patterns (`secrets-management`): `sk-ant-`, `github_pat_`, `ghp_`, `AKIA[0-9A-Z]{16}`, `-----BEGIN [A-Z ]*PRIVATE KEY-----`, `sk_live_`, `rk_live_`, `whsec_`, `sb_secret_` (anywhere), and JWTs whose payload has `"role":"service_role"`. Also reject a full publishable key value (`sb_publishable_` followed by 20 or more key characters): the public config is served by functions from env vars, so no writable file needs one (Vera §13). False positives are acceptable.
- Reject changes that add `ANTHROPIC_API_KEY`, `process.env` reads or `fetch("https://api.anthropic.com` to anything under `site/` (front-end code must never call Claude or hold keys; `CLAUDE.md` rule).
- **Service worker (A52).** Reject any proposed file under `site/`, of any type (`.js`, `.mjs`, `.html`, `.json`, `.md`, …), whose new content contains the bare tokens `serviceWorker`, `importScripts` or `respondWith` in any form, comments and strings included (A52b, review §19.3: `navigator.serviceWorker?.register`, aliases and a fetch-only worker got past the earlier pattern). Case-insensitive substring match on the new content; checked in `propose_change` and again in Approve (422 `policy_denied`). False positives (a doc page under `site/` that mentions either string) are acceptable: such a change goes through a Claude Code session. Test T-PATH-3.
- The earlier regex screen for `supabase/migrations/**` (`profiles`, `role`, `grant`, `security definer`, …) is **removed**: a regex can't see dynamic SQL, `disable row level security`, a view over a protected table or a new table without RLS, so it never met V6 on its own (A42). `supabase/**` is now simply never writable (§7.2).

### 7.4 No secrets in the browser

The console page gets the public Supabase project URL and publishable key (from `GET /api/console/config`), the signed-in owner's own Supabase session (kept in that tab's `sessionStorage` on the console origin, never on the main origin), agent metadata, chat text, and proposal diffs. The Claude key, GitHub token and build hook URL stay in the console site's function env vars. No Supabase secret or `service_role` key exists anywhere (D11). Proposal diffs could themselves contain secrets an agent read; the content checks in 7.3 apply to what is **displayed** too.

### 7.5 Rate and spend limits

| Limit | Where |
|---|---|
| Sign-in and MFA | Supabase Auth's own limits: 30 requests per 5 min per IP on sign-up, recovery and OTP; MFA verify 15/min per IP (fixed); CAPTCHA before public launch ([Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), via Vera's review §9). No console login function |
| Run: 5 per 60 s | `config.rateLimit` on `console-run` (platform rule 1 of 2 on the console site, [deployment-netlify.md](deployment-netlify.md) §6) |
| Chat: 20 per 60 s | `config.rateLimit` on `console-chat` (platform rule 2 of 2) |
| Approve: 10 per hour | in-code counter in Blobs (`console-counters`), checked after the guard |
| Job polling | no platform rule (a 3 s poll is 20 requests a minute); an in-code counter if needed |
| Claude spend | A monthly **spend limit** in the Claude Console for the console's own key. The API returns 429 with `retry-after` on rate limits, and a 429 without `retry-after` when the spend limit is reached ([Claude rate limits](https://platform.claude.com/docs/en/api/rate-limits)) |
| GitHub | 5,000 REST requests/hour for a user token. Secondary limits: about **80 content-generating requests/min and 500/hour**, which returns 403/429 when exceeded ([GitHub REST rate limits](https://docs.github.com/rest/using-the-rest-api/rate-limits-for-the-rest-api)). One Approve is about 5 requests, well within limits |

## 8. Long agent jobs within Netlify's limits

| Situation | Mechanism | Limit |
|---|---|---|
| Normal chat turn, a few tool calls | Streaming sync function | 60 s, 20 MB |
| Multi-step task ("add the quotes screen and its tests, then propose") | **Background function** `console-run` | 15 min |
| Clean-up (expired resume states, old job events) | On read, plus a bounded sweep on every authenticated console request (no scheduled function: it would sit outside `requireConsoleAdmin`, Vera P2 ruling f) | 20 deletions per request |

Background job pattern:

1. The browser generates a UUID v4 `jobId` and calls `POST /api/console/run { jobId, agent, messages }` → `202`. The guard runs inside the background invocation, after the 202, so a denied run writes nothing.
2. The job's first event is `start`. If the page sees no event within about 10 s, it shows "The run couldn't start: sign in again" and may call `GET /api/console/agents` to learn why (401/403/404 there explain it; see step 7).
3. The background function runs the tool loop with non-streaming or internally streamed Messages API calls. After each step it writes an event to Blobs `console-jobs` under its own key, `"{jobId}/{seq:0000}"`, e.g. `{ type: "start" | "text" | "tool" | "proposal" | "progress" | "done" | "error", data, at }`. Separate keys avoid one growing value and write races; each stays far below the 5 MB value limit.
4. The browser polls `GET /api/console/jobs/{jobId}?after={seq}` every 3 s (Netlify Free plan invocations, decision D5) and reads with `consistency: "strong"` so new events appear right away.
5. Budget inside the job: stop at 12 minutes, write a `done` event with `resumable: true` and let the owner resume. Never exceed 15 minutes.
6. Make the job idempotent: on start, if event `0000` already exists for the `jobId`, answer 409 and run nothing. **A duplicate POST must not end a live run (Iris P5-1):** the second invocation writes `error: interrupted` only when the job has no terminal event **and** no event for 2 minutes (a crashed invocation that Netlify retried). A live run writes a `progress` `{ step: "working" }` heartbeat when it wrote nothing for a minute (long thinking), so it never looks stale. A job with no event for 16 minutes can't be alive (15-minute limit): the next poll closes it with `error: interrupted`.
7. **The 202 comes before the guard (Iris P5-2).** Netlify answers `202` the moment the request arrives; the guard runs inside the background invocation. A refused run (signed out, MFA, wrong role, disabled console) therefore still shows `202` and writes no event at all. The page treats "no `start` event within about 10 s" as "couldn't start: sign in again" (it can call `GET /api/console/agents` to see the reason).
8. **Retention (Vera P2-8).** Each job and each resume state gets an expiry entry in an index (`x/{expiresAt}_{job|state}_{id}`): a job expires 24 h after its start or 1 h after its terminal event; a resume state 24 h after it was saved, and is deleted as soon as the run it started finishes with `done`. Expired data is deleted on read (`loadState`, `GET /api/console/jobs/:id`, which then answers 410 `gone`), and every authenticated console request first sweeps up to 20 expired keys, oldest first. Proposals and the audit log are kept (no deletion in v1).

Sources: [Background functions](https://docs.netlify.com/build/functions/background-functions/), [Functions configuration](https://docs.netlify.com/build/functions/configuration/), [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/).

## 9. Claude API notes for whoever builds this

- Default model `claude-opus-5-5` (`CLAUDE.md`). Claude's model overview recommends starting with Opus 5.5 for most workloads ([Models overview](https://platform.claude.com/docs/en/about-claude/models/overview)). Per-agent `model` overrides follow section 3.
- Use the official `@anthropic-ai/sdk` (already in `package.json`) server-side only.
- Streaming uses server-sent events: `message_start`, content block start/delta/stop, `message_delta`, `message_stop` ([Streaming](https://platform.claude.com/docs/en/build-with-claude/streaming)). The existing `chat.mjs` already handles this.
- Keep the system prompt plus agent body stable between turns and mark it for prompt caching, as `chat.mjs` does, to cut cost on long chats.
- Tool definitions: `name`, `description`, `input_schema` (JSON Schema); `strict: true` for guaranteed-valid inputs ([Tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview); [Messages API](https://platform.claude.com/docs/en/api/messages)).

## 10. Build checklist (for the agent that builds the console)

- [ ] `netlify/lib/console/{policy,github,agents,proposals,respond}.mjs` with unit tests; the auth check is Iris's `requireConsoleAdmin` from `netlify/lib/auth/` (no `netlify/lib/console/auth.mjs`)
- [ ] Functions in section 2, in `netlify/functions-console/`, each with `config.path` and `rateLimit` where listed; each exported as `requireConsoleAdmin(handler)` (Approve: `{ approve: true }`), except the config function, exported as `publicRoute(handler)` (T-GUARD-1, T-GUARD-2)
- [ ] Every function response carries the §2.2 headers (A50); a test per function and status
- [ ] Proposals immutable, Approve hash-checked (§6.2, §6.4); T-APPROVE-HASH
- [ ] `policy.mjs` denies `site/app/sw.js`, `site/**/vendor/**`, the service-worker registration file, `docs/chore-app-agent-build-plan.md` and `docs/design/flows/auth.md`; the §7.3 `serviceWorker.register` / `importScripts(` check (T-PATH-3, A52, D4)
- [ ] Guard deny tests for the console: `sub` not in `CONSOLE_ADMIN_USER_IDS` → 403; list unset or empty → 403 for a valid `super_admin`; primary `amr` `oauth` → 403 (T-OAUTH-5); `Sec-Fetch-Site` `cross-site`/`same-site` → 403 on every method, `none` → 403 on `POST`, absent → Origin rule (T-FETCH-1)
- [ ] Main site and console site both have **Stop auto publishing off** (D23; netlify-engineer)
- [ ] Console deployed as its own Netlify site from `console-site/` (netlify-engineer); `CONSOLE_ENABLED` set only there, production context only; canonical host check in the guard (T-KILL-3)
- [ ] Pages `/`, `/login/`, `/forgot/`, `/reset/` in `console-site/` (flows from ux-designer-apple-hig, visuals from ui-designer-apple-liquid-glass): sign-in, MFA challenge, recovery (§2), the Approve step-up; keyboard-accessible, visible focus, diff view with text (not colour alone) for added/removed lines
- [ ] Env vars on the console site, **production context only** for the secrets: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ANTHROPIC_API_KEY` (its own key and spend limit), `CONSOLE_ENABLED`, `GITHUB_TOKEN` (D28), `CONSOLE_GITHUB_REPO` and `CONSOLE_GITHUB_BRANCH` (optional, not secret), `NETLIFY_BUILD_HOOK_URL` (optional), **`CONSOLE_ADMIN_USER_IDS`** (required, A33 adopted: comma-separated `super_admin` UUIDs, Production context only, set only by the owner, not secret but integrity matters; unset or empty means every console function except `GET /api/console/config` returns 403, so the console is closed until the owner sets it); `NPM_FLAGS=--ignore-scripts`; documented in `docs/deployment-netlify.md` §3.3 (T-ENV-1). `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET` are removed; no Supabase secret key on either site
- [ ] Security tests from [05-testing-and-accessibility.md](05-testing-and-accessibility.md) section 4, Vera's review §15 and §17.6 pass (T-TOK, T-MFA incl. T-MFA-5, T-SESS, T-CSRF, T-KILL-2/3, T-OAUTH-4, T-OAUTH-5, T-FETCH-1, T-LEAK, T-APPROVE-HASH, T-PATH-2, T-PATH-3, T-ENV-1, T-GUARD-1/2); security-expert lifts the production veto (V1-V9)
- [ ] Owner creates the fine-grained token (nobody else sees it), creates the dedicated console account in the Supabase dashboard, completes one password reset from the console origin, enrols TOTP plus a second authenticator, then runs Ada's guarded promotion block (A32, Q9, Q13), then sets `CONSOLE_ADMIN_USER_IDS` to that account's UUID on the console site and redeploys (A33). The console account's address is not a Google account and is never used with Google sign-in (A53)

## Not yet verified

- **First real run:** that the Messages API accepts the `propose_change` strict schema with `content: { anyOf: [{ type: "string" }, { type: "null" }] }` (Rafa P6-1; the mock doesn't validate schemas). If it is refused (400 `invalid_request_error`, shown as `config`), switch delete to `content: ""` with a plain `type: "string"`.
- Whether the SDK 1.17.0 stream yields events (thinking deltas) during long adaptive thinking, which is what the run's 60 s heartbeat relies on; without them a long silent round still finishes, but a duplicate POST during it could write `interrupted` after 2 minutes.
- Whether the SDK's `timeout` (25 s on chat) bounds a whole streamed round or only the wait for response headers; the 55 s abort covers the rest either way.

- Where Netlify places `included_files` relative to a function at run time (the console now reads agent files from the bundle, §3).
- How two Netlify sites deploy from one repo with no build step, the `ignore` command's semantics (does an Approve rebuild the console? does a manual "Trigger deploy" get skipped? T-KILL-2), and the Free-plan cost of the second site (netlify-engineer).
- Whether a function invoked on an old deploy's permalink sees that deploy's env snapshot, and that `req.url` carries the requested host there (T-KILL-3). The canonical host rule stays either way.
- `@netlify/blobs` 11.1.12 declares `onlyIfNew` and `onlyIfMatch` (type definitions, read 2026-12-08); their behaviour on hosted Blobs and in `netlify dev` is unverified. Immutability also rests on the single writer module and its static test.
- Supabase MFA details settled only by tests: whether `mfa.verify()` refreshes the `totp` timestamp on an `aal2` session (T-MFA-2), whether a second factor can be enrolled from `aal1` (T-MFA-4), whether `updateUser({ password })` is refused at `aal1` for an account with a factor (T-MFA-5), and whether a `security definer` function can read `auth.sessions` on hosted Supabase (T-SESS-1).
- Whether Netlify's sensitive-variable policy for fork pull requests exists on Free (A48).
- The `config.rateLimit` maximum `windowSize` and how limits count across function instances.
- Claude docs URLs were checked through search excerpts. Page paths may move; the model IDs come from the Claude docs and this repo's `CLAUDE.md`.

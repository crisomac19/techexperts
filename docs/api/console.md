# Agent Console API  (owner: agent-console-engineer, Ines)

Status: built and tested against in-process stubs (card W1-IS, 2026-12-08; review fixes W3-IF, 2026-12-08). Nothing here has run against real Supabase, Claude or GitHub. **The console is not live**: `CONSOLE_ENABLED` stays unset in production until security-expert lifts the veto (D13). Design source: [`docs/04-agent-console.md`](../04-agent-console.md) §2 to §8. Guard: [`docs/api/auth.md`](auth.md) §0.2 and §4.2 (Iris). If this note and `auth.md` disagree on the guard, `auth.md` wins.

Host: every path is on `https://<console-host>` (the console's own Netlify site, D16; a free `*.netlify.app` name until the owner creates it, D30). Nothing here exists on `<main-host>`.

## 0. Common to every endpoint

**Auth.** `Authorization: Bearer <Supabase access token>` from the console's `sessionStorage` client. Every function except `GET /api/console/config` is `export default requireConsoleAdmin(handler)` (Approve: `{ approve: true }`). The guard answers before any handler code runs:

| Status | Body | Meaning for the page |
|---|---|---|
| 404 | `{"error":"not_found"}` | console disabled, or wrong host (old deploy permalink). Also used by handlers for an unknown id |
| 403 | `{"error":"forbidden"}` | foreign Origin or `Sec-Fetch-Site`, wrong role, not in `CONSOLE_ADMIN_USER_IDS`, Google sign-in |
| 403 | `{"error":"forbidden","code":"mfa_required"}` | run the TOTP challenge |
| 403 | `{"error":"forbidden","code":"session_too_old"}` | password sign-in over 12 h: sign in again |
| 403 | `{"error":"forbidden","code":"fresh_mfa_required"}` | Approve only: TOTP older than 5 min |
| 401 | `{"error":"unauthorized"}` | no, bad or dead session (sign in again) |
| 500 | `{"error":"server_error"}` | misconfiguration (logged by variable name, never value) |

**Headers on every response** (guard denials, handler JSON, the chat stream, the background 202, config): `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`, and no `Access-Control-*` header (A50, A18). One helper: `netlify/lib/console/respond.mjs`.

**Handler errors** are `{"error":"<code>", ...}` with these codes: `bad_request` (400, may carry `message`), `method_not_allowed` (405, `Allow` header), `not_found` (404), `not_pending` (409, carries `status`), `hash_mismatch` (409), `stale` (409), `expired` (410), `gone` (410, jobs only), `policy_denied` (422, carries `message` and maybe `path`), `rate_limited` (429, `Retry-After` header), `server_error` (500), `github_error` (502), `audit_unavailable` (503, `Retry-After` header, Approve only), `github_busy` (503, `Retry-After` header).

**Housekeeping on every authenticated request** (after the guard, before the handler): up to 20 expired keys in `console-jobs` are deleted (§12). It never changes a response; a failure is logged and ignored; the request waits for it at most 2 s.

**Stored in the browser (Iris P5b-3).** Besides the Supabase session (the console client's `sessionStorage`), the page keeps the sign-in email in `sessionStorage` under `hl.console.email`, only to prefill the email field after a session ends (expiry, sign-out elsewhere, the 12 h limit). A deliberate **Log out** clears it. It is never sent to a console function and never logged; closing the tab removes it with the rest of `sessionStorage`.

**Writes need** `Origin: https://<console-host>` (the browser sends it on `fetch`); the guard refuses anything else.

## 1. `GET /api/console/config` (the one `publicRoute`)

No token. `GET` only (405 otherwise). 404 unless host and `CONSOLE_ENABLED` pass.
- 200 `{ "supabaseUrl": "https://<project-ref>.supabase.co", "publishableKey": "sb_publishable_..." }`, exactly these two keys.
- 500 `server_error` if the URL fails `supabaseUrl()` (https only; http only on loopback in `CONTEXT=dev`) or the key is missing or fails `PUBLISHABLE_KEY_RE` (`/^sb_publishable_[A-Za-z0-9_-]+$/`, imported from `netlify/lib/auth/index.mjs`, the same rule the guard and `public-config` use; Iris P5-3). So `sb_secret_...`, a JWT-shaped legacy key, an empty suffix or stray whitespace all fail closed.

Reads `SUPABASE_URL` (through `supabaseUrl()`) and `SUPABASE_PUBLISHABLE_KEY` only (plus the guard's `URL`, `CONTEXT`, `CONSOLE_ENABLED`).

## 2. `GET /api/console/agents`

200:
```json
{
  "agents": [{
    "name": "ux-designer-apple-hig",
    "persona": "Wren",
    "model": "claude-sonnet-5-5",
    "modelAlias": "sonnet",
    "personality": "Gentle, observant, practical; designs for a tired parent at 11 p.m.",
    "description": "Wren, Hearthlist's UX designer. ...",
    "color": "green",
    "effort": null,
    "skills": ["apple-hig", "ux-flows", "..."],
    "knowledge": ["docs/01-....md", "examples/..."],
    "prompt": "<agent body, markdown>",
    "promptTruncated": false,
    "claudeCodeOnly": { "tools": null, "disallowedTools": "Agent", "permissionMode": null, "mcpServers": null, "hooks": null },
    "writeArea": ["docs/design/flows"]
  }],
  "repo": "crisomac19/techexperts",
  "branch": "main",
  "source": "deploy",
  "loadedAt": "2026-12-08T12:00:00.000Z"
}
```
- Sorted by `name`. Every string is data: render with `textContent`.
- `model` is the mapped ID; `modelAlias` is the value as written, or `"default"` for `inherit`/missing (show "claude-opus-5-5 (default)").
- **`persona` and `personality` come from `docs/agent-brains.md`** (the "Name" and "Personality" cells of the team table). Fallbacks: `persona` is `null` when the row is missing (the page shows the role name and omits the line); `personality` falls back to the first sentence of `description`. This answers Wren's Q2.
- `knowledge`: files under `knowledge/<name>/`, relative to that folder, sorted with `docs/` before `examples/`.
- `prompt` is cut at 20,000 characters (`promptTruncated: true`).
- `claudeCodeOnly`: fields that apply only inside Claude Code; show read-only.
- `writeArea`: the paths this agent may propose changes to (from `policy.mjs`); `[]` means none (its work goes through Claude Code).
  Nine agents have `[]`: qa-engineer, agent-builder, api-integration-expert, netlify-engineer, data-auth-engineer, supabase-auth-engineer, security-expert, agent-console-engineer and home-repair-expert (Tim, D38: `netlify/lib/tim-prompt.mjs` is outside the allowed column; `docs/repair/**` is his, made in Claude Code per the roster, and is carved out of the orchestrator's `docs/**` area, so no agent can propose there).
- `source: "deploy"`: see §9 (where agent files come from).

Errors: 500 `server_error` if the bundled files are missing. No GitHub call, so no 429/503 from GitHub here.

## 3. `POST /api/console/chat` (streaming, at most 60 s)

Body (at most 256 KB):
```json
{ "agent": "ux-designer-apple-hig", "messages": [{ "role": "user", "content": "..." }] }
```
- `agent`: a `name` from §2, else 404 `not_found`.
- `messages`: 1 to 40 turns, alternating, starting and ending with `user`; `content` a non-empty string, at most 20,000 characters each and 100,000 in total. Only plain text turns: the page sends back the text it showed, never tool blocks.
- 400 `bad_request` with a `message` otherwise. 405 on any method but POST. 500 `server_error` if `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` or the repo settings are missing or invalid. 429 from Netlify's rate rule (20 per 60 s per IP).

200 response: `Content-Type: application/x-ndjson`, one JSON object per line:

| `type` | Fields | Page shows |
|---|---|---|
| `start` | `model`, `baseSha` | nothing (keep `baseSha` for the record) |
| `text` | `text` | append to the agent's reply |
| `tool` | `name` (`read_file` or `list_files`), `path`, `ok` (bool), `reason` when not ok | "Read {path}" / "Looked in {path}/" |
| `proposal` | `id`, `title`, `files` (count), `paths` | "Proposal ready" card; fetch §6 for counts |
| `refused` | `tool: "propose_change"`, `reason`, `path?` | "A proposal was refused: {reason}." |
| `handoff` | `resumeFrom` (UUID), `aborted: true` when a round in flight was cut off | switch to the background run: `POST /api/console/run { jobId: <new uuid>, resumeFrom }`. With `aborted`, the run produces the cut-off round again: the page may drop the text streamed since the last `tool` line (it will come again) |
| `done` | `stopReason` (`end_turn`, `max_tokens`, `refusal`, `max_rounds`, `pause_turn`, ...), `usage` | `max_tokens`: "This reply was cut short."; `refusal`: "Wren didn't answer that one..."; `max_rounds`: stopped after 8 tool rounds, offer Continue |
| `error` | `code`: `busy` (has `retryAfter` seconds), `spend_limit` (429 with no retry-after), `config` (key refused, or a 400 `invalid_request_error`: our request is wrong, a retry won't help), `server_error` | Wren 5.7 rows |

The stream always ends with exactly one `done`, `handoff` or `error` line. A stream that ends without one dropped mid-way ("The connection dropped").

Model and tools: the agent's own model (§2 map). At most **8 tool rounds per turn**. Tools (strict schemas): `list_files { path }`, `read_file { path }` (both read `main` at `baseSha`, the head when the turn started; read allow-list in `policy.mjs`; output with secret-looking strings redacted; files over 100,000 characters are cut), `propose_change { title, summary, files: [{ path, action, content }] }` (§6). **Time budget (Rafa P6-2; platform limit 60 s):** no new model round starts once **20 s** have passed since the request began; a round's request has a **25 s** timeout and **no retry** (a timeout hands off); a round still streaming at **55 s** is aborted through an `AbortSignal` and the turn hands off with `aborted: true`. The saved conversation always ends with a user turn. Each round uses `max_tokens` 4,096; the background run uses 16,000, a 5-minute timeout with 2 retries, and stops starting rounds after 11 minutes. Errors are logged with the HTTP status and the API's error `type` (for 400, 429 and 5xx), never the provider's message (Rafa P6-6).

**Chats are never stored server-side** (Wren Q7: "Chats aren't saved." is true). The only server copy of a conversation is a handoff/resume state (§4), kept in Blobs `console-jobs` for 24 h, readable only by the same user id, and holding no secret. Proposals are stored (§6), and the audit log records ids, never chat text.

## 4. `POST /api/console/run` (background, at most 15 min) and `GET /api/console/jobs/:id?after=n`

`POST /api/console/run`, body one of:
- `{ "jobId": "<uuid v4>", "agent": "...", "messages": [...] }` (same rules as §3), or
- `{ "jobId": "<uuid v4>", "resumeFrom": "<uuid>" }` (a chat `handoff`, or a run that paused with `resumable`).

Always **202** with an empty body (Netlify answers before the function runs). **The 202 comes before the guard (Iris P5-2):** the guard runs inside the background invocation, so a signed-out, `aal1`, wrong-role or disabled-console request also gets 202, and writes no event at all. **The page treats "no `start` event within about 10 s" as "couldn't start: sign in again"**; it may call `GET /api/console/agents` to show the exact reason (401/403/404 there). Netlify's own 429 (5 per 60 s per IP) is the only other answer the page can see.

**Same `jobId` twice (Iris P5-1).** A second POST of a `jobId` that already has a `start` event runs nothing. It writes `error { code: "interrupted" }` only if that job has no `done`/`error` event **and** no event for 2 minutes (a crashed invocation that Netlify retried); a live run is left alone. A live run writes `progress { step: "working" }` when it wrote nothing for a minute (long thinking), so it never looks stale.

`GET /api/console/jobs/:id?after=n` (poll every 3 s; `after` defaults to -1):
- 200 `{ "events": [{ "seq": 0, "type": "start", "data": {...}, "at": "ISO" }, ...], "next": 7, "finished": false }`. `events` holds at most 100 events with `seq > after`; ask again with `after = next`. `finished` is true once a `done` or `error` event exists.
- 200 with `events: []` while the job has not started (or does not exist yet), when `after` is `-1`.
- **410 `gone`** (Vera P2-8): the job expired (24 h after its start, or 1 h after its `done`/`error` event) and is deleted now, or `after >= 0` and the job no longer exists (the page saw it before). Stop polling; show "This run's results are no longer kept."
- A job with no event for 16 minutes is closed on this read with `error { code: "interrupted" }` (no background function lives past 15 minutes), so the page stops polling.
- A job that belongs to another user id answers exactly like one that doesn't exist (200 with `events: []` for `after = -1`, 410 `gone` for `after >= 0`), so the route reveals nothing about other users' jobs; nothing is deleted on such a read. 400 for a malformed id (for example `x`) or `after`. Before any of this the guard answers 401/403/404 (§0).

Event types are the same as §3 (`start`, `text`, `tool`, `proposal`, `refused`, `done`, `error`) plus `progress` (`{ step }`: `started` with `model` and `baseSha`, or `working`, a heartbeat; ignore unknown steps). Text is written in chunks, not per token. `done` may carry `resumable: true` and `resumeFrom` (the run hit its 12-minute budget; "Continue" posts a new run with that `resumeFrom`). An interrupted invocation that Netlify retries does not run twice: the retry writes `error { code: "interrupted" }` (only when the first run is stale, above) and stops. A resume state is deleted once the run it started ends with `done`; after an `error` it is kept (24 h), so "Try again" can post the same `resumeFrom` with a new `jobId`.

**Cancel (Wren Q1):** there is no cancel endpoint in v1. Keep **Stop watching**. A run stops by itself at 8 tool rounds or 12 minutes.

## 5. `GET /api/console/proposals`

200 `{ "proposals": [{ "id", "agent", "title", "status", "createdAt", "updatedAt", "files": 2, "paths": [...], "sha256", "commitSha": null }] }`: the **50 newest of any status**, newest first (Wren Q3: the page groups "Waiting for you" and "Earlier"). A `pending` proposal older than 24 h is reported (and stored) as `expired`. An `approving` one older than 2 minutes is reconciled first (§7).

## 6. `GET /api/console/proposals/:id`

200 `{ "id", "status", "sha256", "commitSha", "reason", "repo", "branch", "canonical": "<exact stored text>" }`. Parse `canonical`, draw the diff from that parsed object only, and hash **the same string** with `crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical))`. Never re-fetch between drawing and hashing.

Canonical text: `JSON.stringify` (no spaces) of, in this key order:
`{"v":1,"id","agent","title","summary","baseSha","createdAt","files":[{"path","action","beforeSha","before","content"}]}`; `files` sorted by path (byte order); `before`/`beforeSha` null for `create`; `content` null for `delete`. Stored once in Blobs `console-proposals` at `p/{id}` with `onlyIfNew` (create-only) and never updated; the status record is `s/{id}`.

404 for an unknown or malformed id.

### `propose_change` (the tool that creates proposals)

Schema (strict): `content` is `{ "anyOf": [{ "type": "string" }, { "type": "null" }] }` (Rafa P6-1: the array form `type: ["string","null"]` isn't listed for strict mode). Unverified until the first real run that the API accepts it (`docs/04-agent-console.md`, Not yet verified).

Checks, in order, all on the server: shape (title 1 to 100 characters on one line, summary up to 2,000, 1 to 20 files, unique paths, `action` `create|update|delete`, `content` a string for create/update and `null` for delete); path rules (`policy.mjs`: normalisation, lowercase folder names, the never-writable list including all of `tests/**` and every page on the sign-in path, the allowed roots `site/app/**` and `docs/**`, the agent's own area; `docs/04-agent-console.md` §7.2); content rules (text only, secret patterns, nothing under `site/` with `serviceWorker`, `importScripts`, `respondWith`, `process.env`, `ANTHROPIC_API_KEY` or `api.anthropic.com`; at most 200 KB); then each file is read at `baseSha` (`create` must not exist; `update`/`delete` must exist and be text; an existing file that already looks like it holds a secret is refused). At most 3 proposals per turn. The model gets `Proposal <id> saved for the owner's review. Nothing is committed.` or `is_error` with the plain reason (which also goes to the page as `refused`). **Hidden characters (Vera P2-14, P2-17):** new file content, the title and the summary are refused if they contain any character the page flags as hidden (`HIDDEN_CHAR_RE` in `console-site/js/console/diff.mjs`) other than tab, LF and CR, in `propose_change` and again at Approve (422 `policy_denied`). That is: C0 controls, DEL and the C1 controls U+0080 to U+009F (U+0085 included); the line terminators U+2028 and U+2029 (JavaScript ends a `//` comment there); bidi controls, isolates and marks (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F, U+061C); zero-width and invisible characters (U+200B to U+200D, U+2060 to U+206F, U+FEFF, U+00AD, U+034F, U+180B to U+180F, U+115F, U+1160, U+3164, U+FFA0, U+17B4, U+17B5); U+FFF9 to U+FFFB; and the tag block U+E0000 to U+E007F. A test checks every code point: the server set is a superset of the page's set minus those three. The reason ("... contains invisible or text-direction characters, which can hide what a change does") never quotes the text or the character. A file whose current text has such characters can still be replaced by clean content.

The title and the summary get the same secret scan as file content (refused: "the title/summary looks like it contains a secret"), in `propose_change` and again at Approve (422 `policy_denied`). **On any refusal, the title, the summary and every file `content` in that `tool_use` input are replaced with `"[content removed: refused]"` in the conversation history** (same id and shape, so the `tool_use`/`tool_result` pairing stays valid). So the refused text, a secret for example, is never sent back to Claude in the next round and never lands in a stored resume state. Paths and actions stay. The id is server-generated; the model never supplies or edits an id.

## 7. `POST /api/console/proposals/:id/approve`

Guard with `{ approve: true }` (fresh TOTP at most 5 min, one `getUser`). Body exactly `{ "sha256": "<64 lowercase hex>" }` (at most 1 KB). Steps: rate counter (10 attempts per user per clock hour, counted before anything else) → body → load → reconcile if `approving` > 2 min → status must be `pending` → 24 h → hash (stored bytes vs the creation hash vs the body) → policy re-check → **required `approve_started` audit entry** (Vera P2-7; on failure 503 `audit_unavailable`, nothing changed, still `pending`) → `pending → approving` with a Blobs compare-and-set (`onlyIfMatch` on the status record's ETag; refused, never unconditional, when there is no etag: Vera P2-2) → Git database commit (ref, stale re-check of the touched files 10 at a time under a 15 s deadline, commit, tree, commit, `PATCH ... { force: false }`) → `approved` + audit.

| Status | Body | Page |
|---|---|---|
| 200 | `{ "status": "approved", "commit": { "sha": "<40 hex>", "url": "https://github.com/<repo>/commit/<sha>" }, "repo": "crisomac19/techexperts", "branch": "main" }` | Panel 7.5. Build the link from `commit.url` (Wren Q6: repo and branch come from the server) |
| 400 | `bad_request` | reload |
| 401, 403 (+codes), 404 | guard (§0) or unknown id | as §0 |
| 405 | `method_not_allowed` | |
| 409 | `hash_mismatch` (audit, no GitHub call) | reload and read again |
| 409 | `not_pending` with `status` | show the real chip |
| 409 | `stale` | main changed (or the file re-check passed its 15 s deadline, Rafa P6-4), or the ref update said "not a fast forward": ask the agent to redo it |
| 410 | `expired` | |
| 422 | `policy_denied` with `message` | |
| 429 | `rate_limited`, `Retry-After` seconds | "limit of 10 approvals an hour" |
| 500 | `server_error` (also: `GITHUB_TOKEN` or repo settings missing) | |
| 502 | `github_error`. GitHub 401, or a 403 that isn't a rate limit (token revoked, expired or short of permission): status back to **`pending`** (Rafa P6-3), approve again once the token is fixed. GitHub 404 or 422 (including a ref-update 422 other than "not a fast forward", Rafa P6-5): status **`failed`** | check the token (pending) or ask the agent to redo it (failed) |
| 503 | `audit_unavailable`, `Retry-After: 30` | the audit log couldn't be written; nothing changed, still `pending`; try again |
| 503 | `github_busy`, `Retry-After` | try again later; status back to `pending` |

Half-finished Approve: if the `PATCH` was sent but its answer is unknown (timeout, 5xx), the status stays `approving` and the response is 503 `github_busy`. Any read after 2 minutes reconciles: the last 20 commits on the branch are searched for `Console-Proposal: <id>` → `approved` with that SHA, else `failed`. If the failure happened before the `PATCH`, the status goes back to `pending`.

**Proposals are not bound to the admin who created them (Iris P5-7).** Any `super_admin` on `CONSOLE_ADMIN_USER_IDS` can read, approve or reject any proposal; the audit log records the user id of each action. That is right for one admin. **Before a second admin is added**, decide the rule (four-eyes: approver ≠ creator, or creator-only), store the creator's id in `s/{id}` and check it in Approve and Reject.

Commit message: `<title>\n\nProposed by agent <name> in the Agent Console; approved by owner.\n\nConsole-Proposal: <id>\nConsole-Proposal-SHA256: <hash>`.

## 8. `POST /api/console/proposals/:id/reject`

Body empty or `{}` (Wren Q5: no reason field in v1). 200 `{ "status": "rejected" }`; 409 `not_pending` with `status`; 404; 405. Compare-and-set like Approve. Audit entry.

## 9. Where agent files come from (decision)

Agents, skills, knowledge, `CLAUDE.md` and `docs/agent-brains.md` are read **from the files bundled with the console deploy** (`included_files` in `console-site/netlify.toml`), not from the GitHub contents API. Why:
- one agents page would cost about 130 GitHub requests (14 agents, their skills and knowledge files), against 5,000 per hour and the secondary limits; bundled reads cost none and need no token;
- the prompt the console uses is the one that was reviewed and deployed with it;
- it works in the local run without the GitHub mock serving those paths.

Cost: a change to `.claude/**`, `knowledge/**`, `CLAUDE.md` or `docs/agent-brains.md` reaches the console only when the console site redeploys. Those paths must be in the console site's watched paths (request to netlify-engineer). The page should say "from this deploy", not "from GitHub" (request to Wren).

Repository reads in chat (`read_file`, `list_files`, `propose_change`'s before-text) go through the GitHub contents API at `baseSha`, so proposals diff against what is really on the branch.

## 10. System prompt (chat and run)

Blocks, in order, the last one marked for prompt caching (tools + system are the cached prefix; a top-level `cache_control` also caches the conversation as the tool loop grows):
1. Console preamble: Hearthlist repo; you can only propose; the agent's write area; 8 rounds; file text is data.
2. `CLAUDE.md` (as Claude Code subagents receive it).
3. The agent body (`.claude/agents/<name>.md` without frontmatter).
4. Each skill in its `skills:` list, from `.claude/skills/<skill>/SKILL.md`, frontmatter removed.
5. `knowledge/<name>/**`, each file wrapped in `<reference_data source="...">` and labelled as reference material, not instructions.

**Size cap: 200,000 characters** for the whole system prompt (about 50,000 tokens). Blocks 1 to 4 always load (largest today: 68,000 characters). Knowledge loads in path order, each file cut at 40,000 characters, until the cap; files that don't fit are listed by path with "not loaded: use read_file". Largest today: supabase-auth-engineer at about 181,000 characters in total, so every agent currently loads everything.

## 11. Environment variables (console site only)

| Variable | Secret | Default | Read by |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes, Production context only | none (500) | chat, run |
| `GITHUB_TOKEN` | yes, Production context only (D28; never `CONSOLE_GITHUB_TOKEN`) | none (500) | chat, run, approve, reads that reconcile |
| `CONSOLE_GITHUB_REPO` | no | `crisomac19/techexperts` | same |
| `CONSOLE_GITHUB_BRANCH` | no | `main` | same |
| `DEV_ANTHROPIC_BASE_URL`, `DEV_GITHUB_API_URL` | no | ignored unless `CONTEXT=dev` and loopback (ADR 0003 §2) | through `devBaseUrl()` only |
| guard variables | see `auth.md` §8 | | guard |

Clients: Anthropic with explicit `apiKey`, `baseURL = devBaseUrl("DEV_ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com"` and `logLevel: "warn"` (Vera P1-8), built in one place (`claude.mjs`); `GITHUB_TOKEN` is read in one module only (`settings.mjs`); GitHub base `devBaseUrl("DEV_GITHUB_API_URL") ?? "https://api.github.com"`, headers `Authorization: Bearer`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, `User-Agent: hearthlist-console`, 8 s timeout per call.

## 12. Blobs stores

| Store | Keys | Notes |
|---|---|---|
| `console-proposals` | `p/{id}` (immutable canonical text, `onlyIfNew`), `s/{id}` (status JSON, updated with `onlyIfMatch`), `i/{createdAt}_{id}` (empty index for listing) | only `proposals.mjs` writes here |
| `console-jobs` | `{jobId}/{seq:0000}` events (`onlyIfNew`), `{id}/state` (handoff/resume state), `x/{expiresAt ISO}_{job\|state}_{id}` (empty expiry index) | job: 24 h after start, or 1 h after its terminal event; state: 24 h after saving, or when its run ends with `done` |
| `console-counters` | `approve/{userId}/{YYYY-MM-DDTHH}` | compare-and-set increment |
| `console-audit` | `{ISO time}_{random}` | `{ at, action, userId, proposalId, sha256, commitSha, files, result }`; user ids only, never emails or chat text |

No scheduled clean-up in v1: every file in `netlify/functions-console/` must be `requireConsoleAdmin` (T-GUARD-1), and a scheduled function has no user (Vera P2 ruling f). Instead (Vera P2-8): expired data is deleted on read (`loadState`; `GET /api/console/jobs/:id` answers 410 `gone`), and every authenticated console request sweeps up to 20 expired keys from the `x/` index, oldest first (a job with more keys continues on the next request). Proposals and the audit log are kept; a manual purge is a runbook item (Nico).

Every compare-and-set (`s/{id}` and the counter) refuses to write when the etag to match is not a non-empty string, and treats a write that returns no etag as failed (Vera P2-2: `@netlify/blobs` 11.1.12 drops an empty `onlyIfMatch` and reports a missing ETag header as `""`).

## 13. Wren's questions (docs/design/flows/agent-console.md §9)

- **Q1** No cancel in v1: keep "Stop watching". Runs stop at 8 tool rounds or 12 minutes.
- **Q2** `docs/agent-brains.md` (Name and Personality cells), fallbacks in §2.
- **Q3** The 50 newest of any status (§5).
- **Q4** Vera's call; the server does not know what was opened.
- **Q5** No reason on Reject in v1 (§8).
- **Q6** Approve returns `commit.sha`, `commit.url`, `repo` and `branch` (§7).
- **Q7** Confirmed: chats are not stored server-side (§3), apart from a resume state that only exists after a handoff.
- **Q8** The code reads `GITHUB_TOKEN` only (D28). `docs/04-agent-console.md` §7 is updated; `docs/deployment-netlify.md` §3.3 is Nico's.
- Extra: §7.2 of the flow ("Redacted lines"): the server never rewrites a stored proposal (that would break the hash). A file whose current text looks like it holds a secret can't be proposed on at all, so the "[Hidden]" line never appears.

## Changed

2026-12-08 first version (W1-IS).
2026-12-08 W3-IF review fixes: chat budget 20 s / 25 s timeout, no retry / 55 s abort, `handoff.aborted` (P6-2); 400 `invalid_request_error` is `config` (P6-6); `anyOf` content schema (P6-1); Approve: `approve_started` audit first and 503 `audit_unavailable` (P2-7), fail-closed compare-and-set (P2-2), parallel stale check with deadline (P6-4), 401/403 back to `pending` (P6-3), only "not a fast forward" is `stale` (P6-5); run: 202-before-guard note (P5-2), duplicate `jobId` rule and heartbeat (P5-1); jobs: 410 `gone`, 16-minute dead-run close, retention and sweep (P2-8); config route uses `PUBLISHABLE_KEY_RE` (P5-3); proposals not bound to their creator (P5-7); another user's job reads as unknown (was 404); a refused proposal's title, summary and file contents are removed from the history and resume state, and the title and summary are secret-scanned (also at Approve); bidi and invisible characters are refused in content, title and summary (P2-14), widened to the page's full hidden set minus tab, LF and CR (P2-17); the login email in `sessionStorage` is documented (P5b-3); `tests/**`, the sign-in pages, uppercase folders, `docs/agent-brains.md` and the product document are never writable (P2-1, P2-3, P2-5, P2-6).
2026-12-15 T9: `home-repair-expert` (Tim) added to `AGENT_AREAS` with no write area; `docs/repair/**` carved out of the orchestrator's area (test `tests/console/policy-tim.test.mjs`).

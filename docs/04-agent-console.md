# 04 · Agent Console: design and security

Research date: December 2026. The Agent Console is a page inside the deployed site, at `/console/`. It does three things:

- lists every agent defined in `.claude/agents/`, with its name, model and personality;
- lets the owner chat with any of them;
- lets an agent **propose** code changes that are committed to GitHub only when the owner clicks **Approve**, which then redeploys the site on Netlify.

It reuses the pattern of the existing `/api/chat` function: the Claude API is called only from a Netlify Function, and the key lives in a Netlify env var.

## 1. Threat model in one paragraph

The console holds two powerful secrets: a Claude API key, which spends money, and a GitHub token that can **write code that gets deployed**. Anyone who gets into the console, or tricks an agent, can try to ship code to production. The protections are layered:

- a password gate checked on the server;
- a GitHub token that can touch only this repository and only its contents;
- a server-side allow-list of paths agents may change;
- a human who sees the full diff before anything is committed;
- rate limits and spend limits;
- no secret ever reaches the browser.

Agents also read repository files, and those can contain prompt-injection text. That's why approval is a human step on a full diff, and why the allow-list is enforced in the Approve function, not just in the prompt.

## 2. Pages and endpoints

| Path | Kind | Purpose |
|---|---|---|
| `/console/` | static page | Login form, agent list, chat pane, proposals pane |
| `POST /api/console/login` | sync function, rate-limited | Checks the password, sets a session cookie |
| `POST /api/console/logout` | sync | Clears the cookie |
| `GET /api/console/agents` | sync | Lists `.claude/agents/*.md`: name, model, description, personality excerpt |
| `POST /api/console/chat` | streaming function (≤60 s) | One chat turn with one agent; tools: `read_file`, `list_files`, `propose_change` |
| `POST /api/console/run` | **background** function (≤15 min) | Long agent jobs (multi-step tool loops) |
| `GET /api/console/jobs/:id?after=n` | sync | Polls a background job's progress from Netlify Blobs |
| `GET /api/console/proposals`, `GET …/:id` | sync | Pending proposals with diffs |
| `POST /api/console/proposals/:id/approve` | sync | Re-validates, commits to GitHub, triggers the deploy |
| `POST /api/console/proposals/:id/reject` | sync | Marks it rejected |

Every `/api/console/*` function except `login` starts with the same `requireSession(req)` check (shared code in `netlify/lib/console/auth.mjs`).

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

**Where the function reads the files.** A function bundle doesn't contain the repo. Read `.claude/agents/` **through the GitHub contents API at request time** with the same token, cached in memory for a minute. The list is then always the committed truth, including agents added by an approved proposal before the redeploy finishes. Bundling the files into the function with Netlify's included-files setting is a fallback; that option wasn't verified in this research.

Parse the frontmatter with a maintained YAML library (`yaml` on npm). Treat agent files as data: escape everything shown in the UI.

**Claude Code fields vs. the console.** Fields like `tools`, `permissionMode`, `mcpServers` and `hooks` describe the agent inside **Claude Code**. The console doesn't run Claude Code; it calls the Messages API with its own fixed tool set (section 5). Show these fields read-only so it's clear they don't apply in the console.

## 4. The password gate

We're on the Netlify **Free plan** (decision D5). Netlify's built-in **site-wide** password protection needs a Pro plan and would also lock the public landing page ([Password protection](https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/)). Basic auth for some paths can be set with custom headers ([Basic auth with custom headers](https://docs.netlify.com/manage/security/secure-access-to-sites/basic-authentication-with-custom-http-headers/)). Plan availability for that wasn't confirmed, and the credentials would sit in a repo file. **Use an application-level gate in the functions instead:**

1. `CONSOLE_PASSWORD_HASH` env var holds a slow hash (scrypt via `node:crypto`, with salt and parameters stored in the value). The password itself is never stored.
2. `login` compares with `crypto.timingSafeEqual` and, on success, sets a cookie: `console_session=<payload>.<HMAC-SHA256(payload, CONSOLE_SESSION_SECRET)>`. The payload holds an expiry of 8 hours or less. Cookie flags: `HttpOnly; Secure; SameSite=Strict; Path=/api/console`.
3. Every console function verifies the HMAC and expiry. For POSTs it also checks that the `Origin` header equals the site's own origin, as a second CSRF layer.
4. `login` gets a Netlify rate limit in code (e.g. `config.rateLimit = { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] }`) and a failure counter in Blobs: lock out for 15 minutes after 10 failures ([Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/)).
5. A kill switch: if `CONSOLE_ENABLED` isn't `"true"`, every console function returns 404.
6. Serve `/console/*` with `X-Robots-Tag: noindex` and `Cache-Control: no-store`.

## 5. Chatting with an agent

`POST /api/console/chat { agent, messages }` →

- `system` = the agent's body, **plus the content of every skill in its `skills:` list** (from `.claude/skills/<name>/SKILL.md`, frontmatter removed), **plus every file in `knowledge/<agent-name>/`** (each wrapped and labelled as reference data, per OWASP LLM01 "segregate and identify external content"; agent files tell agents to read their knowledge first), plus a fixed console preamble. Use the agent's `model:` field as the model for its runs. `knowledge/` stays on the proposal deny-list: console agents read it but can't change it. The preamble covers: this is the Hearthlist repo; the rules in `CLAUDE.md`; you can only **propose** changes; paths outside the allow-list will be refused.
- `model` = the mapped model; `max_tokens` sized so a reply fits within 60 s; `output_config.effort` from the agent's `effort` if set.
- Stream text back exactly like `chat.mjs` does (`client.beta.messages.stream`, forwarding `text_delta` events).

**Tools** (custom tools with JSON Schema input; `strict: true` so the input matches the schema):

| Tool | Input | Server does |
|---|---|---|
| `list_files` | `{ path }` | GitHub contents API listing; read allow-list applies |
| `read_file` | `{ path }` | GitHub contents API GET; refuses `.env*` and anything outside the read allow-list; truncates big files |
| `propose_change` | `{ title, summary, files: [{ path, action: "create" \| "update" \| "delete", content? }] }` | Validates against the **write allow-list**, size limits and secret patterns; stores a proposal in Blobs; returns the proposal id. Never commits |

The loop follows the Messages API tool-use contract. When `stop_reason` is `tool_use`, run each tool, send back `tool_result` blocks in a `user` message, and call again until `end_turn`. Cap it at, say, 8 tool rounds per turn ([tool use overview](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview)). If a turn is likely to need many rounds, or the stream is close to 50 s, the function returns "continuing in the background" and hands the job to `run` (section 8).

Handle `stop_reason: "refusal"` and `"max_tokens"` the way `chat.mjs` already does. Map SDK errors: `RateLimitError` → "busy, retry shortly"; `AuthenticationError` → configuration error logged server-side.

## 6. Proposals and the Approve flow

**Stored proposal** (Blobs store `console-proposals`, key = id): agent, title, summary, files with full new content, the `main` commit SHA it was based on, the per-file before-SHAs, created time, status (`pending`, `approved`, `rejected`, `stale`, `failed`), and the resulting commit SHA.

**UI.** Show a unified diff per file (computed in the browser from old and new content), the agent's summary, and the base SHA. Approve and Reject buttons sit beside the diff, never in the chat stream.

**Approve function** (all checks repeated on the server; nothing trusted from the browser except the proposal id):

1. `requireSession`, origin check, rate limit.
2. Load the proposal; it must be `pending` and younger than 24 h.
3. Re-run the **path allow-list** and **content checks** (section 7).
4. Commit with the **Git database API**, so a multi-file change lands as one commit:
   1. `GET /repos/{owner}/{repo}/git/ref/heads/main` → the current head SHA.
   2. If head ≠ base SHA, re-check every touched file's blob SHA. If any changed, mark `stale` and ask the agent to redo it.
   3. `GET /repos/{owner}/{repo}/git/commits/{head}` → base tree SHA.
   4. `POST /repos/{owner}/{repo}/git/trees` with `base_tree` and one entry per file. Use inline `content` for text; deletions use `sha: null`.
   5. `POST /repos/{owner}/{repo}/git/commits` with message `"<title>\n\nProposed by agent <name> in the Agent Console; approved by owner."` plus the parent and tree.
   6. `PATCH /repos/{owner}/{repo}/git/refs/heads/main` with `{ sha, force: false }`. A non-fast-forward is rejected, never forced.

   GitHub's docs describe exactly this tree → commit → update-ref sequence ([Git trees](https://docs.github.com/rest/git/trees), [Git commits](https://docs.github.com/en/rest/git/commits), [Git refs](https://docs.github.com/en/rest/git/refs)). For a **single-file** change, `PUT /repos/{owner}/{repo}/contents/{path}` (create or update file contents) is simpler ([Repository contents](https://docs.github.com/rest/repos/contents)).
5. **Redeploy.** If the Netlify site is linked to the GitHub repo, the push to `main` starts a deploy on its own. Otherwise, or as a backup, POST to `NETLIFY_BUILD_HOOK_URL` ([Build hooks](https://docs.netlify.com/build/configure-builds/build-hooks/)). A build hook builds from the linked repo, so either way the site must be **Git-connected** (Option A in [deployment-netlify.md](deployment-netlify.md)). This still fits "deployed manually by the owner": nothing deploys until the owner clicks Approve. If **Stop auto publishing** is on, the deploy builds and waits for the owner to publish it in Netlify.
6. Mark it `approved` with the commit SHA; write an audit entry (who, when, proposal id, commit SHA, files).

**Decided (D6 in [decisions.md](decisions.md)): every Approve commits straight to `main`.** The branch-and-deploy-preview variant is not used, so the token needs no Pull requests permission. Because nothing else stands between Approve and production, the allow-list, content checks and a careful read of the diff matter most.

## 7. Least privilege

### 7.1 Fine-grained personal access token (`CONSOLE_GITHUB_TOKEN`)

Create it at GitHub → Settings → Developer settings → Fine-grained tokens ([Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)):

- **Resource owner:** the account that owns `techexperts`.
- **Repository access: "Only select repositories"** → `crisomac19/techexperts` only. GitHub says to choose the minimal repository access; every token can still read public repos.
- **Repository permissions:** **Contents: Read and write** (needed for "Create or update file contents" and the Git database endpoints). Metadata: Read-only is mandatory. **Do not** grant Workflows (writing `.github/workflows/*` needs it, and agents must not change CI), Administration, Secrets or Actions. No Pull requests permission (Approve commits straight to `main`, decision D6).
- **Expiration:** 90 days or less, with a calendar reminder to rotate. Store it only as a Netlify env var (Functions scope, marked secret).
- If the repo is ever moved into an organization, the organization's token policy may require admin approval for fine-grained tokens ([PAT policy for organizations](https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization)).

A GitHub App is the stronger long-term option: installation tokens are short-lived and scoped. Move to one if more people use the console.

### 7.2 Path allow-list (enforced in `propose_change` and again in Approve)

Normalise first: reject absolute paths, `..`, backslashes, empty segments, NUL bytes, URL-encoded separators and non-ASCII look-alikes. Compare lower-cased. Then:

| Allowed to write | Never allowed |
|---|---|
| `site/app/**`, `site/console/*.css` (styles only), `site/index.html`, `site/assets/**`, `docs/**`, `supabase/migrations/**` (Backend agent only), `tests/**` | `netlify/functions/console*`, `netlify/lib/console/**` (the console can't rewrite its own guard), `netlify.toml`, `site/_headers`, `site/_redirects`, `package.json`, `package-lock.json`, `.github/**`, `.claude/**` (agents can't edit their own prompts), `CLAUDE.md`, `.env*`, anything matching `*secret*`, `*.pem`, `*.key` |

Per-agent narrowing: each agent may write only to its own area (e.g. Reminders → `site/app/js/push.js`, `netlify/functions/notify*.mjs`, `docs/**`). Keep the map in `netlify/lib/console/policy.mjs`, which is itself on the never-allowed list.

### 7.3 Content checks

- At most 20 files and 200 KB per proposal; text files only (no binaries).
- Reject content matching secret patterns: `sk-ant-`, `github_pat_`, `ghp_`, `AKIA[0-9A-Z]{16}`, `-----BEGIN .* PRIVATE KEY-----`, `sk_live_`, Supabase service-role JWTs.
- Reject changes that add `ANTHROPIC_API_KEY`, `process.env` reads or `fetch("https://api.anthropic.com` to anything under `site/` (front-end code must never call Claude or hold keys; `CLAUDE.md` rule).

### 7.4 No secrets in the browser

The console page gets only a session cookie it can't read (HttpOnly), agent metadata, chat text, and proposal diffs. The Claude key, GitHub token, password hash, session secret and build hook URL stay in function env vars. Proposal diffs could themselves contain secrets an agent read; the content checks in 7.3 apply to what is **displayed** too.

### 7.5 Rate and spend limits

| Limit | Where |
|---|---|
| Login: 5/min per IP + lockout | `config.rateLimit` + Blobs counter |
| Chat: e.g. 20/min per IP | `config.rateLimit` on `console-chat` |
| Approve: e.g. 10/hour | `config.rateLimit` + Blobs counter |
| Claude spend | A monthly **spend limit** in the Claude Console. The API returns 429 with `retry-after` on rate limits, and an error when the spend limit is reached ([Claude rate limits](https://platform.claude.com/docs/en/api/rate-limits)) |
| GitHub | 5,000 REST requests/hour for a user token. Secondary limits: about **80 content-generating requests/min and 500/hour**, which returns 403/429 when exceeded ([GitHub REST rate limits](https://docs.github.com/rest/using-the-rest-api/rate-limits-for-the-rest-api)). One Approve is about 4 writes, well within limits |

## 8. Long agent jobs within Netlify's limits

| Situation | Mechanism | Limit |
|---|---|---|
| Normal chat turn, a few tool calls | Streaming sync function | 60 s, 20 MB |
| Multi-step task ("add quotes table and RLS tests, then propose") | **Background function** `console-run` | 15 min |
| Periodic clean-up (expire proposals, purge old jobs) | Scheduled function | 30 s |

Background job pattern:

1. The browser `POST /api/console/run { agent, messages }` → returns `202` and a `jobId` (generated before the call, so the client knows it).
2. The background function runs the tool loop with non-streaming or internally streamed Messages API calls. After each step it writes an event to Blobs `console-jobs` under its own key, `"{jobId}/{seq}"`, e.g. `{ type: "text" | "tool" | "proposal" | "done" | "error", … }`. Separate keys avoid one growing value and write races; each stays far below the 5 MB value limit.
3. The browser polls `GET /api/console/jobs/{jobId}?after={seq}` every 3 s (Netlify Free plan invocations, decision D5) and reads with `consistency: "strong"` so new events appear right away.
4. Budget inside the job: stop at 12 minutes, write a `done` event with "continue?" and let the owner resume. Never exceed 15 minutes.
5. Make the job idempotent: if it is retried, it checks for an existing `done` event first.

Sources: [Background functions](https://docs.netlify.com/build/functions/background-functions/), [Functions configuration](https://docs.netlify.com/build/functions/configuration/), [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/).

## 9. Claude API notes for whoever builds this

- Default model `claude-opus-5-5` (`CLAUDE.md`). Claude's model overview recommends starting with Opus 5.5 for most workloads ([Models overview](https://platform.claude.com/docs/en/about-claude/models/overview)). Per-agent `model` overrides follow section 3.
- Use the official `@anthropic-ai/sdk` (already in `package.json`) server-side only.
- Streaming uses server-sent events: `message_start`, content block start/delta/stop, `message_delta`, `message_stop` ([Streaming](https://platform.claude.com/docs/en/build-with-claude/streaming)). The existing `chat.mjs` already handles this.
- Keep the system prompt plus agent body stable between turns and mark it for prompt caching, as `chat.mjs` does, to cut cost on long chats.
- Tool definitions: `name`, `description`, `input_schema` (JSON Schema); `strict: true` for guaranteed-valid inputs ([Tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview); [Messages API](https://platform.claude.com/docs/en/api/messages)).

## 10. Build checklist (for the agent that builds the console)

- [ ] `netlify/lib/console/{auth,policy,github,agents,proposals}.mjs` with unit tests
- [ ] Functions in section 2, each with `config.path` and `rateLimit` where listed
- [ ] `/console/` page: keyboard-accessible, visible focus, diff view with text (not colour alone) for added/removed lines
- [ ] Env vars: `CONSOLE_ENABLED`, `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, `CONSOLE_GITHUB_TOKEN`, `NETLIFY_BUILD_HOOK_URL` (optional); document them in `docs/deployment-netlify.md`
- [ ] Security tests from [05-testing-and-accessibility.md](05-testing-and-accessibility.md) section 4 pass
- [ ] Owner creates the fine-grained token and sets the password; nobody else sees either

## Not yet verified

- Netlify's included-files option for bundling `.claude/agents` with a function (not needed with the GitHub-read approach).
- Netlify plan requirements for path-level Basic-Auth headers.
- The `config.rateLimit` maximum `windowSize` and how limits count across function instances.
- Claude docs URLs were checked through search excerpts. Page paths may move; the model IDs come from the Claude docs and this repo's `CLAUDE.md`.

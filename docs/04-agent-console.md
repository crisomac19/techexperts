# 04 · Agent Console: design and security

Research date: December 2026. Updated 2026-12-07 for decisions D11 to D13 ([decisions.md](decisions.md)), [ADR 0002](adr/0002-supabase-auth-and-roles.md) and [Vera's auth and console review](security/auth-and-console-review.md) (rules A1 to A40, vetoes V1 to V6, tests §15): the console's password gate is replaced by Supabase sign-in, the `super_admin` role and required TOTP MFA, on a **separate Netlify site and origin**.

The Agent Console is the Agents page at `/console/` on **its own Netlify site** (its own subdomain or `*.netlify.app` name, deployed from this repo), not on the landing page and app's site. Only `super_admin` can open it. It does three things:

- lists every agent defined in `.claude/agents/`, with its name, model and personality;
- lets the owner chat with any of them;
- lets an agent **propose** code changes that are committed to GitHub only when the owner clicks **Approve**, which then redeploys the site on Netlify.

It reuses the pattern of the existing `/api/chat` function: the Claude API is called only from a Netlify Function, and the key lives in a Netlify env var (the console site has its own `ANTHROPIC_API_KEY` with its own spend limit).

**Production use stays vetoed** by security-expert until V1 to V6 are met and the §15 tests pass (D13).

## 1. Threat model in one paragraph

The console holds two powerful secrets: a Claude API key, which spends money, and a GitHub token that can **write code that gets deployed**. Anyone who gets into the console, or tricks an agent, can try to ship code to production. The protections are layered:

- Supabase sign-in, the `super_admin` role read from `profiles` on every request, and required TOTP MFA (`aal2`), all checked on the server, with a fresh TOTP before Approve;
- a separate origin, so no app code, agent-proposed file or third-party script shares storage or windows with the console session;
- a GitHub token that can touch only this repository and only its contents;
- a server-side allow-list of paths agents may change;
- a human who sees the full diff before anything is committed;
- rate limits and spend limits;
- no secret ever reaches the browser.

Agents also read repository files, and those can contain prompt-injection text. That's why approval is a human step on a full diff, and why the allow-list is enforced in the Approve function, not just in the prompt.

## 2. Pages and endpoints

| Path | Kind | Purpose |
|---|---|---|
| `/console/` (at the console host's root if the owner picks layout Option A in `deployment-netlify.md` §2.3) | static page, console site only | Supabase sign-in (email and password; Google only if the owner chooses), the MFA challenge, then the agent list, chat pane and proposals pane. Holds no secrets or data; shows nothing until `GET /api/console/agents` returns 200 |
| `/console/login/` | static page, optional | Only if CAPTCHA is enabled: a separate sign-in document, so the CAPTCHA script never runs where the `aal2` session lives (A15) |
| `/console/auth/callback` | static page | Google PKCE callback on the console origin: validates `next`, drops `?code=`, `Referrer-Policy: no-referrer` (A36) |
| `GET /api/console/agents` | sync | Lists `.claude/agents/*.md`: name, model, description, personality excerpt |
| `POST /api/console/chat` | streaming function (≤60 s) | One chat turn with one agent; tools: `read_file`, `list_files`, `propose_change` |
| `POST /api/console/run` | **background** function (≤15 min) | Long agent jobs (multi-step tool loops) |
| `GET /api/console/jobs/:id?after=n` | sync | Polls a background job's progress from Netlify Blobs |
| `GET /api/console/proposals`, `GET …/:id` | sync | Pending proposals with diffs |
| `POST /api/console/proposals/:id/approve` | sync | Re-validates, commits to GitHub, triggers the deploy |
| `POST /api/console/proposals/:id/reject` | sync | Marks it rejected |

There is **no** `POST /api/console/login` or `/logout`: sign-in and sign-out are Supabase Auth calls in the browser (`signOut()` ends the Supabase session, A2).

Every `/api/console/*` function starts with the same check, `requireConsoleAdmin(req)` from `netlify/lib/auth/` (owner: supabase-auth-engineer; the console imports it read-only; ADR 0002 §4). On every request it:

1. reads the token only from `Authorization: Bearer` (never a cookie, query or body, A1) and verifies it with `getClaims()` and the publishable key (`iss`, `aud`, `role`, `is_anonymous`, `exp`; A23);
2. reads `profiles.role` as the caller and requires `super_admin` (A25);
3. requires `aal === "aal2"` (A6) and a primary sign-in (`amr` `password` or `oauth`) under 12 hours old (A3, A7);
4. confirms the session is still live with Ada's session-liveness RPC (A24);
5. if the owner adopts A33, also requires the caller's UUID in `CONSOLE_ADMIN_USER_IDS`.

Missing or bad token → 401; valid token without the role or `aal2` → 403 (with an "MFA required" code when a verified factor exists, so the page can show the challenge) (A26). The background `console-run` repeats the check when it starts, because its 202 is returned before any work. Approve adds the step-up in §6. A 30-minute idle timeout is a *should* (A4).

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

## 4. Sign-in, role and MFA gate (replaces the password gate)

We're on the Netlify **Free plan** (decision D5), so there is no Netlify site password protection; the gate lives in the functions. Since D13 that gate is **Supabase Auth**, not a console password. `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`, the HMAC cookie, `netlify/lib/console/auth.mjs`'s `requireSession` and the login/logout endpoints are removed.

1. **Separate site and origin (A12, V1).** The console is a second Netlify site from this repo, serving only `site/console/` and `netlify/functions/console*`. The main site serves no console functions. How two sites deploy from one repo with no build step, and what the second site costs on Free, is netlify-engineer's to confirm.
2. **Dedicated `super_admin` account (A13).** Used only on the console origin; the owner keeps a separate ordinary account for the household app. The app has no link to the console; the owner bookmarks it.
3. **Role.** `profiles.role = 'super_admin'`, set by the owner in the Supabase SQL editor only after the account has a confirmed email and a verified TOTP factor (A10, A32; `docs/api/data-profiles.md` §4). Never by migration, seed, function, console proposal or UI. Removal uses the same path and works on the next request.
4. **MFA (A5, A6, V2).** A verified **TOTP** factor is required (no SMS). Every console request needs `aal2`; an `aal1` user with a factor is sent to the challenge. Factor enrolments and removals are written to the audit log by user ID, with a banner if they changed since the last Approve (A11).
5. **Client.** supabase-js vendored and pinned under `site/console/vendor/`, `flowType: 'pkce'`, `storage: window.sessionStorage` with its own `storageKey` (A12a, A14). No third-party scripts after sign-in.
6. **Origin check (A16-A18).** Every console request that isn't `GET`/`HEAD`/`OPTIONS` must have `Sec-Fetch-Site: same-origin` (when present) and `Origin` equal to the console site's own `URL`. No console function sets CORS headers. `X-Hearthlist-Console: 1` is optional.
7. **Kill switch (A20).** If `CONSOLE_ENABLED` isn't `"true"`, every console function returns 404. It is set only on the console site.
8. **Headers.** Serve `/console/*` with `X-Robots-Tag: noindex`, `Cache-Control: no-store` and the CSP `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, with the **exact** project host, never `https:` or `*.supabase.co` (A14, N7).
9. **Emergency runbook, fastest first (A21):** set `role = 'user'` in the SQL editor; unset `CONSOLE_ENABLED` on the console site and redeploy; revoke `CONSOLE_GITHUB_TOKEN`.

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

1. `requireConsoleAdmin(req, { approve: true })`, origin check, rate limit. Approve also needs the most recent `totp` entry in `amr` to be **at most 5 minutes old** (the page runs `mfa.challenge()` + `mfa.verify()` before enabling the button) and one `getUser(token)` call, all re-checked on the server (A8, A9, A24). If test T-MFA-2 shows `verify()` doesn't refresh the `totp` timestamp on an `aal2` session, Approve requires a fresh primary sign-in (≤ 5 min) followed by TOTP.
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
5. **Redeploy.** If the Netlify site is linked to the GitHub repo, the push to `main` starts a deploy on its own. With the console on its own site, both sites build from `main`, so an approved change can redeploy the console too; that is why the console's own code is on the never-allowed list. Otherwise, or as a backup, POST to `NETLIFY_BUILD_HOOK_URL` ([Build hooks](https://docs.netlify.com/build/configure-builds/build-hooks/)). A build hook builds from the linked repo, so either way the site must be **Git-connected** (Option A in [deployment-netlify.md](deployment-netlify.md)). This still fits "deployed manually by the owner": nothing deploys until the owner clicks Approve. If **Stop auto publishing** is on, the deploy builds and waits for the owner to publish it in Netlify.
6. Mark it `approved` with the commit SHA; write an audit entry (who, when, proposal id, commit SHA, files).

**Decided (D6 in [decisions.md](decisions.md)): every Approve commits straight to `main`.** The branch-and-deploy-preview variant is not used, so the token needs no Pull requests permission. Because nothing else stands between Approve and production, the allow-list, content checks and a careful read of the diff matter most.

## 7. Least privilege

### 7.1 Fine-grained personal access token (`CONSOLE_GITHUB_TOKEN`)

Create it at GitHub → Settings → Developer settings → Fine-grained tokens ([Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)):

- **Resource owner:** the account that owns `techexperts`.
- **Repository access: "Only select repositories"** → `crisomac19/techexperts` only. GitHub says to choose the minimal repository access; every token can still read public repos.
- **Repository permissions:** **Contents: Read and write** (needed for "Create or update file contents" and the Git database endpoints). Metadata: Read-only is mandatory. **Do not** grant Workflows (writing `.github/workflows/*` needs it, and agents must not change CI), Administration, Secrets or Actions. No Pull requests permission (Approve commits straight to `main`, decision D6).
- **Expiration:** 90 days or less, with a calendar reminder to rotate. Store it only as a Netlify env var (Functions scope, marked secret) on the **console site**; it never exists on the main site.
- If the repo is ever moved into an organization, the organization's token policy may require admin approval for fine-grained tokens ([PAT policy for organizations](https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization)).

A GitHub App is the stronger long-term option: installation tokens are short-lived and scoped. Move to one if more people use the console.

### 7.2 Path allow-list (enforced in `propose_change` and again in Approve)

Normalise first: reject absolute paths, `..`, backslashes, empty segments, NUL bytes, URL-encoded separators and non-ASCII look-alikes. Compare lower-cased. Then:

| Allowed to write | Never allowed |
|---|---|
| `site/app/**`, `site/console/*.css` (styles only), `site/index.html`, `site/assets/**`, `docs/**`, `supabase/migrations/**` (data-auth-engineer only), `tests/**`, each minus the never-allowed paths on the right | `netlify/functions/console*`, `netlify/lib/console/**` (the console can't rewrite its own guard), `netlify.toml`, `site/_headers`, `site/_redirects`, `package.json`, `package-lock.json`, `.github/**`, `.claude/**` (agents can't edit their own prompts), `CLAUDE.md`, `.env*`, anything matching `*secret*`, `*.pem`, `*.key`. **Added 2026-12-07 (Vera N5, V6; ADR 0002):** `site/console/**` except `site/console/*.css` (the console's sign-in, MFA, client config and callback); if the owner picks netlify-engineer's layout Option A (`docs/deployment-netlify.md` §2.3), also `console-site/**` except its `*.css`, and `netlify/functions-console/**`; `netlify/lib/auth/**` (the function guards); `site/app/js/auth/**` (the app's Supabase client config and auth flows); `site/app/auth/**` (the app's auth callback and email-link pages, which must be built there); `docs/decisions.md`; `docs/security/**`; `supabase/config.toml`; and any file under `supabase/migrations/**` whose content touches `profiles`, roles, grants, `security definer`, the `auth` schema or `search_path` (content check in 7.3) |

Changes to the never-allowed paths still have owners (supabase-auth-engineer for the auth paths, agent-console-engineer for the console, data-auth-engineer for auth migrations, the orchestrator for `docs/decisions.md`, security-expert for `docs/security/**`). They are made in a Claude Code session, reviewed by security-expert and committed by the owner, never proposed through the console.

Per-agent narrowing: each agent may write only to its own area (e.g. Reminders → `site/app/js/push.js`, `netlify/functions/notify*.mjs`, `docs/**`). Keep the map in `netlify/lib/console/policy.mjs`, which is itself on the never-allowed list. It follows the ownership map (with Iris's carve-outs from D14).

### 7.3 Content checks

- At most 20 files and 200 KB per proposal; text files only (no binaries).
- Reject content matching secret patterns: `sk-ant-`, `github_pat_`, `ghp_`, `AKIA[0-9A-Z]{16}`, `-----BEGIN .* PRIVATE KEY-----`, `sk_live_`, `sb_secret_`, Supabase `service_role` JWTs. Allow `sb_publishable_` only where the public config serves it (Vera §13).
- Reject any `supabase/migrations/**` file whose content matches `profiles`, `role`, `grant`, `revoke`, `security definer`, `auth.` or `search_path` (case-insensitive). Those migrations are made in Claude Code with security-expert's review (V6). False positives are acceptable.
- Reject changes that add `ANTHROPIC_API_KEY`, `process.env` reads or `fetch("https://api.anthropic.com` to anything under `site/` (front-end code must never call Claude or hold keys; `CLAUDE.md` rule).

### 7.4 No secrets in the browser

The console page gets the public Supabase project URL and publishable key, the signed-in owner's own Supabase session (kept in that tab's `sessionStorage` on the console origin, never on the main origin), agent metadata, chat text, and proposal diffs. The Claude key, GitHub token and build hook URL stay in the console site's function env vars. No Supabase secret or `service_role` key exists anywhere (D11). Proposal diffs could themselves contain secrets an agent read; the content checks in 7.3 apply to what is **displayed** too.

### 7.5 Rate and spend limits

| Limit | Where |
|---|---|
| Sign-in and MFA | Supabase Auth's own limits: 30 requests per 5 min per IP on sign-up, recovery and OTP; MFA verify 15/min per IP (fixed); CAPTCHA before public launch ([Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), via Vera's review §9). No console login function, so the code-based rule it used is free for `/api/chat` |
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

- [ ] `netlify/lib/console/{policy,github,agents,proposals}.mjs` with unit tests; the auth check is Iris's `requireConsoleAdmin` from `netlify/lib/auth/` (no `netlify/lib/console/auth.mjs`)
- [ ] Functions in section 2, each with `config.path` and `rateLimit` where listed, each wrapped by `requireConsoleAdmin` (T-GUARD-1)
- [ ] Console deployed as its own Netlify site (netlify-engineer); `CONSOLE_ENABLED` set only there
- [ ] Sign-in, MFA challenge and the Approve step-up on `/console/` (flows from ux-designer-apple-hig, visuals from ui-designer-apple-liquid-glass)
- [ ] `/console/` page: keyboard-accessible, visible focus, diff view with text (not colour alone) for added/removed lines
- [ ] Env vars on the console site: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ANTHROPIC_API_KEY` (its own key and spend limit), `CONSOLE_ENABLED`, `CONSOLE_GITHUB_TOKEN`, `NETLIFY_BUILD_HOOK_URL` (optional), `CONSOLE_ADMIN_USER_IDS` (only if the owner adopts A33); documented in `docs/deployment-netlify.md`. `CONSOLE_PASSWORD_HASH` and `CONSOLE_SESSION_SECRET` are removed; no Supabase secret key on either site
- [ ] Security tests from [05-testing-and-accessibility.md](05-testing-and-accessibility.md) section 4 and Vera's review §15 pass (T-TOK, T-MFA, T-SESS, T-CSRF, T-KILL, T-OAUTH, T-LEAK); security-expert lifts the production veto (V1-V6)
- [ ] Owner creates the fine-grained token (nobody else sees it), signs up the dedicated console account, confirms its email, enrols TOTP, then runs the promotion SQL (A32)

## Not yet verified

- Netlify's included-files option for bundling `.claude/agents` with a function (not needed with the GitHub-read approach).
- How two Netlify sites deploy from one repo with no build step, and the Free-plan cost of the second site (netlify-engineer).
- Supabase MFA details settled only by tests: whether `mfa.verify()` refreshes the `totp` timestamp on an `aal2` session (T-MFA-2), whether a second factor can be enrolled from `aal1` (T-MFA-4), whether a `security definer` function can read `auth.sessions` on hosted Supabase (T-SESS-1), and whether the PKCE verifier survives the Google round trip in `sessionStorage` (T-OAUTH-3). The TOTP recovery path if the owner loses the device.
- The `config.rateLimit` maximum `windowSize` and how limits count across function instances.
- Claude docs URLs were checked through search excerpts. Page paths may move; the model IDs come from the Claude docs and this repo's `CLAUDE.md`.

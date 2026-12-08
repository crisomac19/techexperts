# Hearthlist v1: peer review P2 (console server, config pass 2, migration)

Reviewer: security-expert (Vera). Date: 2026-12-08. Precedence: owner decisions (`docs/decisions.md`), then `docs/security/auth-and-console-review.md`, then `docs/security/v1-review-platform.md` (P1), then this file.

Scope:
- Ines's console back end: `netlify/lib/console/**` (17 modules, not 14) and `netlify/functions-console/**` (8 functions), with `tests/console/**`, `docs/api/console.md` and `docs/04-agent-console.md` §7.2;
- the second pass on both `netlify.toml` files;
- Ada's migration `20261208120000`;
- Guide Step 6c.

Not in scope: the console client (`console-site/**`), which comes later.

## 1. Verdict

**The console production veto stays.** `CONSOLE_ENABLED` remains unset.

The server is well built. The guard wiring, hash-checked Approve, fast-forward-only commits, bundled prompts, secret handling and tool validation all hold. Four things must change, and two must be proven, before I lift the veto:

1. **P2-1 (high):** no console agent may write `tests/**`.
2. **P2-2 (medium):** compare-and-set must fail closed when an etag is missing.
3. **P2-3 (medium):** the password pages and their scripts become never-writable.
4. **P2-4 (medium):** pin `@anthropic-ai/sdk` to exactly `1.17.0` (Ines's one TODO).
5. **Prove:** the console client review is approved (still to come).
6. **Prove:** on the dev Supabase project, the unverified behaviours pass: T-SESS-1, T-MFA-2, T-TOK-4, the `amr` shape, and that `/api/console/agents` loads the bundled files on a real deploy.

The lows can follow after launch, but they're cheap and best done now.

| Item | Result |
|---|---|
| Console functions (8) | **Approved** as wired. Every default export is `requireConsoleAdmin(bind(handler))`; Approve passes a literal `{ approve: true }`; config is `publicRoute(..., { console: true })`. T-GUARD-1 and 1b run and pass |
| `netlify/lib/console/**` | **Approved once P2-1 to P2-4 are fixed** |
| `settings.mjs` is the only reader of `GITHUB_TOKEN` | **Confirmed** in the source. The only other hits are Guide prose and a gitignored local bundle (P2-11) |
| `claude.mjs` is the only Anthropic client in the console, with `logLevel: "warn"` | **Confirmed** (`claude.mjs:10`). It passes an explicit `apiKey` and `baseURL` |
| Dev override ignored outside dev | **Confirmed.** `DEV_*` is read only through `devBaseUrl()` in `settings.mjs:21, 27`; the double gate was tested in P1 |
| Console imports (T-GUARD-2) | **Confirmed.** Only `netlify/lib/console/**`, `netlify/lib/auth/**`, `node:*`, `@anthropic-ai/sdk`, `@netlify/blobs` and `yaml` |
| `netlify.toml` and `console-site/netlify.toml` | **Security review: approved** for the final state, with P2-9 and P2-10 (low) |
| Migration `20261208120000` | **OK to run as written** on both projects (§4) |
| Guide Step 6c | **Acceptable, with one added check** (§5) |

## 2. Findings

| ID | Severity | Where | Exploit or risk | Fix | Owner |
|---|---|---|---|---|---|
| P2-1 | **high** | `netlify/lib/console/policy.mjs:31` (`"tests"` in `WRITE_ROOTS`), `:86` (`qa-engineer: ["tests"]`) | Verified: `tests/mocks/supabase.mjs`, `tests/local/run.mjs`, `tests/functions/*.test.mjs` and `tests/e2e/*` are all writable from the console. Test code isn't sandboxed. `npm test` and the runner execute it on the owner's machine and in every Claude Code session, with that user's files and credentials (`~/.config`, git and SSH keys, the proxy settings the runner passes on). A prompt-injected agent can bury one line in a 300-line test; the owner approves the diff, and the next `npm test` runs it. That is A41's reasoning (hidden lines defeat review) applied to code that runs with privileges. | Rule on (b): **all of `tests/**` joins `NEVER_DIRS`.** `qa-engineer` gets an empty console area (it works in Claude Code, like Ada and Iris). Remove `tests` from `WRITE_ROOTS`. Update `04` §7.2 and its per-agent sentence. Add `tests/x.test.mjs`, `tests/mocks/x.mjs` and `tests/local/run.mjs` to the T-PATH-2 deny cases. | agent-console-engineer (Ines); the `04` text is Ines's |
| P2-2 | **medium** | `proposals.mjs:207-213`, `approval.mjs:84-87`, `counters.mjs:263` | `@netlify/blobs` 11.1.12 applies the condition only when `onlyIfMatch` is truthy (`node_modules/@netlify/blobs/dist/main.js:379`). If `getWithMetadata` or a `set` result ever has no `etag` (an older store, the local sandbox, or an API change), `transition()` writes unconditionally. Two parallel Approves could then both reach `approving` and both commit. `updateRef` with `force:false` stops the second commit landing on a moved `main`, but both could still race on the same head. | In `transition` and `takeApproveSlot`: if `etag` isn't a non-empty string, return `null` (or `{ ok: false }`) without writing. After every conditional write, treat a missing `res.etag` as a failure. Add a test with a stub store that returns no etag. | Ines |
| P2-3 | **medium** | `policy.mjs:38` | Verified: `site/app/login/index.html`, `site/app/signup/**`, `site/app/forgot/**` and their scripts `site/app/js/pages/{login,signup,forgot}.mjs` are writable by `mobile-pwa-expert`. One line in `login.mjs` can read the password field and send it out with a top-level navigation; the CSP doesn't restrict navigation. A43a protects the email-link pages for the same reason. | Add `site/app/login`, `site/app/signup` and `site/app/forgot` to `NEVER_DIRS`. Either add the three page scripts to `NEVER_FILES`, or (better) have Iris move the auth page scripts under `site/app/js/auth/pages/`, which is already denied. Add T-PATH-2 cases. | Ines (policy), with Juno and Iris (file move) |
| P2-4 | **medium** | `package.json` (`"@anthropic-ai/sdk": "^1.17.0"`); Ines's TODO in `tests/console/` | ADR 0003 §3's guarantees (an explicit `apiKey` stops env and profile credentials; an explicit `baseURL` stops the profile host) were checked on the 1.17.0 constructor only (P1 §3.4). A caret range lets a deploy pick up a newer constructor with different fallbacks. | Pin exactly `1.17.0` and turn the TODO into a pass. An upgrade re-reads the constructor and re-runs P1-8's check. | netlify-engineer (Nico) |
| P2-5 | low | `policy.mjs:31` (`WRITE_ROOTS`), `normalizePath` | Verified: `SITE/APP/x.js` and `site/APP/js/x.js` are allowed. The security-testing skill's T-PATH-2 list says `SITE/APP/x.js` must be refused. There is no escalation, since every deny rule compares lower-cased. But on case-insensitive checkouts (macOS, Windows) the two paths collide, and a reviewer can misread which file changes. | Refuse any uppercase letter in directory segments (CLAUDE.md: folder names are lowercase). File names may keep case (`README.md`). Add the skill's case to the tests. | Ines |
| P2-6 | low | `policy.mjs:79-81` (orchestrator area `docs`) | `docs/agent-brains.md` is loaded into **every** agent's system prompt (`agents.mjs:79, 131`: persona). `docs/hearthlist-product-document.md` is the source of truth that CLAUDE.md says must change together with `site/index.html` and `system-prompt.mjs`, and neither of those is console-writable. Both are documents agents follow. | Add both to `NEVER_FILES` (A43's reasoning). | Ines |
| P2-7 | low | `approval.mjs:114`, `audit.mjs:9-12` | A failed audit write is logged and ignored, so a commit can land with no audit record. | Write an `approve_started` audit entry before the first GitHub call; if that write fails, return 503 and leave the proposal `pending`. | Ines |
| P2-8 | low | `jobs.mjs:226-238`, `proposals.mjs`, `audit.mjs` | Nothing is ever deleted. Resume state (whole conversations, including repo text that agents read) stays in Blobs after its 24 h expiry; proposals and audit grow without limit. | Rule on (f), below. Also delete `{id}/state` when `loadState` finds it expired or after a successful resume. Add a manual purge to the runbook (Nico). Keep the audit log. | Ines, Nico |
| P2-9 | low | `console-site/netlify.toml:22` | The console CSP has no `worker-src`, so it falls back to `script-src 'self'`. The console has no worker. | Add `worker-src 'none'` and `manifest-src 'none'`. | Nico |
| P2-10 | low | both toml files; `netlify.toml:49-57` and `console-site/netlify.toml:31-34` | Netlify's merge of overlapping `[[headers]]` rules is undocumented. For CSP this is safe either way: combined values make the browser enforce both policies, and each copy carries the same `worker-src`. For `Referrer-Policy`, combined values make the browser use the last recognised token, so the callback and reset pages could end up with `strict-origin-when-cross-origin`. That still sends only the origin cross-site, and the code leaves the URL at once, so the impact is low. HSTS isn't set; Netlify's default is unverified. | (1) A `<meta name="referrer" content="no-referrer">` on `/app/auth/callback/` and `/app/reset/` (the console `/reset/` already has one). (2) A post-deploy header check (Quinn, curl) on `/`, `/app/`, `/app/auth/callback/`, `/app/reset/` and console `/` and `/reset/`: exact CSP, `Referrer-Policy`, `X-Frame-Options`, and a `Strict-Transport-Security` header present. | Iris (meta), Quinn (check) |
| P2-11 | low | `console-site/.netlify/` (working tree, gitignored) | An in-place `netlify dev` left function bundles and a PGlite database inside the console's **publish** directory. It isn't committed, so Git deploys are unaffected. A manual `netlify deploy` from this tree is the risk; I haven't verified that the CLI skips dot-folders. | Delete it. Run `netlify dev` only through `tests/local/run.mjs` (ADR 0003 §5). Add a pre-deploy check that no `.netlify/` exists under `site/` or `console-site/`. | orchestrator (whoever ran it), Quinn (check) |
| P2-12 | info | brief | The brief says 14 modules; there are 17. | None. | none |

## 3. Rulings on Ines's questions

- **(a) Deny additions:** `tests/console/**`, `CLAUDE.md` at any depth, any hidden path segment and any `vendor/` at any depth are **accepted**. All of them compare lower-cased (verified: `site/app/Vendor/x.js` and `tests/claude.md` are refused).
- **(b) Tests:** **all of `tests/**`** is denied (P2-1), not just `mocks` and `local`. Every committed test runs later as code on a developer machine.
- **(c) Per-agent areas:** **accepted, with P2-1, P2-3 and P2-6 applied.**
  - No agent writing `site/index.html`, `site/assets/**` or the info pages is right: those carry public claims under content integrity, and the product document, page and system prompt must change together in Claude Code.
  - Leaving `site/index.html` and `site/assets` in `WRITE_ROOTS` with no owner is harmless, but removing them keeps the code honest.
  - After P2-1, `qa-engineer` and `agent-builder` have empty areas.
- **(d) Resume state, 24 h, owner-bound:** **accepted.** `loadState` checks the owner and the age (`jobs.mjs:233-237`), the ids are random v4, and `handleJob` hides other users' jobs with a 404. Add deletion on expiry (P2-8).
- **(e) Approve compare-and-set:** **accepted as designed, once P2-2 is fixed.**
  - `onlyIfNew` makes `p/{id}` write-once.
  - `s/{id}` moves `pending → approving` by `onlyIfMatch`.
  - The hash is checked against the stored canonical text and the page's hash before any GitHub call.
  - Policy is re-checked at Approve from the canonical text, including `before`.
  - The branch is re-checked file by file when `main` moved.
  - The ref update uses `force:false`, and 409/422 become `stale`.
  - An unknown outcome after the PATCH is reconciled by the commit trailer.
- **(f) No scheduled clean-up:** **accepted.** A scheduled function would be a console function outside `requireConsoleAdmin` (T-GUARD-1), or a machine route with a new secret. Expiry and reconciliation on read are enough. Retention is the one gap (P2-8).
- **(g) Agent files from the deploy bundle:** **accepted.**
  - The prompt in use is the deployed, reviewed one.
  - No token is spent on it.
  - Agents can't write `.claude/**`, `knowledge/**`, `CLAUDE.md` or (after P2-6) `docs/agent-brains.md`.
  - `included_files` holds no secret-bearing path.
  - The wrapping tags are neutralised (`agents.mjs:126`), and the preamble marks all of it as data.

  Remaining check: that a real deploy finds the files (step 6 in §1).
- **(h) A file that already holds a secret can't be proposed on:** **accepted.** The owner sees the `before` text in the diff, so it would show the secret a second time. The fix belongs in Claude Code, followed by rotation (secrets-management, "On a leak").

## 4. Migration `20261208120000_private_anon_revoke_and_not_after.sql`: OK to run

I ran it in PGlite with Supabase stand-ins (roles, `auth.users`, `auth.sessions` with `not_after`, `auth.uid()`, `auth.jwt()`). In order:
1. All four migrations applied, then this one ran a second time without error, so it is safe to re-run.
2. `session_is_live()` returns true with `not_after` null, and false with `not_after` in the past.
3. `anon` gets "permission denied".
4. Afterwards `anon` has no execute on any of the five functions, and `authenticated` keeps execute on exactly `is_super_admin`, `session_is_live` and `my_mfa_factors`.

The owner may paste it as written into the dev project first, then production. Two notes for the owner:
1. **Read the output.** If it says `auth.sessions.not_after not found: session_is_live() left unchanged`, the `not_after` part (P1-6) wasn't applied. That's harmless, but tell Ada.
2. Optional (Ada, not blocking): read the column from `pg_catalog.pg_attribute` instead of `information_schema.columns`. The information schema shows only the columns the current role holds privileges on.

## 5. Guide Step 6c (the owner replaces the placeholders by hand): acceptable, with a check

Hand-editing is acceptable. The edit only swaps three placeholder strings, and a wrong value breaks the site (fails closed) rather than opening it.

The risk is a slip that widens it: `*`, `https:`, an `http:` host, a pasted `localhost`, or a wrong host in `worker-src`. Add one step:
- after the commit, run a check (Quinn: `tests/security/`, or a one-line command in the Guide);
- every CSP host must match `^https://[a-z0-9]{20}\.supabase\.co$` or `^https://[a-z0-9-]+\.netlify\.app/`;
- there must be no `*`, no `http:` source and no loopback.

**Preferred path:** ask a Claude Code session to make the edit, and I review the diff (`docs/deployment-netlify.md` §7.1).

Functional note for Nico (not security): the committed CSP names the **production** project. Deploy Previews of the main site use the second project (Guide Step 6), so their CSP blocks sign-in. That fails closed and is acceptable, but say so in the runbook.

## 6. What I verified

| Command | Result |
|---|---|
| `node --test --experimental-test-module-mocks "tests/console/*.test.mjs"` | 54 tests: 53 pass, 1 TODO (the SDK pin, P2-4) |
| `npm test` (with the console present, so T-GUARD-1 and 1b now run) | 286 tests: 285 pass, 1 TODO on three reruns. A first run showed 1 failure in `tests/security/static-leak.test.mjs` while that file was being edited in parallel (it is modified in the working tree); it passed on its own and on each rerun |
| Path fuzz against `checkWritePath` (26 cases) | Results as in P2-1, P2-3, P2-5 and P2-6; every other deny held |
| Grep for secret readers, Anthropic clients and `DEV_*` readers; import inventory | As in §1 |
| `@netlify/blobs` 11.1.12 source | `onlyIfMatch` and `onlyIfNew` exist; a falsy `onlyIfMatch` is skipped (P2-2) |
| PGlite run of all four migrations | §4 |

Not verified:
- the console client;
- hosted Supabase behaviours (T-SESS-1, T-MFA-2/3/4, T-TOK-4, the `amr` shape);
- where Netlify places `included_files` at runtime;
- Netlify's default HSTS and its header merge order;
- whether the Netlify CLI skips dot-folders on deploy.

## 7. Tests requested

- **Ines** (`tests/console/`):
  - T-PATH-2 additions for P2-1, P2-3, P2-5 and P2-6;
  - the no-etag store for P2-2;
  - the audit-first refusal for P2-7;
  - state deletion on expiry for P2-8.
- **Quinn:**
  - the post-deploy header check (P2-10);
  - the pre-deploy check for `.netlify/` (P2-11);
  - the CSP host shape check (§5);
  - T-SESS-1, T-MFA-2 and T-TOK-4 on the dev project.

## 8. Re-review of the server fixes (card W3-IF), 2026-12-08

**Result: P2-1 to P2-9 are fixed and approved.**

The veto still stays. What blocks it now is §1 item 5 (the console client review) and §1 item 6 (proof on the dev project), not the server. P2-10 and P2-11 are owned by Iris, Quinn and the orchestrator, and are still open. Neither blocks.

| ID | Fix | Result |
|---|---|---|
| P2-1 | `tests` in `NEVER_DIRS`, removed from `WRITE_ROOTS`; `qa-engineer: []` | **Fixed.** Probe: `tests/x.test.mjs` is refused |
| P2-2 | `isEtag()` before every conditional write, and on the result, in `proposals.mjs:56-63` and `counters.mjs:17-20` | **Fixed.** Stub-store tests pass |
| P2-3 | Denied: `site/app/{login,signup,forgot}/**`, and by file stem `site/app/js/pages/{login,signup,forgot,reset,callback}.*` | **Fixed.** The three page scripts import only `../core/**`, and `core/**` imports only `core/**` and `../auth/**`, all denied. So the whole import closure of the sign-in pages is never writable. New names such as `login-v2.mjs` or `site/app/login2/` stay writable, but they're harmless: the denied pages never load them |
| P2-4 | `@anthropic-ai/sdk` pinned to `1.17.0` in `package.json` and the lockfile | **Fixed.** The TODO is gone |
| P2-5 | An uppercase letter in a folder segment is refused | **Fixed.** `SITE/APP/x.js` and `site/app/Login/index.html` are refused; file names keep their case |
| P2-6 | `docs/agent-brains.md` and `docs/hearthlist-product-document.md` in `NEVER_FILES`; `site/index.html` and `site/assets` out of `WRITE_ROOTS` | **Fixed** |
| P2-7 | A required `approve_started` audit entry after the hash and policy checks and before `pending → approving`; on failure, 503 `audit_unavailable` and the proposal stays `pending` (`approval.mjs:101-107`) | **Fixed** |
| P2-8 | `x/` expiry index; expired state deleted on read; at most 20 keys swept per authenticated request, inside the guard, capped at 2 s, and a sweep failure never fails the request | **Fixed.** Ids in the index are written by the server only, and job keys are v4 UUIDs, so they can't collide with `x/` |
| P2-9 | Console CSP adds `worker-src 'none'; manifest-src 'none'` | **Fixed** (Nico) |

### Ruling: `account.mjs` and `home.mjs` are not on the sign-in path

Neither has a password field or calls `updateUser`, `signIn` or `signUp`. `home.mjs` only shows a toast after a password change. Both stay writable by `mobile-pwa-expert`.

Residual risk, accepted by design: any same-origin script in `site/app/**` could draw a fake form or script a window it opens. The controls for that are:
- the owner reads every diff;
- the CSP blocks third-party scripts and connections;
- the console account never signs in on the main origin (A13), so a main-site page can't reach a console session.

If a later change adds a password, MFA or email-change field to the Account page, its script joins `SIGNIN_PAGE_STEMS`.

### What I verified

| Command | Result |
|---|---|
| `node --test --experimental-test-module-mocks "tests/console/*.test.mjs"` | 84 of 84 pass |
| `npm test` | 327 tests: 323 pass, 0 fail, 4 skipped (the dev-project tests Quinn owes) |
| Ines's fuzz (`scratchpad/fuzz.mjs`) | 4,959 checks, 0 problems |
| My path probes (20 cases) | As in the table above |
| My 6 mutants against the full suite | 4 caught. The 2 survivors aren't holes. **R-1:** dropping the first etag guard in `transition` leaves the second check on the same line, which still refuses. **R-3:** dropping `tests` from `NEVER_DIRS` leaves `tests/**` refused through `WRITE_ROOTS` and the empty QA area |

### Small follow-up (low, not blocking)

Add a test that `neverReason("tests/x.mjs")` is non-null. Then the deny line keeps holding if someone puts `tests` back into `WRITE_ROOTS` later.

Owner: Ines.

### Still blocking the veto

1. The console client review (`console-site/**`), still to come.
2. On the dev Supabase project:
   - T-SESS-1 (a signed-out session fails the liveness RPC on the next request);
   - T-MFA-2 (a fresh TOTP verify refreshes `amr`);
   - T-TOK-4 (`getUser` rejects a signed-out session);
   - the `amr` shape;
   - a real deploy loading `/api/console/agents` from `included_files`.

   These are Quinn's 4 skipped tests plus the deploy check.
3. The owner runs migration `20261208120000` on both projects (§4).

When all three are done, I re-run the suite and lift the veto in writing here.

## 9. P2b: the console client (`console-site/**`), ADR 0004 and open rulings, 2026-12-08

### 9.1 Verdict

**The veto stays. Two client findings block it (P2-13, P2-14), plus the server item already being fixed (P2-15).** All three are small. Everything else in the client is approved.

| Check | Result |
|---|---|
| Six auth files in `console-site/js/auth/` | Byte-identical to `site/app/js/auth/` (`cmp`) |
| Vendored supabase-js | Same SHA-256 `6ab06523…62e0b7` as the main site and my P1 rebuild |
| Console client setup (`js/console/session.mjs:26-32`) | Its own client from `GET /api/console/config`, `sessionStorage` with its own key, the vendored `createClient`. It never calls `getAuth()` and never touches `localStorage` (grep) |
| Identity on API calls (`api.mjs:98-102`) | `Authorization: Bearer` only, `credentials: "omit"`, `redirect: "error"`, `no-store` |
| Output | `dom.mjs` `h()` writes text nodes only. The grep finds no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function` in `js/console` or `js/pages`. Agent text streams into `textContent` (`chat.mjs:101`). Every `href` is a fixed hash route, the static main-origin meta, or a GitHub URL built from a SHA that matches `SHA_RE` |
| QR image | `src` only for a `data:image/(svg+xml|png)` URI (`app.mjs:127`). The setup key is shown as text |
| Redirects | `next` goes through `safeNext(v, "/")` (same host, no `//`, `\`, encoded slash or dot segment) |
| HTML (5 pages) | No inline `<script>`, `<style>`, `style=` or `on*=`. Every form is `method="post"`. `/reset/` has `<meta name="referrer" content="no-referrer">` |
| Approve hash (A44, V7) | The page draws the diff only from `JSON.parse(canonical)` and hashes that same string (`proposals.mjs:92-94`, `diff.mjs:103-112`). The server compares it with the stored hash |
| Sign-in | Password plus TOTP; no Google, no sign-up link; Approve needs a fresh step-up (`stepUp`) |
| Tests | Ines's client unit tests: 14 of 14 (now also `tests/console/client.test.mjs`). `npm test`: 356 tests, 351 pass, 0 fail, 5 skipped (the dev-project tests) |

### 9.2 Findings

| ID | Severity | Where | Risk | Fix | Owner |
|---|---|---|---|---|---|
| P2-13 | **medium (blocks)** | `console-site/js/console/proposals.mjs:112-150, 287-307`; `diff.mjs:5-6` | The owner can approve without seeing every changed line. This is the confused-approval threat behind A41: hidden diff lines defeat the review. Two ways it happens: (1) a new or deleted file shows 200 lines and hides the rest behind "Show the rest", yet counts as opened, because it is only "big" past 400 changed lines; (2) a big file starts "Not opened yet", and the page only warns. So a 1,000-line new file can hide its last 800 lines while Approve is live. | Approve stays `aria-disabled`, with the reason given in text, until every file is opened **and** every "Show the rest" is expanded. Folds of unchanged context lines may stay folded. The server can't enforce this, so add a client test: (a) one 300-line new file, (b) one 500-line change; Approve enables only after both are fully drawn. | agent-console-engineer (Ines), with Wren for copy |
| P2-14 | **medium (blocks)** | `netlify/lib/console/policy.mjs` `contentReason` / `isPlainText`; diff rendering | Verified: proposed content with U+202E (right-to-left override), U+2066-2069 (isolates) or U+200B (zero-width space) passes the content check (`contentReason` returns `null`). Bidi controls make a line display in a different order from how it runs ("Trojan Source", CVE-2021-42574), and zero-width characters make two names look the same. The owner would approve code that reads differently from what it does. | Server: refuse proposals whose `content` contains U+202A-202E, U+2066-2069, U+200B-200F, U+2028-2029 or U+FEFF (except a single BOM at offset 0). Check this in `propose_change` and again at Approve, and also refuse when `before` contains them. Client (defence in depth): show any such character as a visible marker in the diff. Add the four cases to the tests. | Ines |
| P2-15 | **medium (blocks; fix in progress)** | `netlify/lib/console/tools.mjs`, chat and run history | A refused `propose_change` whose input held a secret is sent back to the model in the next request. It is also stored in job events and resume state in Blobs. | Redact secret-shaped substrings in the stored and re-sent `tool_use` input (and in `messages` saved by `saveState`) with `redactSecrets`. Test: a refused proposal holding an `sk-ant-` value leaves no copy in the next request (mock Anthropic `/__mock/requests`), in the job events or in the state. | Ines (second instance) |
| P2-16 | low | `console-site/index.html` and `404.html` (`<meta name="hl-main-origin" content="https://<main-host>/">`) | Guide Step 6c replaces placeholders only in the two toml files, so this link stays broken (`https://<main-host>/`). It fails harmless. | Add `console-site/index.html` and `404.html` to Step 6c, or read the main origin from `/api/console/config`. The §5 host-shape check covers it either way. | Nico (Guide), Ines |

### 9.3 ADR 0004 (`docs/adr/0004-console-v1-runtime.md`): approved

Decisions 1 to 6 match my P2 rulings (b), (c), (d), (e), (f) and (g), and the P2-1, P2-2, P2-6 and P2-8 fixes. Theo can mark it accepted once P2-13 and P2-14 are reflected in its "Consequences" (one line: Approve needs every changed line drawn; proposals refuse bidi and zero-width characters).

### 9.4 Quinn's narrowed T-LEAK-1 and D13 scanners: accepted

- The **secret-shape** test (`static-leak.test.mjs:40-42`) still scans whole files, `<code>` and `<pre>` included. That matters, because a pasted key is most likely to land there.
- Only the "reads a server-only variable" and D13 "links to the console" checks skip prose, `<pre>`, `<code>` and comments. The Guide must name those variables and placeholders, and both narrowed tests still prove that they fail on a real `src`, `href`, `fetch(` or `process.env` read.

### 9.5 Ruling on Theo's P7-1 / ADR 0003 §8: no sign-in on main-site previews in v1. Confirmed

Adding the dev project's host to the production `/app/*` CSP would widen the live policy for every user to cover a second project the console doesn't use. Previews fail closed: no sign-in, no Anthropic key (A48). Local runs cover the dev project. Revisit only with a separate preview-context CSP, if Netlify ever offers one in `netlify.toml` contexts.

### 9.6 Ruling on Turnstile for the console `/login/` (A15): doesn't block the veto; a G1 item

1. Turnstile protects only the password step. A password alone gets an `aal1` session, which every console function refuses (403 `mfa_required` before the role is read). The account must also be in `CONSOLE_ADMIN_USER_IDS`, sign in with a password, and pass a fresh TOTP to Approve.
2. Sign-in and MFA verification are limited by Supabase Auth per IP, and the console is off by default.
3. Turnstile would not slow TOTP guessing, because it doesn't cover the MFA verify call.

Conditions until it's built:
- the console password is long, unique and stored in a password manager;
- turn on leaked-password protection when the plan allows (A39);
- the owner reads Supabase Auth logs weekly while `CONSOLE_ENABLED=true`.

**Watch-out (Nico, Iris):** Supabase's CAPTCHA setting is per project. Turning it on for the main app's launch also requires a token on **console** sign-in, which doesn't send one, so console sign-in would fail (closed). Build console Turnstile, with CSP entries limited to `/login/` (A15), **before or together with** the project-wide switch.

**Open, for qa-engineer on the dev project:** whether Supabase limits TOTP attempts per factor, not only per IP. Record the result in T-MFA-3.

### 9.7 Ada's P9-1 note: noted

The `not_after` expiry is modelled in the mock and tested against the real guard. That proves our wiring only. T-SESS-1 on the dev project is still the proof of Supabase's behaviour.

### 9.8 Exactly what still blocks lifting the veto

**Code (ours, small):**
1. P2-13: Approve gated on every changed line being drawn, with a test (Ines).
2. P2-14: server refuses bidi and zero-width characters at propose and at Approve, with tests (Ines).
3. P2-15: secret redaction in history, events and state, with a test (Ines, in progress).

**Proof (owner side, with Quinn):**

4. Migration `20261208120000` run on the dev project and production (§4).
5. On the dev project: T-SESS-1, T-MFA-2, T-TOK-4 and the `amr` shape (the 5 skipped tests).
6. A real console deploy where:
   - placeholders are replaced and the §5 host-shape check passes;
   - `/api/console/agents` loads from `included_files`;
   - the P2-10 header check passes;
   - one real Approve lands on a test branch with `CONSOLE_GITHUB_BRANCH`, then main.

When 1 to 3 land, I re-review the diffs. When 4 to 6 are reported, I lift the veto here in writing. Until then, `CONSOLE_ENABLED` stays unset.

Not blocking: P2-10 (meta tags and header check), P2-11, P2-16, the `neverReason` test from §8, and Turnstile (G1).

### 9.9 Re-review of P2-13, P2-14 and P2-15 (W4-IC client, second Ines server), 2026-12-08

**Result:** P2-13 and P2-15 are fixed and approved. P2-14 is fixed on the client and for most characters on the server, but the server set misses the line separators: **P2-17, one small blocking item.** The veto stays until P2-17 lands. After that, only the owner-side items in §9.8 (4 to 6) remain.

| ID | Result |
|---|---|
| P2-13 | **Fixed.** `createGate(total)` counts every fold, with `foldCount`: unchanged-context folds, "Show the rest" on new and deleted files, and the closed state of big files. That's stricter than I asked, which is fine. Each key counts once, capped at `total`. Approve keeps `aria-disabled="true"` (still focusable) with a visible caption ("Open all folded parts to approve. N left."); a press while gated moves focus to "Open next". Ines's browser run: 19 of 19 at both widths with axe, and Approve commits to the GitHub mock |
| P2-14, client | **Fixed.** `HIDDEN_CHAR_RE` covers C0 (except tab and LF), DEL, C1, U+00AD, U+034F, U+061C, the Hangul fillers, U+180B-180F, U+200B-200F, **U+2028-202E**, U+2060-206F, U+FEFF, U+FFF9-FFFB and the tag block U+E0000-E007F. The character is shown as a chip and never inserted into the DOM |
| P2-14, server | **Partly fixed.** `HIDDEN_CHARS` (`policy.mjs:193`) refuses bidi controls, isolates, U+200B-200F, U+2060-2064, U+FEFF, U+00AD and U+180E in content, title and summary, at `propose_change` and at Approve. See P2-17 for what it misses |
| P2-15 | **Fixed** on the chat and background-run paths: next model request, job events and stored `console-jobs` keys (tests in `review-fixes.test.mjs`) |

| ID | Severity | Where | Risk | Fix | Owner |
|---|---|---|---|---|---|
| P2-17 | **medium (blocks; one regex)** | `netlify/lib/console/policy.mjs:193` (`HIDDEN_CHARS`) | Verified: the server accepts **U+2028** (line separator), **U+2029** (paragraph separator), U+0085 (NEL), the C1 range and the tag block. JavaScript treats U+2028 and U+2029 as line breaks: `let x = 1; // note<U+2028>x = 2` runs `x = 2` (checked in Node), but the line reads as one comment. Today only the client chip warns the owner, and the server is the control that can't be skipped (agent-security control 5). | Make the server set at least the client's set, minus tab, LF and CR. Ideally import one shared pattern into a test that asserts the two sets are equal. Add test cases for U+2028, U+2029, U+0085 and U+E0041. | agent-console-engineer (Ines) |

**My call: should hidden characters also gate Approve? No, once P2-17 is in.**
- The server then refuses every such character in new content, the title and the summary, so a stored proposal can't add one.
- A chip can then appear only on `before` text, meaning removed lines or folded context already on `main`.
- Any line the proposal keeps is part of its new content, so it is refused too. A proposal that touches such a file must remove those characters.
- So the chip is information, not a decision point.

Keep the client chips as a second layer. If the client ever sees a hidden character in **new** content (for example from server drift), gate Approve on it. That's a one-line belt-and-braces check that costs nothing.

**Not security, but red now:** `tests/console/client.test.mjs` "copies are byte-identical" fails because `console-site/css/console.css` differs from `docs/design/visual/css/console.css`. That's parallel design work (Sable, P4) and needs re-syncing before the gate. The six auth files are still byte-identical (`cmp`).

**What I verified:**

| Command | Result |
|---|---|
| `node --test tests/console/client.test.mjs` | 18 tests: 17 pass, 1 fail (the CSS copy, above) |
| `node --test --experimental-test-module-mocks "tests/console/*.test.mjs"` | 109 tests: 108 pass, 1 fail (same) |
| `npm test` | 364 tests: 358 pass, 1 fail (same), 5 skipped (the dev-project tests) |
| Probe of `contentReason` and `checkProposalFiles` | Accepts U+2028, U+2029 and U+0085 (P2-17); accepts `before` with U+202E (fine, per the ruling above) |
| Node check of U+2028 inside a `//` comment | The code after it runs |

### 9.10 Veto status

**The veto stays: `CONSOLE_ENABLED` remains unset.**

Remaining code item: **P2-17**, plus a green suite once the CSS copy is re-synced. When both land, I re-run the suite and the probe, and I don't need another full review.

Remaining owner-side items (§9.8, 4 to 6):
- the migration on both projects;
- the 5 dev-project tests (T-SESS-1, T-MFA-2, T-TOK-4, the `amr` shape);
- the real console deploy:
  - placeholders replaced and the host-shape check passing;
  - the agents list loading from the bundled files;
  - the header check passing;
  - one real Approve on a test branch, then on `main`.

When those are reported, I lift the veto here in writing.

### 9.11 Final code re-run (P2-17, CSS re-sync, Ines's client batch), 2026-12-08

**Security review: approved for the v1 console code** (`netlify/lib/console/**`, `netlify/functions-console/**`, `console-site/**`), as of HEAD `ba96e50` with P2-17 in `a677e10`. No code item blocks any more.

| Check | Result |
|---|---|
| P2-17 server set (`policy.mjs:196`) | **Fixed.** I scanned every code point from U+0000 to U+E007F (surrogates excluded): **0** characters are flagged by the client's `HIDDEN_CHAR_RE` but accepted by the server's `contentReason`. That covers U+2028, U+2029, U+0085, C1, U+E0041 and U+3164. Tab, LF and CR stay allowed |
| Client hidden-character gate | **Approved.** An added line holding a hidden character keeps Approve `aria-disabled` for good, with a plain reason. My ruling in §9.9 said this was optional; it is now in |
| `trackHeight` (`dom.mjs`) | **Approved.** It writes only a number in `px` through CSSOM (`style.setProperty`) on `<html>`. CSP `style-src` doesn't apply to CSSOM, so it needs no `'unsafe-inline'`; that matches Ines's claim. No data reaches it |
| Start-failure copy (`session.mjs`, `app.mjs`) | **Approved.** Copy only. The cards name no console, address or cause (A12) |
| `console.css` | `cmp`-identical to `docs/design/visual/css/console.css` |
| Shared auth files, vendored supabase-js | Still byte-identical; SHA-256 starts `6ab0652365522185` |
| `npm test` (twice) | 366 tests: 361 pass, 0 fail, 5 skipped (the dev-project tests) both times. The P6-2 timing flake didn't show (Quinn is fixing it) |
| Console tests | 111 of 111 |
| Guard mutation check (`tests/auth/mutation-check.mjs`) | 77 mutants, 0 survived |
| Secret scan of the 57 commits from the merge base with `origin/main` (`b84f0ff`) to `HEAD` | No key-shaped value (Anthropic, GitHub, AWS, private key, Stripe, `sb_secret_`, long `sb_publishable_`); no JWT; no tracked `.netlify/` or `.env*` |

### 9.12 Push to `main`: no security objection

The console ships **off**: with `CONSOLE_ENABLED` unset, every console function answers 404 before reading a token, and so does the config route.

Conditions:
1. The owner asks for the push (no agent pushes on its own: CLAUDE.md, change-discipline).
2. Push what was scanned above, or re-run the same scan on anything added after `ba96e50`.
3. Main site: before the placeholders are replaced (Guide Step 6c), the deploy has a CSP with `<project-ref>`, which blocks sign-in. That fails closed and is expected (§5).
4. Console site: deploy it with `CONSOLE_ENABLED` and `CONSOLE_ADMIN_USER_IDS` unset (Guide Step 9).

### 9.13 Veto status

**The `CONSOLE_ENABLED` production veto stays in force. Only owner-side items remain**, from §9.8:
1. Migration `20261208120000` run on the dev project and production; read the notice line.
2. On the dev project: T-SESS-1, T-MFA-2, T-TOK-4 and the `amr` shape (the 5 skipped tests), plus T-MFA-3 (per-factor TOTP limit), recorded by Quinn.
3. A real console deploy:
   - placeholders replaced and the §5 host-shape check passing;
   - `/api/console/agents` loading from `included_files`;
   - the P2-10 header check passing;
   - one real Approve on a test branch (`CONSOLE_GITHUB_BRANCH`), then on `main`.

When those three are reported, I lift the veto here in writing. Until then, `CONSOLE_ENABLED` stays unset in every context.

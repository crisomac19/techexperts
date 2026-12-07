# Owner decisions and first code: verification (Re-run 2)

Owner of this note: qa-engineer (Quinn). Date: 2026-12-07. Follows `docs/qa/auth-design-verification.md` (Re-run 1). Scope: owner decisions D15 to D21, ADR 0002 accepted, the fixes for I1 to I8, and the first code (`netlify/functions/chat.mjs`, `site/assets/js/chat.js`). Nothing was committed or pushed.

**Tree under test:** started on `HEAD` = `cc14c52`, `origin/main` = `f17a8f4` (re-fetched at the end; unchanged). While I worked, Vera finished `docs/security/auth-and-console-review.md` section 18 (commit `7cb4d2d`) and the session saved my first test files as a `wip` commit (`6015f98`). The code under test did not change (`chat.mjs`, `chat.js` identical in all three). I did not touch the review.

**Files I wrote or changed:** `package.json` (only the `test` script), `tests/e2e/chat-widget.spec.mjs` (new), `tests/functions/chat-provider-errors.test.mjs` and `tests/functions/chat-body-cap.test.mjs` (new), this note, one pointer line in `docs/qa/auth-design-verification.md`. Lockfile untouched.

## Round 2 final check (2026-12-07, after the owner's go-ahead on B1, B2, N1 to N4)

**Tree under test:** branch `claude/brave-dijkstra-3reuyq` at `065aaec`, 10 commits ahead of `origin/main` = `c72fa7b` (an ancestor of the branch, so the push is a fast-forward). The local `main` ref is stale at `4a2c930`: fetch and update it before fast-forwarding. Working tree clean apart from this note. Nothing committed or pushed by me.

### Results

| # | Check | Result | Command |
|---|---|---|---|
| R1 | `npm test` | **pass, 34 of 34** (was 31; Juno and Rafa added tests) | `npm test` at the repo root |
| R2 | `tests/e2e/chat-widget.spec.mjs`, desktop Chrome and Pixel 7 profiles | **pass, 18 of 18**. Whole-page axe (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) now asserts an empty violations list, with the widget open: **0 violations on both profiles**. The two old `known` allowances and the `test.fail` are gone. | `cd <scratch>/qa/e2e2 && SITE_DIR=/home/user/techexperts/site npx playwright test chat-widget.spec.mjs --trace off` |
| R2b | Extra probe (not in the repo): widths 320, 412, 480, 481, 768 on both profiles, widget closed | **pass, 10 of 10**: accessible name is exactly "Ask Hearthlist" at every width; the text label is visually hidden at 480 px and below (still in the accessibility tree) and shown from 481 px; axe 0 violations at every width | throwaway spec in the scratch dir |
| R2c | AFTER caption colour `#2A6F7F` on `#EAF5EE` | **5.11:1**, computed with the WCAG formula, and axe `color-contrast` is clean | python, WCAG relative luminance |
| R3 | 25 `knowledge/**/*.test.mjs` | **19 pass in this sandbox**; 6 files fail only because a package is missing here (below); **0 real failures** | per-file `node --test --experimental-test-module-mocks` |
| R3b | The 6 missing-package files, re-run from the scratch install that has the packages | **6 of 6 pass** (stripe 4, pglite 9, playwright offline 1, install-button 1, `@netlify/blobs` 4, tab-bar 1) | scratch `run/` dir with a copy of `knowledge/` |
| R4 | Python tests in `01-headers-config-check` | **pass, 12 of 12** (was 4: console profile and new rules added) | `python3 -I -m unittest discover -s ... -p 'test_*.py'` |
| R5 | Header checker on root `netlify.toml` | prints `OK`, exit 0 | `python3 -I .../check_netlify_toml.py netlify.toml` |
| R6 | Team lint | `13 agents, 34 skills, agent descriptions ~989 tokens`, `team lint: OK` | `node knowledge/agent-builder/examples/01-team-lint/lint-team.mjs .` |
| R7 | Secret, email and sensitive-file scan of the diff `c72fa7b..HEAD` | **clean**: no key-shaped string, no email address, no `.env*`, `.pem`, `.key`, credentials or settings file; commit author `noreply@anthropic.com`; the tracked `.pyc` files are deleted and `__pycache__/` is ignored | grep over `git diff -U0` |

Missing-package files in this sandbox (not failures; they need the dev packages): `api-integration-expert/examples/01-stripe-webhook-verify` (`stripe`), `data-auth-engineer/examples/01-household-rls-pglite` (`@electric-sql/pglite`), `mobile-pwa-expert/examples/02-offline-shell` and `03-install-button` (`playwright`), `netlify-engineer/examples/03-background-job-progress` (`@netlify/blobs`), `ui-designer-apple-liquid-glass/examples/02-glass-tab-bar` (`playwright`). All six pass from the scratch install. Totals: 19 pass in the sandbox, 6 pass only with packages, 0 fail for a real reason.

### Status of the findings

| Id | State | Evidence |
|---|---|---|
| B1 | **closed** | `aria-label` removed from the launcher (accessible name from its visible text); play-demo label now starts with the visible text ("2:10 · Captions available. Play 2-minute Hearthlist tour"). Tests R2 and R2b. |
| B2 | **closed** | "Before" illustration text uses solid colours with no opacity; struck-through "Gutters" row no longer faded; AFTER caption `#2A6F7F` (5.11:1). Whole-page axe 0 violations. Caveat: contrast was checked by axe and by calculation, not by eye on a device. |
| N1 | **closed** | `knowledge/supabase-auth-engineer/docs/04-supabase-pkce-and-redirect-urls.md` now lists the exact three production URLs and keeps wildcards for the dev project only. One line (20) still quotes Supabase's own docs example `https://**--my_org.netlify.app/**`; it sits in the "what the docs say" part, is marked as such, and the Hearthlist section overrides it. |
| N2 | **mostly closed** | the stale "other documents still show older URLs" line in `docs/api/auth.md` is gone. The Needs block in `docs/deployment-netlify.md` (about line 413 onward) is now a current hand-off, but its agent-builder sub-items (`knowledge/netlify-engineer/docs/02`, the checker console profile) are already done; remove them when Nico next edits. Low. |
| N3 | **closed** | D7 in `docs/decisions.md`, `docs/expert-roster.md` S18 and the build plan rule 1 now say production-context only and that Free cannot scope to Functions (A48). Remaining "Functions scope" strings are in "never say this" statements and cards. |
| N4 | **closed** | `tests/functions/chat.test.mjs:6` builds the dummy key at run time. |

### Not run (not evidence of anything)

Real WebKit, iPhone and Android devices (the Pixel profile is Chromium emulation, 412 px wide; 480 px was checked by resizing), VoiceOver, TalkBack, Lighthouse, real Supabase, the real Claude API, any Netlify deploy. T-KILL-2 (does the `ignore` line skip a manual "Trigger deploy"?) and T-ENV-1 (no secret in deploy-preview or branch contexts) are real-Netlify checks and remain open; they are Nico's request to me and must be done on the owner's Netlify before enabling a Git-linked deploy. Also not re-checked: Vera's `check-wrappers` bypass inputs beyond the example's own tests.

### Gate verdict (docs and knowledge changes, plus the landing-page and chat fixes, to `main`)

**G-push round 2: pass. Ready to fast-forward `main` from `c72fa7b` to `065aaec`.** No blocking item: every automated check passes or fails only for a missing package that passes when installed. Conditions that stay on the owner and do not block the push: the main site's own Anthropic key with a monthly spend limit, Production context only, before a Git-linked deploy (Vera, section 18.1); T-KILL-2 and T-ENV-1 on real Netlify before the console goes live.

## Verdict (Re-run 2 first pass, superseded by "Round 2 final check" above)

**G-push (docs plus first code): pass with conditions. Ready to push to `main`.** No blocker in the code or tests: every automated check passes, the chat hardening and the widget trimming work in a real browser, and no secret or real email is in the diff. Conditions (none blocks the push, details below): the owner must confirm the main site's own Anthropic key with a spend limit before a Git-linked deploy (Vera's gate, section 18.1); the landing page has two axe findings that were already on `origin/main` and are not caused by this change (B1, B2); one knowledge note still proposes wildcard redirect URLs (N1).

Not evidence of anything on a real device, real WebKit, real Netlify, Supabase or the real Claude API. The Netlify platform rate limit (the burst 429 of T-CHAT-1) is platform behaviour and cannot be exercised locally; only its configuration is tested.

## Results

| # | Check | Result | Command (from `/home/user/techexperts` unless noted) |
|---|---|---|---|
| 1 | `tests/**` | **pass, 31 of 31** (chat function 16, provider errors 7 (new), body cap 2 (new), history trimming 6) | `npm test` = `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` |
| 1b | Same without the flag | 6 pass, 1 file fails (`mock.module is not a function`), so the flag is required and is now in the script | `node --test "tests/**/*.test.mjs"` |
| 2 | 24 `*.test.mjs` under `knowledge/**/examples` | **24 of 24 pass** (needs the dev packages: run from the scratch install, see below) | loop over `find knowledge -path '*examples*' -name '*.test.mjs'` from the scratch `run/` dir |
| 3 | My Playwright examples (`qa-engineer/examples/01`, `02`) | pass, 18 of 18. **iPhone project ran on Chromium, not WebKit** | `playwright test -c playwright.config.mjs --trace off` (scratch copy) |
| 4 | Python headers check | pass, 4 of 4; `check_netlify_toml.py netlify.toml` prints `OK` | `python3 -I -m unittest discover -s knowledge/netlify-engineer/examples/01-headers-config-check -p 'test_*.py'` |
| 5 | Team lint | pass: `13 agents, 34 skills, agent descriptions ~989 tokens`, `team lint: OK` | `node knowledge/agent-builder/examples/01-team-lint/lint-team.mjs .` |
| 6 | ADR checker, ADR 0002 | pass, exit 0 (status line reads `accepted`) | `node knowledge/software-architect/examples/01-adr-push-provider/check-adr.mjs docs/adr/0002-supabase-auth-and-roles.md` |
| 7 | Ada's PGlite suite from `docs/api/data-profiles.md` §9 | **pass, 46 of 46** | extracted with `sed` by fence line: tests = lines 318 to 589, stubs 595 to 618, §2 27 to 102, §4 133 to 178, §10 630 to 643, not_after 663 to 673, §11 700 to 712 |
| 7b | Mutations on that suite | `security definer` removed from `session_is_live`: **6 fail** (26 to 30, 34), as §9 says. `user_id` filter in `my_mfa_factors` replaced by `true`: **5 fail** (36, 38, 39, 40, 45), as §9 says | same dir, `sed` on a copy |
| 8 | Chat widget in Chromium (desktop and Pixel 7 profile) | **32 of 32 pass** over 2 runs (16 each; plus a 64-run repeat for flakiness); details below | `SITE_DIR=<repo>/site npx playwright test chat-widget.spec.mjs --trace off` |
| 9 | Mutation checks on the new tests (mine) | removing `history = trimHistory(history)` from a copy of `chat.js`: long-conversation test fails in both projects. Removing the Origin check from a copy of `chat.mjs`: test 5 fails. Raising `MAX_TOTAL_CHARS` tenfold: test 7 fails. Skipping the `RateLimitError` branch: provider test 1 fails. Removing the 60,000-character body cap: the new body-cap test fails (it was not caught before: Vera, section 18 C1) | copies in the scratch dir |
| 10 | I1 to I8 recheck | see next section | greps below |
| 11 | Secret and email scan, 75 changed files (diff to `f17a8f4`, working tree, plus untracked) | **pass**, see "Scan" | commands below |

### Chat widget, in a real browser (check 8)

A static server for `site/` (Node `http`, port chosen by the OS) and `/api/chat` stubbed with `page.route`. All other hosts are answered empty, so nothing outside the machine is contacted and the real Claude API is never called. The stub applies the same rules as `validate()` in `chat.mjs` (20 messages, 2,000 per user message, 3,200 per assistant message, 12,000 total, strict alternation, ends with a user message), so a trimming bug shows up as a 400.

| Behaviour | Result |
|---|---|
| Normal reply shown; request body is `[{role:"user",...}]` | pass |
| 14 turns, each a 1,900-character question and a 3,000-character reply (about 68,000 characters in total): never a 400, no error bubble, the last request stays at 12,000 or fewer characters, starts with a user turn, and ends with the newest question | pass. Without the trimming line the same test fails at turn 5 |
| Stubbed 400: friendly text "That conversation got too long for me to follow, so I've started a fresh one. Please ask your question again." (the server's own error text is not shown); the next question is sent with an empty history | pass |
| Busy text (the `CHAT_ENABLED=false` answer) displayed as the bot message | pass |
| Stubbed 429 (platform rate limit, plain-text body): "Sorry, the helper is unavailable right now." and the input is re-enabled | pass |
| Console errors or warnings in every scenario | none other than the browser's own "Failed to load resource" line for the stubbed 400 and 429, which the tests allow for by name |
| axe (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) scoped to the open chat panel | **0 violations** |
| Escape closes the panel and focus returns to the launcher | pass |
| axe on the whole page with the widget open | **2 rules fire, both already on `origin/main`**: see B1 and B2. The spec fingerprints the rule ids, so a third rule fails it |

One honest note: my first full run showed the long-conversation test failing once in the desktop project. The cause was an un-awaited `expect(...).toHaveCount(0)` in my own spec (a rejected promise nobody waited for). I fixed it by awaiting it; the test then passed 12 of 12 repeats and 64 of 64 across the whole file. I could not reproduce a failure after the fix.

### I1 to I8 recheck

Method: a script walks every `<main-host>/...` and `<console-host>/...` URL in 226 tracked docs, skills, agents and knowledge files (excluding the history notes `docs/qa/`, the review and the changelog) and flags any path outside the canonical list; plus the greps you listed.

| # | State | Evidence |
|---|---|---|
| **I1a/b** callback list | **closed** | Canonical list (`docs/api/auth.md` §1 = ADR 0002 §2): main `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/callback/`; console `/`, `/login/`, `/forgot/`, `/reset/`; production allow-list is exactly `/app/auth/callback/`, `/app/reset/`, `<console-host>/reset/`; Site URL `<main-host>/app/`; dev list `http://localhost:8888/**` and `https://deploy-preview-*--<main-site-name>.netlify.app/**`. Every host-qualified URL in `docs/deployment-netlify.md` §4, `docs/api/data-auth-settings.md`, `docs/design/flows/auth.md`, `docs/04-agent-console.md`, `docs/03-architecture.md`, ADR 0002, the `supabase-auth-flows` skill and the `01-pkce-callback` example is in the list, always with the trailing slash. Only exception: N1 |
| **I1c** console callback | **closed** | `/console/auth/callback` and `/auth/callback` on the console appear only in "there is no" statements, in `docs/api/auth.md:43` (stale, N2) and in a history Handoff (`docs/design/flows/auth.md:694`). `/app/auth/confirm`: 12 hits, every one a negation or a test name |
| `site/console/` outside "moved from" | **closed** | Remaining hits are intentional: deny-list entries (`docs/04-agent-console.md:237`, `agent-security` skill, allow-list example), "no longer exists" (`docs/03-architecture.md:145`), Option B rejected (ADR `:229`), "moved from" (build plan 233, 324), history (review) |
| **I2** `requireConsoleAdmin(req` / `requireUser(req` | **closed** | zero current-guidance hits; only the changelog and my Re-run 1 note quote the old form. Wrapper form everywhere; `console-run.mjs` now uses `requireConsoleAdmin(handler)` |
| "403 or 503" | **closed** | only the review and my old note quote it |
| **I3** | **closed** | no "placeholder" for `session_is_live`; `docs/api/data-profiles.md` cites "ADR 0002 section 4 step 4" |
| **I4** bare `GITHUB_TOKEN` | **closed** | zero hits outside `docs/qa/` and the review's own history rows; `CONSOLE_GITHUB_TOKEN` in the env-var table, `console-run`, its test and the commit-flow README |
| **I5** `is_member` | **closed** | skill now `private` schema, `search_path = ''`, revoke execute |
| **I6** 8-character minimum | **closed** | 12 everywhere; the copy example says "Use at least 12 characters."; the only "8" left are `docs/api/data-auth-settings.md:22` quoting Supabase's own "less than 8" wording and a Handoff in `docs/design/flows/auth.md` |
| **I7** "32 skills" | **closed** | no stale count (`lint-team.mjs` mentions 32 as a preload limit, correct) |
| **I8** A47 `{{ .SiteURL }}` | **closed** | every current hit says "never `{{ .SiteURL }}`"; one exception is a quote of Supabase's own template in `knowledge/supabase-auth-engineer/docs/02` line 16 (a reference note, marked as what the docs say) |
| **I8** A48 "Functions scope only" | **mostly closed** | the skills (`secrets-management`, `netlify-platform`), `docs/03-architecture.md`, `docs/04-agent-console.md` and the knowledge notes are fixed. Three plain "Functions scope" promises remain: N3 |
| **I8** L1, L2 | **closed** | the secret-key dummies are built at run time in the guard test; `.gitignore` has `.env.*` with `!.env.example` |
| Broken link `decisions.md` to `api/auth.md` | **closed** | `docs/api/auth.md` exists; link walker over the 53 `.md` files in the diff: 0 broken |

### Scan (check 11)

75 files at the time of scanning (everything that differs from `f17a8f4` in the working tree, plus untracked). Patterns: `sk-ant-`, `sb_secret_`, `ghp_`, `github_pat_`, `AKIA`, `sk_live_`, `whsec_`, `xox*`, PEM blocks, dotted JWTs, `sbp_`, Resend and Google key shapes, long base64 and hex.

- **No real secret.** Pattern hits with a body: `tests/functions/chat.test.mjs:6` (a dummy `sk-ant-test-…` value used to prove the key never appears in a response) and one prose line in the review. The repo's own scanner (`security-expert/examples/03-secret-scan`) reports those same two findings in that one test line, plus three lines of my Re-run 1 note (already on `origin/main`; they quote the dummy names `sb_secret_dummy_...` in prose, no key), and nothing else. Prefix-only hits (about 40) are rules, "never" statements and dummies. The long-string hits are file paths in prose.
- **Emails:** only `owner@example.com`, `jess@example.com`, `name@example.com`, `nobody@example.com`, `known@example.com`. Commit author on the 12 commits since `origin/main`: `noreply@anthropic.com`. As before, I cannot know the owner's real address; this checks "no address other than `example.com`".
- **Sensitive filenames** (`.env*`, `*.pem`, `*.key`, `credentials*`, `settings.local.json`): none.
- `chat.mjs` reads only `ANTHROPIC_API_KEY`, `CHAT_ENABLED`, `URL`, `DEPLOY_PRIME_URL`, `CONTEXT` from the environment; it logs the SDK error message and status, never the request body (tested), and never the key (tested).

## Findings

**B1 (M, accessibility, WCAG 2.5.3 Label in Name, level A). Chat launcher.** Steps: open the landing page, run axe. Expected: the button's accessible name contains its visible text. Actual: the visible label is "Ask Hearthlist" but `aria-label` is "Chat with the Hearthlist helper" (`site/assets/js/chat.js`, `launcher.setAttribute('aria-label', ...)`); axe `label-content-name-mismatch`, serious. The same rule fires on the page's own `button[data-action="play-demo"]` ("Play 2-minute Hearthlist tour"). Present on `origin/main` (line 21 of the old `chat.js`), so not introduced by this change. Voice-control users saying "click Ask Hearthlist" fail. Fix: make the label start with the visible text ("Ask Hearthlist: chat with the helper"), or drop the `aria-label`. Owner: the owner of `site/assets/js/chat.js` and `site/index.html` (orchestrator to assign). My spec has a `test.fail` for the launcher, so it reports the day it is fixed.

**B2 (M, accessibility, WCAG 1.4.3). Landing page contrast, 5 nodes** (axe `color-contrast`): the "before" illustration text at reduced opacity (`FIX BATH FAUCET??` 1.57:1, `A/C filter??` 2.49:1, `gutters before Thanksgiving` 3.24:1, struck-through `Gutters` 3.42:1) and the green "AFTER" caption on pale green at 4.43:1 against 4.5:1. Present on `origin/main`; `site/index.html` is unchanged by this branch. Fix: either hide the decorative illustration text from assistive tech and accept it as decoration (document that), or raise contrast; darken the AFTER green a touch. Owner: ui-designer-apple-liquid-glass for the colours, the page owner for the markup. The whole-page test lists both rule ids as known, so any new rule fails it.

**N1 (M, security consistency). `knowledge/supabase-auth-engineer/docs/04-supabase-pkce-and-redirect-urls.md:25-33`** proposes `https://<production-host>/app/**`, a branch-deploy pattern and `http://localhost:8888/app/**` for the allow-list. That contradicts the canonical exact-URL, no-wildcard production list (V5). An agent reading its knowledge first (as every agent must) could produce a wildcard production entry. Fix: replace the "proposed" list with the canonical one. Owner: agent-builder, with the owner's approval.

**N2 (L).** `docs/api/auth.md:43` still says other documents "still show older URLs and must be corrected"; they have been. `docs/deployment-netlify.md:47,412,419` carry the same kind of stale "Needs" (ADR §6 and `CLAUDE.md` wording, "Functions scope only" in two skills), all already done. Remove them so nobody redoes finished work. Owners: supabase-auth-engineer, netlify-engineer.

**N3 (L/M). Remaining "Functions scope" promises** (A48: Free cannot scope a variable to Functions): `docs/decisions.md:21` (D7, "Netlify env var with Functions scope"), `docs/expert-roster.md:91` (S18), `docs/chore-app-agent-build-plan.md:71`. D7 is an owner decision text, so the orchestrator should add "production context only; Free has no scoping (A48)" with the owner's agreement. The other two: agent-builder or the orchestrator.

**N4 (L, test hygiene). A new dummy key literal.** `tests/functions/chat.test.mjs:6` writes `sk-ant-test-...` as a literal, so a repo-wide prefix grep and the repo's own scanner flag it (the same thing L1 was for the guard test). The new `chat-provider-errors.test.mjs` builds its dummy at run time. I did not edit `chat.test.mjs` (a teammate's file, tests pass); change it to the run-time form too or add it to the scanner's allow-list. Owner: whoever wrote the file.

**C1 (resolved during the run). `docs/security/auth-and-console-review.md`** had a verdict line pointing to a section 18 that did not exist yet; section 18 is now committed (`7cb4d2d`) and approves the push of `cc14c52` with one owner gate: the main site's own `ANTHROPIC_API_KEY` with a monthly spend limit, Production context only, confirmed before a Git-linked deploy. I repeat that gate in the verdict. Vera's own items match mine: her C2 is my N4; her C1 (body cap not caught) is closed by `chat-body-cap.test.mjs`; her G1 (`check-wrappers.mjs` bypass inputs) is not in my scope and not re-tested here.

**Coverage gaps closed:** (1) the `test-automation` skill requires provider error mapping in function tests; `chat.test.mjs` did not have it. `chat-provider-errors.test.mjs` adds 7 tests: provider 429 to the busy text, 401 to "not configured correctly" (key not echoed or logged), other API error, non-API error (request body not logged), error after partial text, `refusal`, `max_tokens`. (2) `chat-body-cap.test.mjs` adds 2 tests: a valid conversation padded past 60,000 raw characters is refused with "That request is too large." (so only the body cap can be the reason), and the same conversation just under the cap passes.

**Not covered, for the record:** a 403 from the Origin check reaches the widget as the server text "Forbidden." and is shown as is (not tested; harmless and unlikely for same-origin use). Platform burst 429 is configuration-only (`config.rateLimit` = 20 per 60 s per IP and domain, asserted).

## Reproduce

```bash
cd /home/user/techexperts
npm test                                    # 31 tests, needs Node 22.3 or newer (mock.module) and a glob-capable --test (Node 21+)
S=/tmp/claude-0/s/351589212989/scratchpad/qa     # scratch install, outside the repo; Playwright must be 1.63.0 here (Chromium rev 1243)
# knowledge tests and the browser spec run from the scratch dir, which has node_modules -> $S/deps/node_modules
cd $S/run && rm -rf knowledge && cp -r /home/user/techexperts/knowledge knowledge
for f in $(find knowledge -path '*examples*' -name '*.test.mjs' | sort); do node --test --experimental-test-module-mocks "$f" >/dev/null 2>&1 && echo "pass $f" || echo "FAIL $f"; done
cd $S/e2e2 && cp /home/user/techexperts/tests/e2e/chat-widget.spec.mjs . && SITE_DIR=/home/user/techexperts/site npx playwright test chat-widget.spec.mjs --trace off
# config used: testDir '.', projects Desktop Chrome and Pixel 7
```

`tests/e2e/chat-widget.spec.mjs` is deliberately not matched by `npm test` (it needs `@playwright/test` and `@axe-core/playwright`, which are not repo dependencies). Adding them to `package.json` and a CI job is the netlify-engineer's and orchestrator's call.

## Handoff
Status: done
Changed: `package.json` (`scripts.test` only), `tests/e2e/chat-widget.spec.mjs` (new), `tests/functions/chat-provider-errors.test.mjs` and `tests/functions/chat-body-cap.test.mjs` (new), `docs/qa/owner-decisions-verification.md` (new), `docs/qa/auth-design-verification.md` (one pointer line). Scratch files under `/tmp/claude-0/s/351589212989/scratchpad/qa/`.
Verified: `npm test` 31 of 31; 24 of 24 knowledge test files; my Playwright examples 18 of 18 (Chromium only); Python 4 of 4 and `netlify.toml` OK; team lint OK (13 agents, 34 skills); ADR 0002 checker OK; Ada's suite 46 of 46 with both documented mutation sets failing the documented tests; chat widget 32 of 32 in desktop and Pixel 7 Chromium profiles (normal reply, long conversation with no 400, stubbed 400 reset message, busy text, 429, no unexpected console errors, axe clean on the chat panel), 64 of 64 on a repeat; five mutations of the code under test each make a test fail; I1 to I8 rechecked (closed except N1 to N3); secret and email scan of 75 files clean. Not run: real WebKit, iPhone or Android devices, VoiceOver, TalkBack, Lighthouse, real Supabase (`supabase test db`, T-SESS-1), real Claude API, the Netlify platform rate limit, any deploy.
Needs: agent-builder → (owner approval) rewrite the allow-list in `knowledge/supabase-auth-engineer/docs/04-supabase-pkce-and-redirect-urls.md` to the canonical exact list (N1); drop the "Functions scope" promise in `docs/expert-roster.md:91` (N3).
Needs: orchestrator → route B1 and B2 (landing page and chat launcher accessibility, owner of `site/` and `chat.js`, plus ui-designer-apple-liquid-glass for the colours); D7 wording in `docs/decisions.md:21` and `docs/chore-app-agent-build-plan.md:71` (N3, owner agreement); ask the owner to confirm the main site's own Anthropic key, spend limit and Production-only value before a Git-linked deploy (Vera, section 18.1); decide whether to add `@playwright/test` and `@axe-core/playwright` as dev dependencies and run the browser spec in CI.
Needs: supabase-auth-engineer, netlify-engineer → delete the stale "other documents still show older URLs" note (`docs/api/auth.md:43`) and the finished Needs lines (`docs/deployment-netlify.md:47,412,419`) (N2).
Needs: api-integration-expert (or whoever owns `chat.test.mjs`) → build the dummy key at run time (N4).
Risks / open questions: the tree moved twice during the run (Vera's section 18, the wip commit); re-run the scan if anything else moves before the push; the long-conversation test mirrors the server rules in the stub rather than calling the real handler, so a future change to the limits in `chat.mjs` must be copied into the spec and into `chat.js` (the unit test and the function test guard the same numbers); the Pixel 7 run is Chromium emulation, not a phone; T-SESS-1 on hosted Supabase is still unknown.

**Gate verdict: G-push: pass. Ready to push to `main`. Condition before a Git-linked deploy: the owner confirms the main site's own Anthropic key with a monthly spend limit (Vera, 18.1). B1, B2, N1 to N4 are follow-ups. No blocker.**

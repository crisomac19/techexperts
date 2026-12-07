# Auth design verification (T9, wave 3)

Owner of this note: qa-engineer (Quinn). Date: 2026-12-07. Scope: the Supabase Auth design branch (docs, agents, skills, knowledge examples; no app code). Nothing was committed or pushed. The only file written in the repo is this note.

**Tree under test:** `HEAD` = `99b9748` on `claude/brave-dijkstra-3reuyq` (clean working tree before this note). `HEAD` moved from `fa9ca62` to `99b9748` while I was working; that commit changes only `docs/security/auth-and-console-review.md`, and the greps below were re-checked against it.

**Diff scope.** `git merge-base HEAD origin/main` gave `4a2c930` (initial commit; 246 changed files) when I started and `edc7622` (86 changed files) later, because `origin/main` moved to `edc7622` during the session. I scanned the larger set (246), which contains the smaller one.

**Re-run 2 (owner decisions, ADR 0002 accepted, first code): see `docs/qa/owner-decisions-verification.md`.** I1 to I8 are rechecked there; this note stays as the Re-run 1 record.

## Verdict

**G-docs: pass with conditions. Ready to push the docs to `main`; not ready to build from them.** Every automated check that can run here passes (see the table). No secret, key or real email is in the diff. The inconsistencies below are all design-doc drift (wrong or stale names and URLs), none blocks a push, but several must be fixed before the auth screens or the console are built (callback URLs, guard form, `GITHUB_TOKEN`, the `is_member` skill example). Vera already lists most of them as F7a to F7g; I confirm which are still open. One of them (the callback URL list) is the kind that turns into a wildcard redirect if nobody fixes it first.

Not evidence of anything on real Supabase, Netlify, GitHub, iOS Safari or a phone. There is no app, so no real-device checklist and no axe scan of real screens applies yet.

## Results

| # | Check | Result | Command (run from `/home/user/techexperts` unless noted) |
|---|---|---|---|
| 1a | 26 `*.test.mjs` under `knowledge/**/examples`, as the repo stands (no extra packages) | 19 pass, **7 fail with `ERR_MODULE_NOT_FOUND`** (missing packages, not logic) | `for f in $(find knowledge -path '*examples*' -name '*.test.mjs'); do node --test $f; done` |
| 1b | Same 7 files with the packages installed in a scratch dir | **7 of 7 pass** (agent-loop 2/2, stripe-webhook 4/4, rls (PGlite) 9/9, worker (Blobs) 4/4, offline-shell 1/1, install-button 1/1, glass-tab-bar 1/1) | see "How the 7 were run" |
| 1c | Python check (`netlify-engineer/examples/01-headers-config-check`) | pass, 4 of 4 (unittest); and `check_netlify_toml.py netlify.toml` prints `OK` | `python3 -I -m unittest discover -s knowledge/netlify-engineer/examples/01-headers-config-check -p 'test_*.py'`; `python3 -I knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py netlify.toml` |
| 1f | Vera's three suites, rerun by me after the session restart (container state intact) | pass: `security-expert/examples/01-path-allow-list` 9 of 9, `supabase-auth-engineer/examples/03-function-auth-guard` 26 of 26, `data-auth-engineer/examples/02-pro-signed-photo-url` 6 of 6 | `node --test knowledge/<example>.test.mjs` |
| 1d | Playwright specs of my own examples (`qa-engineer/examples/01` and `02`) | pass, 18 of 18 (3 projects). **iPhone projects ran on Chromium, not WebKit** | `cd knowledge/qa-engineer/examples/01-e2e-phone-axe && playwright test -c playwright.config.mjs --trace off` (copy in scratch dir) |
| 1e | agent-builder team lint | pass: `13 agents, 34 skills, agent descriptions ~989 tokens`, `team lint: OK` | `node knowledge/agent-builder/examples/01-team-lint/lint-team.mjs .` |
| 2 | Ada's PGlite suite, `docs/api/data-profiles.md` §9 | **pass, 34 of 34** | extracted to scratch dir, see below |
| 2b | Mutation check on Ada's suite (mine): remove `security definer` from the liveness function | fails as intended: tests 26 to 30 and 34 fail (6 fail, 28 pass), matching §9's claim | same dir, `sed -i 's/security definer set search_path/set search_path/' liveness.sql` on a copy |
| 3 | ADR checker on ADR 0002 | pass (no output, exit 0). Also confirmed it can fail: an empty file gives 7 problems, exit 1 | `node knowledge/software-architect/examples/01-adr-push-provider/check-adr.mjs docs/adr/0002-supabase-auth-and-roles.md` |
| 4a | Secret-key names used as current guidance | **pass**: every hit is a "never", "removed", "superseded" or "disable it" statement, or a test/scan fixture. Detail below | `grep -rnIiE 'service_role\|SERVICE_ROLE\|SUPABASE_SECRET_KEY\|SUPABASE_ANON_KEY\|CONSOLE_PASSWORD\|CONSOLE_SESSION\|password gate\|sb_secret' docs .claude knowledge CLAUDE.md` |
| 4b | Auth callback URLs | **fail (inconsistent)**: see I1 | `grep -rnIoP '/app/auth/callback(?![/A-Za-z0-9_-])' ...` and the `/`-suffixed form |
| 4c | Guard names `requireUser` / `requireConsoleAdmin` / `requireRole` | **partly fail**: names agree; the call form does not (I2) | `grep -rnIw requireRole ...`, `grep -rnIoE '(requireConsoleAdmin\|requireUser)\(...'` |
| 4d | Liveness RPC name `session_is_live` | **pass with a stale word**: one name everywhere it is written literally; three places still call it a "placeholder" (I3) | `grep -rnI session_is_live ...` |
| 4e | Password minimum 8 vs 12 | **pass for current guidance (12 everywhere)**; two stale "8" mentions (I6) | grep over docs, `.claude`, knowledge |
| 4f | GitHub token name | **fail**: `CONSOLE_GITHUB_TOKEN` in docs and skills, bare `GITHUB_TOKEN` in 7 knowledge files (I4) | `grep -rnIP '(?<![A-Z_])GITHUB_TOKEN\b' ...` |
| 4g | Agent and skill counts 13 and 34 | **pass**: 13 files in `.claude/agents/`, 34 directories in `.claude/skills/`, 13 knowledge folders. One stale "32 skills" (I7) | `ls .claude/agents/*.md \| wc -l`, `ls -d .claude/skills/*/ \| wc -l` |
| 5a | Secret patterns in the 246 changed files (`sk-ant-`, `sb_secret_`, `ghp_`, `github_pat_`, `AKIA`, `sk_live_`, `whsec_`, `xox*`, PEM blocks, `eyJ` JWTs, long base64, long hex) | **pass**: no real secret. 39 prefix hits are all prefixes in rules or dummy test values (`sk-ant-test-not-real`, `github_pat_test`, `sb_secret_dummy_must_never_be_read`, `sb_secret_oops_wrong_slot`, `whsec_other`). No PEM block. No dot-separated JWT. The only `eyJ` hit is inside the gzip+base64 asset bundle of `docs/design/hearthlist-landing-page-design.html` (842 KB line; not in the 86-file diff, it is already on `origin/main`) | commands below |
| 5b | The repo's own scanner (`security-expert/examples/03-secret-scan`) over the changed files | 4 findings (86-file set) and 7 (246-file set), all dummies in tests or a config key name in a doc (`secret = "env(...)"`) | `node <scratch>/scan-runner.mjs <file list>` (imports `scanFiles`) |
| 5c | Owner's real email | **pass**: the only addresses in the diff are `owner@example.com` (3), `name@example.com` (2), `jess@example.com` (2), `nobody@example.com`, `known@example.com`. Commit author emails are `@anthropic.com` only. I do not know the owner's real address, so this checks "no non-`example.com` address", not "this particular address is absent" | `xargs -a <changed files> grep -IoE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'` |
| 5d | Sensitive filenames in the diff (`.env*`, `*.pem`, `*.key`, `settings.local.json`) | pass: none | `grep -iE '(^\|/)(\.env\|.*\.pem\|.*\.key\|credentials\|settings\.local\.json)'` over the file list |
| 6 | Relative markdown links in changed `.md` files | **1 broken**: `docs/decisions.md:7` links `api/auth.md`, which does not exist yet (`docs/README.md:36` says it is planned; `docs/README.md:38` lists `auth/` runbooks "to be written") | small Python link walker over the diff |
| 7 | Real WebKit / iPhone, Android phone, VoiceOver, TalkBack, real Supabase (`supabase test db`, T-SESS-1), Netlify deploy | **not run** | n/a. No app exists, no WebKit in this sandbox, no Supabase test project |

### How the 7 were run (nothing in the repo changed)

`package.json` and the lockfile are untouched. ESM ignores `NODE_PATH`, so a `NODE_PATH` route does not work. Instead:

1. Scratch dir `/tmp/claude-0/s/351589212989/scratchpad/qa/deps`: `npm i @anthropic-ai/sdk stripe @electric-sql/pglite @netlify/blobs playwright@1.63.0 @playwright/test@1.63.0 @axe-core/playwright http-server`.
2. **Playwright must be 1.63.0.** The sandbox's preinstalled Chromium is revision 1243, which is what 1.63.x expects (1.59 to 1.62 expect 1217 to 1234, 1.65 expects 1255), so other versions fail with "Executable doesn't exist" or hang. With the unpinned latest, the three browser tests hung until killed.
3. Copy `knowledge/` to `/tmp/claude-0/s/351589212989/scratchpad/qa/run/knowledge` and symlink `run/node_modules` to the installed packages, then `node --test knowledge/<example>.test.mjs` from `run/`.

### Ada's suite (check 2)

Extracted by script from `docs/api/data-profiles.md`: test file = the first `js` block of §9 (lines 305 to 502); `stubs.sql` = the stub block (lines 506 to 528); `profiles.sql` = §2 (lines 26 to 103); `promote.sql` = §4 (lines 132 to 179); `liveness.sql` = §10 (lines 538 to 553). Run in `/tmp/claude-0/s/351589212989/scratchpad/qa/ada` with `node --test profiles.test.mjs` (Node 22.23.5, `@electric-sql/pglite` latest): `# tests 34, # pass 34, # fail 0`. The doc's file names (`stubs.sql`, `profiles.sql`, `liveness.sql`, `promote.sql`) map one to one onto the blocks, so the section is runnable as written. What this does not prove (the doc says so too): the real `auth` schema, PostgREST `SET LOCAL ROLE`, `supabase test db`, and whether a `security definer` function can read `auth.sessions` on hosted Supabase (T-SESS-1).

### Secret-key names (check 4a), classified

All 94 hits were read. Current guidance only ever says "never", "removed", "replaced", "disable the legacy key" or lists them as scan patterns: `docs/03-architecture.md:17,173,177,178,289,293`, `docs/deployment-netlify.md:110-113,394`, `docs/04-agent-console.md:87,173,224`, `docs/adr/0002-supabase-auth-and-roles.md:56,57,85,108,129`, `docs/decisions.md:8,10`, `docs/api/data-profiles.md:119`, `docs/api/data-auth-settings.md:30`, the 8 skills and 3 agents that mention them, and `docs/security/auth-and-console-review.md` throughout. Stale-by-design files carry a "Superseded 2026-12-07" banner: `knowledge/security-expert/examples/02-session-and-origin/` (password, HMAC cookie; `checkRequestOrigin` still current) and `knowledge/security-expert/docs/01-owasp-session-management.md`. `knowledge/data-auth-engineer/docs/03-supabase-api-keys-and-jwts.md:20-24` marks older examples superseded. No file instructs anyone to create or read a secret key, a console password or a session secret. I re-ran the grep after Vera's commit (`99b9748`): 102 hits, up from 94. The extra 8 are 3 new lines in `docs/security/auth-and-console-review.md` §17 (test dummies and the L1 note, all in a "never"/"dummy" context) and 5 in this note. No new current-guidance hit.

## Inconsistencies found

Severity: **H** = would cause a wrong build or an insecure workaround if followed; **M** = confusing, will cause a rework; **L** = cosmetic or history.

### I1 (H) Callback URLs: three disagreements

The Supabase redirect allow-list is exact-match, so a missing slash fails sign-in and the usual "fix" is a wildcard (Vera's V5). Vera logged this as F7c; it is still open.

**a) Trailing slash on the app callback.** The skill says the pages are authored as directory index files and the allow-list entries end in `/`; the docs write it without.

| With `/` | Without `/` |
|---|---|
| `.claude/skills/supabase-auth-flows/SKILL.md:29,34,40` (`/app/auth/callback/`, and the allow-list line at 40) | `.claude/skills/supabase-auth-flows/SKILL.md:13` (route list, no slash) |
| `docs/agent-changelog.md:7` | `docs/03-architecture.md:38,212` (`redirectTo: '<origin>/app/auth/callback'`) |
| `knowledge/supabase-auth-engineer/examples/01-pkce-callback/README.md:3,14`, `pkce-callback.mjs:1,11`, `pkce-callback.test.mjs:19,21,22,30,47` | `docs/deployment-netlify.md:126,139` (the production and dev **allow-list entries**) |
| | `docs/design/flows/auth.md:19,150,230` |
| | `docs/security/auth-and-console-review.md:239` |
| | `knowledge/supabase-auth-engineer/examples/01-pkce-callback/README.md:3` and `pkce-callback.test.mjs:21` (also appear without) |

The two that matter are the **allow-list entries** (`docs/deployment-netlify.md:126,139`, no slash) against the **`redirectTo` the skill and example build** (with slash). As written, the owner would paste entries that do not match what the code sends.

**b) Email-link page.** `docs/deployment-netlify.md:127,129,140,142` allow-lists `/app/auth/confirm` (and a console `/auth/confirm`); `.claude/skills/supabase-auth-flows/SKILL.md:29,32` sends confirm links to `/app/auth/callback/?token_hash=` and reset links to `/app/reset/?token_hash=`. `/app/auth/confirm` appears nowhere in the skills, the example or the flow spec (only in deployment and in `knowledge/supabase-auth-engineer/docs/02-supabase-password-auth-and-reset.md:16`, which quotes Supabase's own SSR template). `/app/reset/` is not allow-listed at all in `docs/deployment-netlify.md`.

**c) Console callback path.** `docs/deployment-netlify.md:128,141,218` (and the header rule `for = "/auth/callback"`) put the console at the host root (`<console-host>/auth/callback`); `docs/04-agent-console.md:35`, `docs/design/flows/auth.md:21,255,317`, `.claude/skills/supabase-auth-flows/SKILL.md:22,40` and `knowledge/security-expert/examples/01-path-allow-list/allow-list.test.mjs:28` put it at `/console/auth/callback(/)`. `docs/security/auth-and-console-review.md:597` (F7c) says the choice waits on Option A/B (A45).

**Needs one list of exact URLs, with slash decided once.** Owner: supabase-auth-engineer (source), netlify-engineer (copy).

### I2 (M) Guard call form

Names agree: `requireUser`, `requireConsoleAdmin`; `requireRole` exists only as the documented alias in the guard example (`function-auth-guard.mjs:102,122-123`, README `:9`) and nowhere in docs or skills; `requireSession` appears only in "removed" statements (`docs/04-agent-console.md:87`, ADR 0002 `:85,131,157`, `docs/chore-app-agent-build-plan.md:222`).

The **form** differs. The example and the skill's note use the wrapper form `requireConsoleAdmin(handler, { approve })`; Vera ruled that the canonical one (review `:568`, F7a). Still written as `(req, ...)`:

- `docs/adr/0002-supabase-auth-and-roles.md:61` (`requireUser(req)`), `:66` (`requireConsoleAdmin(req, { approve })`)
- `docs/04-agent-console.md:46` (`requireConsoleAdmin(req)`), `:127` (`requireConsoleAdmin(req, { approve: true })`)
- `.claude/agents/agent-console-engineer.md:57`
- `.claude/skills/function-auth-guard/SKILL.md:17` (shows both; says the example uses the wrapper form)
- `docs/agent-changelog.md:7`
- `knowledge/netlify-engineer/examples/02-function-handler-test/console-run.mjs:18` and `README.md:9` (comment shows `(req, { approve })` and a `checkAdmin` that "returns null to continue")

Also open from Vera: ADR `:64` still says "403 or 503" (F7d; the skill says a single 403 for lookup failure and 500 for misconfiguration).

### I3 (L) Liveness RPC: one name, stale "placeholder" wording (F7b, open)

`session_is_live` is the only name used literally (`docs/api/data-profiles.md:7,197,221,291,468-496,540-568`, review `:527,596`, skill `function-auth-guard/SKILL.md:33`, guard example `function-auth-guard.mjs:21`, its README `:30`). Ada defined it in `data-profiles.md` §10, yet `.claude/skills/function-auth-guard/SKILL.md:33`, `knowledge/supabase-auth-engineer/examples/03-function-auth-guard/README.md:30` and `function-auth-guard.mjs:21` still call it a "placeholder name". Also `docs/api/data-profiles.md:530,539` cite "ADR 0002 section 3 step 5 / 3.5"; the liveness step is ADR section 4, step 4 (ADR `:70`) (F7g). Separately, §10 is still **unverified on hosted Supabase** (T-SESS-1), which the doc states honestly.

### I4 (H for builders) GitHub token name

Docs and skills use `CONSOLE_GITHUB_TOKEN` (18 hits: `docs/03-architecture.md`, `docs/04-agent-console.md`, `docs/deployment-netlify.md`, ADR 0002, `docs/decisions.md`, `.claude/skills/github-commits/SKILL.md`, `.claude/skills/secrets-management/SKILL.md`, review). Bare `GITHUB_TOKEN` remains in knowledge files:

- `knowledge/netlify-engineer/docs/02-environment-variables.md:20` (the env-var table; also says the key is needed on a site that must not have it, see I8)
- `knowledge/netlify-engineer/examples/02-function-handler-test/console-run.mjs:8` (`REQUIRED_ENV`), `console-run.test.mjs:6,31,36`
- `knowledge/agent-console-engineer/examples/02-github-commit-flow/README.md:17`
- `knowledge/security-expert/docs/06-github-fine-grained-pat.md:23` and `03-owasp-secrets-management.md:17`

Vera's F7e names the two security-expert files; the netlify and console-engineer ones are additional. Bare `GITHUB_TOKEN` is also the name GitHub Actions injects automatically, so a builder who copies it invites confusion.

### I5 (M) `supabase-data-auth` skill still teaches the unsafe helper (F7f, open)

`.claude/skills/supabase-data-auth/SKILL.md:19` shows `is_member` as `security definer set search_path = public`, in the `public` schema, with no `revoke execute ... from public, anon`. The same skill (line 41) and ADR 0002 require `search_path = ''`, schema-qualified names and revoked execute. An agent copying the example builds the weaker version. Owner: agent-builder (needs the owner's approval).

### I6 (L) Password minimum: 12 is current, two stale 8s

12 characters in: `docs/design/flows/auth.md:64,93,96,122`, `docs/adr/0002-supabase-auth-and-roles.md:45`, `docs/api/data-auth-settings.md:22,77`, `docs/deployment-netlify.md:283`, `docs/decisions.md:11`, `knowledge/supabase-auth-engineer/examples/02-reset-password-flow/reset-password.mjs:11` (`MIN_PASSWORD_LENGTH = 12`), `knowledge/ux-designer-apple-hig/docs/03-hig-privacy-permissions.md:26`. Stale:

- `knowledge/ux-designer-apple-hig/examples/03-ux-copy-review.md:8`: "Use at least 8 characters." (copy example; contradicts the shipped copy "Use at least 12 characters.")
- `knowledge/supabase-auth-engineer/examples/02-reset-password-flow/README.md:7`: "Wren's spec says 8"; the flow spec now says 12 (`auth.md:93`), so the sentence is out of date.
- `knowledge/ux-designer-apple-hig/docs/02-hig-onboarding-launching-writing.md:25` quotes "at least 8 characters" as a generic copy example; harmless but easy to copy.

### I7 (L) Counts: 13 agents and 34 skills confirmed

Verified on disk (13 and 34) and in `CLAUDE.md:12`, `docs/README.md:15,28`, `docs/expert-roster.md:175`, `docs/decisions.md:7`, `docs/chore-app-agent-build-plan.md:5`, and by the lint. `docs/decisions.md:20` (D1) says 12 and 32 but annotates "13 and 34 since D14", which is a fair history entry. `docs/agent-brains.md:19` and `knowledge/orchestrator/docs/02-claude-code-subagents.md:23` say "12 experts", correct (13 agents including the orchestrator). One stale: `knowledge/agent-builder/docs/02-skill-format.md:22` "Our 32 skills".

### I8 (M) Open items from Vera's final review that are still in the tree

Confirmed still present, as she lists them (A47, A48, L1, L2):

- **A47 / V1 path:** `.claude/skills/supabase-auth-flows/SKILL.md:29,32` build email links from `{{ .SiteURL }}/app/...`, so a console password reset would land on the main origin.
- **A48:** "Functions scope only" is still promised at `.claude/skills/secrets-management/SKILL.md:11` and `.claude/skills/netlify-platform/SKILL.md:24`, and "(Functions scope where the plan allows)" at `knowledge/security-expert/docs/03-owasp-secrets-management.md:16`; `docs/04-agent-console.md:153` says "Functions scope, marked secret" without the production-only-context caveat. (`docs/03-architecture.md` no longer has the promise.)
- **L1:** the guard test builds `sb_secret_dummy_must_never_be_read` as a literal (`knowledge/supabase-auth-engineer/examples/03-function-auth-guard/function-auth-guard.test.mjs:6`, also `:232`), so a repo-wide `sb_secret_` grep or the repo's own scanner flags the file.
- **L2:** `.gitignore` contains `node_modules/`, `.netlify/` and `.env` only, not `.env*` with `!.env.example`.
- Broken link: `docs/decisions.md:7` to `api/auth.md` (planned doc; either write it or drop the link).

## Reproduce

```bash
cd /home/user/techexperts
# 1a: as-is (7 fail on missing packages)
for f in $(find knowledge -path '*examples*' -name '*.test.mjs' | sort); do node --test "$f" >/dev/null 2>&1 && echo "pass $f" || echo "FAIL $f"; done
# 1b: scratch install (outside the repo), then run copies
S=/tmp/claude-0/s/351589212989/scratchpad/qa; mkdir -p $S/deps $S/run && cd $S/deps && npm init -y >/dev/null \
  && npm i @anthropic-ai/sdk stripe @electric-sql/pglite @netlify/blobs playwright@1.63.0 @playwright/test@1.63.0 @axe-core/playwright http-server
cp -r /home/user/techexperts/knowledge $S/run/knowledge && ln -s ../deps/node_modules $S/run/node_modules && cd $S/run && node --test knowledge/<example>.test.mjs
# 1e, 3
node knowledge/agent-builder/examples/01-team-lint/lint-team.mjs .
node knowledge/software-architect/examples/01-adr-push-provider/check-adr.mjs docs/adr/0002-supabase-auth-and-roles.md
# 5a, with the file list = git diff --name-only 4a2c930 HEAD (246) or origin/main..HEAD (86)
xargs -a changed.txt -d '\n' grep -InE 'sk-ant-|sb_secret_|ghp_|github_pat_|AKIA[0-9A-Z]{16}|sk_live_|whsec_|-----BEGIN [A-Z ]*PRIVATE KEY-----'
```

The Playwright browser tests need Playwright **1.63.0** in this sandbox (preinstalled Chromium 1243).

## Handoff
Status: done
Changed: `docs/qa/auth-design-verification.md` (new; the only file written in the repo). Scratch files only under `/tmp/claude-0/s/351589212989/scratchpad/qa/`.
Verified: 26 of 26 knowledge `*.test.mjs` files pass once the five dev packages are installed in a scratch dir (19 pass as-is, 7 fail only with `ERR_MODULE_NOT_FOUND`); Python 4 of 4 plus `check_netlify_toml.py netlify.toml` OK; my Playwright examples 18 of 18 (Chromium only); team lint OK (13 agents, 34 skills); ADR checker OK; Ada's PGlite suite 34 of 34, and a mutation (drop `security definer`) fails tests 26 to 30 and 34 as her note claims; secret scan of 246 changed files: no real secret, no private key, no real email, no sensitive filenames. Not run: real WebKit, real devices, VoiceOver and TalkBack, real Supabase (`supabase test db`, T-SESS-1), any deploy.
Needs: supabase-auth-engineer → one list of exact callback URLs with the trailing slash decided once (I1 a, b), and the console path decided after Option A/B; netlify-engineer → copy that list into `docs/deployment-netlify.md` §4.1, §4.2 and the header rule at `:218`.
Needs: agent-builder → (owner approval) fix `GITHUB_TOKEN` to `CONSOLE_GITHUB_TOKEN` in the knowledge files in I4; `supabase-data-auth` `is_member` example (I5); drop "placeholder" for `session_is_live` (I3); the "Functions scope only" promises and `{{ .SiteURL }}` email templates (I8, A47, A48); "8 characters" copy example (I6); "Our 32 skills" (I7); build the `sb_secret_` dummy at runtime (L1).
Needs: software-architect → ADR 0002 `:61,64,66` to the wrapper form and a single 403/500 rule (I2).
Needs: orchestrator → `docs/04-agent-console.md:46,127` to the wrapper form; `.gitignore` `.env*` (L2); resolve or remove the `api/auth.md` link at `docs/decisions.md:7`; add `docs/qa/` to the `docs/README.md` index if wanted. Push conditions from Vera's §17.1 still apply (live `chat.mjs` has no rate limit or Origin check; set the Anthropic spend limit before a Git-linked deploy).
Needs: data-auth-engineer → `docs/api/data-profiles.md:530,539` cite ADR section 4 step 4 (F7g).
Risks / open questions: `origin/main` and `HEAD` both moved during this run; the verdict is for `99b9748` against `origin/main` at `edc7622`, so re-run the scan if either moves again before the push. I could not check the owner's real address, only that no non-`example.com` address is present. The T-SESS-1 result on hosted Supabase, which decides whether the liveness RPC is usable, is still unknown.

**Gate verdict: G-docs: pass (ready to push docs to `main`), with the conditions above. Not a go for building the console or auth screens until I1, I2, I4, I5 and I8 are fixed.**

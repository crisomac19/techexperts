# Hearthlist v1: peer review P1 (platform)

Reviewer: security-expert (Vera). Date: 2026-12-08. Scope: the brief `v1-blockF.md` and ADR 0003. Precedence: owner decisions (`docs/decisions.md`), then `docs/security/auth-and-console-review.md`, then this file.

Not in scope here: Nico's two `netlify.toml` files (second pass) and the console (Ines, review P2).

## 1. Verdict

**No veto in P1.** One medium finding (P1-1) must be fixed before G-gate sign-off. Every other finding is low or informational.

| Piece | Owner | Result |
|---|---|---|
| `supabase/migrations/*.sql` (3 files) | Ada | **Security review: approved** for profiles, role lock, signup trigger, `session_is_live`, `my_mfa_factors`. P1-5 and P1-6 are low, as one forward migration |
| `site/app/js/data/profile.mjs` | Ada | **Approved**. P1-7 is low |
| `netlify/lib/auth/**`, including `dev-override.mjs` | Iris | **Approved once P1-1 is fixed**. P1-2 is a test gap |
| `site/app/js/auth/**`, including the vendored supabase-js | Iris | **Approved**. The `sed` split is accepted (§3.1). P1-3 and P1-4 are test gaps |
| `tests/auth/**` and `mutation-check.mjs` | Iris | **Approved**. 55 of 55 mutants caught |
| Google `?next=` question | Iris | **Ruled: keep the current design** (§3.2) |
| `netlify/functions/public-config.mjs`, `chat.mjs` client | Rafa | **Approved**. P1-8 is low and shared with the ADR |
| Mock gating, `tests/mocks/**`, `tests/local/run.mjs` | Quinn | **Approved**. P1-9 to P1-11 are low. Passing proxy and CA settings through is accepted with P1-9 |
| ADR 0003 §2, §3, §5, §7 | Theo | **Approved** for acceptance, with P1-8 added to §3 |
| `GITHUB_TOKEN` name risk | owner (D28) | **Accepted, with conditions** (§3.3) |

The console production veto (D13: `CONSOLE_ENABLED` stays unset) is unchanged. It is reviewed in P2.

## 2. Findings

| ID | Severity | Where | Exploit or risk | Fix | Owner |
|---|---|---|---|---|---|
| P1-1 | **medium** | `netlify/lib/auth/guard-core.mjs:82` | The guard refuses only keys that start with `sb_secret_`. Any other value in `SUPABASE_PUBLISHABLE_KEY` is accepted and sent as `apikey`. That includes a legacy `anon` key or a legacy **`service_role` JWT** (`eyJ...`). A misconfiguration that breaks owner rule V4 would then run silently on every user route. `public-config.mjs:23` and `config.js:14` already require the positive prefix; the guard is the odd one out. | Fail closed on anything that isn't `/^sb_publishable_[A-Za-z0-9_-]+$/`: answer 500 `server_error` and log the variable name only. Add a test for a JWT-shaped key and a legacy key, and add the mutant to `mutation-check.mjs`. | supabase-auth-engineer (Iris) |
| P1-2 | low | `tests/auth/guard*.test.mjs` | Test gap: a user route (`requireUser`) with **no profile row** isn't asserted as 403. My mutant V-4 (`allowedRoles` also accepts `undefined`) survived the whole suite. Today's code is correct. | Add "noProfile seed user → 403 on a `requireUser` route, handler not run", and add the mutant. | Iris |
| P1-3 | low | `site/app/js/auth/flows.js:61-63` | Test gap: nothing asserts that `?code=` leaves history **before** `exchangeCodeForSession` (R1). Mutant V-24, which removes `clean()` from the code branch, survived. The PKCE code is single-use and bound to the verifier, so impact is low. | Assert that `history.replaceState` is called before the exchange, and that the URL holds no `code` afterwards. | Iris |
| P1-4 | low | `site/app/js/auth/flows.js:24, 31` | Test gap: nothing asserts that provider error text never reaches the return value (A40, anti-enumeration). Mutant V-30 (`signUp` returns `error.message`) survived. | Assert that the return objects of `signUp`, `signIn` and `requestPasswordReset` hold no provider text for a known and an unknown address. | Iris |
| P1-5 | low | `supabase/migrations/20261208090000_profiles.sql:79-81` | The `private.*` functions revoke `execute` from `public` only. The A31 pattern also names `anon`. Not exploitable: `anon` has no `USAGE` on `private`, and `private` isn't exposed. **Unverified** whether Supabase's default privileges add an explicit `anon` grant in non-`public` schemas. | Forward migration: `revoke execute on function private.is_super_admin(), private.handle_new_user(), private.profiles_lock_columns() from anon;`. Extend T-ROLE-4 to run on the hosted dev project. | data-auth-engineer (Ada) |
| P1-6 | low | `supabase/migrations/20261208090100_session_liveness.sql:13-18` | `session_is_live()` checks that the session row exists, but ignores `auth.sessions.not_after`. A time-boxed session that has expired but whose row isn't deleted yet would read as live. The Free plan has no time-box, so `not_after` is normally null today. | In the same forward migration: `and (s.not_after is null or s.not_after > now())`. | Ada |
| P1-7 | low | `site/app/js/data/profile.mjs:17` | It relies on RLS alone to return one row. A future admin "read all profiles" policy would make `maybeSingle()` error, which fails closed but breaks the screen. | Pass the caller's id and add `.eq("id", userId)`, as `auth/index.js:39` does. | Ada |
| P1-8 | low | ADR 0003 §3; `netlify/functions/chat.mjs:125-128` | Verified in SDK 1.17.0 (`client.js:122-152`): an explicit `apiKey` stops every env and profile credential read, and an explicit `baseURL` stops a profile from setting the host. ADR §3's claim holds. The SDK still reads `ANTHROPIC_LOG` (`client.js:163`) and `ANTHROPIC_CUSTOM_HEADERS` (`client.js:178`) from env. Neither can redirect the host or the key. `ANTHROPIC_LOG=debug` could put request details in function logs (privacy rule 4); **unverified** whether bodies are included. | Every client also passes `logLevel: "warn"`. Add that to ADR §3 and to the `static.test.mjs` scanner (`apiKey`, `baseURL`, `logLevel`). Never set `ANTHROPIC_CUSTOM_HEADERS` on either site. | Theo (ADR), Rafa (`chat.mjs`), Ines (console clients), Quinn (scanner) |
| P1-9 | low | `tests/local/run.mjs:160-162` | The runner copies the caller's `NO_PROXY` and turns on `NODE_USE_ENV_PROXY=1`. On a machine whose `NO_PROXY` lacks loopback, function calls to the mocks go out through the proxy: dummy keys, mock JWTs and the seed password in sign-in requests. Nothing real leaks, but test traffic leaves the machine and the run breaks. This sandbox's `NO_PROXY` does include loopback. | Always add `127.0.0.1,localhost,::1` to both `NO_PROXY` and `no_proxy` in the child env. Otherwise, passing proxy and CA settings through is **accepted**: it's dev-only, only dummy secrets exist in that env, they aren't written to the copy's `.env` (line 179 filter), and `HOME` is redirected so no Netlify login is read. | qa-engineer (Quinn) |
| P1-10 | low | `tests/local/run.mjs:139-143, 174, 191` | `cleanup()` deletes the copy but leaves `seed-<site>.json` (which holds the run's password) and `netlify-<site>.log` in `QA_SCRATCH`. Both are mode 600 and the password is random per run. | Delete both in `cleanup()` unless `--keep` is set. | Quinn |
| P1-11 | low | `tests/mocks/static.test.mjs:40-42` | Mock gating is static only. A computed dynamic import such as `import(["..","..","tests","mocks","supabase.mjs"].join("/"))` passes the scanner (verified). The runner's copy leaves out `tests/` (`run.mjs:72`), so such an import fails in a local run, which is a good tripwire. A production deploy bundles from the full repo, though, where `tests/` exists. | Add a runtime tripwire in `tests/mocks/lib/http.mjs` `listen()` and at the top of each mock: throw if `process.env.AWS_LAMBDA_FUNCTION_NAME` is set, or if `CONTEXT` is set and isn't `dev`. Add a static check that no `netlify.toml` `included_files` names `tests/`. | Quinn |
| P1-12 | low | `.claude/skills/secrets-management/SKILL.md`, `.claude/skills/github-commits/SKILL.md`, `knowledge/security-expert/docs/03-owasp-secrets-management.md`, `docs/06-github-fine-grained-pat.md` | These still name `CONSOLE_GITHUB_TOKEN`. D28 (the owner's words) makes it `GITHUB_TOKEN`. An agent that follows the skill would build the wrong name. | Rename to `GITHUB_TOKEN` and cite D28. | agent-builder (Otto) |
| P1-13 | info | `tests/mocks/supabase.mjs` | The mocks send no CORS headers. That's fine today. | If browser e2e needs CORS later, echo exactly `http://localhost:8888`, never `*`, and only on the Supabase mock. | Quinn |

## 3. Rulings

### 3.1 The `sed` split in the vendored supabase-js: accepted

- I rebuilt it independently, following `docs/api/auth.md` §2.1, in a scratch folder: npm `@supabase/supabase-js@2.120.0` and `esbuild@0.28.2`, `--ignore-scripts`.
- The output is **byte-identical** to `site/app/js/auth/vendor/supabase-js-2.120.0.esm.min.js`. SHA-256 is `6ab06523...62e0b7`, as documented.
- The only difference from the raw build is `t.startsWith("sb_secret_")` → `t.startsWith("sb_se"+"cret_")` inside the library's own key-kind check. The behaviour is identical.
- The bundle has no `eval` and no `new Function`. The only hosts in it are a localhost default and GitHub doc links.

Conditions:
1. Every upgrade repeats this rebuild-and-compare.
2. The console's copy must have the same SHA-256. P2 checks this.

The split is only a scanner convenience. The real control is still that no `sb_secret_` value exists anywhere.

### 3.2 Iris's `?next=` for Google: keep the current design

- `next` never goes into `redirectTo` or any URL. Putting it there would force wildcard entries into the Supabase redirect allow-list, and that list must stay exact (A47).
- `startGoogle` stores it in `sessionStorage` after `safeNext`. The Google round trip comes back in the same tab, so the value survives.
- The callback reads it once, removes it, and runs `safeNext` again.
- A `?next=` in the callback URL is ignored (tested).
- Email links open in a new tab and therefore land on `/app/`. That's acceptable.

No change is needed. Mutants V-25 and V-29 (no validation on take and on store) were both caught.

### 3.3 `GITHUB_TOKEN` name (ADR 0003 risk, D28): accepted, with conditions

The owner's name stands. The risk is that generic tools read `GITHUB_TOKEN` without being asked, and on the Free plan every variable is visible to the build (A48). The conditions:

1. **Console site build:**
   - no build command;
   - no build plugins;
   - `NPM_FLAGS=--ignore-scripts`;
   - a Production-context value only.

   Nico confirms all four in `console-site/netlify.toml` in pass 2.
2. **Main site:** the main site never has `GITHUB_TOKEN` or `CONSOLE_ENABLED`, as already stated in `docs/deployment-netlify.md:110`.
3. **Static test (Quinn):** exactly one module, Ines's GitHub client under `netlify/lib/console/`, reads `process.env.GITHUB_TOKEN`. Nothing under `netlify/functions/`, `site/` or `console-site/` reads it.
4. **Token scope:** a fine-grained token, Contents read and write only, on `crisomac19/techexperts` only, expiring in 90 days or less (D7).

### 3.4 ADR 0003 sections

- **§2, dev overrides and `supabaseUrl()`: approved.** Verified in `dev-override.mjs`:
  - two names only;
  - an exact parsed-hostname match;
  - userinfo, query and hash refused;
  - a path refused on `SUPABASE_URL`;
  - value-free log lines;
  - `https:` returns `origin`.

  Mutants V-6 to V-9 were caught, along with Iris's eight. If `CONTEXT` isn't present at runtime in production, the gate fails closed. Quinn's probe shows that `netlify dev` sets `CONTEXT=dev` itself.
- **§3, explicit client: approved, with P1-8 added.** `chat.mjs` complies, and the static scanner catches `new Anthropic()` and one-option forms.
- **§5, scratch-copy CSP swap: approved.**
  - The swap runs only in a copy outside the repo.
  - A leftover placeholder fails the run.
  - The `.env` is written only into the copy, mode 600, with whitelisted names.
  - No committed config holds loopback (static test passes).
- **§7, service-worker registration: approved.** The only `serviceWorker` mention under `site/` or `console-site/` is `site/app/js/core/register-sw.mjs`. The `site/app/js/core/**` deny in `policy.mjs` is checked in P2.

## 4. What I verified

| Command | Result |
|---|---|
| `npm test` | 199 tests: 198 pass, 0 fail, 1 skipped (T-GUARD-1 on `netlify/functions-console`, which doesn't exist yet) |
| `node tests/auth/mutation-check.mjs` | 55 mutants, 55 caught, exit 0 |
| My own 30 mutants on a scratch copy against the full suite (script in my scratch folder, not committed) | 27 caught. Survivors V-4, V-24 and V-30 became P1-2 to P1-4 (test gaps, not code faults) |
| Rebuild of the vendored supabase-js | Byte-identical, SHA-256 matches `docs/api/auth.md` |
| Scanner bypass probe on `importsTests` | 3 of 4 shapes caught. The computed dynamic import isn't (P1-11) |
| SDK 1.17.0 constructor read | ADR §3 credential and host claims hold. `ANTHROPIC_LOG` and `ANTHROPIC_CUSTOM_HEADERS` are still read from env (P1-8) |

Not verified here:
- Behaviour on hosted Supabase (T-SESS-1, T-ROLE-4 against real default privileges, T-MFA-*). Those stay with qa-engineer on the dev project.
- A `netlify dev --check` run through port 8888: `dl.deno.land` is blocked in this sandbox (Quinn's known limit).

## 5. Tests requested (qa-engineer and the owning builders)

- P1-1: guard 500 on a JWT-shaped or legacy key; add the mutant to `mutation-check.mjs` (Iris).
- P1-2: no profile row → 403 on a user route (Iris).
- P1-3: history is cleaned before the code exchange (Iris).
- P1-4: no provider text in any flow result (Iris).
- P1-5, P1-6: two-user and `anon` RPC checks on the dev project after the forward migration (Ada, Quinn).
- P1-8: the scanner requires `logLevel` (Quinn).
- P1-11: mock import tripwire test, plus no `tests/` in `included_files` (Quinn).
- §3.3: only one reader of `GITHUB_TOKEN` (Quinn).

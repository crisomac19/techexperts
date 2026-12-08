# 0003 Hearthlist v1 scope, dev-only overrides and local runs against mocks

Status: proposed
Review state: security-reviewed (v1-review-platform §3.4); awaiting owner acceptance.
Date: 2026-12-08. Security-expert approved §2, §3, §5 and §7 with one addition to §3 (P1-8, now applied) in [docs/security/v1-review-platform.md](../security/v1-review-platform.md) §3.4. The owner has not yet accepted this ADR (D29 does not cover it).
Deciders: owner (to accept), software-architect (author). Reviewed by security-expert (Vera): v1 review P1, approved. Builders named in "Consequences".

Numbers in brackets point to the decision log (D…, `docs/decisions.md`) and to the security review's rules (A…, `docs/security/auth-and-console-review.md`). Precedence as in ADR 0002: the owner's decisions, then the security review, then this ADR.

## Context

The owner asked for Hearthlist v1 and for proof that it runs (D24, D26). The build environment has no real Supabase project, no Claude key and no GitHub token we may use, so the proof runs against local mock servers. That creates a new risk: code that can be pointed at another host can be pointed at the wrong host. The facts that bind the design:

- Static PWA on Netlify, Netlify Functions as the only server code, no other servers (D2), Free plan (D5). No build step (`CLAUDE.md`).
- Two Netlify sites from one repo: the main site (`site/` + `netlify/functions/`) and the console site (`console-site/` + `netlify/functions-console/`, its own `console-site/netlify.toml`) (D16).
- Supabase: the project URL and the `sb_publishable_` key only; never a secret key, `service_role` or the JWT secret (D11, D17).
- `ANTHROPIC_API_KEY` (one per site) and `GITHUB_TOKEN` (console site only) exist only as Netlify env vars with a Production-context value; never in the repo, the browser or a committed `.env*` (D28, A48). `GITHUB_TOKEN` replaces D16's `CONSOLE_GITHUB_TOKEN` by the owner's explicit words (D28).
- The Anthropic SDK (`@anthropic-ai/sdk` 1.17.0, `client.js`, read 2026-12-08) takes its base URL from the constructor; if `baseURL` is `undefined` it falls back to the `ANTHROPIC_BASE_URL` env var; if it is empty it may take a host from an SDK profile. With no `apiKey` passed it reads `ANTHROPIC_API_KEY`, then `ANTHROPIC_AUTH_TOKEN`, then a profile credential chain (`ANTHROPIC_PROFILE`, `ANTHROPIC_CONFIG_DIR`). So an env var nobody meant to set can redirect a client, and the API key travels in a header to whatever host the client uses.
- Netlify sets `CONTEXT` to `production`, `deploy-preview`, `branch-deploy` or `dev`, and its value "is not changeable" ([Build environment variables](https://docs.netlify.com/build/configure-builds/environment-variables/), read 2026-12-08). `netlify dev` serves a site and its functions at `http://localhost:8888` ([deployment-netlify.md](../deployment-netlify.md) §12).
- The Supabase CLI's local stack uses `127.0.0.1:54321` (API), `:54322` (Postgres), `:54323` (Studio) and `:54324` (Mailpit) ([Supabase CLI getting started](https://supabase.com/docs/guides/local-development/cli/getting-started), [CLI config](https://supabase.com/docs/guides/local-development/cli/config), read 2026-12-08). D26 put the Anthropic mock on `:54322` and the GitHub mock on `:54323`.
- Both `netlify.toml` files carry a CSP whose `connect-src` names the exact Supabase host (A14, A52b). The committed value is the placeholder `https://<project-ref>.supabase.co` (D26). A mock on `http://127.0.0.1:54321` is blocked by that CSP.
- The app's only `navigator.serviceWorker.register` call must live in a never-console-writable file, in `site/app/js/auth/**` or a denied `site/app/js/core/**` (A52, A52b, ADR 0002 Amendment 4). The location was left open.

## Decision

### 1. Scope of v1 (D24, D25)

We will build exactly this, and nothing else, in v1:
- **Main site** (`<main-host>`): the PWA shell at `/app/` (manifest, service worker, icons, the auth screens `/app/login/`, `/app/signup/`, `/app/forgot/`, `/app/reset/`, `/app/auth/callback/`, one signed-in Home/Account screen); the info pages `/how-it-works/`, `/resources/`, `/guide/`; header and footer links to them. Google sign-in exists only here (D25). No main-site page links to the console host (A13).
- **Console site** (`<console-host>`): `/login/`, `/forgot/`, `/reset/`; TOTP enrol and verify; the Agents list; chat per agent; proposals shown as a diff; Approve. Password plus TOTP `aal2`, `super_admin`, `CONSOLE_ADMIN_USER_IDS`, no `oauth` in `amr` (D13, D22, D25, A53).
- **Data:** `profiles` only. No households, jobs, photos, reminders, pros or payments (D24).
- **Model map** for the console (D24): `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`, `fable` → `claude-fable-5-2`; a full model ID is used as-is; `inherit` or missing → `claude-opus-5-5`.
- **Repo for Approve:** `crisomac19/techexperts`, branch `main`, configurable by env with those defaults (names in Ines's `docs/api/console.md`); the token stays scoped to that one repo (D7, D28).
- **Deploy-ready, not live:** `CONSOLE_ENABLED` stays unset in production until Vera lifts the console's production veto (D13, D25).

### 2. Dev-only overrides: names and the double gate (D26, amended)

We will allow exactly **two** override variables:

| Variable | Overrides | Production value |
|---|---|---|
| `DEV_ANTHROPIC_BASE_URL` | the Anthropic base URL | none: `https://api.anthropic.com` |
| `DEV_GITHUB_API_URL` | the GitHub REST base URL | none: `https://api.github.com` |

They are read **only** through `netlify/lib/auth/dev-override.mjs`, export `devBaseUrl(name)` (names confirmed from D26). The module sits under `netlify/lib/auth/**`, so it is Iris's and is never console-writable (A43a). Rules:
1. `name` must be one of the two names above; any other name throws a `TypeError` (a programming error, caught by tests, fails closed as a 500).
2. It returns the URL only if **both** gates pass: `process.env.CONTEXT === "dev"` **and** `new URL(value).hostname` is exactly `127.0.0.1` or `localhost`, with protocol `http:` or `https:`. Exact comparison of the parsed hostname, never `startsWith` or a regex on the raw string (so `http://localhost.example.com` and `http://evil@…` fail).
3. Otherwise it returns `undefined` and logs one line naming the variable and the reason (`not dev`, `not loopback`, `unparseable`), never the value, at most once per name per function instance.
4. A returned URL has its trailing `/` removed.

**Amendment to D26: no `DEV_SUPABASE_URL`.** We will use `SUPABASE_URL` itself for local runs. The same module exports `supabaseUrl()`, the one place every function, `public-config` and the console config route read it: it returns `SUPABASE_URL` when its protocol is `https:`, or when it is `http:` **and** the double gate above passes; otherwise `undefined`, and the caller answers 500 "not configured" (D26's "500 when not https outside `CONTEXT=dev`"). Why: one Supabase URL means the browser (through `public-config` or `GET /api/console/config`), the guard's `iss` check (`<url>/auth/v1`) and the JWKS fetch can never disagree. With a separate override, a function could verify tokens against the mock while the page signs in against another host, and the `iss` check would need two sources.

### 3. Explicit client base URLs and credentials (D26)

We will build **every** Anthropic client, on both sites, as:

```js
new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,                     // explicit: no AUTH_TOKEN or profile fallback
  baseURL: devBaseUrl("DEV_ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com", // never undefined, never ""
  logLevel: "warn",                                          // explicit: ANTHROPIC_LOG can't raise it (P1-8)
});
```

The function checks `ANTHROPIC_API_KEY` is set before this line (500 "not configured" otherwise, as today), so `apiKey` is never `undefined` either. `logLevel: "warn"` is required too (Vera P1-8): the SDK still reads `ANTHROPIC_LOG` and `ANTHROPIC_CUSTOM_HEADERS` from env (`client.js` lines 163 and 178). Neither can change the host or the key, but `ANTHROPIC_LOG=debug` could put request details in function logs (privacy rule 4; whether bodies are included is unverified). So `ANTHROPIC_LOG` and `ANTHROPIC_CUSTOM_HEADERS` are never set on either site (`03` §6), and Quinn's static scanner requires `apiKey`, `baseURL` and `logLevel` in every client. The GitHub client uses `devBaseUrl("DEV_GITHUB_API_URL") ?? "https://api.github.com"` and `GITHUB_TOKEN` only, never `CONSOLE_GITHUB_TOKEN` and never both (D28). This includes the existing `/api/chat` (`netlify/functions/chat.mjs`), which today calls `new Anthropic()` with no options.

### 4. Mock ports (D26, amended)

We will run three mocks, all bound to `127.0.0.1` only, all under `tests/mocks/` (Quinn's area, D27), never imported by anything under `site/`, `console-site/` or `netlify/`:

| Mock | Address | What it must do |
|---|---|---|
| Supabase | `http://127.0.0.1:54321` | Auth, REST and RPC paths the guards and pages call; signs **ES256** tokens with `iss = http://127.0.0.1:54321/auth/v1`, `aud = authenticated`, `session_id`, `aal`, `amr` with timestamps, `is_anonymous`; serves the public key at `/auth/v1/.well-known/jwks.json`. The key pair is generated at mock start and never written to the repo |
| Anthropic | `http://127.0.0.1:54331` | `POST /v1/messages` (and its streaming form if the console streams) |
| GitHub | `http://127.0.0.1:54332` | The Git database calls Approve makes (refs, trees, commits) plus the one that fails a non-fast-forward update, so the stale-proposal path is tested (D6) |

**Amendment to D26:** Anthropic moves from `:54322` to `:54331` and GitHub from `:54323` to `:54332`. Why: `:54322` and `:54323` are the Supabase CLI's local Postgres and Studio ports. Ada's RLS tests (`supabase/tests/`) may run on `supabase start`; with D26's ports, the first person to run both gets a port clash, or worse, a mock answering on the Postgres port. Supabase stays on `:54321` on purpose: the mock and a real local Supabase stack are alternatives that look the same to the code (same URL shape, same `iss`). `127.0.0.1` rather than `localhost` in every URL the harness writes, because Node may resolve `localhost` to `::1` first and miss a server bound to IPv4.

Mock runs use **dummy** values for `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` and `SUPABASE_PUBLISHABLE_KEY` (shaped like the real ones, e.g. `sb_publishable_local-mock`), never a real key, so nothing secret ever reaches a mock or its logs.

### 5. CSP in local runs: the scratch-copy swap (D26, A14, A52b)

We will never commit `localhost` or `127.0.0.1` into any `netlify.toml`, `_headers` or page. The local runner (`tests/local/**`, Quinn, D27):
1. Copies the repo, keeping its layout, to a scratch directory **outside** the repo (never into the working tree), without `.git`, `.env*` and `.netlify/`. The copy is not linked to any Netlify site, so `netlify dev` can't pull real env values into a mock run.
2. In the copy's config for the site under test (root `netlify.toml` or `console-site/netlify.toml`), replaces exact strings from a fixed table: `https://<project-ref>.supabase.co` → `http://127.0.0.1:54321`; `https://<main-host>` or `https://<console-host>` → `http://localhost:8888`. Mocked Anthropic and GitHub need no CSP entry: only functions call them, never the browser.
3. Fails (exit 1) if the copy still contains a `<…-host>` or `<project-ref>` placeholder after the swap, so a new placeholder can't silently break a run.
4. Writes the copy's `.env` with the mock URLs, the dummy keys and, for the console, `CONSOLE_ENABLED=true` and the mock admin's UUID in `CONSOLE_ADMIN_USER_IDS`.
5. Deletes the copy when the run ends.

A test (Quinn) asserts no committed `netlify.toml`, `_headers` or `.env*` contains `localhost` or `127.0.0.1`, and that no file under `site/`, `console-site/` or `netlify/` imports from `tests/`.

### 6. How the two sites run locally (D16, D26)

We will run **one site at a time on `http://localhost:8888`**: the main site, then the console site, each from its own scratch copy with the mocks up. Why one port: the guards accept `http://localhost:8888` as the only dev origin and host (`docs/api/auth.md` §4.1–4.2; A46), the dev Supabase project's redirect list has `http://localhost:8888/**` (D19), and Google's dev origin is `http://localhost:8888` ([deployment-netlify.md](../deployment-netlify.md) §5). Two ports would mean widening all three. Each run uses a fresh browser context, so the app's `localStorage` session and the console's `sessionStorage` session (A12a) never meet.

### 7. Service-worker registration file (A52, A52b)

We will put the app's only `navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" })` call in **`site/app/js/core/register-sw.mjs`** (Juno's file), and make the **whole folder `site/app/js/core/**` never console-writable**, not just that file. Why a folder: later boot code that must not be swapped (the module that imports this one) can join it without another deny-list change. Why not `js/auth/**`: registering the worker is app boot, not sign-in, and Iris shouldn't own a PWA file. `site/app/sw.js` stays never-writable (A52). The `04` §7.3 content check (refuse `serviceworker`, `importscripts`, `respondwith` under `site/`) applies to console proposals only; Juno writes `sw.js` and `js/core/**` in Claude Code, with Vera's review, so the check needs no exemption.

### 8. Local work and deploy previews against the second Supabase project (D19; added in review P7, ruled by Vera, v1-review-console §9.5)

The committed CSPs name only the production project (`https://<project-ref>.supabase.co`, A14). D19 sends deploy previews and local work to the dev/preview project, whose host is different, so a main-site deploy preview (Deploy Previews context with the dev project's `SUPABASE_URL`) gets a `public-config` that its own CSP then blocks: sign-in on previews can't work as committed. We will:
- **Local work against the dev project:** use the runner's scratch-copy swap with a second table row, `https://<project-ref>.supabase.co` → the dev project's `https://…supabase.co` origin, chosen by a runner flag. Nothing changes in committed config.
- **Main-site deploy previews in v1:** accept that `/app/` sign-in doesn't work on previews (static pages and info pages still preview fine), and test auth locally against the dev project instead. Console deploy previews stay off (A48).
- **Ruled (Vera, [v1-review-console.md](../security/v1-review-console.md) §9.5, 2026-12-08):** no sign-in on main-site deploy previews in v1. We will not list the dev project's host in the main site's `/app/*` `connect-src`: the CSP is shared by every deploy, so the dev host would also be allowed on production pages for every user, widening A14's exact-host rule to buy a preview convenience. Previews fail closed (no sign-in, and no Anthropic key, A48); local runs cover the dev project. Revisit only if Netlify offers a preview-context CSP in `netlify.toml` contexts, with a new ADR and Vera's review.

## Consequences

- Easier: the whole v1 can be proven end to end with no real account, key or token. A mis-set override can at worst break a call; it can't send `ANTHROPIC_API_KEY` or `GITHUB_TOKEN` to a third-party host, because the only hosts it accepts are loopback and only in `dev`. The explicit `apiKey` and `baseURL` close the SDK's env and profile fallbacks.
- Harder: every Anthropic and GitHub client must import `dev-override.mjs`; a client built the short way (`new Anthropic()`) is a review failure, so a test must catch it. The runner is more code than "run `netlify dev`" (copy, swap, `.env`, cleanup), and the two sites can't be tried side by side.
- Risk: a mock can drift from the real API, so a green local run proves our wiring, not Supabase's, Anthropic's or GitHub's behaviour. The first run against the dev Supabase project (D19) and a real Approve on a test branch remain the real proof, before `CONSOLE_ENABLED` is set.
- Risk: the committed CSPs hold placeholders, so a production deploy is broken until someone replaces `<project-ref>` (and any host placeholder) with real values in a commit. "Deploy-ready" therefore includes that step in the runbook (Nico).
- Risk (`GITHUB_TOKEN` name, D28): it is the generic name many tools read without being asked (the `gh` CLI, some npm packages and build plugins). On the console site every variable is visible to the build (A48), so a dependency or plugin there could pick it up. `NPM_FLAGS=--ignore-scripts`, Production-only values and no build plugins on the console site keep that small; the owner's choice of name stands.
- Cost: the port and `DEV_SUPABASE_URL` amendments touch work already under way (Quinn's mocks, Iris's module). Cheap now, before any code depends on them.
- Follow-ups (routed by the orchestrator): Iris (`dev-override.mjs`, `supabaseUrl()`, guard), Rafa (`chat.mjs`, `public-config`), Ines (console clients, config route, `policy.mjs`, `04` §7.2–7.3), Juno (`register-sw.mjs`), Quinn (mocks, runner, tests), Nico (CSP placeholders, runbook), Otto (skills), orchestrator (D26 amendment), Vera (review).

## Alternatives

- **Let the SDK read `ANTHROPIC_BASE_URL` in dev.** No code at all, but the same variable works in production if anyone sets it, and nothing logs it. Rejected (D26).
- **Gate on `CONTEXT` only, or on loopback only.** `CONTEXT` alone lets a mistyped dev value point at any host; loopback alone relies on Netlify never routing loopback to something of ours. Two independent checks cost one line.
- **Keep `DEV_SUPABASE_URL`.** Rejected in §2: two sources for one URL break the `iss` check and let page and function disagree.
- **Keep D26's ports `:54322`/`:54323`.** Rejected in §4 (clash with `supabase start`).
- **Commit a `netlify.dev.toml` or a `localhost` CSP entry.** Simpler runs, but a dev host in committed config can reach production, and the console CSP's whole point is one exact Supabase host (A14). Rejected.
- **Run both sites at once on `:8888` and `:8889`.** Closer to production, but widens the guard's dev origin list, the dev Supabase redirect list and Google's dev origins. Rejected for v1; revisit if a test truly needs both.
- **Registration file in `site/app/js/auth/**`.** Already denied, so no deny-list change, but it mixes PWA boot into Iris's sign-in module. Rejected in §7.

## Sources

- `@anthropic-ai/sdk` 1.17.0, `node_modules/@anthropic-ai/sdk/client.js` constructor (read 2026-12-08): `baseURL` default from `ANTHROPIC_BASE_URL`, falsy `baseURL` lets a profile supply the host, credential fallbacks, `ANTHROPIC_LOG` and `ANTHROPIC_CUSTOM_HEADERS` read from env (confirmed by Vera, P1-8).
- Netlify, Build environment variables, read-only `CONTEXT`: https://docs.netlify.com/build/configure-builds/environment-variables/ (read 2026-12-08). Local development: https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/
- Supabase CLI local ports: https://supabase.com/docs/guides/local-development/cli/getting-started and https://supabase.com/docs/guides/local-development/cli/config (read 2026-12-08).
- MDN, CSP `host-source` (a host is required; scheme, port and path are optional; a path without a trailing `/` matches exactly): https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy (read 2026-12-08).
- Verified 2026-12-08 (Quinn, `tests/local/README.md`, netlify-cli 27.23.1): `netlify dev` sets `CONTEXT=dev` in the function runtime by itself (`run.mjs --probe-context`, both sites). The runner still passes it explicitly.

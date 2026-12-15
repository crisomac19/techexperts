# techexperts: Hearthlist

Hearthlist is a pre-launch app that helps couples and households share home maintenance and book vetted local pros. This repository holds the product docs, the public site, the app, the Agent Console and the agent team that builds them. It is deployed on Netlify (Free plan) with Supabase for data and sign-in.

## What is here

- **Landing page** (`site/`): the public page and the Claude-powered chat helper (`/api/chat`).
- **App** (`site/app/`): the installable web app at `/app/`. It has sign-in and a Home and Account screen. No household features yet.
- **Info pages** (`site/how-it-works/`, `site/resources/`, `site/guide/`): `/how-it-works/`, `/resources/`, and `/guide/`, the owner's step-by-step setup guide.
- **Agent Console** (`console-site/`, `netlify/functions-console/`): the owner-only console, on its own Netlify site. It is off until the security review says go.
- **Docs**: [`docs/README.md`](docs/README.md) indexes the research, the architecture and the build plan. [`docs/decisions.md`](docs/decisions.md) holds the owner's decisions. [`docs/deployment-netlify.md`](docs/deployment-netlify.md) is the deploy runbook.

## Two Netlify sites from one repository

1. **Main site.** Config: the root `netlify.toml`. Publish directory `site`, functions directory `netlify/functions`, no build command. Set **Import from GitHub**, branch `main`, and leave the base and package directories empty.
2. **Console site.** Config: `console-site/netlify.toml`. Set **Import from GitHub**, branch `main`, then set the **Package directory** to `console-site` in the Netlify UI (it can be set only there). Leave the **Base directory** empty. Netlify looks for the config file in the package directory first, so it reads `console-site/netlify.toml`. Its publish directory `console-site` and functions directory `netlify/functions-console` resolve from the repository root.

## Deploy

Full steps: [`docs/deployment-netlify.md` section 9](docs/deployment-netlify.md) and the in-site guide at `/guide/`. In short:

1. Set the spend limit on the main site's Anthropic key in the Claude Console before the first Git-linked deploy.
2. Create both sites as above. Turn off Deploy Previews on the console site. Deploy Previews of the main site cannot sign in for v1: the committed CSP names only the production Supabase project, so sign-in fails closed there (`docs/deployment-netlify.md` section 7.3).
3. Set the environment variables in the tables below, in the Production context.
4. Replace the placeholders (see below), commit to `main`, and let Netlify deploy.
5. Run the Supabase SQL in the section below.

## Environment variables

Netlify environment variables only. Values are never committed and never put in front-end code. Scope every value to the **Production** context; Deploy Previews and Branch deploys stay unset for secrets.

**Main site**

| Name | Secret | Required | What it is for |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | yes (chat, Ask Tim) | Claude key for `/api/chat` and `/api/tim` (one key, one spend limit for both). Set a monthly spend limit in the Claude Console |
| `SUPABASE_URL` | no | yes (app) | Production Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | no (public by design) | yes (app) | `sb_publishable_...` key, read by functions and `/api/public-config` |
| `CHAT_ENABLED` | no | optional | Set only to `false` to turn the chat off (takes effect on the next deploy) |
| `GOOGLE_MAPS_API_KEY` | yes | yes (Find a pro) | Google key for Places API (New), restricted to that API only. Used by `/api/pros/search` and `/api/pros/saved`. Production value only; never on the console site. Setup: `docs/deployment-netlify.md` section 14 |
| `PROS_ENABLED` | no | optional | Kill switch for Find a pro. Unset means on. Set only to `false` to turn it off (503 `unavailable`, no Google call); takes effect on the next deploy |
| `ONESIGNAL_APP_ID` | no (public by design) | yes (push) | OneSignal app ID, returned by `/api/public-config`. Production value only. Setup: `docs/deployment-netlify.md` section 15 |
| `ONESIGNAL_REST_API_KEY` | yes | yes (push) | OneSignal **App** API key (`os_v2_app_...`). Sends job alerts from `/api/notify`. Production value only; never on the console site |
| `ONESIGNAL_IDV_PRIVATE_KEY` | yes | yes (push) | Base64 of the OneSignal Identity Verification PEM, one line. Signs login tokens in `/api/notify/token`. Production value only |
| `NOTIFY_ENABLED` | no | optional | Push kill switch. Unset means on. Only `false` turns it off (503 `unavailable`, no OneSignal call, opt-in hidden) |
| `ASK_TIM_ENABLED` | no | optional | Ask Tim switch. **Off by default: only the exact value `true` turns it on** (503 `unavailable` otherwise). Production value only. Keep it unset until the Quinn eval passes (D39 (2)); test accounts only (D39 (3)). Owner steps: `docs/deployment-netlify.md` section 16 |
| `ASK_TIM_MODEL` | no | optional | Model for Ask Tim. Default `claude-sonnet-5-5`. Only ids on the code's evaluated list are used; any other value falls back to the default. Production value only, if set |
| `NPM_FLAGS` | no | yes | `--ignore-scripts` |

**Console site**

| Name | Secret | Required | What it is for |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | yes | The console's own Claude key, with its own spend limit |
| `GITHUB_TOKEN` | yes | yes | Fine-grained token: one repository, Contents read and write, 90 days or less. Approve commits to `main` with it |
| `SUPABASE_URL` | no | yes | Production Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | no (public by design) | yes | `sb_publishable_...` key |
| `CONSOLE_ENABLED` | no | **unset** | Must be `"true"` for the console to answer. Unset until the security review says go |
| `CONSOLE_ADMIN_USER_IDS` | no (integrity matters) | yes, after the account exists | Comma-separated super-admin user IDs. If unset, every console function except the public config returns 403 |
| `CONSOLE_GITHUB_REPO` | no | optional | Default `crisomac19/techexperts` |
| `CONSOLE_GITHUB_BRANCH` | no | optional | Default `main` |
| `NPM_FLAGS` | no | yes | `--ignore-scripts` |

Never set: the Supabase secret key, `service_role` key or JWT secret (none exist in this project). `ANTHROPIC_LOG` and `ANTHROPIC_CUSTOM_HEADERS` are never set. `DEV_ANTHROPIC_BASE_URL`, `DEV_GITHUB_API_URL` and `DEV_SUPABASE_URL` are never set in Netlify (the dev overrides are read only in local runs, and there is no `DEV_SUPABASE_URL`). `CONSOLE_GITHUB_TOKEN` is not used. The name is `GITHUB_TOKEN` (D28). `ONESIGNAL_*` and `NOTIFY_ENABLED` are never set on the console site (ADR 0007, NT-SEC-10 (b)); `DEV_ONESIGNAL_URL` is never set anywhere in Netlify (D34). `GOOGLE_MAPS_API_KEY` is never set on the console site (ADR 0006 §6), and `DEV_GOOGLE_PLACES_URL` is never set in Netlify.

## Placeholders to replace before the first deploy

These stay in the committed files until the real values exist (guide Step 6c):

- `<main-host>` and `<project-ref>` in the root `netlify.toml`. Write the host only, for example `your-site-name.netlify.app`; the file already has `https://`.
- `<project-ref>` in `console-site/netlify.toml`: the part of the production Supabase URL before `.supabase.co`.
- `<main-host>` in `console-site/index.html` (meta `hl-main-origin`) and `console-site/404.html` (the link back to the main site).

Replace them in a commit, then check that no `<main-host>` or `<project-ref>` is left. `<console-host>` appears only in comments.

Also visible on purpose until set up: `[HELP EMAIL]` and `[AUTH SENDER]` (decision D30). The info and app pages show them; the Supabase sender is set up later.

## Supabase SQL (run by hand, SQL Editor)

Runbook steps 4b and 5b in [`docs/deployment-netlify.md`](docs/deployment-netlify.md) have the detail.

- **Production project:** run only `supabase/migrations/20261208120000_private_anon_revoke_and_not_after.sql`. The first three migrations are already run there. Do not run them again.
- **Dev project:** run all four in this order: `20261208090000_profiles.sql`, `20261208090100_session_liveness.sql`, `20261208090200_mfa_factor_list.sql`, `20261208120000_private_anon_revoke_and_not_after.sql`.

A notice that `auth.sessions.not_after` was not found is expected on some projects. The file can be run again once the column exists.

## Run locally

```bash
npm ci
npm run dev:main          # the main site on http://localhost:8888 (netlify dev)
npm run dev:console       # the console site, also on port 8888: stop the other one first
npm test                  # unit and function tests
npm run test:e2e          # Playwright end-to-end tests (tests/e2e)
node tests/local/run.mjs main --check      # mocks + netlify dev for the main site, then stop
node tests/local/run.mjs console --check   # the same for the console site
```

Run one site at a time. The local mocks use fixed ports: Supabase `54321`, Anthropic `54331`, GitHub `54332`. Local state from `netlify dev` is written into `console-site/.netlify/`, which is gitignored. Delete it after a run (see `docs/deployment-netlify.md` section 12).

## Safety

- **The console is off** until the security review says go. `CONSOLE_ENABLED` stays unset (decision D13).
- **Approve commits straight to `main`.** Both sites build on every push to `main`, so an Approve redeploys them. Reviews happen before Approve, not after.
- **Set a spend limit** on each Anthropic key in the Claude Console. It is the last cap on chat and console spend.

## Agents

The expert team lives in `.claude/agents/` and `.claude/skills/` (see [`docs/expert-roster.md`](docs/expert-roster.md)). Agents read their own knowledge in `knowledge/`. No agent commits or pushes unless the owner asks.

---
name: netlify-platform
description: "Hearthlist hosting on Netlify: netlify.toml with no build command, publish dir site, headers and caching, Git-linked deploys triggered by Approve commits to main, build hooks, CLI deploys, env var scopes, Blobs, and Free plan limits. Use when changing deploy config, headers, env vars or the deploy runbook."
metadata:
  roster-id: S9
---

# Netlify platform

Runbook: `docs/deployment-netlify.md`. Decisions: Netlify **Free plan**; deploys are manual by the owner, and an Agent Console Approve (the owner's click) commits straight to `main`.

## netlify.toml (keep these)
- `[build] publish = "site"`, `functions = "netlify/functions"`, `command = ""` (no build step).
- `[functions] node_bundler = "esbuild"`.
- Security headers for `/*`; immutable cache for fonts.
- To add: `/app/sw.js` → `Cache-Control: no-cache`; `/app/manifest.webmanifest` → `Content-Type: application/manifest+json`; the console is its own site (Option A): `console-site/netlify.toml` with `publish = "console-site"`, `functions = "netlify/functions-console"`, `X-Robots-Tag: noindex`, `Cache-Control: no-store`; the main `netlify.toml` has no `/console/*` rule (`https://<main-host>/console/` is 404).

## Placeholders and the checker
Committed `netlify.toml` files keep `<project-ref>`, `<main-host>` and `<console-host>` until real values go in by a commit before the first production deploy (ADR 0003). `knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py` warns (never fails) on leftovers and accepts the exact `/app/*` CSP overlap with `/*`; run it on `netlify.toml` and with `--profile console` on `console-site/netlify.toml`.

## Deploys
- The site must be **Git-linked** (Import from GitHub, branch `main`): pushes to `main`, including Approve commits, build and deploy. A build hook (POST to its URL) can trigger the same build.
- Drag-and-drop doesn't deploy functions. CLI: `npx netlify-cli deploy` (preview), `--prod` (production).
- If "Stop auto publishing" is on, deploys build but wait for the owner to publish.

## Env vars
Secrets: **Production-context value only** (Deploy Previews and Branch deploys unset): the Free plan can't scope a variable to Functions, so any build, including a fork PR's, could read a variable that has a value there (A48, V9). Set `NPM_FLAGS=--ignore-scripts` on both sites. Never in `netlify.toml`; redeploy after changes. Full list in `docs/03-architecture.md` §6.

## Free plan (decided)
- No site-wide password protection (that's Pro): the console uses Supabase sign-in with MFA and the `super_admin` role, checked in functions, on its own site.
- Rate limiting in function code, background functions, scheduled functions and Blobs are available.
- Monthly allowances (Netlify Free plan announcement, Nov 2024; **possibly outdated**: Netlify now appears to show a 300-credit pool instead, unverified, check the current pricing page): 100 GB bandwidth, 300 build minutes, 125,000 function invocations, 10 GB storage. Watch usage in the Netlify dashboard; console polling and reminder ticks use invocations.

## Blobs
`getStore(name)`, `get/set`, `consistency: "strong"` when reading right after a write, 5 MB per value, no queries.

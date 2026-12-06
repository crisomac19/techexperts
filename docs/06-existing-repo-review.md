# 06 · What to keep from the existing repo

Reviewed: December 2026, `main` at the commit that added the landing page. Question asked: "There are other files in my repo that I used to deploy one version of what the app could be. Should I delete those?"

**Short answer: keep everything. Nothing needs deleting.** The existing files are the marketing site and the docs for the same product the app will be. The new app adds folders next to them instead of replacing them.

## File by file

| Path | What it is | Verdict | Why |
|---|---|---|---|
| `docs/hearthlist-product-document.md` | Avatar, brand voice, design system and tokens, landing-page PRD | **Keep, source of truth** | Defines the app's audience, colours, type, features, pricing and integrity rules. The PWA uses the same tokens |
| `docs/design/hearthlist-landing-page-design.html` | Original design-tool export | **Keep (reference)** | Not shipped. Useful to designers and agents for visual intent; small cost to keep |
| `docs/deployment-netlify.md` | How the site is deployed, env vars, local dev | **Keep, extend** | The app and console deploy the same way. Add the new env vars to it when the app is built ([03](03-architecture.md) section 6) |
| `docs/chore-app-agent-build-plan.md` | The agent build plan (APIs, roster, data model, rules) | **Keep** | Base for the agent team; [03](03-architecture.md) refines it |
| `site/` (landing page, fonts, CSS, JS) | The public marketing page at `/` | **Keep** | It markets this app. Once the app exists, its CTAs ("Join the waitlist", "Sign in") can point to `/app/`. The app goes in `site/app/` beside it |
| `netlify/functions/chat.mjs` | Claude-powered helper at `/api/chat` | **Keep, reuse the pattern** | Already does what the Agent Console needs: SDK, env-var key, validation, streaming, error mapping. The console functions copy this shape |
| `netlify/lib/system-prompt.mjs` | The helper's product facts | **Keep, keep in sync** | Must change when features go live (e.g. "you can now book pros") per `CLAUDE.md` |
| `netlify.toml` | Publish `site`, functions dir, headers, font caching | **Keep** | Works for `/app/` and `/console/` too. Later additions: headers for `/app/sw.js` (`Cache-Control: no-cache`) and `/app/manifest.webmanifest` (`Content-Type: application/manifest+json`), and `noindex` for `/console/*` |
| `package.json`, `package-lock.json` | `@anthropic-ai/sdk` | **Keep** | New server deps (`@supabase/supabase-js`, `yaml`, `stripe`) get added here |
| `CLAUDE.md`, `README.md` | Rules and overview for agents and people | **Keep, updated** | Now point to this research set |
| `.gitignore` | Ignores `node_modules/`, `.netlify/`, `.env` | **Keep** | Covers local secrets |

## Things to change later (not deletions)

1. **Landing page placeholders.** Waitlist, newsletter and checklist forms still show a "coming soon" toast; Sign In and For Pros point to `#`. When `/app/` launches, point Sign In to `/app/`. Remove "coming soon" only for what is actually live.
2. **Chat helper facts.** The helper is told the product is pre-launch and that booking pros isn't available. Update `netlify/lib/system-prompt.mjs`, the product document and the page **together** when that changes.
3. **Rate limiting on `/api/chat`.** It has none yet (noted in `deployment-netlify.md`). Add `config.rateLimit` there when the console work adds it elsewhere ([04](04-agent-console.md) section 7.5).
4. **Manifest scope.** Keep the PWA's `scope` at `/app/` so installing the app doesn't capture the marketing page.
5. **If a framework is adopted for the app** (Vite/React), it introduces a build command. That changes the "no build step" rule in `CLAUDE.md` and `netlify.toml`, so decide it explicitly first. The research here assumes plain ES modules.

## Why not start a fresh repo?

A separate repo would mean two Netlify sites, two sets of env vars, and two places for the brand tokens and product facts that `CLAUDE.md` requires to stay in sync. One repo and one site under one domain also means the PWA, the landing page and the console share HTTPS, headers and deploys. Split later only if the app's deploy cadence starts to disrupt the marketing site.

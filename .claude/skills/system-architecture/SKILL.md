---
name: system-architecture
description: "Hearthlist system architecture: static PWA on Netlify, Netlify Functions as the only server code, Supabase for auth, Postgres with RLS and photo storage, third-party APIs behind functions; repo layout, data flow rules and function list. Use when designing, placing or reviewing any component."
metadata:
  roster-id: S7
---

# System architecture

Full version: `docs/03-architecture.md`. Decisions: `docs/decisions.md`.

## Shape
```
/          landing page (static, exists)
/app/      PWA (static + service worker)       ──supabase-js (anon key + RLS)──► Supabase Auth / Postgres / Storage
/console/  Agent Console (static, gated)
/api/*     Netlify Functions (all secrets)     ──► Claude, GitHub, Places, OneSignal, Resend, Twilio, Stripe, Cloudinary
```
No other servers. Netlify Blobs only for console jobs, proposals, counters and audit; app data lives in Supabase.

## Data-flow rules
1. Browser → Supabase directly with the **anon key**; RLS decides access.
2. Anything needing a secret → a Netlify Function. The service-role key is used only in functions, after checking the caller.
3. Public config (Supabase URL/anon key, OneSignal app id, Stripe publishable key, Maps browser key) comes from `GET /api/public-config`; nothing is committed.
4. No build step: plain HTML, CSS and ES modules. Changing that needs an ADR and an update to `CLAUDE.md`.

## Repo layout
`site/app/`, `site/console/`, `netlify/functions/` (one file per endpoint), `netlify/lib/` (shared server code, not functions), `supabase/migrations/`, `supabase/tests/`, `tests/`, `.claude/agents/`, `.claude/skills/`.

## Planned functions
public-config, notify, reminders-tick (scheduled), places-search, quotes, photos-sign, stripe-* + stripe-webhook, chat (exists), console-* (see `docs/04-agent-console.md`).

## When you change the architecture
Write an ADR (`specs-and-api-notes`), get a security review if trust boundaries move, and tell the orchestrator.

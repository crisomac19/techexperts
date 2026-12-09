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
/app/      PWA (static + service worker)       ──supabase-js (publishable key + RLS)──► Supabase Auth / Postgres / Storage
/api/*     Netlify Functions (provider secrets)  ──► Claude, Places, OneSignal, Resend, Twilio, Stripe, Cloudinary
console site (own Netlify site and host, Option A): / (empty static shell, then /login/, /forgot/, /reset/) + /api/console/* ──► Claude, GitHub
```
No other servers. Netlify Blobs only for console jobs, proposals, counters and audit; app data lives in Supabase.

## Data-flow rules
1. Browser → Supabase directly with the **publishable key** (`sb_publishable_...`); RLS decides access.
2. Anything needing a provider secret → a Netlify Function. Every function proves the caller (`function-auth-guard`): Bearer token verified with the publishable key, role read from `profiles` as the caller. **No Supabase secret or `service_role` key exists anywhere** (owner rule); work that crossed households uses single-purpose `security definer` RPCs, Supabase Cron with signed hooks, or the caller's own token (ADR 0002 §8 to §9).
3. Public config (Supabase URL/publishable key, OneSignal app id, Stripe publishable key, Maps browser key) comes from `GET /api/public-config`; nothing is committed.
4. **v2 job board (ADR 0005): no new function.** The browser reads tables and views under RLS and writes only through `security definer` RPCs (clients have `select` only). Photos load with storage `download()` and `blob:` URLs, so the main-site CSP `img-src` is `'self' data: blob:` with no Supabase host. Due dates are a `date` plus the household timezone; the urgency band is computed in the `chore_board` view and never shown as a number. Offline is a read-only cache with writes refused (no outbox).
5. No build step: plain HTML, CSS and ES modules. Changing that needs an ADR and an update to `CLAUDE.md`.

## Roles
`profiles.role` is `user` or `super_admin` (platform role, read on every request, never changed by a client). Household role is `household_members.role`; pro status is a `pros` row. Only `super_admin` may use the console, which has its own origin, MFA and `sessionStorage` client (`docs/adr/0002-supabase-auth-and-roles.md`).

## Repo layout
`site/app/`, `console-site/` (console pages, own Netlify site), `netlify/functions/` (main-site endpoints, one file each), `netlify/functions-console/` (console endpoints), `netlify/lib/` (shared server code, not functions; `netlify/lib/console/` and `netlify/lib/auth/` inside), `supabase/migrations/`, `supabase/tests/`, `tests/`, `.claude/agents/`, `.claude/skills/`.

## Planned functions
public-config, notify, reminders-tick (scheduled), places-search, quotes, photos-sign (pro photo access only, held; household members use `download()`), stripe-* + stripe-webhook, chat (exists), console-* (see `docs/04-agent-console.md`).

## When you change the architecture
Write an ADR (`specs-and-api-notes`), get a security review if trust boundaries move, and tell the orchestrator.

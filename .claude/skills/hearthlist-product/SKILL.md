---
name: hearthlist-product
description: "Hearthlist product facts: what the app does, the Jessica avatar, features, proposed pricing, what is live, recorded decisions and open questions. Use before writing any copy, UI, prompt, spec or feature, and whenever a product fact changes."
metadata:
  roster-id: S1
---

# Hearthlist product knowledge

Source of truth: `docs/hearthlist-product-document.md`. Decisions: `docs/decisions.md`. Research index: `docs/README.md`.

## What Hearthlist is
A mobile-first, installable web app (PWA) for couples and households who live together. It:
- **Remembers the house.** Home profile → seasonal maintenance timeline with reminders.
- **Shares the load.** One shared job board. Anyone adds or claims a job; reminders go to **whoever claimed it**, so no one nags.
- **Shows proof.** A job is finished with an after-photo; the person who created it is notified and can verify or reopen.
- **Connects to help.** When nobody at home can do a job, the household requests quotes from local pros, who see the photos, quote, do the work and record completion with photos.

## The avatar: "Jessica"
36, assistant principal, two kids, 1998 starter home, partner Ryan travels. Problem aware: she thinks "we're bad at this", not "we need a system". Copy names the pain (mental load, the Sunday-night argument), then shows the path. Never blame a partner.

## Features (product document, Part 4 §5)
1. Shared Household Job Board 2. Home Profile & Maintenance Timeline 3. Pro Match with Upfront Estimates 4. Snap-to-Task 5. "DIY or Call a Pro?" guidance (cost ranges must be sourced and dated).

## Pricing (proposals to test, per household, never per seat)
| | Free | Household | Household Plus |
|---|---|---|---|
| Monthly | $0 | $7.99 | $14.99 |
| Annual | $0 | $79 | $149 |

## Status
Pre-launch. Live: the landing page (`site/`) and the chat helper (`/api/chat`). Nothing else is live: do not say users can sign in, book pros or pay.

## Decided (see docs/decisions.md)
Static PWA on Netlify + Netlify Functions, no other servers; Supabase for data, auth and photos; Netlify Free plan; Agent Console Approve commits straight to `main`; fine-grained personal access token; no rip-current proxy.

## Still open
Whether pros are paid through Hearthlist and what fee it takes; how pros are vetted (phone code only, or license and ID checks); photo AI (Claude, Gemini or none at first).

## Keep in sync
When a product fact changes, update **together**: the product document, the landing page (`site/index.html`), and `netlify/lib/system-prompt.mjs`.

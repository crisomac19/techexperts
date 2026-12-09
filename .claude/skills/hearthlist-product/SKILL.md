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

## In build: v2 household job board (Phase 2a, `docs/adr/0005-v2-job-board.md`)
Not live until the owner runs the migrations and ships it; keep saying so until then. Scope: households and invite codes (no email), jobs with the status machine (open, in progress, done, checked, reopened, needs a pro, cancelled), before and after photos, a fair-share count, repeats, a read-only offline view. The tabs are Jobs, Household, Account; "Add job" is a labelled button above the tab bar. Rules that shape copy:
- **Any member except the person who finished a job can check or reopen it.** A one-member household checks automatically. Done has no undo and needs an after photo. Checked is final.
- **Due dates are days** (a date in the household's timezone), not times.
- **The urgency band is Urgent or Soon, never a number.**
- Fair share is counts only, never ranked. No push, email, SMS, pros, quotes or payments in v2; "Needs a pro" only marks the job: no pro list, price, date or "vetted" claim, at most one forward-looking line ("Pro Match is coming").
- Photos are visible to household members only.

## Decided (see docs/decisions.md)
Static PWA on Netlify + Netlify Functions, no other servers; Supabase for data, auth and photos; Netlify Free plan; Agent Console Approve commits straight to `main`; fine-grained personal access token; no rip-current proxy.

## Still open
Whether pros are paid through Hearthlist and what fee it takes; how pros are vetted (phone code only, or license and ID checks); photo AI (Claude, Gemini or none at first).

## Keep in sync
When a product fact changes, update **together**: the product document, the landing page (`site/index.html`), and `netlify/lib/system-prompt.mjs`.

---
name: security-testing
description: "Security tests for Hearthlist: Agent Console auth and CSRF, path allow-list fuzzing, secret-pattern and response-leak checks, non-fast-forward handling, rate limits and kill switch; Supabase cross-user RLS and storage isolation; webhook signature checks. Use when writing or reviewing tests for anything security-relevant."
metadata:
  roster-id: S31
---

# Security testing

## Agent Console
- Every `/api/console/*` (except login) → 401 with no cookie, expired cookie, tampered HMAC.
- POST with foreign `Origin` → 403.
- Login brute force → 429, then lockout.
- Path fuzz, refused at `propose_change` **and** at Approve (even if the stored proposal is edited in Blobs): `../netlify.toml`, `/etc/passwd`, `site/../netlify/functions/console-chat.mjs`, `.claude/agents/x.md`, `SITE/APP/x.js`, `site/app/%2e%2e/x`, backslashes, NUL, Unicode look-alike slashes.
- Proposal containing a secret pattern → refused.
- Main moved and file changed → proposal `stale`, no force push (assert `force: false` in the mocked GitHub request).
- `CONSOLE_ENABLED` unset → 404 everywhere.
- Grep every console response and static asset for token/key patterns → none.

## Supabase
- User B cannot select/update/delete household A's chores, photos, quotes, reminders.
- A pro sees only jobs and photos linked to them; access ends when the quote is declined/expired.
- Signed URLs expire; storage paths outside the household are refused.
- Clients can't set their own role to `pro` or change `household_members` for another household.

## Webhooks and functions
- Stripe webhook with a bad signature → 400, no DB change.
- App functions reject requests without a valid Supabase token and for households the caller isn't in.

Report each finding with steps to reproduce, impact and the owning agent.

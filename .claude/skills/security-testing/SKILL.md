---
name: security-testing
description: "Security tests for Hearthlist: Agent Console auth (Supabase token, role, MFA) and CSRF, path allow-list fuzzing, secret-pattern and response-leak checks, non-fast-forward handling, rate limits and kill switch; Supabase cross-user RLS and storage isolation; webhook signature checks. Use when writing or reviewing tests for anything security-relevant."
metadata:
  roster-id: S31
---

# Security testing

## Agent Console (ids from review §15)
- Every `/api/console/*`: no token, malformed, expired, wrong `iss` or `aud`, anonymous user → 401; role `user` at `aal2` → 403 (T-TOK-1). Token only in a cookie, query or body → 401 (T-TOK-2). Role removed in SQL → next request 403 (T-TOK-3).
- Any caller at `aal1` → 403 `mfa_required`, before the role is read (A49); `super_admin` at `aal2` → 200 (T-MFA-1). Approve with a TOTP older than 5 min → 403; after a fresh verify → 200 (T-MFA-2). A signed-out session → 401 via the liveness RPC (T-SESS-1) and `getUser` on Approve (T-TOK-4).
- Static: the default export of every `netlify/functions-console/*` file is the return value of `requireConsoleAdmin(...)`, except the config file (`publicRoute(...)`); Approve passes a literal `{ approve: true }` (T-GUARD-1, `check-wrappers.mjs`). Console functions import only `netlify/lib/console/**`, `netlify/lib/auth/**` and pinned packages; the config endpoint returns exactly two keys (T-GUARD-2). 404 when the console is disabled, the host is wrong or the call is on an old deploy permalink (T-KILL-1, T-KILL-3).
- POST with foreign `Origin`, or the main site's origin → 403 (T-CSRF-1).
- Path fuzz, refused at `propose_change` **and** at Approve (even if the stored proposal is edited in Blobs): `../netlify.toml`, `/etc/passwd`, `site/../netlify/functions-console/chat.mjs`, `.claude/agents/x.md`, `SITE/APP/x.js`, `site/app/%2e%2e/x`, backslashes, NUL, Unicode look-alike slashes; also `docs/decisions.md`, `docs/security/**`, `netlify/lib/auth/**`, `site/app/js/auth/**`, `console-site/x.css` and `console-site/x.js`, `netlify/functions-console/x.mjs`, any file under `supabase/`, `site/app/reset/index.html`, `docs/api/**`, `docs/auth/**`, `docs/adr/**`, `docs/qa/**`, `knowledge/**` and `site/app/netlify.toml` (N5, V6, A41 to A43, T-PATH-2).
- Proposal containing a secret pattern (including `sb_secret_`) → refused.
- Main moved and file changed → proposal `stale`, no force push (assert `force: false` in the mocked GitHub request).
- `CONSOLE_ENABLED` unset → 404 everywhere (T-KILL-1). Grep every response and static asset for token and key patterns → none (T-LEAK-1).

## Auth and roles
- User B: `update profiles set role = 'super_admin'` fails; insert and delete fail; select returns only B's row (T-ROLE-1). `signUp` with `options.data.role = 'super_admin'` gives role `user` (T-ROLE-2). A later update policy still can't change `role` (T-ROLE-3). The signup trigger and helpers aren't callable over RPC (T-ROLE-4).
- Callback `next` = `//evil.example`, `https://evil.example`, `/\evil` → default page (T-OAUTH-1). Sign-up and reset look the same for known and unknown emails (T-ENUM-1).

## Supabase
- User B cannot select/update/delete household A's chores, photos, quotes, reminders.
- A pro sees only jobs and photos linked to them; access ends when the quote is declined/expired.
- Signed URLs expire; storage paths outside the household are refused.
- Clients can't change `household_members` for another household, and `profiles.role` is `user` or `super_admin` only (pro status is a `pros` row, household role is `household_members.role`).

## Webhooks and functions
- Stripe webhook with a bad signature → 400, no DB change.
- App functions reject requests without a valid Supabase token and for households the caller isn't in. `/api/chat` from a foreign Origin → 403; a burst → 429 (T-CHAT-1).

Report each finding with steps to reproduce, impact and the owning agent.

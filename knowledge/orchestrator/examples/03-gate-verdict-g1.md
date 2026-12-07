# Example 3: a phase-gate verdict for the owner

What good looks like:
- every gate criterion (from `planning-and-delegation` and `docs/03-architecture.md` §10) is checked against evidence: a command and its result, or a reviewer's sign-off;
- anything unproven is a blocker, not a footnote;
- the report is short: done, decided, blocked, next.

---

## G1 Backend & Auth: NOT PASSED (2 blockers)

| Criterion | Evidence | Result |
|---|---|---|
| Auth works | `npx playwright test signin` on the android project: 3 passed. The iphone project hasn't run (no WebKit here) | **Blocked** |
| Tables + RLS on every public table | Catalog check in `supabase/tests/households_rls_test.sql`: no table without `relrowsecurity` | Pass |
| Two-user RLS test passes | `supabase test db`: 24/24. Mutation check: a loosened insert policy fails 3 tests | Pass |
| Private bucket | `chore-photos` created private. The storage tests prove another household's upload and select are denied | Pass |
| Public config leaks nothing | `secret-scan` on `site/` is clean; only `SUPABASE_URL` and the `sb_publishable_` key are in front-end code | Pass |
| Security review | `docs/security/g1-review.md`: 0 high, 1 medium (add `revoke execute ... from anon` on `private.*`). Fix merged, re-reviewed | Pass |
| Design review | Wren approved the sign-in copy; Sable approved the screens with 2 contrast fixes, done | Pass |

**Done:** schema, RLS and storage policies with tests; sign-in on Android; headers with a CSP limited to the Supabase URL.
**Decided (owner, 2026-12-07):** email and password plus Continue with Google (ADR 0002 accepted).
**Blocked:**
1. iPhone e2e hasn't been run. Needs a machine with WebKit, or a real iPhone check by the owner. Owner: qa-engineer, by the next session.
2. The Supabase project is on the Free plan, which pauses after a week of low activity. Before G2 testers join: owner to choose Pro, or accept pauses.

**Next:** when the iPhone run passes, mark G1 passed and start the G2 wave 1 (reminder tick ADR, photo flow spec, push subscription table) in parallel.

---

Why this is good:
- every "Pass" names a command or a reviewer;
- the one unrun platform blocks the gate instead of being assumed;
- owner-only decisions are listed as decisions;
- the next step is concrete.

The numbers above are illustrative. A real verdict uses the actual outputs.

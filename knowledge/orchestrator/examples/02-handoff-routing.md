# Example 2: routing Handoff blocks to the next expert

What good looks like: the orchestrator reads each returned Handoff, checks its `Verified:` line against ground truth, and turns every `Needs:` line into a task card with the context the next expert needs. Experts never call each other.

## Incoming (wave 2 of the G1 plan, returned in the background)

```
## Handoff
Status: done
Changed: supabase/migrations/0001_households.sql
Verified: supabase db reset (clean); local PGlite policy run 9/9 (knowledge/data-auth-engineer/examples/01)
Needs: qa-engineer → pgTAP tests for households, chores, jobs, storage paths (allow and deny, 4 roles)
Needs: security-expert → review private.* security definer helpers (search_path = '')
Risks / open questions: pros can't read photos via RLS by design; needs the signed-URL function (api-integration-expert or data-auth-engineer?)
```

```
## Handoff
Status: partial
Changed: site/app/signin.html, site/app/js/signin.js
Verified: npx playwright test signin --project=android → 3 passed; iphone project not run (WebKit not installed here)
Needs: qa-engineer → run the iphone project on a machine with WebKit
Needs: ux-designer-apple-hig → review the error copy for expired confirmation links
Risks / open questions: none
```

## What the orchestrator does

1. **Check ground truth.** Re-run `supabase db reset`. Accept "partial" honestly: the iPhone run is open, so G1 can't pass yet.
2. **Answer the open question from the ownership map:** the signed-URL function is `netlify/functions/*`, so the owner is `api-integration-expert`. The data rules come from data-auth's API note.
3. **Start the next cards together** (different areas, no shared files):

```
Task: pgTAP RLS tests for 0001_households
Owner: qa-engineer
Inputs: supabase/migrations/0001_households.sql; data-auth Handoff above; knowledge/data-auth-engineer/examples/01 (cases to port)
Output: supabase/tests/households_rls_test.sql
Done when: supabase test db green; loosening the chores insert policy makes it fail
Depends on: T3 (done)
Reviewers: security-expert
```

```
Task: Review security definer helpers in 0001_households
Owner: security-expert
Inputs: the migration; knowledge/data-auth-engineer/docs/01 (security definer rules)
Output: docs/security/g1-review.md (findings section)
Done when: findings listed with severity; none high, or fixes requested
Depends on: T3 (done)
Reviewers: none
```

```
Task: Review sign-in error copy (expired link, wrong email)
Owner: ux-designer-apple-hig
Inputs: site/app/signin.html; docs/design/flows/sign-in-and-household.md
Output: comments in a Handoff; copy changes go back to mobile-pwa-expert
Done when: every error state has approved copy
Depends on: T5 (partial)
Reviewers: none
```

4. **Record and report.** Note "iPhone e2e pending (no WebKit in this environment)" as a G1 blocker in the owner report. Don't mark it done.

Why this is good:
- no expert talks to another;
- each new card carries the exact files and prior lines it needs;
- "partial" stays partial;
- the ownership map, not a guess, decides who owns the open question.

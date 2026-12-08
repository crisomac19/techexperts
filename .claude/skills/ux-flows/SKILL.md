---
name: ux-flows
description: "Designing Hearthlist user flows for the Jessica avatar: core journeys (create, assign, remind, complete with evidence, verify, hire a pro), the iOS install and permission journey, log in and sign up, the owner-only console MFA journey, screen states, UX copy in the brand voice, and the flow spec format handed to builders. Use when designing or reviewing any journey, screen sequence or UX copy."
metadata:
  roster-id: S28
---

# UX flows

## Who we design for
Jessica: tired parent at 11 p.m., one hand, phone. Her partner Ryan travels. She wants the list out of her head and no more nagging. Every flow: fewer steps, plain words, no blame.

## Core journeys
**v1 ships Home and Account only** (D24; spec `docs/design/flows/app-shell.md`): a two-tab bar, Home and Account, no job, household or pro screens, and no promise on screen that they exist. The journeys below are the target for later phases; design v1 screens to say plainly what exists today.
1. **First run**: sign up → name household → invite partner → add first job (photo optional) → install + turn on reminders (iOS card).
2. **Add a job**: + → photo or title → room/category (suggested) → assign/claim → due date (optional) → done in ≤ 3 taps after the photo.
3. **Get reminded**: notification → opens the job → done / snooze / "get a pro".
4. **Finish with proof**: Mark done → after-photo (required) + note → creator notified → Verify or Reopen (with reason).
5. **Hire a pro**: "Nobody here can do this" → confirm photos to share → pick pros (Google attribution visible) → request quotes → compare → accept → pro finishes with photos → verify.
6. **Pro side**: invite/sign-up → phone verification → see requested job + photos → quote → mark done with photos.

## Auth and the owner-only console (full spec: `docs/design/flows/auth.md`)
Words: **Log in**, **Log out**, **Create account**. Auth screens live under `/app/` and have no tab bar. Sign-up, reset and log-in messages never reveal whether an email is registered, and never blame.
The console is for the owner only, on its own origin, reached by a bookmark; nothing in the app points to it, and everyone else sees the same "This page isn't available" screen (S9). Words in the console: "two-step verification", "6-digit code", "authenticator app", never "MFA", "TOTP" or "AAL". Its journey:
1. **C1 Log in** (no mention of agents) then **C3 Set up two-step verification** once (about, then QR code plus a visible setup key, then a 6-digit code), then the owner runs the promotion SQL, so right after C3 she still sees S9 on purpose.
2. **C4 Enter your code** at every new log in, then the Agents page (only after the server says 200).
3. **C5 Approve step-up:** every Approve asks for a fresh code in a dialog that shows the proposal title and file count, so the code is never typed blind; bad code keeps the dialog open; session ended or stale proposal keeps the draft.
4. **Idle and session end:** after 30 minutes with no pointer, key, scroll or focus event (polling doesn't count) the console signs out locally, with a warning at 25 minutes; a status banner 15 minutes before the 12-hour limit; then the log-in screen in "session ended" mode with the draft saved.
5. **Factor-change banner:** if a verified authenticator was added or removed, the Agents page shows a banner; the owner's "Got it" is an audited acknowledgement (user id, time, factor ids), a new change raises it again, and an Approve does not clear it.
One shared code field: label "6-digit code", `type="text"`, `inputmode="numeric"`, `autocomplete="one-time-code"`, one field (never six boxes), paste allowed, never auto-submit.

## Every screen specifies its states
Empty (warm, with a first action), loading (skeleton), partial, error (plain cause + next step), offline (what still works), permission denied, success.

## Copy
Brand voice: calm, warm, solution-first. Use the household's words ("honey-do list", "who do we even call?"). Name the next step. No exclamation-mark alarms, no fake urgency.

## Flow spec format (`docs/design/flows/<flow>.md`)
Goal · entry points · steps table (screen, user action, system response, notification) · states per screen · copy per element · accessibility notes (focus order, announcements, non-drag alternatives) · open questions. Wireframes as simple ASCII or linked images.

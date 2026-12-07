---
name: ux-flows
description: "Designing Hearthlist user flows for the Jessica avatar: core journeys (create, assign, remind, complete with evidence, verify, hire a pro), the iOS install and permission journey, screen states, UX copy in the brand voice, and the flow spec format handed to builders. Use when designing or reviewing any journey, screen sequence or UX copy."
metadata:
  roster-id: S28
---

# UX flows

## Who we design for
Jessica: tired parent at 11 p.m., one hand, phone. Her partner Ryan travels. She wants the list out of her head and no more nagging. Every flow: fewer steps, plain words, no blame.

## Core journeys
1. **First run**: sign up → name household → invite partner → add first job (photo optional) → install + turn on reminders (iOS card).
2. **Add a job**: + → photo or title → room/category (suggested) → assign/claim → due date (optional) → done in ≤ 3 taps after the photo.
3. **Get reminded**: notification → opens the job → done / snooze / "get a pro".
4. **Finish with proof**: Mark done → after-photo (required) + note → creator notified → Verify or Reopen (with reason).
5. **Hire a pro**: "Nobody here can do this" → confirm photos to share → pick pros (Google attribution visible) → request quotes → compare → accept → pro finishes with photos → verify.
6. **Pro side**: invite/sign-up → phone verification → see requested job + photos → quote → mark done with photos.

## Every screen specifies its states
Empty (warm, with a first action), loading (skeleton), partial, error (plain cause + next step), offline (what still works), permission denied, success.

## Copy
Brand voice: calm, warm, solution-first. Use the household's words ("honey-do list", "who do we even call?"). Name the next step. No exclamation-mark alarms, no fake urgency.

## Flow spec format (`docs/design/flows/<flow>.md`)
Goal · entry points · steps table (screen, user action, system response, notification) · states per screen · copy per element · accessibility notes (focus order, announcements, non-drag alternatives) · open questions. Wireframes as simple ASCII or linked images.

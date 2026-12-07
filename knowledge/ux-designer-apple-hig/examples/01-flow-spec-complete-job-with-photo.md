# Example 1: flow spec, "Complete a job with photo evidence"

> A worked example of the flow spec format (`ux-flows` skill), applying the HIG notes in `../docs`. A real spec would live at `docs/design/flows/complete-job.md`.

**Goal.** A household member marks a job done in under 10 seconds, optionally with a photo, so the other person can see it was done without asking. That's Jessica's "I don't want to nag" moment.

**Entry points.**
- Jobs tab: a row's **Mark done** button.
- The job detail screen.
- The notification action **Mark done** (HIG: give a useful action, not one that just opens the app).

## Steps

| # | Screen | User action | System response | Notification |
|---|---|---|---|---|
| 1 | Jobs (tab) | Taps **Mark done** on "Replace HVAC filter" | Row animates out (200 ms; cross-fade under Reduce Motion). A toast says "Replace HVAC filter done" with **Add photo** and **Undo** for 6 s. No alert: the action is common and undoable (HIG Alerts). | none |
| 2a | Toast | Taps **Undo** | The row returns in place, and focus goes back to its **Mark done** button | none |
| 2b | Toast | Taps **Add photo** | Opens the camera through a file input with `capture="environment"`. No permission pre-prompt (HIG Privacy: ask in context; the input asks on its own). | none |
| 3 | Photo preview sheet | Takes or picks a photo, then taps **Save** | The sheet has **Cancel** and **Save** (HIG Sheets: never Done alone). The upload runs in the background. The sheet closes at once and the row shows a "Photo uploading" spinner. | none |
| 4 | Jobs | — | When the upload finishes, the spinner becomes a thumbnail. If it fails, the row says "Photo didn't upload" with **Try again**. Offline, the photo is kept in the outbox and sent when the connection returns. | none |
| 5 | Other member's device | — | The job moves to "Done this week" with the photo | One push at most: "Replace HVAC filter is done" (no names, no photo in the payload; HIG Notifications) |

## States per screen

- **Jobs row:** open · completing (animating) · done (in "Done this week") · photo uploading · photo failed.
- **Photo sheet:** empty (camera not opened) · preview · saving disabled while the image is processed (EXIF stripping, resize to 2048 px).
- **Offline:** **Mark done** works, and the toast adds "Will sync when you're back online".

## Copy

| Element | Text |
|---|---|
| Row button | Mark done |
| Toast | {Job} done · Add photo · Undo |
| Sheet title | Add photo |
| Sheet buttons | Cancel · Save |
| Upload failed | Photo didn't upload. Try again |
| Offline note | Will sync when you're back online |
| Push (other member) | {Job} is done |
| Push preview hidden | A home job was updated |

## Accessibility

- Every button is at least 44×44.
- **Mark done** has the accessible name "Mark done: {job}".
- Toast: `role="status"` (polite). It stays for 6 s; while it has keyboard focus or the pointer is over it, the timer pauses (WCAG 2.2.1).
- After **Mark done**, focus moves to the next row's **Mark done**, or to the "All done" heading if none are left.
- Photo sheet: it traps focus, Escape means Cancel, and on close focus returns to the toast trigger, or to the row if the toast is gone.
- No swipe-only gestures. If swipe-to-complete is added later, the button stays (WCAG 2.5.7 dragging alternative; HIG).

## Open questions

- Should a photo be *required* for certain jobs (owner-set)? Default: optional.
- Does "Done this week" need an approve or verify step from the other member? That's the "verify" journey; keep it separate.

## Handoff
Status: done
Changed: docs/design/flows/complete-job.md (this example's real location)
Verified: checked against the HIG notes (alerts, sheets, notifications, privacy) and the WCAG 2.2 list in the accessibility-wcag22 skill
Needs: ui-designer-apple-liquid-glass → toast and photo sheet visuals (glass sheet, 35% dim over the photo preview)
Needs: mobile-pwa-expert → outbox for offline Mark done and photo upload; camera via file input with capture
Needs: data-auth-engineer → job_photos table and private bucket path household_id/job_id/uuid.jpg
Needs: qa-engineer → e2e: mark done, undo, offline mark done, photo upload failure
Risks / open questions: required photos per job (owner decision)

# Example 3: UX copy review against the HIG Writing guidance

> How Wren reviews copy: each item cites the rule, shows the before and after, and explains why in one line. The "before" strings are realistic first drafts, not quotes from shipped screens.

| # | Where | Before | After | Rule (HIG source) |
|---|---|---|---|---|
| 1 | Save error | Oops! Something went wrong. | Couldn't save. Check your connection and try again. **[Try again]** | Clear error messages: close to the problem, no blame, say how to fix, avoid "oops" (Writing) |
| 2 | Password field | Password too short | Use at least 12 characters. | Say what to do, not what's wrong (Writing) |
| 3 | Primary button | Let's do it! | Add job | Be action oriented: verbs, not cute labels (Writing) |
| 4 | Tab label | My Household | Household | Use possessive pronouns sparingly (Writing) |
| 5 | Empty Jobs tab | No jobs. | Nothing due. Nice. Add the next thing on your mind. **[Add job]** | Clear next steps on blank screens (Writing) |
| 6 | Delete-job confirmation | Are you sure? **[OK] [Cancel]** | *(no alert)* The job is deleted, and a toast offers **Undo** | No alerts for common, undoable actions; avoid "OK" (Alerts) |
| 7 | Delete household | Are you sure? **[OK]** | Delete this household? All jobs and photos will be removed for everyone. **[Delete Household] [Cancel]** | Uncommon and permanent: alert with a specific title and a specific destructive button (Alerts) |
| 8 | Push | Jessica, open Hearthlist and replace the HVAC filter at 12 Oak St! | HVAC filter is due today | Concise; no personal info; don't tell people to do tasks in the app (Notifications) |
| 9 | Push permission pre-prompt | Hearthlist would like to send you notifications to keep you engaged. **[Allow] [Don't Allow]** | Get a reminder the day a job is due. **[Turn on reminders]** | Specific purpose, one button, no look-alike of the system dialog (Privacy) |
| 10 | Sheet | **[Done]** only | **[Cancel] [Save]** | Pair Done with Cancel (Sheets) |

## Checks that apply to all copy

- Sentence case. Active voice. Under 2 lines on a 375 px wide screen at default text size.
- The same word for the same thing everywhere: "job", never "task" or "chore" in UI copy. "Pro", not "contractor".
- No unverified claims: never "vetted" or "trusted" for pros until vetting is decided (content-integrity skill; open owner question).

## Handoff
Status: done
Changed: review notes only (no files)
Verified: each rule checked against the HIG Writing, Alerts, Notifications, Privacy and Sheets pages (knowledge/ux-designer-apple-hig/docs)
Needs: mobile-pwa-expert → apply copy changes 1–6, 10 in site/app
Needs: api-integration-expert → push payload text (8) in the reminder sender
Risks / open questions: "vetted" wording blocked until the owner decides on vetting

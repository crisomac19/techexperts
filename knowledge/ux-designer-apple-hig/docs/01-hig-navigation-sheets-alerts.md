# HIG: tab bars, sheets and alerts (navigation and interruption)

Sources (fetched 2026-12-07):
- Tab bars: https://developer.apple.com/design/human-interface-guidelines/tab-bars
- Sheets: https://developer.apple.com/design/human-interface-guidelines/sheets
- Alerts: https://developer.apple.com/design/human-interface-guidelines/alerts
- Toolbars: https://developer.apple.com/design/human-interface-guidelines/toolbars

## What the HIG says

**Tab bars**
- "Use a tab bar to support navigation, not to provide actions."
- Keep the tab bar visible as people move between sections. Use the right number of tabs; avoid overflow tabs.
- **Don't disable or hide tab buttons**, even when their content is unavailable. Explain the empty state inside the tab instead.
- Include labels. Use a badge only for critical information.

**Hearthlist v2 (Phase 2a, ADR 0005; `docs/design/flows/job-board.md` §3):** three tabs, **Jobs · Household · Account**, no overflow. Home is retired; `/app/` is the Jobs screen. Add is **not a tab**: "Add job" is a labelled button above the tab bar that opens a sheet (tab bars are for navigation, not actions). Still no Pros tab or placeholder until Pros exists. (v1, D24, shipped Home and Account only: `docs/design/flows/app-shell.md`.)

**Sheets**
- Show only one sheet at a time from the main interface. **Keep sheet interactions brief and occasional**: a sheet is a temporary interruption for an important task, not a way to navigate content.
- **Pair Done with Cancel** (or Back). Don't show Cancel, Done and Back all at once.
- iOS: include a grabber on resizable sheets, support swipe to dismiss, and open at a size that keeps the context visible.

**Alerts**
- Use alerts sparingly, and not just to inform. **No alert at launch.**
- **Don't confirm common, undoable actions**, even destructive ones. Do confirm uncommon destructive actions that can't be undone.
- The title describes the situation clearly and briefly. Add body text only if it adds value. Don't explain the buttons.
- Use succinct, logical button titles. Avoid "OK" unless the alert is purely informational.
- Use the destructive style only for a destructive action the person **didn't** deliberately choose.
- For choices tied to an intentional action, use an **action sheet**, not an alert.

**Toolbars**
- Use the standard Back and Close buttons. Give the screen a concise title that isn't the app name.
- Use the prominent style for key actions (Done, Submit).

## What this means for Hearthlist

- Tabs (v2, 2026-12-09, `docs/design/flows/job-board.md` §3): **Jobs · Household · Account**. None is ever hidden or disabled. A later five-tab bar is the owner's open question (Q2 in that spec); don't build it now.
- **Mark done** opens a sheet that needs an **after photo** (optional note) and has **no Undo**: Done only moves forward, and another member can **Reopen** it. A toast says what happened; no alert. Checked and Removed are final. (Earlier text here said the photo was optional with a 6 s Undo toast: that was v1 thinking and is wrong for v2.) Deleting a whole household is permanent: show an alert with the title "Delete this household?", buttons **Delete Household** (destructive) and **Cancel**; v2 doesn't offer it yet ("Deleting a household comes later").
- Add or edit job is a sheet with **Cancel** and **Save** (prominent), a grabber, and swipe to dismiss. If there are unsaved changes, ask with an action sheet: "Discard changes?"
- Booking a pro is a pushed screen, not a sheet: it's multi-step and not brief.

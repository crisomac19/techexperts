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

**Hearthlist v1 (D24):** the app ships **Home and Account only**, so the tab bar has two tabs and no overflow. Don't add Jobs or Pros tabs, or placeholders for them, until those features exist; Home says plainly what exists today (`docs/design/flows/app-shell.md`).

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

- Tabs (updated 2026-12-07 to match `docs/design/flows/auth.md` §3): **Home · Jobs · Add · Pros · Profile**. Five tabs; none is ever hidden or disabled. The Pros tab stays visible before Pros launches, with an empty state ("Pros are coming to your area. We'll tell you when.").
- "Mark done" is undoable: show a toast with **Undo** for 6 s and no alert. Deleting a whole household is permanent: show an alert with the title "Delete this household?", buttons **Delete Household** (destructive) and **Cancel**.
- Add or edit job is a sheet with **Cancel** and **Save** (prominent), a grabber, and swipe to dismiss. If there are unsaved changes, ask with an action sheet: "Discard changes?"
- Booking a pro is a pushed screen, not a sheet: it's multi-step and not brief.

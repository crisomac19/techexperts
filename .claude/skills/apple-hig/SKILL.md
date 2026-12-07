---
name: apple-hig
description: "Applying Apple's Human Interface Guidelines to the Hearthlist PWA: tab bar navigation, navigation bars, sheets, lists and swipe actions with visible alternatives, touch targets, permission timing, destructive actions, Dynamic Type and safe areas, adapted for the web. Use when designing or reviewing flows, navigation and interaction patterns."
metadata:
  roster-id: S25
---

# Apple Human Interface Guidelines, for a web app

Reference: https://developer.apple.com/design/human-interface-guidelines/ (read the relevant page before deciding; this is a working summary).

## Navigation
- **Tab bar** at the bottom for top-level areas (product document: Home, Jobs, Add, Pros, Profile). Keep it to five; the selected tab is clear without colour alone.
- **Navigation bar** with a large title on top-level screens, a back button on drill-down screens.
- **Sheets** (bottom sheets) for focused tasks: quick-add job, filters, quote request. Dismissible, with clear Cancel/Done.
- Drill-down list → detail on phones; split view on wide screens.

## Lists and actions
- Swipe actions (right: complete; left: snooze) always **duplicate visible buttons** (WCAG 2.5.7).
- Destructive actions (delete job, remove member): red, confirmed, undo where possible.
- One primary action per screen.

## Touch and type
- Touch targets ≥ 44×44 pt (CSS px on the web).
- Respect the user's text size: use `rem`, test at 200%; on iOS, `font: -apple-system-body` isn't needed since we use Inter, but layouts must reflow.
- Safe areas: `padding: env(safe-area-inset-*)` with `viewport-fit=cover` for the tab bar and sheets.

## Permissions
Ask in context, after explaining the benefit, from a user tap (notifications, camera). Handle "denied" gracefully with a path to settings and an email fallback.

## Feedback
Immediate response to taps, clear progress, plain-language errors with a next step; celebrate small wins in the brand voice ("Faucet: done.").

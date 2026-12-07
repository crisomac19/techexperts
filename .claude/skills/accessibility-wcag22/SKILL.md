---
name: accessibility-wcag22
description: "WCAG 2.2 AA for Hearthlist: contrast, visible and unobscured focus, 44 px targets, non-drag alternatives, accessible authentication, consistent help, redundant entry, screen-reader patterns for photos, statuses, live updates and dialogs, reduced motion, and how to test them. Use when designing, building or testing any UI."
metadata:
  roster-id: S29
---

# Accessibility: WCAG 2.2 AA

Details: `docs/05-testing-and-accessibility.md` §3. Standard: https://www.w3.org/TR/WCAG22/

## Baseline (design system)
Text contrast ≥ 4.5:1 (large text and UI parts ≥ 3:1); 2 px Hearth Teal focus ring with 2 px offset, never removed; full keyboard support; skip link; status never by colour alone; reflow at 320 px and 200% zoom; reduced motion respected.

## New in WCAG 2.2 and what they mean here
| Criterion | Level | Hearthlist |
|---|---|---|
| 2.4.11 Focus Not Obscured (Minimum) | AA | Tab bar, install card and sheets never cover the focused element (`scroll-padding-bottom`) |
| 2.5.7 Dragging Movements | AA | Drag/swipe always has buttons too ("Move to Done", "Snooze") |
| 2.5.8 Target Size (Minimum) | AA | ≥ 24×24 px or spaced; we use 44 px |
| 3.2.6 Consistent Help | A | Help in the same place on every screen |
| 3.3.7 Redundant Entry | A | Don't re-ask address/trade within a flow |
| 3.3.8 Accessible Authentication (Minimum) | AA | Paste and password managers allowed; magic link OK; no puzzle CAPTCHA |

## Patterns
- Photos: alt text from context ("After photo for: Fix running toilet, by Sam, 3 Dec"), caption overrides.
- Status chips: text + icon.
- Live updates: polite `aria-live` for toasts, uploads, "Job marked done"; console announces when a reply finishes, not every token.
- Dialogs/sheets: `<dialog>` or equivalent; focus in, trapped, Escape closes, focus returns.
- Forms: visible labels, errors linked via `aria-describedby`, error colour + icon + text.
- Glass surfaces: check contrast against the worst-case background (`liquid-glass`).

## Testing
axe via `@axe-core/playwright` with tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa` on every screen and state; then keyboard pass, VoiceOver (iPhone, installed app) and TalkBack. Automated checks catch only part of the issues.

# Example 2: journey, "Get reminders on iPhone" (install, then push permission)

> Grounded in the WebKit and MDN notes (see `mobile-pwa-expert/docs/03-install-prompts-ios-android.md`): on iOS, web push works only for Home Screen web apps, and permission must be requested from a user gesture. Also grounded in HIG Privacy: ask in context, one button, never mislead.

**Goal.** Jessica gets due-date reminders on her iPhone, without being asked for permission at launch and without being told to install before she has seen any value.

## Branch logic

```
User taps "Get reminders" (Settings → Notifications, or the nudge after the first job is added)
│
├─ Running installed? (display-mode: standalone or navigator.standalone)
│   ├─ yes → Pre-prompt sheet → [Turn on reminders] → Notification.requestPermission() (inside the tap)
│   │         ├─ granted → subscribe, then confirm "Reminders are on." 
│   │         └─ denied  → inline: "Reminders are off. You can turn them on in iPhone Settings → Notifications → Hearthlist."
│   └─ no (iOS Safari or another browser tab) → Install sheet:
│             "To get reminders on iPhone, add Hearthlist to your Home Screen."
│             1. Tap Share (share icon)  2. Tap Add to Home Screen  3. Open Hearthlist from your Home Screen
│             [Got it] (closes the sheet; no fake "Install" button: iOS has no install API)
│
└─ Android / desktop Chromium
    ├─ beforeinstallprompt saved → offer [Install Hearthlist] first (optional), then the pre-prompt
    └─ not installable → pre-prompt directly (push works in the browser on Android)
```

## Screens and copy

| Screen | Copy | Buttons |
|---|---|---|
| Nudge after first job (inline card, dismissible) | Want a heads-up when this is due? | Get reminders · Close (×) |
| Install sheet (iOS, browser only: `@media (display-mode: browser)`) | To get reminders on iPhone, add Hearthlist to your Home Screen. | Got it |
| Pre-prompt sheet (installed) | Get a reminder the day a job is due. You can change this anytime in Settings. | **Turn on reminders** (one button, per HIG Privacy); Close in the sheet's toolbar |
| Granted | Reminders are on. | — |
| Denied | Reminders are off. Turn them on in iPhone Settings → Notifications → Hearthlist. | — |

## Rules this journey keeps

- **Never at launch** (HIG Privacy, HIG Alerts). The first ask comes after the first job exists.
- **The permission call runs inside the button's click handler** (WebKit: user interaction is required).
- **One pre-prompt button** that clearly leads to the system dialog. No "Allow" look-alike next to it.
- **Never re-ask automatically after a denial.** The Settings row shows the state and how to change it.
- **Install instructions only in browser display mode**, so installed users never see them (web.dev Installation prompt).

## Accessibility

- Install steps are numbered text with the share icon's accessible name, "Share". The steps aren't only in an image.
- The sheets meet WCAG 2.4.3: focus starts on the sheet title and returns to the trigger.

## Handoff
Status: done
Changed: docs/design/flows/ios-reminders.md (this example's real location)
Verified: logic checked against WebKit "Web Push for Web Apps on iOS and iPadOS" and MDN "Making PWAs installable"
Needs: mobile-pwa-expert → isStandalone(), install sheet gating, permission request inside the click handler
Needs: api-integration-expert → push subscription storage (OneSignal or VAPID) after "granted"
Needs: qa-engineer → manual test on a real iPhone (Safari, then Home Screen); Playwright can't automate iOS Add to Home Screen
Risks / open questions: OneSignal vs plain VAPID is still open (notifications skill)

# HIG: privacy and permission requests

Source (fetched 2026-12-07): Privacy: https://developer.apple.com/design/human-interface-guidelines/privacy

## What the HIG says

- **Request only the data you actually need.** Be transparent about how it's used.
- **Ask only when the app clearly needs access**, and **not at launch** unless the app can't function without it.
- The purpose text should be "a brief, complete sentence that's straightforward, specific", in sentence case, active voice.
- If you show a custom screen before the system prompt:
  - **include only one button**, and make it clear that it opens the system alert;
  - add no other actions unless legally required;
  - **never** use a custom screen that could confuse or mislead people into allowing.
- Don't rely solely on passwords, and don't invent custom authentication schemes. Never store passwords in plain text.

## What this means for Hearthlist

| Permission | When | Copy (pre-prompt, then the system prompt) |
|---|---|---|
| Notifications | After the user taps **Get reminders** in the installed app (on iOS, web push only works for Home Screen apps; see the mobile-pwa-expert notes) | "Get a reminder the day a job is due." Button: **Turn on reminders** (opens the browser prompt) |
| Camera | When the user taps **Add photo** on a job | No pre-prompt: the file input with `capture` opens the camera directly |
| Location | When the user taps **Find pros near me** | "Share your location to find pros near you. Or type your ZIP code." The ZIP field is always an alternative |

- One button per pre-prompt, plus a quiet **Not now** link only if it doesn't look like a choice inside the system dialog. Following the HIG strictly: put Not now in the screen's navigation (Close), not next to the button.
- Never ask for notifications, location or camera on first launch.
- Sign-in (updated 2026-12-07, D10 in `docs/decisions.md` and review A39): Supabase email and password, plus Continue with Google. Passwords: minimum 12 characters, no composition rules, paste and password managers allowed (this also meets WCAG 3.3.8 Accessible Authentication). Not magic link or passkeys. `super_admin` adds a TOTP code on the console. Flow spec: `docs/design/flows/auth.md`.

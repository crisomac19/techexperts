# HIG: notifications and managing notifications

Sources (fetched 2026-12-07):
- Notifications: https://developer.apple.com/design/human-interface-guidelines/notifications
- Managing notifications: https://developer.apple.com/design/human-interface-guidelines/managing-notifications

## What the HIG says

- **Be concise and informative.** **Don't send several notifications about the same thing**, even if the person hasn't responded.
- Don't send a notification that tells people to do a specific task inside the app. Offer a notification action instead, or nothing.
- Use an alert, not a notification, for errors.
- **Leave out sensitive, personal or confidential information.** You can't know who can see the screen.
- Give generic text for when previews are hidden. Don't include the app name or icon in the content.
- Actions:
  - offer beneficial ones;
  - avoid an action that "merely opens your app";
  - prefer nondestructive actions.
- **Badges** show only the number of unread notifications. Never make a badge the only signal, and keep it up to date.
- **Time Sensitive** is only for things happening now or within an hour. Never for marketing.
- **No marketing notifications without explicit opt-in.** Let people manage notification settings inside the app.

## What this means for Hearthlist

- Reminder cadence (notifications skill): one notification when a job is due, one follow-up if it's overdue by 3 days, then stop. No daily nagging.
- Content:
  - **"HVAC filter is due today"**. Not "Jessica, you need to replace the HVAC filter in the master bedroom at 12 Oak St".
  - No addresses, photos or names of pros in the payload.
  - Generic preview text: "A home job is due".
- Action on the notification: **Mark done** (nondestructive, useful), not "Open".
- Badge = the number of jobs due today or overdue for this person, cleared as they're done. It's also shown in the Jobs list.
- Time Sensitive: never by default. Allowed only for a pro arriving within the hour (future feature).
- Settings → Notifications: per-type toggles and quiet hours. Marketing is off by default and needs a separate opt-in.

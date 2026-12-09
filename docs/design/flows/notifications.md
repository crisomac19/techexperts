# Flow spec: Job notifications (v2.3, push only)

Owner: Wren (UX). Status: draft for review, 2026-12-09. Source of the scope: `docs/decisions.md` D33 (owner go-ahead) and D8 (OneSignal). Design only: nothing here is built. Sable draws it, Juno builds it in `site/app/`, Rafa and Ada own the server side, Quinn tests it.
Format: `ux-flows` skill. Builds on `docs/design/flows/job-board.md` (B4 Job detail, B7 Assign, section 11 offline, section 12 copy), `docs/design/flows/app-shell.md` (section 6 install card and I2 install sheet), `docs/design/flows/auth.md` (S8, log in with `next`).
Sources used: `knowledge/ux-designer-apple-hig/docs/03-hig-privacy-permissions.md`, `04-hig-notifications.md`, `01-hig-navigation-sheets-alerts.md`, `examples/02-ios-install-and-push-journey.md` (all fetched 2026-12-07; I did not re-fetch Apple or WebKit pages today), the `notifications` and `ios-android-platforms` skills, and the current code in `site/app/` (`js/core/install.mjs`, `js/pages/account.mjs`, `js/pages/job.mjs`).

**Marks.** `[Q#]` is an open question (section 14). Copy ids `NT-nn` are in the FINAL copy table (section 12).

## 1. Goal

What is Jessica trying to get done right now? Two things, both at 11 p.m. on one hand:

- Ryan assigns her the gutters from an airport. She wants to **hear about it without opening the app and hunting**, and to say "OK, mine" or "hand it back" in a tap.
- She asked Ryan to fix the tap. When he finishes, she wants a quiet tap on the shoulder, a look at the photo, and one button: **Looks good** or **Reopen**. She never has to ask "did you do it?".

So: two alerts, each one opt-in after a tap, each one switchable, honest about what an iPhone needs, and never pushy. Notifications are a convenience. Everything they say is also on the Jobs board, so a person who says no loses nothing she can't see in the app.

## 2. Decisions at a glance

| # | Decision | Why |
|---|---|---|
| 1 | **Two alerts only: "assigned" and "done".** No due, overdue, reopened, checked or reminder alerts. | D33(1). Anything more needs the owner |
| 2 | **Push only.** No email, SMS or in-app inbox. No badge on the icon. | D33(2) |
| 3 | **The permanent row lives in Account**, in a new "Notifications" section under "This device". Not in Household. | Alerts are about me and this device, not the household. Account already holds "This device" and the install help. Household is about people and fair share |
| 4 | **Two contextual offers**, both inline cards on Job detail (B4): after the creator assigns someone else, and when a job someone else gave me is open. Nothing on first run, log in, the board, or app load. | HIG Privacy: ask in context after a benefit is clear. B4 is where the benefit is visible |
| 5 | **The card is the explainer.** Its one button runs the system prompt directly from the tap. The longer explainer sheet is used from the Account row. | Fewer steps. Both say plainly that the device will ask next |
| 6 | **Dismissing is remembered per account per device.** First "Not now" hides the cards for 90 days; a second one ends them for good. A system "Don't allow" ends them for good. The Account row is always there. | No nagging |
| 7 | **Switches are per alert and follow the account**, the device permission is per device. | D33(3). Recommendation, see [Q2] |
| 8 | **Nothing shows until the feature is live** (app ID configured, prefs endpoint answers). No row, no card, no promise. | `content-integrity`: don't claim what isn't live. D33(5): test accounts only first |
| 9 | **iPhone and iPad in a browser tab:** one plain "Add to Home Screen first" state with a **See how** button that opens the existing install help (I2). | `ios-android-platforms`, WebKit: push only from the Home Screen app |
| 10 | **The job screen keeps its existing actions, named as they are in the app today: Looks good and Reopen.** | See the note under this table |
| 11 | **For a Done job, the after photo moves above Details**, and one line says who finished it and what to do. | The person arrived to look at a photo and decide |
| 12 | **Notifications are never about the person who did the thing.** The actor never gets their own alert. | Obvious, and it keeps the fair-share logic clean |

**Naming conflict to report.** The brief says "Approve and Send back already exist". In the shipped screen (`site/app/js/pages/job.mjs`) and `job-board.md` §8.2 the buttons are **Looks good** and **Reopen** (status "Checked"). I kept the real names. "Approve" and "Send back" appear nowhere in the UI; the alert uses the owner's word "review" (section 9). If the owner wants the labels changed, that is a separate change across B4, B6, the toasts and History.

## 3. Who gets what (D33, with the edges I settled)

| Alert | Trigger | Goes to | Never goes to |
|---|---|---|---|
| **Assigned** | Another member assigns a job to someone, or an assignee is set at creation by someone else | The new assignee | The person who assigned (when she picks herself it is "On your list", no alert). Claiming a job yourself: no alert (D33). Handing back, "Nobody": no alert |
| **Done** | A member marks a job done | The job's **creator**, when someone else finished it | The finisher. Everyone else in a household of three or more (when the creator is not the finisher) |
| **Done, creator finished it** | The creator marks their own job done | **All other current members** (any of them can check it: `can_check`) | The creator |
| **Done, one-member household** | Checks automatically (ADR 0005) | Nobody | Nobody to tell |
| **Done, creator has left** | `created_by` is no longer a member | Not covered by D33. **Recommendation: treat as "creator finished it"**: all other current members except the finisher [Q1] | The finisher |

A job that is reopened and finished again sends a new Done alert. The same alert type for the same job replaces the earlier one on the lock screen instead of stacking (collapse key per kind and job, Rafa) so one job never fills the screen (HIG Notifications: don't send several about the same thing).

## 4. Where and when to offer "Turn on notifications"

### 4.1 The three places

| Place | Id | Who sees it | When |
|---|---|---|---|
| **Account, "Notifications" section** (permanent) | N3 | Everyone in a household, whatever the state | Always (once the feature is live). It is the one place that shows every state, including blocked and unsupported |
| **Card on Job detail after she assigns someone** | N1a | The creator of the job, after the Assign sheet (B7) closes with another member picked | Only if the eligibility rules in 4.2 pass |
| **Card on Job detail when a job someone else gave her is open** | N1b | The assignee, when the current assignment was made by another member, status Open or Reopened | Same rules |

Why these two moments and no others: they are the two times the benefit is obvious. After assigning, "tell me when it's done" answers the question she is already asking. Opening a job someone else handed her, "tell me next time" answers "how would I have known?". Neither takes her out of what she was doing.

Not offered: on first run, on log in, on the Jobs board, on Household, on Account except as the permanent row, on the invite landing, during any sheet, or at app load. No alert dialog of ours, ever (HIG Alerts: no alert at launch, and an alert is not for informing).

### 4.2 Eligibility (all must be true to show a card)

1. The feature is live (section 2, row 8).
2. She is in a household with at least one other member (assign card), or the job was assigned by someone else (assigned card).
3. The device can do it: supported, and on iPhone or iPad running as the Home Screen app, **or** the iOS variant below.
4. Permission is not `denied` and she is not already subscribed on this device.
5. She is online (cards are hidden offline, like the install card).
6. Not dismissed (4.3).
7. No other card is showing on this screen (B4 can show the Needs a pro card; the pro card is not a "card above the list", so this only ever blocks a second notifications card).
8. The screen has been visible and loaded. The card never takes focus and never moves the primary action (it sits under the action block, above Details).

**iPhone or iPad in Safari or another browser (not installed):** the card is still eligible, with the iOS variant (NT-14): it explains "add to Home Screen first" and its button is **See how**, which opens the existing install help (the same content as I2, `installContent("ios")` in `site/app/js/core/install.mjs`) in a sheet. It does not request permission, because it can't. Same dismiss memory.

### 4.3 Dismissing is remembered (no nagging)

Stored in `localStorage` under the user's id on this device (no server data): `{ count, last }`.

| Event | Effect |
|---|---|
| Taps **Not now** on a card | Cards hidden for 90 days. A second **Not now** (after the 90 days) hides them for good on this device |
| System prompt answered "Don't allow" | Cards never shown again on this device. Account shows Blocked |
| System prompt closed with no answer (permission stays "default") | Same as **Not now** |
| Turns it on | Cards never shown again on this device |
| Closes the Account explainer sheet | Nothing is recorded. She came on her own |
| Logs out and another person logs in on this device | The other person has their own key. Nothing carries over |
| Switches an alert off | Nothing changes about cards. She is already on |

The Account row never goes away and never nags. A dismissed card never comes back because of a new job, a new assignment or a new session.

### 4.4 The pre-permission explainer, then the system prompt

HIG Privacy: one button, clearly leading to the system prompt, nothing that could be mistaken for the system's own "Allow". The permission call runs inside the tap handler (WebKit needs a user gesture).

| Where | Explainer | Button | Then |
|---|---|---|---|
| **Account row** (sheet N2) | Title, two lines on what she will get, a line on the lock screen, and "Next, your device will ask if Hearthlist can send notifications." | **Turn on notifications** (the only button). **Close** in the sheet's toolbar | The system prompt, from this tap |
| **Card N1a, N1b** | The card's own text is the explainer (NT-10 to NT-13) | **Turn on notifications**, plus a quiet **Not now** | The system prompt, from this tap |

The system prompt is the browser's and says what the browser says. Hearthlist never styles anything to look like it. Results:

| Result | What she sees |
|---|---|
| Allowed | The app finishes linking this device to her account (OneSignal external ID, never an email or name), saves both alerts as on (or her earlier choices), then the card or sheet becomes the confirmation: "Notifications are on for this device." Polite status. Focus on that line |
| Not allowed | Card: "Okay, notifications stay off. You can allow them later in your device's settings." (NT-17). Account: the Blocked state (5.4) |
| Closed with no answer | Card: "Okay. You can turn them on from Account any time." (NT-18). Cards count it as **Not now** |
| Allowed but linking fails (network, OneSignal didn't load) | "Couldn't turn on notifications. Check your connection and try again." with **Try again** (no new system prompt, it is already allowed) |

## 5. States

### 5.1 Device state, in this order (first match wins)

```
feature not live ................................ show nothing
no household .................................... hide the section (nothing to tell her)
iPhone or iPad, running in a browser tab ........ N-IOS   "Add to Home Screen first"
no Notification / PushManager / service worker .. N-UNSUP  "This browser can't ..."
   (iPhone or iPad installed and still no PushManager: the "iOS 16.4 or later" line)
Notification.permission === "denied" ............ N-BLOCK  "Blocked"
granted AND linked to her account ............... N-ON     (switches)
default, or granted but not linked to her ....... N-OFF    "Turn on notifications"
```

A person who is logged out and logs in again with permission already granted sits in N-OFF. **Log out unlinks this device from her account** (OneSignal logout, Juno and Rafa). Opting in is per person: a second person on the same phone is not signed up by the first person's tap. In N-OFF with permission already granted, **Turn on notifications** skips the explainer and the system prompt and just links the device.

When she comes back from the device's settings, the page re-reads the permission on visibility change. If it moved from blocked to allowed, the row becomes N-OFF with the polite status "Notifications are allowed on this device." and she taps once to turn them on.

### 5.2 Screens and states table

"Permission denied" here means both the system permission and the server saying no (S8 session ended).

| Id | Screen | Empty (off, not asked) | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|---|
| N3 | Account, Notifications section | N-OFF: "Off" and **Turn on notifications** | Skeleton line while her two switches load; the status word is not shown until known | Section-level alert "Couldn't load your notification settings. Check your connection and try again." with **Try again** | Last known state shown; **Turn on**, switches and **Turn off on this device** dimmed with the offline line | N-BLOCK, steps for her platform. S8 if the session ended | N-ON with both switches |
| N2 | Explainer sheet (from the N3 row) | Explainer text and the button | Button busy "Turning on…" while the prompt and the linking run | "Couldn't turn on notifications. Check your connection and try again." in the sheet, button back, sheet stays open | The row is dimmed so the sheet can't open offline. If she goes offline with it open: the button dims and the offline line shows | The sheet closes and N3 shows Blocked | Sheet closes, toast "Notifications are on.", focus on the section status |
| N1a, N1b | Card on B4 | The card | Button busy "Turning on…" | Card shows the NT-19 line inside with **Try again** | Card hidden | After "Don't allow": NT-17 in place of the card, then gone on the next visit | NT-16 in place of the card, then gone on the next visit |
| B4 (from a Done alert) | Job detail | See section 10 | Title from the notification if known, skeleton for the rest | "Couldn't load this job. Check your connection and try again." | Cached text with "Last updated", photos "Photos need a connection.", actions dimmed | E1 (not in this household), "This job was removed.", S8 | Status and buttons update, existing toast |

### 5.3 The Account section by state (copy ids in section 12)

| State | Status word (text plus icon) | What she sees | Actions |
|---|---|---|---|
| **N-OFF** | Off | "Get a notification when someone gives you a job, or finishes one for you to review." | **Turn on notifications** (opens N2) |
| **N-ON** | On for this device | Two switches (5.5) and a note that they follow her account | **Turn off on this device** (a quiet text button) |
| **N-ON, both switches off** | On, no alerts selected | "Notifications are on, but both alerts are off, so nothing will be sent." | The same two switches |
| **N-BLOCK** | Blocked | "Hearthlist can't turn these on again here. Your device has them blocked, and only you can change that in its settings." plus the steps for her platform (5.4) and "You can still see everything on the Jobs board." | None |
| **N-IOS** | Needs the Home Screen app | "On iPhone and iPad, notifications work from the Home Screen app, on iOS 16.4 or later. Add Hearthlist to your Home Screen, open it from there, then turn notifications on." | **See how** (opens the existing install help, I2) |
| **N-UNSUP** | Not available here | "This browser can't show notifications from Hearthlist. Try another browser, or add Hearthlist to your Home Screen." For an installed iPhone or iPad without push: "This iPhone needs iOS 16.4 or later to show notifications. You can update it in Settings, General, Software Update." | None |
| **Turning on** | Turning on... | Button busy, rest unchanged | none while busy |
| **Offline** | the last known status | The offline line, all change controls dimmed (`aria-disabled`, not removed, see `job-board.md` §11) | none |

### 5.4 Blocked: honest copy and the way back

Hearthlist can't re-ask once the device has said no, and says so. It never says "we need this", never repeats the system prompt, and never makes it sound like her fault. Only the line for her platform shows:

- iPhone or iPad: "Open Settings, tap Notifications, find Hearthlist, then turn on Allow Notifications." (path from the knowledge notes, example 02)
- Android: "Open Settings, tap Apps, choose Hearthlist, then tap Notifications." (general wording; a browser user may need Chrome's site settings instead; **Quinn to confirm on a real phone** [Q5])
- A computer: "Use the lock icon next to the address, then allow Notifications for Hearthlist."

No email fallback is promised (D33: email comes later). The only fallback named is the Jobs board.

### 5.5 The two switches (per-alert toggles)

| Switch | Label | Hint |
|---|---|---|
| Assigned | Someone gives me a job | Sent when another person assigns you a job. Not when you take one yourself. |
| Done | A job is ready to check | Sent when someone finishes a job you added. If you added a job and finished it yourself, the others in your household get this instead. |

- Real `<button role="switch" aria-checked>` rows (or a checkbox with the same label), 44 px high, label first, state word on the right ("On" or "Off") so state is never colour alone. Tapping saves at once. No Save button.
- Saving: the row is `aria-busy`, the switch holds its new position. If saving fails the switch goes back and a `role="alert"` line under it says "Couldn't save that. Check your connection and try again."
- First time on, both are on. Later, her saved choices are used. Turning both off keeps the device allowed and linked.
- The note under them: "These two switches follow your account on every device you use." (valid only if [Q2] is accepted; otherwise "These switches are for this device only.")
- **Turn off on this device** unlinks the device and keeps the system permission, so turning back on later needs no system prompt. A toast says "Notifications are off for this device."
- Fairness: nothing on any other person's screen says whether she has alerts on. No "Ryan hasn't turned on notifications" anywhere, and the Assign sheet never shows it.

## 6. Steps

### 6.1 Offer after assigning (N1a)

| # | Screen | She does | System | Notification |
|---|---|---|---|---|
| 1 | B4 | Taps **Assign to...** and picks Ryan | B7 closes. Toast "Assigned to Ryan." Focus returns to the Assign button (existing) | Ryan gets the **assigned** alert if he has it on |
| 2 | B4 | Nothing | If she is the creator, Ryan is not her, and 4.2 passes, N1a appears under the action block. It takes no focus. No announcement beyond the toast | none |
| 3a | B4 | Taps **Turn on notifications** | System prompt from this tap. If allowed: device linked, card becomes "Notifications are on for this device." (polite status), focus on that line | none |
| 3b | B4 | Taps **Not now** | Card gone, dismissal stored (4.3), focus on the Assign button | none |

### 6.2 Offer when a job was given to her (N1b)

| # | Screen | She does | System | Notification |
|---|---|---|---|---|
| 1 | B4 | Opens a job Ryan assigned to her | Existing detail, plus the line "Ryan gave you this job." (section 10.2). N1b sits under the action block if 4.2 passes | none |
| 2 | B4 | Same as 3a or 3b above | Same | none |

### 6.3 Account row (N3, N2)

| # | Screen | She does | System |
|---|---|---|---|
| 1 | A1 | Opens Account, taps **Turn on notifications** | N2 opens, focus on its title |
| 2 | N2 | Reads, taps **Turn on notifications** | System prompt from this tap. Allowed: sheet closes, toast "Notifications are on.", the section shows N-ON with both switches on, focus on the section status line |
| 2b | N2 | Taps **Close** (or swipes down, or Escape) | Closed, nothing recorded, focus returns to the row |

### 6.4 iPhone in Safari, then the Home Screen app

| # | Where | She does | System |
|---|---|---|---|
| 1 | Safari, B4 or Account | Sees the iOS variant (NT-14 or the N-IOS row), taps **See how** | The existing install help opens (numbered steps, the Share icon has the accessible name "Share") |
| 2 | Home Screen | Follows the steps and opens Hearthlist from the icon | She logs in once more (`auth.md` §13). That is expected |
| 3 | Home Screen app | Opens Account, or meets N1a or N1b on a job | The Notifications row now reads N-OFF. The flow continues as 6.3 or 6.1 |

### 6.5 Receiving the alerts

| # | Alert | She does | System |
|---|---|---|---|
| 1 | Assigned | Taps the notification | Hearthlist opens at `/app/job/?id=<uuid>`. Signed out: log in, then straight to the job (existing `next`). The job shows her **Mark done**, **I'm on it** and **Hand back** (existing) |
| 2 | Done | Taps the notification | Hearthlist opens at the same kind of link. Section 10 |

## 7. Wireframes (390 px)

Account, Notifications section, four of the states:

```
Notifications                         (h2)
+--------------------------------------+
| (bell-slash) Off                     |   N-OFF
| Get a notification when someone      |
| gives you a job, or finishes one for |
| you to review.                       |
| [ Turn on notifications          > ] |
+--------------------------------------+

+--------------------------------------+
| (bell) On for this device            |   N-ON
| Someone gives me a job        [ On  ]|
|  Sent when another person assigns... |
| A job is ready to check       [ On  ]|
|  Sent when someone finishes a job... |
| These two switches follow your       |
| account on every device you use.     |
| Turn off on this device              |
+--------------------------------------+

+--------------------------------------+
| (bell-slash) Blocked                 |   N-BLOCK, iPhone
| Hearthlist can't turn these on again |
| here. Your device has them blocked,  |
| and only you can change that in its  |
| settings.                            |
| Open Settings, tap Notifications,    |
| find Hearthlist, then turn on Allow  |
| Notifications.                       |
| You can still see everything on the  |
| Jobs board.                          |
+--------------------------------------+

+--------------------------------------+
| (phone) Needs the Home Screen app    |   N-IOS
| On iPhone and iPad, notifications... |
| [ See how                        > ] |
+--------------------------------------+
```

Explainer sheet N2:

```
+--------------------------------------+
|  ====  (grabber)              Close  |
| Job notifications              (h2)  |
| Hearthlist can tell you when:        |
|  - someone gives you a job           |
|  - a job you added is finished, so   |
|    you can check it                  |
| Turn either one off any time. Each   |
| shows a first name and a job title,  |
| so anyone who can see your lock      |
| screen can see them too.             |
| Next, your device will ask if        |
| Hearthlist can send notifications.   |
| [      Turn on notifications       ] |
+--------------------------------------+
```

Card on Job detail (N1a), under the action block:

```
| [ Mark done ]                        |
| Assign to...                         |
| +----------------------------------+ |
| | Want to know when Ryan is done?  | |  h2
| | Get a notification when Ryan     | |
| | finishes a job you added, so you | |
| | can check it. Turn it off any    | |
| | time.                            | |
| | [ Turn on notifications ]        | |
| | Not now                          | |
| +----------------------------------+ |
| Details                         (h2) |
```

## 8. Offline

Same rule as `job-board.md` §11: look, don't change. The permission state is local so it still shows; everything that would call the network (turn on, switches, turn off) is dimmed with `aria-disabled="true"` and described by the one line, "You're offline. You can look, but changes need a connection." Cards are hidden offline. Nothing is queued: a "Notifications are on" message never appears for something that didn't reach the server. Back online: the dimmed controls come back and the polite "You're back online." (existing) plays once.

## 9. The notification text

What a person sees on the lock screen. Only the actor's display name and the job title. No photo, note, room, address, household name, date or amount. No emoji, no app name in the text (the OS shows the app), plain words, no exclamation mark.

| Alert | Title (up to 60) | Body (up to 120) | Opens |
|---|---|---|---|
| **Assigned** | `{Name} gave you a job` | `{Job title}` | `/app/job/?id={uuid}` |
| **Done** | `{Name} finished a job` | `{Job title}. Review it.` | `/app/job/?id={uuid}` |

Rules for the sender (Rafa):

- **Name** is the actor's household display name (1 to 40 characters, ADR 0005). Missing or a former member: "Someone". Worst case title: 40 + 15 = 55 characters, under 60.
- **Job title** is 1 to 120 characters. Cut it at 100 characters at a word boundary and end with "…" if it was cut. Then the longest body is 100 + 12 = 112 characters, under 120. One rule for both alerts. The OS may cut further on the lock screen; the screen it opens shows the whole title.
- Count characters by Unicode code points, not bytes. Never cut inside a name or a word if a break exists.
- The same text for every recipient of a Done alert, including the other members when the creator finished it. "Review it" is the owner's call to action; it is soft on purpose [Q4].
- One alert per job and kind on the lock screen (collapse key `assigned:{job id}` or `done:{job id}`).
- The tap target is the whole notification. No action buttons in v2.3 (not reliable for web push on iPhone, and not in the brief).
- Job titles are what people typed. They can be private. The explainer says this plainly (NT-04) and [Q3] asks whether the owner wants a "hide titles" option later.

## 10. The job screen when it is opened from an alert

Same screen, same route. The page can't tell why it was opened and doesn't need to: the lines below state facts, so they are right however she got there.

### 10.1 Done, and she can check it (from a Done alert)

```
< Jobs
Drip under kitchen sink            h1
[Done]
Sam finished this on Dec 8. Look at the
photo, then check it off or reopen it.
[ Looks good ]                     primary (existing)
[ Reopen ]                         secondary (existing)

Photos                             h2   <- moved above Details for Done jobs
After  [ photo ]
Before [ photo ]
Details                            h2
...
History                            h2
```

- The two actions are the existing ones, in the existing places: **Looks good** (primary) and **Reopen** (opens B6 and asks for a reason). Toasts, History and rules are unchanged. She does not have to open the photo before checking it: nothing is forced.
- The text and buttons appear as soon as the job loads; the photo loads below them with a skeleton, so nothing jumps. The photo viewer (B10) works as before.
- The finisher's line stays "Someone else in the household can check this off." with no button, if the finisher opens it.
- Focus lands on the h1 as for any B4 (existing `enterScreen`).

### 10.2 Assigned alert

The existing view for "assigned to me": **Mark done**, **I'm on it**, **Hand back**. One added line under the status chip, shown while the job is Open or Reopened and the current assignment was made by another member: "Ryan gave you this job." If the job has since moved, the screen shows what is true now (10.3).

### 10.3 When the job changed before she tapped

| What happened | What she sees |
|---|---|
| Someone else already checked it | Status **Checked**, a line "Ryan already checked this off.", no buttons. No blame, no "too late" |
| Someone already reopened it | The existing Reopened banner with the reason, and the normal buttons for the new status |
| It was handed back or given to someone else | "This job is with Sam now." (or the existing "Nobody has this yet."), and the buttons for her role |
| It was removed | "This job was removed." with **Back to jobs** (existing) |
| She left the household or isn't in it | E1 (existing) |
| Session ended | S8, then back to the job after log in |
| Offline, cached copy | The cached text with "Last updated {time}" and the offline line, actions dimmed. If the cache is older than the alert, the status may be behind; "Last updated" is the honest cue and it refreshes when she is back online |

### 10.4 Done-job layout change

Moving Photos above Details for every Done or Checked job (for everyone, not only checkers) is the one layout change this spec asks of the existing screen [Q6]. If Sable or Juno push back, the fallback is to keep the order and add the one-line summary plus a **See the after photo** text button that scrolls to it.

## 11. Accessibility (WCAG 2.2 AA)

- **Cards and sections** are real `<section aria-labelledby>` with an `h2`. The card is inserted without moving focus or announcing; it is never an `alert` or `dialog`. It sits above Details, not on a sticky bar, so it cannot cover a focused control (2.4.11). Add `scroll-padding-bottom` for the tab bar (existing).
- **Focus order on B4:** h1, status, summary line, primary action, other actions, card (heading, **Turn on notifications**, **Not now**), Photos, Details. After **Not now**, focus goes to the control she used before (the Assign button, or the first action). After turning on, focus goes to the confirmation line, which has `tabindex="-1"`, because the button she pressed is gone.
- **System prompt:** the browser takes focus and returns it to the page. After it answers, the app moves focus to the section status or the confirmation line and sets a polite status ("Notifications are on." or "Notifications are blocked."). Nothing is announced twice.
- **N2 sheet:** `<dialog>` pattern as the other sheets: focus on the title, trapped, Escape and swipe close, focus returns to the row. **Turn on notifications** is the only button besides **Close**.
- **Switches:** `role="switch"` with `aria-checked`, a visible label and the hint tied by `aria-describedby`; the state word "On" or "Off" is text beside the switch. 44 px rows. Errors in a `role="alert"` line with icon, colour and text. Saving does not use a spinner alone: `aria-busy` plus the held position.
- **Status words** (Off, On, Blocked, Needs the Home Screen app, Not available here) come with an icon and text, never colour alone.
- **Blocked steps** are text in the page, not an image and not a link to somewhere else. The Share icon in the install steps keeps its accessible name "Share".
- **Reflow and zoom:** rows wrap at 320 px and 200% text; hints never truncate; the button label wraps, it does not clip.
- **Reduced motion:** the card appears with no animation; no switch animation beyond a state change.
- **No drag or swipe-only control.** The card and switches are buttons. Sheet swipe-to-dismiss has Close and Escape (2.5.7).
- **Consistent help (3.2.6):** unchanged. **No redundant entry (3.3.7):** nothing is typed in this flow.
- **Notification text for screen readers and the lock screen:** the actor's name comes first, the sentence is complete without the body, and the job title is the body. No emoji or symbols to be read aloud.
- **No nagging as an accessibility matter:** a person who uses a screen reader meets the card at most twice ever per device (4.3), and the Account row is always reachable by heading navigation.

## 12. FINAL copy table

Sentence case, straight apostrophes, no exclamation marks, no "Oops", no "Error". "Job", never "task" or "chore". No "reminder" anywhere (these alerts are not reminders). Not "vetted", "booked" or "guaranteed". Character counts are for the fixed text; the variable parts are in section 9.

| Id | Where | Text |
|---|---|---|
| NT-01 | Account section heading (h2) | Notifications |
| NT-02 | N-OFF status word | Off |
| NT-03 | N-OFF line | Get a notification when someone gives you a job, or finishes one for you to review. |
| NT-04 | N2 sheet body (after the intro and list) | Turn either one off any time. Each one shows a first name and a job title, so anyone who can see your lock screen can see them too. |
| NT-05 | N2 sheet title (h2) | Job notifications |
| NT-06 | N2 sheet intro and list | Hearthlist can tell you when: · Someone gives you a job. · A job you added is finished, so you can check it. |
| NT-07 | N2 sheet, line above the button | Next, your device will ask if Hearthlist can send notifications. |
| NT-08 | Button (Account row, N2, card) | Turn on notifications |
| NT-09 | Button busy | Turning on... |
| NT-10 | N1a heading | Want to know when {Name} is done? |
| NT-11 | N1a body | Get a notification when {Name} finishes a job you added, so you can check it. Turn it off any time. |
| NT-12 | N1b heading | Want to hear when someone gives you a job? |
| NT-13 | N1b body | Hearthlist can send a notification when someone assigns you a job. Turn it off any time. |
| NT-14 | Card, iPhone or iPad in a browser tab (body, under the N1a or N1b heading) | On iPhone and iPad, notifications work from the Home Screen app, on iOS 16.4 or later. Add Hearthlist to your Home Screen first. |
| NT-15 | Card dismiss button; iOS variant primary button | Not now · See how |
| NT-16 | After allowed (card, sheet toast, polite status) | Notifications are on for this device. · toast: Notifications are on. |
| NT-17 | After "Don't allow" (card) | Okay, notifications stay off. You can allow them later in your device's settings. |
| NT-18 | After the system prompt was closed with no answer | Okay. You can turn them on from Account any time. |
| NT-19 | Couldn't turn on (card, sheet) | Couldn't turn on notifications. Check your connection and try again. · Try again |
| NT-20 | N-ON status word | On for this device |
| NT-21 | N-ON, both off | On, no alerts selected |
| NT-22 | N-ON, both off line | Notifications are on, but both alerts are off, so nothing will be sent. |
| NT-23 | Switch 1 label · hint | Someone gives me a job · Sent when another person assigns you a job. Not when you take one yourself. |
| NT-24 | Switch 2 label · hint | A job is ready to check · Sent when someone finishes a job you added. If you added a job and finished it yourself, the others in your household get this instead. |
| NT-25 | Switch state words | On · Off |
| NT-26 | Note under the switches | These two switches follow your account on every device you use. |
| NT-27 | Turn off button · toast | Turn off on this device · Notifications are off for this device. |
| NT-28 | Switch save failed | Couldn't save that. Check your connection and try again. |
| NT-29 | N-BLOCK status word | Blocked |
| NT-30 | N-BLOCK lead | Hearthlist can't turn these on again here. Your device has them blocked, and only you can change that in its settings. |
| NT-31 | N-BLOCK steps, iPhone or iPad | Open Settings, tap Notifications, find Hearthlist, then turn on Allow Notifications. |
| NT-32 | N-BLOCK steps, Android | Open Settings, tap Apps, choose Hearthlist, then tap Notifications. |
| NT-33 | N-BLOCK steps, computer | Use the lock icon next to the address, then allow Notifications for Hearthlist. |
| NT-34 | N-BLOCK closing line | You can still see everything on the Jobs board. |
| NT-35 | N-BLOCK, back from settings (polite status) | Notifications are allowed on this device. |
| NT-36 | N-IOS status word | Needs the Home Screen app |
| NT-37 | N-IOS line | On iPhone and iPad, notifications work from the Home Screen app, on iOS 16.4 or later. Add Hearthlist to your Home Screen, open it from there, then turn notifications on. |
| NT-38 | N-IOS button | See how |
| NT-39 | N-UNSUP status word | Not available here |
| NT-40 | N-UNSUP line | This browser can't show notifications from Hearthlist. Try another browser, or add Hearthlist to your Home Screen. |
| NT-41 | N-UNSUP, installed iPhone or iPad without push | This iPhone needs iOS 16.4 or later to show notifications. You can update it in Settings, General, Software Update. |
| NT-42 | Section load error | Couldn't load your notification settings. Check your connection and try again. · Try again |
| NT-43 | Offline (dimmed controls) | You're offline. You can look, but changes need a connection. (existing line, `job-board.md` §12.1) |
| NT-44 | Notification: assigned | Title: `{Name} gave you a job` · Body: `{Job title}` |
| NT-45 | Notification: done | Title: `{Name} finished a job` · Body: `{Job title}. Review it.` |
| NT-46 | Notification, missing or former member name | Someone |
| NT-47 | B4, Done, checker (summary line) | {Name} finished this on {date}. Look at the photo, then check it off or reopen it. |
| NT-48 | B4, assigned to me by another member | {Name} gave you this job. |
| NT-49 | B4, already checked | {Name} already checked this off. |
| NT-50 | B4, moved to someone else | This job is with {Name} now. |
| NT-51 | B4 buttons (existing, unchanged) | Looks good · Reopen · Mark done · I'm on it · Hand back |
| NT-52 | I2 install help, optional fifth step, **only once v2.3 ships** | In the app, open Account and tap Turn on notifications. |

Max lengths of the fixed notification parts: " gave you a job" and " finished a job" are 15 characters each, so a 40-character name gives a 55-character title. ". Review it." is 12 characters, so a title cut at 100 gives a body of at most 112.

## 13. Fairness, privacy, integrity

- **Fairness.** Alerts go to whoever the job is about, never to nag. The assigner can't see whether the assignee has alerts on, and no screen says so. Copy states what happened ("Sam finished a job"), not what someone failed to do. A checker is told by the same words whether she is the creator or just another member. Nobody can turn someone else's alerts on or off.
- **Privacy** (`privacy` skill, D33(4)). The payload is the actor's display name, the job title and a link. No photo, note, room, address or household name. The link carries only the job id, which is useless without a session. Device linking uses the opaque user id, never an email, phone or name (D8). The explainer tells her that a lock screen shows a name and a title (NT-04). Logs and analytics: ids and event names only, never the title or name.
- **Integrity** (`content-integrity`). No "we'll always tell you", no counts, no "most people turn this on". The UI doesn't exist until the feature is live. Nothing here says reminders, email, SMS or a badge, because none of them exist. Update `job-board.md` §2 row 10, §11 and §12 intro ("nothing says notified") when v2.3 ships. The product document, `site/index.html` and `netlify/lib/system-prompt.mjs` change together (CLAUDE.md "Keep in sync"), and only after the owner's check on a real iPhone Home Screen app and an Android or desktop browser (D33(5)).
- **No analytics promises.** Opt-in and dismissal counts are an observability decision for Quinn and the orchestrator; the dismissal memory in 4.3 stays on the device.

## 14. Open questions

| # | Question | For | My recommendation |
|---|---|---|---|
| Q1 | D33 doesn't say what happens when the job's creator has left the household. | Owner via the orchestrator, then Theo | Send the Done alert to all other current members except the finisher, as if the creator had finished it |
| Q2 | Are the two switches stored per account (follow her to every device) or per device? | Theo and Ada | Per account. Device permission and the OneSignal link stay per device. Copy NT-26 assumes this |
| Q3 | Job titles show on the lock screen. They can be private. Add a "Hide job titles" switch later? | Owner | Not in v2.3. Keep the honest line (NT-04) and revisit after the owner's own-phone test |
| Q4 | The HIG notes say a notification shouldn't tell people to do a task in the app. The owner asked for a "review it" call to action. | Owner | Keep "Review it." Offer "Ready to check" if the owner prefers the app's word, "check" |
| Q5 | The Android and computer settings paths in NT-32 and NT-33 are general wording, not checked against a device or the current official pages. The iPhone path comes from the knowledge notes (fetched 2026-12-07). | Quinn | Verify on a real Android phone and a laptop before the owner's check. Fix the wording if it differs |
| Q6 | Moving Photos above Details on Done and Checked jobs (10.4). | Sable, Juno | Do it. Fallback: the "See the after photo" text button |
| Q7 | After the iPhone install steps, she logs in again and may not find notifications. | Owner | Add NT-52 as step 5 of the install help once v2.3 ships |
| Q8 | When the app is open and focused, should the OS alert still show? | Juno, Rafa | Don't show an extra in-app banner. The board and job screen refresh on their own. Let the OS behave as it does |
| Q9 | The brief names "Approve" and "Send back"; the app says **Looks good** and **Reopen**. | Owner | Keep the app's words |

## 15. Scenarios for Quinn

1. Feature not live (no app ID, prefs endpoint missing): no Notifications section, no card, no mention anywhere.
2. Android Chrome, installed or in the browser: assign Ryan as the creator, see N1a, tap **Turn on notifications**, allow in the system prompt: card turns into NT-16, Account shows On with both switches on.
3. Same, but "Don't allow": NT-17, cards never return, Account shows Blocked with the Android steps.
4. Close the system prompt with no answer: NT-18, counts as Not now, no card for 90 days.
5. Tap **Not now** twice across 90 days: the card is gone for good, Account row still works.
6. iPhone in Safari (not installed): the N-IOS row and the iOS card variant; **See how** opens the install help; no system prompt is ever requested; the permission call is never made from a non-tap.
7. iPhone Home Screen app, iOS 16.4 or later: Account row, explainer, system prompt, On. (Manual: Playwright can't do Add to Home Screen.)
8. Installed iPhone with no push support: NT-41.
9. Blocked, then she allows it in device settings and returns: NT-35, state N-OFF, one tap turns it on with no system prompt.
10. Both switches off: NT-21 and NT-22; nothing is sent for either alert.
11. Offline: section shows the last state; every change control is `aria-disabled`; no cards; no "on" message appears.
12. Assigned alert: Ryan assigns Jessica; she gets "Ryan gave you a job" and the job title; tapping opens `/app/job/?id=` with NT-48. No alert when she assigns herself or claims.
13. Done alert: Sam finishes Jessica's job; Jessica gets "Sam finished a job / {title}. Review it."; the screen shows NT-47, the after photo above Details, **Looks good** and **Reopen**.
14. The creator finishes her own job in a three-person household: the two others get the alert, she doesn't.
15. One-member household: no alert at all.
16. Long inputs: a 40-character name and a 120-character job title give a title of at most 55 characters and a body of at most 112, cut at a word with "…".
17. Signed-out tap on an alert: log in, then straight to the job. Not a member: E1. Removed job: "This job was removed."
18. A job already checked by Ryan when she taps: NT-49, no buttons.
19. Log out, then log in as someone else on the same phone: the second person is not signed up and sees the cards by their own rules.
20. axe scan on Account in all six states, on B4 with each card variant, and the N2 sheet; keyboard pass; VoiceOver on the installed iPhone app (switch state, focus after the system prompt); 320 px and 200% text.

## Handoff
Status: done
Changed: `docs/design/flows/notifications.md` (new). Nothing else. Not committed.
Verified: read D33, D8, the notify parts of `docs/03-architecture.md` and ADR 0005, `job-board.md`, `find-a-pro.md` format, `app-shell.md` section 6, my knowledge notes and `install.mjs`, `account.mjs`, `job.mjs`, `household/index.html`, `job/index.html`. Checked the character limits against ADR 0005 (job title 120, display name 40). No code was run and no screen was built. I did not re-fetch Apple or WebKit pages; Android and computer settings paths are general wording (Q5).
Needs: Sable → draw N1a and N1b cards, the Account "Notifications" section in all states (N-OFF, N-ON, N-BLOCK, N-IOS, N-UNSUP, offline), the switch rows, the N2 sheet, and the Done-job layout with Photos above Details (section 10); check the status icons and contrast in light and dark.
Needs: Juno → build it after Sable's visuals: the section and sheet on Account, the two cards on B4 (eligibility 4.2, dismissal memory 4.3 in `localStorage` under the user's id), the iOS variant reusing `installContent("ios")` from `site/app/js/core/install.mjs`, permission requested only inside the tap handler, `OneSignal.login(user uuid)` after allow and logout on Log out, re-read permission on visibility change, B4 lines NT-47 to NT-50, the notification click opening `/app/job/?id=`. Gate everything on the feature being live.
Needs: Rafa → `/api/notify` sends for "assigned" and "done" with the recipient rules in section 3, the exact title and body in section 9 (code-point truncation, "Someone" fallback), a collapse key per kind and job, and no notification to the actor.
Needs: Ada → per-person alert preferences (two booleans, per account, [Q2]) with RLS, and the recipient rule for a creator who has left [Q1]; the data B4 needs for "who assigned this" and "who checked this" if `chore_events` doesn't already return them.
Needs: Quinn → scenarios in section 15, including a real iPhone Home Screen test and the Android and computer settings wording (Q5); Vera → review of the payload contents, the device-linking on log in and out, and the lock-screen disclosure line (NT-04).
Needs: orchestrator → owner answers on Q1, Q3, Q4, Q9; when v2.3 ships, update `job-board.md` (Wren), the product document, `site/index.html` and `netlify/lib/system-prompt.mjs` together; agent-builder → refresh `knowledge/ux-designer-apple-hig/` (the example flow talks about due-date reminders and "Turn on reminders", this flow is "Turn on notifications"; HIG note says "Home and Account" tabs in one example and a photo-optional Mark done, both already out of date).
Risks / open questions: Q1 to Q9 above. Main risks: job titles on a lock screen can be private (NT-04 discloses it, Q3 asks about a later option); "Review it" slightly conflicts with the HIG advice not to tell people to do an in-app task (Q4); iPhone push has only been checked against the knowledge notes, so the owner's own-phone test (D33(5)) is the real proof.

# Flow spec: The household job board (v2, Phase 2a)

Owner: Wren (UX). Status: draft for review, 2026-12-09. Design only: nothing here is built yet. Sable draws it, Juno builds it in `site/app/`, Quinn tests it.
Format: `ux-flows` skill. Builds on `docs/design/flows/app-shell.md` (v1 shell, now updated), `docs/design/flows/auth.md` (log in, S8 session ended, first-run hook), `docs/01-use-case-and-scoring.md` §2.1 (job lifecycle) and §3.1 (urgency bands), and the v2 brief (`v2-brief.md`, 2026-12-09).
HIG pages used: Tab bars, Sheets, Alerts, Writing, Privacy, Onboarding (`knowledge/ux-designer-apple-hig/docs/`, fetched 2026-12-07). No page was re-fetched for this spec.

**Marks.** `[T#]` means "this depends on what Theo decides in ADR 0005"; the numbered list is in section 16. I wrote each such place with a default I recommend, so Juno can start. If Theo chooses differently, only the marked lines change.

## 1. Goal

Jessica opens the app at 11 p.m. with one hand free. She wants the list out of her head, and she wants her partner to see it without her having to say it. So:

- A new person sets up or joins a household in one screen and about 20 seconds.
- Adding a job takes a title and one tap: under 10 seconds.
- Nobody has to ask "did you do it?", because finishing a job shows a photo.
- The board says what is open, who has it and what is overdue, in plain words, and never keeps score or blames anyone.

What is Jessica trying to get done right now? Usually one of three things: get a job out of her head (Add), see what is on her plate (Jobs, Mine), or show that something is finished (Mark done with a photo). Every decision below serves one of those.

## 2. Decisions at a glance

| # | Decision | Why |
|---|---|---|
| 1 | **Three tabs: Jobs, Household, Account.** Home is retired as a tab; `/app/` becomes the Jobs screen. | Section 3 |
| 2 | **Add is a labelled button above the tab bar, not a tab.** | HIG: tab bars are for navigation, not actions. Add opens a sheet. |
| 3 | First run is its own screen with no tab bar, but with **Log out** in the top bar. | Setup is a task; a wrong account must be escapable. |
| 4 | Status words: Open, In progress, Done, Checked, Reopened, Needs a pro. Assignee is shown separately from status. | Works whether Theo keeps `assigned` and `claimed` as statuses or derives them `[T1]` |
| 5 | Any member can do everything except grade their own work: **the person who marked a job done cannot check it** (unless they are alone in the household). | Fairness between partners, and no stall when one is away `[T2]` |
| 6 | Offline: the board is **readable from cache; changes are refused with a plain message**, nothing typed is lost. No outbox in v2. | Section 11 |
| 7 | Mark done needs an after-photo, always. No toast undo; the person who did it can use **Not done yet** until someone checks it. | Brief; one clear rule |
| 8 | Fair share is counts only, in a fixed order that is never ranked. | Section 9.4 |
| 9 | No promise of reminders, notifications or pros anywhere. | `content-integrity`; none exists in v2 |

## 3. Navigation

### 3.1 Tabs

| Option | For | Against |
|---|---|---|
| A. Stay at two tabs (Home, Account) and put the board on Home | No change | Household has no home. Members, invite and leave would hide inside Account, and Account is for the login, not the group |
| B. **Jobs, Household, Account** (chosen) | Three real destinations, each a different question: "what is on the list?", "who is in this and how do we invite?", "who am I?". Matches the final bar's first tab. No tab for something that doesn't exist | Household is not in the final five-tab bar (see 3.2) |
| C. Board, Add, Household, Account (Add as a tab) | One tap to Add | HIG: a tab bar is not for actions. The Add tab would open a sheet, not a place, and the selected state would be wrong afterwards |

Tab bar:

| Tab | Label | Icon | Notes |
|---|---|---|---|
| 1 | Jobs | checklist | Large title "Jobs". Route `/app/`. The "board" is this screen |
| 2 | Household | two people | Route `/app/household/` |
| 3 | Account | person in a circle | Route `/app/account/`, unchanged from v1 |

Rules (same as `app-shell.md` §8): 49 px plus the bottom safe area, 44 px minimum targets, labels always visible, selected cue not by colour alone (filled icon, bold label, bar above), `<nav aria-label="Main">` of real links with `aria-current="page"`, never hidden or disabled. The tab bar shows on Jobs, Job detail, Household and Account. It does **not** show on first run (F1 to F3), the invite landing page (F4), auth screens or N1. Sheets and alerts sit over it.

The label is **Jobs**, not "Board": the product document and the final bar both say Jobs, and UI copy never says "task" or "chore" (`knowledge/.../examples/03`). In this spec "the board" means the Jobs screen.

### 3.2 What this means later

When Pros arrive, the final bar in `auth.md` §3 was Home, Jobs, Add, Pros, Profile. Two recommendations for the owner (Q1, Q2): keep **Add** as the button, not a fifth tab (same HIG reason), and fold **Household** into Profile, or keep it as a tab if the bar still has room. Account becomes Profile as `app-shell.md` Q2 already says. None of this is needed now.

### 3.3 Routes

| Route | Screen | Tab bar | Signed out |
|---|---|---|---|
| `/app/` | B1 Jobs (or F1 if the person has no household) | yes | `/app/login/?next=/app/` |
| `/app/job/?id=<uuid>` | B4 Job detail (query string, so no build step or redirect is needed; a later notification link `/app/jobs/<id>` needs a redirect, Nico) | yes | log in, then back |
| `/app/household/` | G1 Household | yes | log in, then back |
| `/app/account/` | A1 Account | yes | log in, then back |
| `/app/start/` | F1, F2, F3 (first run, one page with three views) | no | log in, then back |
| `/app/join/?code=<code>` | F4 invite landing (signed out) or F3 prefilled (signed in) | no | works signed out, see 5.3 |

Every route ends with a slash or a query, inside the `/app/` scope. Any signed-in page with no household sends the person to `/app/start/`, except `/app/account/` (she can always reach Log out).

## 4. Screen inventory and states

Every screen lists its states, as the `ux-flows` skill requires. "Permission denied" means "the server says no" (session ended, left the household, not allowed) as well as the camera. Copy for every cell is in section 12 under the same screen id.

| Id | Screen | Empty | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|---|
| F1 | Set up household (choice) | n/a: it is the first screen | Skeleton for 1 s while the app checks for a household | "Couldn't check your household" with Try again | Needs a connection; banner, nothing to do offline | Session ended: S8 | Choose one: F2 or F3 |
| F2 | Start a household | Name prefilled "Our home" | Button busy "Creating…" | Name missing; couldn't create; limit reached | Refuse with message, fields kept | S8 | B1 empty, toast "Household created." |
| F3 | Join a household | Empty code field (or prefilled from a link) | Button busy "Joining…" | Code not found, expired, used, too many tries, already in a household | Refuse, fields kept | S8 | B1, toast "You're in." |
| F4 | Invite landing (signed out) | n/a | n/a | Code missing from the link: points to F3 | Shows fine from cache or fails with the offline banner | n/a | Log in or Create account |
| B1 | Jobs board | Four empty variants (6.5) | Skeleton cards | "Couldn't load the board" | Cached board with banner and "Last updated" | Left the household: E1 | List |
| B2 | Add job (sheet) | Empty form, title focused | Save busy | Title missing; due date needed for repeat; couldn't save; photo didn't upload | Save refused, draft kept | S8 | Sheet closes, toast "Added", focus on Add job |
| B3 | Photo picker (inside B2 and B5) | No photo yet | "Preparing photo…" | Can't prepare; camera blocked | Works (it is on the device); upload waits for Save | Camera blocked copy | Preview with Replace and Remove |
| B4 | Job detail | n/a: a job always has a title | Skeleton header and photo boxes | "Couldn't load this job" | Cached text; photos say "Photos need a connection"; actions refuse | E1 or "This job was removed" | Updated status |
| B5 | Mark done (sheet) | After photo missing | Save busy "Uploading photo…" | Photo missing; upload failed; job changed meanwhile | Refuse, photo and note kept | S8 | Sheet closes, toast "done" |
| B6 | Reopen (sheet) | Reason empty | Busy | Reason missing; job changed | Refuse, reason kept | S8 | Sheet closes, toast "Reopened" |
| B7 | Assign (sheet) | n/a: always has "Me" | Busy on the tapped row | Couldn't assign; job changed | Refuse | S8 | Sheet closes, toast |
| B8 | Needs a pro (sheet) | n/a | Busy | Couldn't save | Refuse | S8 | Closes, status changes |
| B9 | Remove job (alert) | n/a | Busy | Couldn't remove | Refuse | S8 | Back to B1, toast |
| B10 | Photo viewer (dialog) | n/a | Skeleton | "Couldn't load this photo" with Try again | "Photos need a connection" | Link expired: reloads once, then error | Full photo |
| G1 | Household | "It's just you for now" | Skeleton rows | "Couldn't load your household" | Members and fair share from cache; Invite and Leave refuse | Not a member: E1 | Lists |
| G2 | Invite someone (sheet) | n/a | "Making your invite…" | Couldn't make; too many waiting; copy failed; share unavailable | Refuse | S8 | Link and code shown |
| G3 | Leave (alert, two variants) | n/a | Busy | Couldn't leave | Refuse | S8 | F1, toast "You left the household." |
| G4 | Fair share (section of G1) | "Nothing finished in the last 30 days yet" | Skeleton | Part of G1's error | Cached, with "Last updated" | n/a | Counts |
| A1 | Account | Unchanged from v1, plus a Name row (10) | as v1 | as v1 | as v1 | S8 | as v1 |
| E1 | "You're not in a household" | n/a | n/a | n/a | n/a | It is the denied state | F1 |

## 5. First run

### 5.1 Entry and rules

After any successful sign-in (email, Google, email confirmation callback) the app asks the server for the person's household. If she has none, she goes to `/app/start/` (F1). Her `next` destination is kept, so a job link from a partner still opens that job after setup (it then shows E1 if she is not in that household, which is correct).

- One screen to choose, one short form to finish. No carousel, no tour, no permission asks (HIG Launching, Onboarding, Privacy).
- Both paths ask "What should we call you?" **once** (WCAG 3.3.7), only if the profile has no display name. A Google sign-in prefills the first name if the provider gives one `[T3]`; she can edit it.
- The invitee and the person who starts the household see equivalent screens. Neither is called "owner" or "admin" anywhere.
- No tab bar. The top bar has **Log out** at the trailing edge, so someone who signed in with the wrong account can leave (`app-shell.md` 7.2 for what it does).
- No alert at launch. No reminders prompt. The install card does not show on first run (it waits for the first job, 6.7).

### 5.2 Wireframes

```
F1                                    F2                                  F3
+------------------------------+      +------------------------------+    +------------------------------+
| Hearthlist            Log out|      | < Back                       |    | < Back                       |
|                              |      |                              |    |                              |
| Let's set up your home  (h1) |      | Start a household       (h1) |    | Join a household        (h1) |
| One shared list for the      |      |                              |    |                              |
| people who live there.       |      | Household name               |    | Invite link or code          |
|                              |      | [Our home                 ]  |    | [                         ]  |
| +--------------------------+ |      | What should we call you?     |    | Paste the link, or type the  |
| | Start a household      > | |      | [                         ]  |    | code you were sent.          |
| | Make a new job list. Just| |      |                              |    | What should we call you?     |
| | give it a name.          | |      | [   Create household      ]  |    | [                         ]  |
| +--------------------------+ |      +------------------------------+    |                              |
| +--------------------------+ |                                          | [   Join household        ]  |
| | Join a household       > | |                                          +------------------------------+
| | Use an invite link or    | |
| | code from someone you    | |
| | live with.               | |
| +--------------------------+ |
+------------------------------+
```

The two choices are equal-weight cards (a real fork, so neither is the "primary"). Each is one `<button>` or link, 44 px or taller, with its explanation inside the accessible name.

### 5.3 Steps

| # | Screen | User action | System response | Notification |
|---|---|---|---|---|
| 1 | F1 | Taps **Start a household** | F2. Focus on the h1 | none |
| 2 | F2 | Edits the name if she wants (prefilled "Our home", selected on focus), types her name, taps **Create household** | Busy "Creating…". On success: B1 empty state, toast "Household created.", focus on the h1 `[T3]` | none |
| 3 | F2 | Leaves the name empty and taps Create | Inline error on the field, focus moves to it | none |
| 4 | F1 | Taps **Join a household** | F3. Focus on the code field | none |
| 5 | F3 | Pastes a link or types a code, adds her name, taps **Join household** | The app extracts the code from a pasted link (anything after `code=`, or the whole text trimmed, spaces and dashes ignored) and redeems it. On success: B1, toast "You're in. Welcome to {household}." `[T4]` | none (no email or push exists in v2) |
| 6 | F3 | Code is bad | Inline error under the code field (section 12.3), focus on the field, the code text stays | none |

**Arriving by link.** A partner sends `/app/join/?code=…`.

| # | State | What happens |
|---|---|---|
| a | Signed in, no household | F3 with the code prefilled and focus on the name field (or on **Join household** if the name is already known). She taps Join. |
| b | Signed in, already in a household (one per person in v2 `[T9]`) | A card: "You're already in a household. You can be in one at a time for now. Leave it first if you'd like to join this one." Buttons: **Go to Household** (to G1 where Leave is) and **Not now**. The code is kept for this session only. |
| c | Signed out | F4: "You've been invited to join a household." Body: "Log in or create an account to accept. If you're asked to confirm your email, open this link again afterwards." Buttons: **Log in** and **Create account**, same weight. The code goes to `sessionStorage`, then `history.replaceState` removes it from the address bar. After auth, she lands on `/app/join/` and case (a) or (b) applies. If the confirm-email link opened in another browser, `sessionStorage` is empty: F3 opens empty with the helper text, and the original link works again. The page names no household and no inviter before she is logged in (`auth.md` §14). |

Security notes for Vera: the code is a secret in a URL; the join page should send `Referrer-Policy: no-referrer`, load nothing third-party, and never log the query string. The code is never put into `next`.

### 5.4 Accessibility of first run

- Focus lands on each view's h1 (`tabindex="-1"`). F3 prefilled by a link: focus on the name field, with the h1 read first by the page title announcement.
- Errors are linked with `aria-describedby`, have an icon and text, and a polite summary for the first error.
- `autocomplete="name"` hint is wrong here (it is a nickname): use `autocomplete="nickname"` for "What should we call you?". The code field is `type="text"`, `autocapitalize="characters"`, `autocorrect="off"`, `spellcheck="false"`, `inputmode="text"`, paste allowed (same rules as the 6-digit code in `auth.md` §11.4, but not numeric).
- `document.title`: "Set up – Hearthlist", "Start a household – Hearthlist", "Join a household – Hearthlist".

## 6. B1 The Jobs board

### 6.1 Layout at 390 px

```
+--------------------------------------+
| Jobs                                 |  large title, h1
+--------------------------------------+
| [offline banner / update banner]     |
| (All) (Mine) (Unassigned) (Done)     |  filter chips, one is selected
| Updated 9:41 p.m.        [Refresh]   |  small text and a text button
|                                      |
| [ invite card / install card ]       |  only when they apply (6.7)
|                                      |
| Ready to check · 1              (h2) |
| +----------------------------------+ |
| | Replace bathroom fan filter      | |  title, 2 lines max
| | Bathroom · Done Dec 8 by Sam     | |
| | [Done]                           | |
| +----------------------------------+ |
| Urgent · 1                      (h2) |
| +----------------------------------+ |
| | Drip under kitchen sink          | |
| | Kitchen · Overdue · Dec 2        | |
| | [Urgent] [Open]    (o) Nobody yet| |
| | [ Claim ]                        | |  quick action, 44 px
| +----------------------------------+ |
| Soon · 2                        (h2) |
| ...                                  |
| Everything else · 4             (h2) |
| ...                                  |
|                       [ + Add job ]  |  labelled button above the tab bar
+--------------------------------------+
| [ Jobs ]  [ Household ]  [ Account ] |
+--------------------------------------+
```

### 6.2 Grouping and sorting

Groups, in this order, each an `h2` with a real count:

1. **Ready to check**: jobs in status Done that nobody has checked (shows in All; hidden if empty). Sorted by done time, oldest first, so the oldest waiting gets looked at first.
2. **Urgent**: band Urgent.
3. **Soon**: band Soon.
4. **Everything else**: no band.

Inside Urgent, Soon and Everything else, active jobs only (Open, In progress, Reopened, Needs a pro), sorted by due date ascending, with jobs that have no due date last, then by created time, oldest first. The band is computed from the inputs that exist in v2 (`01` §3.1: safety category, damage-spreads category or severity, overdue, age; no reminder signal) `[T11]`. **The number is never shown, and the band word is never the only cue** (it comes with an icon). A job with no band shows no band chip.

### 6.3 Filters

A single-select group of four chips. Default **All**, remembered for the session only (not across days, so she never wonders why a job is missing).

| Filter | Shows |
|---|---|
| All | Ready to check, then every active job |
| Mine | Active jobs where I am the assignee. A job I can check shows up in All, not here |
| Unassigned | Active jobs with no assignee |
| Done | Jobs in Done or Checked, finished in the last 30 days `[T8]`, newest first, with "Done by {Name}" and the date. No groups |

Semantics: `role="radiogroup"` with `aria-label="Show"`, each chip a `role="radio"` button, arrow keys move within the group, 44 px high, wrapping onto two lines at 320 px or 200 % text. After a change, a polite status: "Showing 3 jobs." (or "Showing 1 job."). Focus stays on the chip. Cancelled jobs never appear in any filter.

### 6.4 The card

| Part | Content |
|---|---|
| Title | The job's title, up to 2 lines then an ellipsis (the detail screen has all of it). It is the link to B4 and its hit area covers the card |
| Meta line | Room (if any), a dot, then the due text. Due text: "Due today", "Due tomorrow", "Due Dec 12", "Overdue · Dec 2", or nothing if no date. Overdue has a warning icon and the word, not colour alone. Tabular numerals for dates |
| Chips | Band chip (Urgent or Soon, with icon) if any, then the status chip (always shown, text plus icon): Open, In progress, Done, Checked, Reopened, Needs a pro |
| Assignee | A circle with initials (decorative, `aria-hidden`) and the first name. Nobody: a dashed circle and "Nobody yet" |
| Quick action | One button, only where it saves a trip: **Claim** on an Open job with nobody on it; **Mark done** on an active job that is mine. Nothing on other cards: tap the card |
| Photo marker | A small "Photo" icon and word if the job has a before or after photo. No thumbnails on the list in v2 (they would need signed URLs for every row) |

Accessible name of the title link: "{title}, {room}, {due text}, {band}, {status}, {assignee}". Quick buttons are named "Claim: {title}" and "Mark done: {title}".

**No swipe in v2.** The quick button and the detail screen cover every action. If Sable or Juno add swipe later (right: the quick action; left: nothing), it must only duplicate a visible button (WCAG 2.5.7, HIG).

### 6.5 States

| State | What she sees |
|---|---|
| Loading | Large title, filters, and three skeleton cards for up to 1 s. Polite "Loading jobs…" only after 1 s |
| Empty, no jobs at all | Warm card (copy 12.4). Button **Add job**, plus three example chips that open B2 with the title filled: "Replace HVAC filter", "Test smoke alarms", "Clean gutters". Labelled "Ideas to start" (they are examples, not data) |
| Empty, a filter has nothing | A short line under the chips (copy 12.4) and, for Mine and Unassigned, a pointer to the other filter. No Add button besides the standing one |
| All caught up | If jobs exist but none are active: "All caught up." with the Done chip as a link |
| Error | In the list's place, tab bar still showing: "Couldn't load the board. Check your connection and try again." **Try again** |
| Offline | Banner: "You're offline. You can read the board, but changes need a connection." and "Last updated {time}" in place of "Updated". Quick buttons and **Add job** stay and explain on tap (11) |
| Permission denied | Left the household or removed: E1. Session ended: S8 |
| Success | The list. A newly added or changed card keeps its place in the sort; focus handling in 14 |
| Update ready | Same slim banner as v1: "A new version is ready." **Reload** |

### 6.6 Freshness

Two people use this board. On open, on return to the app (`visibilitychange`) after more than 30 seconds, and on coming back online, the board refetches quietly; a visible **Refresh** button does the same (pull-to-refresh, if Juno adds it, never replaces the button). A refresh that changes nothing says nothing. Live updates (Supabase Realtime) are optional `[T12]`; if used, they must not move the card under a finger: new items insert, but a card the person is pressing stays put until the pointer is released.

### 6.7 Cards that can appear above the list

One at a time, in this order, none on an empty first-run board:

1. **Invite card.** When the household has one member and at least one job exists: "Jobs are easier to share. Invite someone you live with." Button **Invite someone** (opens G2). Quiet **Not now** hides it for 30 days on this device (same rule as the install card). This is the in-context tip from the knowledge notes.
2. **Install card.** Exactly as `app-shell.md` §6, moved here from Home. It shows only after the household has a job, never offline, never in the installed app.

### 6.8 The Add job button

A labelled pill, "+ Add job", at least 44 px tall, trailing edge, just above the tab bar and the safe area. It is the screen's one primary action. Not a floating icon-only button. In the DOM it follows the filter chips, so a keyboard user reaches it early. The list has `padding-bottom` for it and the tab bar, and `scroll-padding-bottom`, so a focused card is never covered (WCAG 2.4.11). At 200 % text the label may wrap to two lines.

## 7. B2 Add a job

### 7.1 Sheet layout

A bottom sheet over B1: grabber, **Cancel** (leading), title "Add a job", **Save** (trailing, prominent). Swipe down is the same as Cancel. Only one sheet at a time. Opens at a height that keeps the board visible; grows to full when "More details" opens.

```
+--------------------------------------+
| Cancel        Add a job        Save  |
|--------------------------------------|
| What needs doing?                    |
| [ Fix the dripping faucet          ] |  focused on open
|                                      |
| [ Take photo ] [ Choose photo ]      |  optional
|                                      |
| Who's on it?                         |
| (o) Open to anyone  ( ) Me  ( ) Sam  |
|                                      |
| > More details                       |  disclosure
|   Room        [ Pick a room       v] |
|   Category    [ Pick a category   v] |
|   Due date    [ mm/dd/yyyy         ] |
|   Repeat      [ Doesn't repeat    v] |
+--------------------------------------+
```

**The minimum is a title.** Open sheet, type, tap **Save**: three taps and a few words. Everything else has a default or is optional. That is the "under 10 seconds" promise.

### 7.2 Fields

| Field | Control | Required | Default | Notes |
|---|---|---|---|---|
| Title | Text, label "What needs doing?" | Yes | empty, focused on open | Max length `[T10]`; placeholder "e.g. Fix the dripping faucet". Trim spaces. Enter submits when focus is in this field |
| Photo (before) | Two buttons: **Take photo** (file input with `capture="environment"`) and **Choose photo** (file input without `capture`, so it opens the library) | No | none | Both inputs `accept="image/*"`. No permission pre-prompt (HIG Privacy). On pick: "Preparing photo…", then a thumbnail with **Replace** and **Remove**. The image is resized and re-encoded to WebP in the browser, which also drops EXIF `[brief 5]`. The preview uses a `blob:` URL |
| Who's on it? | Radio group | No | **Open to anyone** | Options: Open to anyone, Me, then each other member by first name. Wraps at 320 px. In a household of one: Open to anyone, Me |
| Room | Select | No | none ("Pick a room") | Kitchen, Bathroom, Bedroom, Living room, Laundry, Basement, Attic, Garage, Yard, Outside, Whole home, Other `[T6]` |
| Category | Select | No | none ("Pick a category") | The list in 7.3 `[T6]` |
| Due date | Native date input | No | none | Optional. A past date is allowed (it will show Overdue). Clear with the browser's clear control or a **Clear** text button |
| Repeat | Select | No | Doesn't repeat | Doesn't repeat, Every week, Every 2 weeks, Every month, Every 3 months, Every 6 months, Every year `[T5]`. Needs a due date: if the date is empty at Save, the error in 12.5 appears and the disclosure opens |

Redundant entry (WCAG 3.3.7): nothing is asked twice. The sheet remembers the last Room and Category **only** within the open sheet (no stored defaults).

**Why Open is the default.** Claiming is one tap on the card, and an assigned job lands on someone's list. Defaulting to Open means nobody is handed a job by accident. If she picks **Me** or a member, the job lands there.

### 7.3 Category list and safety notes

Plain names mapped to the urgency inputs in `01` §3.1 `[T6]`. The first group are the safety and damage categories the score needs; if Theo's enum differs, the labels stay plain and only the mapping changes.

| Label | Urgency input (01 §3.1) |
|---|---|
| Gas smell or leak | safety |
| Electrical hazard | safety |
| Water leak | safety (active leak) |
| Smoke or CO alarm | safety |
| Lock or door that won't secure | safety (broken lock) |
| Roof or gutters | damage spreads |
| Mold | damage spreads |
| Plumbing · Electrical · Heating and cooling · Appliances · Doors and windows · Yard and outdoors · Cleaning and upkeep · Painting and walls · Other | none |

When one of the first three or Smoke or CO alarm is picked, a calm note appears under the field, `role="note"`, not an alert: "If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board." (copy 12.5). Nothing else changes; no red banner, no extra step.

No severity question in v2 (`01` §3.1 mentions `severity = high`): it would add a step and a judgment that two partners may disagree on. `[T6]` Theo to say whether the band works without it.

### 7.4 Steps

| # | Screen | User action | System response | Notification |
|---|---|---|---|---|
| 1 | B1 | Taps **Add job** (or an idea chip) | B2 opens, title focused (title prefilled for an idea chip) | none |
| 2 | B2 | Types a title, taps **Save** | Save shows busy; on success the sheet closes, toast "Added: {title}.", the card appears in its group, focus returns to **Add job** | none |
| 3 | B2 | Adds a photo first | Preview; the photo uploads after the job exists (below) | none |
| 4 | B2 | Taps **Cancel** with nothing entered | Closes | none |
| 5 | B2 | Taps **Cancel** or swipes down with a title or photo entered | Action sheet: "Discard this job?" with **Discard job** (destructive) and **Keep editing** | none |

**Saving with a photo.** Order: prepare the image, create the job, upload the photo, attach it. If the job is created but the upload fails, the sheet still closes and the job exists: the toast says "Added: {title}. The photo didn't upload." with **Try again** (uses the photo still in memory); if she doesn't, the detail screen offers **Add a before photo** later. Nothing she typed is lost and nothing is added twice (double taps are guarded by a busy Save and an idempotency key `[T13]`).

### 7.5 States

| State | What she sees |
|---|---|
| Empty | The form above, title focused |
| Loading | **Save** shows busy ("Saving…"); the fields stay, `aria-busy` on the form; no spinner over the form |
| Error: no title | Inline under the field, focus on it, `aria-describedby`; sheet stays |
| Error: repeat without a due date | Inline under Due date, the disclosure opens, focus there |
| Error: couldn't save | Inline banner at the top of the sheet, draft kept: "Couldn't save. Check your connection and try again." |
| Error: photo can't be prepared | Under the photo row: "That photo couldn't be prepared. Try a different one." |
| Offline | Banner in the sheet. **Save** stays enabled; tapping it shows "You're offline. Connect, then try again. Nothing you typed is lost." The photo buttons still work |
| Permission denied | Camera blocked: 12.5. Session ended: S8, and the draft is kept for after log in when possible |
| Success | Sheet closes, toast, card in place |

## 8. B4 Job detail

### 8.1 Layout at 390 px

```
+--------------------------------------+
| < Jobs                          More |  nav bar; More = menu button
| Drip under kitchen sink              |  h1 (the job's title)
+--------------------------------------+
| [Urgent] [Open]                      |
| Nobody has this yet.                 |  assignment line
|                                      |
| [ Claim ]                            |  the one primary action
| Assign to...   Mark done             |  secondary, text buttons, 44 px
|                                      |
| Details                         (h2) |
| Room        Kitchen                  |
| Category    Water leak               |
| Due         Overdue · Dec 2          |
| Repeats     Every 3 months           |
| Added by    Sam, Dec 1               |
|                                      |
| Photos                          (h2) |
| Before                               |
| [ photo, 4:3, tap to enlarge ]       |
| After                                |
| After photo appears when it's done.  |
|                                      |
| History                         (h2) |
| Sam added this job. Dec 1, 8:12 p.m. |
+--------------------------------------+
| [ Jobs ]  [ Household ]  [ Account ] |
+--------------------------------------+
```

The primary action sits near the top, in the content, not in a sticky bar, so it never fights the tab bar or the keyboard. The nav bar back button says "Jobs". **More** opens an action sheet (HIG) with only the actions the person may take now; if it would be empty, the button is absent (no dead button).

### 8.2 What each person can do, by status

Actors: **A** the assignee, **C** the person who marked it done, **M** any other member. "Anyone" means any household member. All names are first names; nothing says owner or admin. `[T1, T2]` for every row.

| Status | Primary action | Other actions shown (text buttons) | In More |
|---|---|---|---|
| **Open, nobody on it** | **Claim** (anyone): assigns it to me | **Assign to…** (anyone), **Mark done** (anyone, opens B5) | Edit (anyone), Needs a pro (anyone), Remove from board (anyone) |
| **Open, assigned to me** | **Mark done** (B5) | **I'm on it** (starts it), **Hand back** (unassigns), **Assign to…** | Edit, Needs a pro, Remove from board |
| **Open, assigned to someone else** | none | **Mark done** (anyone can help out), **Assign to…** (including to me) | Edit, Needs a pro, Remove from board |
| **In progress, mine** | **Mark done** | **Hand back**, **Assign to…** | Edit, Needs a pro, Remove from board |
| **In progress, someone else's** | none | **Mark done**, **Assign to…** | Edit, Needs a pro, Remove from board |
| **Done** (not checked yet) | For anyone **except C**: **Looks good** (checks it off) | For anyone except C: **Reopen** (B6). For C: **Not done yet** (back to In progress). If C is the only member: C also gets **Looks good** and **Reopen** | none |
| **Checked** | none (finished) | none | none |
| **Reopened** | Same as Open or In progress above, by assignee. The reason is shown in a note at the top | same | same |
| **Needs a pro** | none | **Handle it ourselves** (anyone; back to Open), **Mark done** (anyone, B5) | Remove from board |
| **Removed** | The page says "This job was removed." with a **Back to jobs** link | | |

Rules behind the table:

- **Mark done is allowed from Open and In progress.** Starting is optional (**I'm on it** just tells the other person "I'm on this"). Requiring Start would add a tap with no value `[T1]`.
- **Mark done needs an after photo, always.** No exceptions in v2 (B5).
- **Credit goes to whoever tapped Mark done**, so a partner who helps out is counted for it (fair share, 9.4).
- **Taking over someone's job is possible but not a big red button.** It lives in **Assign to…** (pick "Me"), and history says exactly what happened, neutrally. The assignee sees "Assigned to Sam" in History, not an accusation. **Hand back** is always available to the assignee with no reason asked.
- **Nobody checks their own work** when someone else is there to do it. In a one-person household the doer can check, or the job would wait forever. `[T2]` Theo to confirm; the other candidate is "creator only", which stalls when the creator is travelling.
- **Checked is final in v2.** A mis-tap on **Looks good** is real, so the button's label is plain and its result is shown in a toast; if Theo allows reopening a Checked job `[T1]`, add **Reopen** to its row.
- **Repeat.** If the job repeats, when it is finished the next job is created with the next due date `[T5]`. The detail screen says so in the Details list ("Repeats: Every 3 months. The next one is added when this one is finished.") and, once created, links to it ("Next: Dec 19").
- **Edit** (title, room, category, due date, repeat) reuses the B2 form with **Cancel** and **Save**, in a sheet titled "Edit job". It is recommended for v2 because a typo in a title is otherwise permanent. If schedule is tight it can be cut, but then the More menu must not show it. `[T2]` who may edit.

### 8.3 Photos

- **Before** and **After** blocks, each a 4:3 box that is a button opening B10. Loading: a skeleton box. A signed URL that has expired is refetched once without any message, then the error state shows. Error: "Couldn't load this photo." with **Try again**. Offline: "Photos need a connection." They are not cached in v2. With no photo: Before says **Add a before photo** (buttons Take photo, Choose photo, any member, while the job is not Done or Checked); After says "The after photo appears when the job is done."
- Alt text from context (`accessibility-wcag22`): "Before photo for: {title}, added by {Name}, Dec 1." and "After photo for: {title}, added by {Name}, Dec 8." A note, if given, is shown under the After photo and is the caption.
- Photos are never shown to anyone outside the household. The line "Only people in your household can see these photos." may appear under the Photos heading **only after Vera confirms the storage rules** (`content-integrity`: claim only what is true).
- Photos that are not part of a job are not stored. Nothing here has location, and EXIF is dropped when the photo is re-encoded.

### 8.4 History

A list under "History", newest first, each line `{text}` and a date and time. Text patterns (`You` for the person looking; `[T7]`):

| Event | Line |
|---|---|
| created | {Name} added this job. |
| claimed | {Name} claimed it. |
| assigned | {Name} assigned it to {Name2}. |
| handed back | {Name} handed it back. |
| started | {Name} started it. |
| done | {Name} marked it done, with a photo. |
| not done yet | {Name} moved it back to in progress. |
| checked | {Name} checked it off. |
| reopened | {Name} reopened it: "{reason}" |
| needs a pro | {Name} marked it Needs a pro. |
| back to the household | {Name} moved it back to the board. |
| photo added | {Name} added a before photo. |
| edited | {Name} edited the details. |
| removed | {Name} removed it from the board. |

A former member's name shows as "A former member". The reason in the reopened line is exactly what was typed, in quotes, and is plain text (never HTML).

### 8.5 States

| State | What she sees |
|---|---|
| Loading | Title from the card (if she tapped it), skeleton for the rest. Direct links: skeleton h1 |
| Empty | n/a. Photos and History have their own empty lines |
| Error | "Couldn't load this job. Check your connection and try again." **Try again** |
| Offline | Text from cache with "Last updated {time}"; photos "Photos need a connection."; action buttons stay and explain on tap |
| Permission denied | Not in the household: E1. Job removed: "This job was removed." Session ended: S8 |
| Job changed meanwhile | After any action: "This job changed while you were looking. Here's the latest." The screen refreshes, focus on the status chip. No blame |
| Success | Status chip and actions update; toast; History gets a line |

### 8.6 B5 Mark done (sheet)

Title "Mark done", job title shown under it. Buttons **Cancel** and **Mark done** (prominent).

```
+--------------------------------------+
| Cancel          Mark done            |
|--------------------------------------|
| Drip under kitchen sink              |
|                                      |
| After photo (required)               |
| A photo lets everyone see it's done, |
| so nobody has to ask.                |
| [ Take photo ] [ Choose photo ]      |
|                                      |
| Note (optional)                      |
| [                                  ] |
|                                      |
|               [ Mark done ]          |  same action as the top button
+--------------------------------------+
```

| # | User action | System response |
|---|---|---|
| 1 | Taps **Mark done** with no photo | Inline error under the photo row (12.7), focus on **Take photo**. The job is unchanged |
| 2 | Adds a photo, taps **Mark done** | Busy "Uploading photo…". Upload, then the status change. On success: sheet closes, toast "{title}: done. That's one less thing.", focus on the status chip on B4 or the next card on B1 |
| 3 | Upload fails | Sheet stays, photo and note kept: "The photo didn't upload, so the job isn't marked done yet. Check your connection and try again." **Try again** (the button label becomes **Try again**) |
| 4 | Upload works but the job changed meanwhile | "This job changed while you were looking. Here's the latest." Sheet closes, B4 refreshes. The uploaded photo is left unattached `[T13]` |

The first **Mark done** a person ever taps also shows, once, the one-line tip in the sheet itself: "Tip: a clear photo of the finished job is all anyone needs." (context tip, HIG Onboarding; remembered per device).

### 8.7 B6 Reopen (sheet)

Reopening is where partners can feel blamed, so the form asks "what still needs doing?", not "what went wrong". Title "Reopen this job". Buttons **Cancel** and **Reopen** (prominent). Field "What still needs doing?" (required, multi-line, max length `[T10]`), with three fill-in chips above it: "Not finished yet", "Needs another look", "It came back". Tapping a chip puts its text in the field; she can edit. Helper: "A short note is plenty. It shows on the job." Empty reason: inline "Add a short note so the next person knows what's left." Result: status Reopened, banner on B4: "Reopened by {Name}: "{reason}"", toast "Reopened. The note is on the job." No text anywhere says "notified" or "told": there are no notifications in v2.

### 8.8 B7 Assign (sheet)

Title "Assign this job". A list of buttons, one per member ("Me" first, then others alphabetical), plus **Nobody (open to anyone)** when it currently has an assignee. Tapping one assigns at once (busy on that row, then the sheet closes). **Cancel** in the toolbar. Toast: for me "On your list: {title}."; for someone else "Assigned to {Name}."; for nobody "Handed back to the board."

### 8.9 B9 Remove from board (alert)

Rarely used and can't be undone in v2 `[T1]`, so an alert (HIG Alerts). Title **Remove this job?**; body "It leaves the board for everyone."; buttons **Remove job** (destructive) and **Keep job** (the default, focused). Result: back to B1, toast "Removed from the board." The words "Remove" and "board" are used instead of "Delete" or "Cancel" because the history is kept, and because **Cancel** would collide with the sheets' Cancel buttons.

### 8.10 B10 Photo viewer

A `<dialog>` with the photo fit to the screen, a **Close** button (top, 44 px), Escape closes, focus returns to the photo button. The browser's own pinch zoom works. Caption (the note) and the alt text as above. Not a swipe gallery: **Before** and **After** are separate buttons.

## 9. Household

### 9.1 G1 layout at 390 px

```
+--------------------------------------+
| Household                            |  h1
+--------------------------------------+
| [offline banner]                     |
| Our home                         (h2)|  household name (read-only in v2)
|                                      |
| Members                          (h2)|
| (S) Sam (you)                        |
| (R) Ryan                             |
|                                      |
| [ Invite someone ]                   |  one primary action
|                                      |
| Invites waiting                  (h2)|  only if any
| Made Dec 9 · expires Dec 16          |
|                    [ Cancel invite ] |
|                                      |
| Finished in the last 30 days     (h2)|
| Sam    5 jobs                        |
| Ryan   3 jobs                        |
| Counts jobs marked done. Jobs come   |
| in all sizes, so this isn't a score. |
|                                      |
| [ Leave household ]                  |  plain row, text in the error colour
+--------------------------------------+
```

There is no member-removal action in v2: nobody can remove another member (fairness; there is no owner). Rename household is not in v2 either `[Q4]`.

### 9.2 Member list

Each row: initials circle (decorative), first name, "(you)" on the person's own row, and nothing else: no role, no "owner", no join date, no activity. Order: the person first, then others alphabetical. This is the same on every member's device except for "(you)".

### 9.3 Invite someone (G2) and joining

No email is sent in v2. The person who invites copies or shares a link and a code by any messenger.

| # | User action | System response |
|---|---|---|
| 1 | Taps **Invite someone** (G1 or the invite card on B1) | A sheet opens at once showing "Making your invite…". The server creates one invite `[T4]` |
| 2 | — | The sheet shows the link, the code, **Copy link**, **Copy code**, and **Share…** if `navigator.share` exists. It says how long it lasts |
| 3 | Taps **Copy link** or **Copy code** | Clipboard write inside the tap. A polite status: "Link copied." / "Code copied." If the clipboard is blocked: "Couldn't copy. Press and hold the link to copy it." (the text is selectable) |
| 4 | Taps **Share…** | `navigator.share({ title, text, url })` with the house text in 12.9. If she cancels (AbortError) nothing is shown. If sharing throws for another reason, the same message as a failed copy appears. Where `navigator.share` doesn't exist the button is not rendered (copy still works), so there is no dead button |
| 5 | Taps **Close** | Sheet closes, focus returns to **Invite someone**. G1 now lists the pending invite |

Rules:
- **The code is shown once.** It is stored hashed `[T4]`, so the app can't show it again later. The sheet says so: "For safety, the code is only shown now. Need it again? Make a new invite." The pending row on G1 shows only dates and **Cancel invite**.
- **Cancel invite** needs no alert (easily redone): the row goes, toast "Invite cancelled."
- One invite works for one person for 7 days `[T4]`. Wording never says "your partner": "someone you live with".
- Anyone with the link can join, so the sheet warns: "Anyone with this link or code can join. Send it only to the person you mean."
- Capacity limits and a cap on waiting invites `[T4, T10]`: if reached, "You have a few invites waiting. Cancel one to make another."
- What the invitee sees is in 5.3.

### 9.4 Fair share (G4)

A neutral count of jobs finished by each member in the last 30 days. It exists so two people can see the load, not so anyone can be judged.

- **Basis:** jobs whose status is Done or Checked, with the person who tapped Mark done as the completer, and the done time within 30 days. `[T8]` Theo to confirm the window is a rolling 30 days in the household's time zone.
- **Presentation:** one row per member, "{Name}  {n} jobs" (or "1 job"), same type size and colour for everyone. **Order is fixed**: the person first, then others alphabetical. It is never sorted by count, never shows a rank, a percentage, "most" or "least", a bar, a trophy, a "behind" or "ahead", or a total goal.
- **The honest line** under the list: "Counts jobs marked done. Jobs come in all sizes, so this isn't a score." (It is true: a filter swap and a gutter clean count the same.)
- **Zero** is shown as "0 jobs" with no special styling and no message.
- **Empty** (no one finished anything): "Nothing finished in the last 30 days yet. Finished jobs show up here." No alarm, no nudge.
- **A member who left** is not listed, and their finished jobs are not re-assigned to anyone else's count `[T9]`.
- Dates: the section's heading says "the last 30 days"; the screen reader reads the counts as "Sam, 5 jobs."

### 9.5 Leave the household (G3)

The row **Leave household** is a plain row at the bottom, with its text in the error colour and an icon (not colour alone), not a button in the middle of the screen. Uncommon and not undoable without a new invite, so an alert (HIG Alerts):

| Variant | Title | Body | Buttons |
|---|---|---|---|
| Others remain | Leave this household? | You'll lose access to its jobs and photos. Jobs assigned to you go back to the board. To come back, you'll need a new invite. `[T9]` | **Leave household** (destructive), **Stay** (default focus) |
| She is the only member | Delete this household? | You're the only member. Leaving deletes this household, its jobs and its photos for good. `[T9]` | **Delete household** (destructive), **Cancel** (default focus) |

After confirming: busy; then F1 with the toast "You left the household." (or "Household deleted."), focus on the h1. A partner who is still in sees the member list shrink on their next refresh; the history of jobs shows "A former member".

### 9.6 States

| State | What she sees |
|---|---|
| Empty (alone) | Members shows only her row. Under it: "It's just you for now. Invite someone you live with and the list is shared." The **Invite someone** button is right there |
| Loading | Skeleton rows for members and the fair-share list |
| Error | "Couldn't load your household. Check your connection and try again." **Try again** |
| Offline | Banner. Members and fair share from cache with "Last updated {time}". **Invite someone**, **Cancel invite** and **Leave household** stay and explain on tap: "You're offline. Connect, then try again." |
| Permission denied | Not a member any more: E1. Session ended: S8 |
| Success | The lists |

## 10. A1 Account (changes from v1)

Unchanged: Email row, This device (Install), Learn more, **Log out**, help line, placeholders. Added: a **Name** row in "You", showing the display name with an **Edit** button that opens a small sheet ("Your name", field "What should we call you?", **Cancel** and **Save**). It exists because first run asks for a name once, and a typo must be fixable `[T3]`. Nothing else is added. No link to the console, no role. The "Not here yet" text of the v1 Home screen is gone with Home.

## 11. Offline: read from cache, refuse changes plainly

Recommendation for Juno and Theo (the brief asks them to decide): **v2 does not queue changes.** Reasons: two people edit the same job, so a replayed "claim" or "mark done" can hit a job that changed; Mark done needs a photo upload that may be large; and an honest "saved" message is impossible until a change really reaches the server. A refused change with nothing lost is simpler and tells the truth.

| Part | Behaviour |
|---|---|
| Reading | B1, B4 (text), G1 and A1 open from cache with the offline banner and "Last updated {time}". The cache is the last successful response for this person. A fresh install has nothing to show: F1 and N1 say they need a connection |
| Photos | Not cached in v2. Their boxes say "Photos need a connection." |
| Buttons | Every change button stays visible and enabled. Tapping one shows a polite status "You're offline. Connect, then try again." and changes nothing. Sheets keep what she typed (and a chosen photo) while open, and say so |
| Coming back | "You're back online." once (v1 behaviour); the board refetches quietly; a draft still open in a sheet can be saved now |
| Never | A "Saved" or "Added" message for something that has not reached the server. No hidden queue. No "will sync later" text |

If Juno and Theo choose an outbox anyway (Mode B), the honest minimum is: queue only **Add job without a photo** and **Claim**; show queued cards with a "Waiting to send" chip and a "Not sent yet" note (never "Added"); never queue Mark done, photos, Reopen or Leave; show a persistent count of unsent items; on replay conflict, say "This job changed while you were offline. Here's the latest." and drop the queued change with its content shown so nothing is lost silently. Log out must warn if anything is unsent (`app-shell.md` §7.2 has the placeholder for it).

## 12. Copy deck (every string)

Sentence case. "Job", never "task" or "chore". "Household" for the tab and the thing; "your household" only in sentences. First names only. Straight apostrophes. `{…}` are values. No exclamation marks, no "Oops", no "Error". Nothing says notified, reminded, vetted or booked, because none of that exists in v2.

Where a string is shown by a screen reader only, it is marked (sr).

### 12.1 Tab bar and common

| Where | Text |
|---|---|
| Tabs | Jobs · Household · Account |
| Nav back on detail | Jobs |
| Common buttons | Cancel · Save · Close · Try again · Refresh · Not now · Reload |
| Offline banner (all screens) | You're offline. You can read what's here, but changes need a connection. |
| Offline banner on B1 | You're offline. You can read the board, but changes need a connection. |
| Back online (status) | You're back online. |
| Last updated | Updated {time} · Last updated {time} (when offline) |
| Update banner | A new version is ready. · Reload |
| Refusal when offline (status) | You're offline. Connect, then try again. |
| Refusal in a sheet | You're offline. Connect, then try again. Nothing you typed is lost. |
| Job changed meanwhile | This job changed while you were looking. Here's the latest. |
| Session ended | S8 as in `auth.md` §9 |
| Generic can't save | Couldn't save. Check your connection and try again. |
| Generic can't load | Couldn't load this. Check your connection and try again. |
| Name fallback when a name is missing | Someone |
| Former member | A former member |

### 12.2 First run (F1 to F4)

| Element | Text |
|---|---|
| F1 h1 | Let's set up your home |
| F1 lede | One shared job list for the people who live there. |
| F1 card 1 | **Start a household** / Make a new job list. Just give it a name. |
| F1 card 2 | **Join a household** / Use an invite link or code from someone you live with. |
| F1 top button | Log out |
| F1 loading (sr) | Checking your household… |
| F1 error | Couldn't check your household. Check your connection and try again. · Try again |
| F2 h1 | Start a household |
| F2 label 1 | Household name |
| F2 default value | Our home |
| F2 label 2 | What should we call you? |
| F2 hint 2 | Your first name is fine. Everyone in the household sees it. |
| F2 button | Create household |
| F2 busy | Creating… |
| F2 name error | Add a name for your household. |
| F2 your-name error | Add the name we should show to the others. |
| F2 can't create | Couldn't create your household. Check your connection and try again. |
| F2 success toast | Household created. |
| F3 h1 | Join a household |
| F3 label | Invite link or code |
| F3 hint | Paste the link, or type the code you were sent. |
| F3 label 2 | What should we call you? |
| F3 button / busy | Join household · Joining… |
| F3 empty error | Paste the link or type the code. |
| F3 success toast | You're in. Welcome to {household}. (Without the name if it isn't available: You're in.) |
| F3 already in one (card title) | You're already in a household |
| F3 already in one (body) | You can be in one at a time for now. Leave it first if you'd like to join this one. |
| F3 already in one (buttons) | Go to Household · Not now |
| F4 h1 | You've been invited to join a household |
| F4 body | Log in or create an account to accept. If you're asked to confirm your email, open this link again afterwards. |
| F4 buttons | Log in · Create account |
| F4 no code | This link is missing its code. Use Join a household and type the code instead. · Go to Join a household |
| E1 title | You're not in a household |
| E1 body | You may have left it, or this link is for a different one. You can start a new household or join one with an invite. |
| E1 button | Set up a household |

### 12.3 Invite errors (F3, shown under the code field, `role="alert"` once, focus on the field)

| Case | Text |
|---|---|
| Expired (more than 7 days) | This invite has expired. Invites work for 7 days. Ask for a new one. |
| Already used | This invite has already been used. Ask for a new one. |
| Not found or mistyped | We couldn't find that code. Check it and try again, or ask for a new invite. |
| Cancelled by the person who made it | This invite was cancelled. Ask for a new one. (Same as not found if Vera prefers one message.) |
| Too many tries | Too many tries. Wait a few minutes, then try again. |
| Already in a household | See F3 above |
| Couldn't check | Couldn't check that invite. Check your connection and try again. |

**One message or several?** Telling expired from used helps the invitee know what to ask for; saying less is safer. Vera decides (Q5). If she picks one message, use: "This invite can't be used. It may have expired or already been used. Ask for a new one." Either way, no message reveals who made the invite, the household's name, or how many people are in it.

### 12.4 Jobs board (B1)

| Element | Text |
|---|---|
| Large title | Jobs |
| Filter group label (sr) | Show |
| Filters | All · Mine · Unassigned · Done |
| Filter result (status) | Showing {n} jobs. · Showing 1 job. |
| Section headings | Ready to check · Urgent · Soon · Everything else (each with " · {n}") |
| Empty (no jobs) h2 | Nothing on the list yet. |
| Empty body | Every home has a list. Add the first thing on your mind. It only needs a name. |
| Empty button | Add job |
| Ideas heading and chips | Ideas to start · Replace HVAC filter · Test smoke alarms · Clean gutters |
| Empty, Mine | Nothing on your list. Take one from Unassigned, or enjoy the quiet. |
| Empty, Unassigned | Every job has someone on it. |
| Empty, Done | Nothing finished yet. Finished jobs show up here for 30 days. |
| All caught up | All caught up. Nothing is waiting. |
| Floating button | Add job (accessible name: Add job) |
| Card: assignee | {Name} · Nobody yet |
| Card: due | Due today · Due tomorrow · Due {Dec 12} · Overdue · {Dec 2} |
| Card: done line | Done {Dec 8} by {Name} · Checked {Dec 9} |
| Card: photo | Photo |
| Quick actions | Claim · Mark done |
| Band chips | Urgent · Soon |
| Status chips | Open · In progress · Done · Checked · Reopened · Needs a pro |
| Invite card | Jobs are easier to share. Invite someone you live with. · Invite someone · Not now |
| Loading (sr) | Loading jobs… |
| Error | Couldn't load the board. Check your connection and try again. · Try again |

Toasts:

| Event | Text |
|---|---|
| Added | Added: {title}. |
| Added, photo failed | Added: {title}. The photo didn't upload. · Try again |
| Claimed (self) | On your list: {title}. |
| Assigned to another | Assigned to {Name}. |
| Handed back | Handed back to the board. |
| Started | Marked as in progress. |
| Done | {title}: done. That's one less thing. |
| Not done yet | Moved back to in progress. |
| Checked | {title} is checked off. |
| Reopened | Reopened. The note is on the job. |
| Needs a pro | Marked as Needs a pro. |
| Handle it ourselves | Back on the board. |
| Removed | Removed from the board. |

### 12.5 Add and edit a job (B2, B3)

| Element | Text |
|---|---|
| Sheet title | Add a job · Edit job (edit) |
| Buttons | Cancel · Save · (busy) Saving… |
| Title label / placeholder | What needs doing? · e.g. Fix the dripping faucet |
| Title error | Add a name for this job. |
| Photo row label | Photo (optional) |
| Photo buttons | Take photo · Choose photo |
| After picking | Replace · Remove · (sr) Photo ready |
| Preparing | Preparing photo… |
| Can't prepare | That photo couldn't be prepared. Try a different one. |
| Assign label | Who's on it? |
| Assign options | Open to anyone · Me · {Name} |
| More details | More details |
| Room label / placeholder | Room · Pick a room |
| Category label / placeholder | Category · Pick a category |
| Due label | Due date (optional) · Clear |
| Repeat label | Repeat |
| Repeat options | Doesn't repeat · Every week · Every 2 weeks · Every month · Every 3 months · Every 6 months · Every year |
| Repeat needs a date | Pick a due date so we know when to repeat it. |
| Safety note | If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board. |
| Discard action sheet | Discard this job? · Discard job · Keep editing |
| Couldn't save | Couldn't save. Check your connection and try again. |
| Camera blocked | Hearthlist can't use the camera. Choose a photo from your library instead, or allow the camera for this site in your phone's settings. |
| Photo upload failed (add) | Job saved. The photo didn't upload. Try again, or add it later from the job. |

The camera copy is used when the browser tells us the camera is blocked (Permissions API `camera: denied`, or `NotAllowedError` if a custom capture is built). A plain `<input capture>` handles the system's own prompt and fallback, so no message is needed there. The exact settings path on an installed iPhone web app is **not verified** (Q7, Quinn's real-device list); the copy therefore says "your phone's settings" and names no menu.

### 12.6 Job detail (B4)

| Element | Text |
|---|---|
| Nav | Jobs · More |
| Assignment line | Nobody has this yet. · {Name} has this. · You have this. |
| Actions | Claim · Assign to… · Mark done · I'm on it · Hand back · Looks good · Reopen · Not done yet · Handle it ourselves |
| More menu items | Edit job · Needs a pro · Remove from board · Cancel (sheet cancel) |
| Details labels | Room · Category · Due · Repeats · Added by |
| Repeat line | {Every 3 months}. The next one is added when this one is finished. · Next: {Dec 19} |
| Reopened note | Reopened by {Name}: "{reason}" |
| Photos headings | Before · After |
| Photo empty (before) | No before photo yet. · Add a before photo |
| Photo empty (after) | The after photo appears when the job is done. |
| Photo error / offline | Couldn't load this photo. · Photos need a connection. |
| Photo alt | Before photo for: {title}, added by {Name}, {Dec 1}. · After photo for: {title}, added by {Name}, {Dec 8}. |
| History heading | History |
| History lines | See 8.4 |
| Removed page | This job was removed. · Back to jobs |
| Error | Couldn't load this job. Check your connection and try again. · Try again |

### 12.7 Mark done, Reopen, Assign, Remove (B5 to B9)

| Element | Text |
|---|---|
| B5 title / buttons | Mark done · Cancel · Mark done · (busy) Uploading photo… |
| B5 photo label | After photo (required) |
| B5 why | A photo lets everyone see it's done, so nobody has to ask. |
| B5 note label | Note (optional) |
| B5 photo missing | Add an after photo to finish this job. |
| B5 upload failed | The photo didn't upload, so the job isn't marked done yet. Check your connection and try again. · Try again |
| B5 first-time tip | Tip: a clear photo of the finished job is all anyone needs. |
| B6 title / buttons | Reopen this job · Cancel · Reopen |
| B6 label | What still needs doing? |
| B6 chips | Not finished yet · Needs another look · It came back |
| B6 helper | A short note is plenty. It shows on the job. |
| B6 error | Add a short note so the next person knows what's left. |
| B7 title | Assign this job |
| B7 rows | Me · {Name} · Nobody (open to anyone) |
| B8 | Section 10 |
| B9 title / body / buttons | Remove this job? · It leaves the board for everyone. · Remove job · Keep job |

### 12.8 Needs a pro (B8), see section 13 for the screen

| Element | Text |
|---|---|
| Sheet title | Needs a pro |
| Body line 1 | Pro Match isn't available yet. |
| Body line 2 | It's the part of Hearthlist that will help you find a local pro. For now, Hearthlist can't find or book one for you. |
| Body line 3 | You can keep this job on the board, marked Needs a pro, so it isn't forgotten. |
| Primary button | Keep on the board |
| Toolbar | Close |
| Card on the detail screen (title) | Waiting for a pro |
| Card body | Pro Match isn't available yet. This job stays on the board until someone takes it back or marks it done. |
| Card buttons | Handle it ourselves · Mark done |

### 12.9 Household (G1 to G3) and sharing

| Element | Text |
|---|---|
| Large title | Household |
| Section headings | Members · Invites waiting · Finished in the last 30 days |
| Own row | {Name} (you) |
| Empty alone | It's just you for now. Invite someone you live with and the list is shared. |
| Primary button | Invite someone |
| Pending row | Made {Dec 9} · expires {Dec 16} · Cancel invite |
| Fair share rows | {Name}  {n} jobs · {Name}  1 job |
| Fair share note | Counts jobs marked done. Jobs come in all sizes, so this isn't a score. |
| Fair share empty | Nothing finished in the last 30 days yet. Finished jobs show up here. |
| Leave row | Leave household |
| Leave alert (others) | Leave this household? · You'll lose access to its jobs and photos. Jobs assigned to you go back to the board. To come back, you'll need a new invite. · Leave household · Stay |
| Leave alert (alone) | Delete this household? · You're the only member. Leaving deletes this household, its jobs and its photos for good. · Delete household · Cancel |
| After leaving | You left the household. · Household deleted. |
| Invite sheet title | Invite someone |
| Making | Making your invite… |
| Invite body | Send this link, or share the code. It works for 7 days and for one person. |
| Link / code labels | Link · Code |
| Buttons | Copy link · Copy code · Share… |
| Copied (status) | Link copied. · Code copied. |
| Copy failed | Couldn't copy. Press and hold the link to copy it. |
| Share text | Join our household on Hearthlist. Open the link, or use this code: {code} |
| Share title | Join on Hearthlist |
| Show-once note | For safety, the code is only shown now. Need it again? Make a new invite. |
| Safety note | Anyone with this link or code can join. Send it only to the person you mean. |
| No email note | Hearthlist doesn't send email for you. Share it any way you like: text, chat or in person. |
| Invite cancelled | Invite cancelled. |
| Too many invites | You have a few invites waiting. Cancel one to make another. |
| Couldn't make invite | Couldn't make an invite. Check your connection and try again. |
| Couldn't leave | Couldn't leave the household. Check your connection and try again. |
| Error (page) | Couldn't load your household. Check your connection and try again. · Try again |

The share text must not include the household's name, an address or the inviter's email.

### 12.10 Account additions (A1)

| Element | Text |
|---|---|
| Row | Name · {Name} · Edit |
| Sheet title / field / buttons | Your name · What should we call you? · Cancel · Save |
| Error | Add the name we should show to the others. |

## 13. "Needs a pro": an honest placeholder

Pro Match, quotes and pros are not built in v2 (brief, out of scope). The only thing this status does is keep a job visible and labelled.

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | B4 | Opens **More**, taps **Needs a pro** (Open, In progress or Reopened jobs; anyone) | B8 sheet opens: title, three lines of text (12.8), **Keep on the board**, **Close** in the toolbar. One primary button, as HIG Privacy asks of pre-prompt screens |
| 2 | B8 | Taps **Keep on the board** | Status becomes Needs a pro. Sheet closes, toast "Marked as Needs a pro.", the card shows the status chip and **Waiting for a pro** card on B4 |
| 3 | B8 | Taps **Close** | Nothing changes |
| 4 | B4 (Needs a pro) | **Handle it ourselves** | Status goes back to Open, assignee kept. Toast "Back on the board." |
| 5 | B4 (Needs a pro) | **Mark done** | B5 as usual (after photo required) |

What this screen does not do: no list of pros, no "get quotes", no Places data, no price range, no phone number, no "vetted", no date or "soon". The sentence "will help you find a local pro" is the only forward-looking line, and the brief permits it ("Pro Match is coming"). If the owner prefers none, delete line 2's second sentence. If Theo's status machine has no `needs_pro` in v2, remove **Needs a pro** from More entirely; the spec doesn't ship a button that does nothing.

## 14. Accessibility notes (WCAG 2.2 AA)

**Focus order per screen**

- B1: skip link, h1, banner (if any), filter group (one tab stop, arrows inside), Refresh, cards in order (title link, then its quick button), **Add job**, tab bar. The cards come before the Add button in reading order so a screen reader user meets the list first; the Add button is reachable by keyboard from the start through a landmark: put it in a `role="region"` labelled "Add a job" placed after the filters in the DOM. (Sable and Juno: either DOM order works; pick one and keep it the same on every Jobs state.)
- B4: skip link, back link, h1, status and assignment line, primary action, secondary actions, More, details, photo buttons, History, tab bar.
- G1: skip link, h1, member list, **Invite someone**, pending invites (each with **Cancel invite**), fair-share list, **Leave household**, tab bar.

**Sheets and alerts**: `<dialog>` (or equivalent) with focus moving in (the title field for B2, the sheet title for others), focus trapped, Escape means Cancel or Close, and focus returns to the control that opened it. Alerts focus the safe choice (Keep job, Stay, Cancel). Only one sheet at a time. The page behind is inert.

**After each action, where focus goes**

| Action | Focus afterwards |
|---|---|
| Add job saved | The **Add job** button, with the toast announced |
| Claim on a card | The card's title link (the Claim button is gone) |
| Mark done from a card | The next card's quick action, or the "All caught up" heading |
| Any action on B4 | The status chip (`tabindex="-1"`) so the new state is read |
| Filter change | Stays on the chip |
| Invite cancelled | The **Invite someone** button |
| Leave | The h1 of F1 |

**Announcements**: toasts are `role="status"` (polite), stay 6 s, pause on hover or focus (WCAG 2.2.1). Offline and online use the shared banner (polite). Errors in a form use `role="alert"` once, for the first error, and each field's message is linked with `aria-describedby`. Upload progress is a polite status ("Uploading photo…"), not a repeating percentage. "Showing 3 jobs." is polite.

**Non-drag alternatives (WCAG 2.5.7)**: there are no drag or swipe actions in v2. Sheets close with **Cancel** or **Close** as well as a swipe. Any future swipe on a card only repeats a visible button.

**Targets and text**: all controls 44 by 44 px minimum, chips included; layouts reflow at 320 px and 200 % text; card titles wrap to two lines (three at large text) with no horizontal scroll; the filter chips wrap; the tab bar and the **Add job** button never cover a focused control (`scroll-padding-bottom`, WCAG 2.4.11).

**Status without colour**: every chip has an icon and text (Urgent, Soon, Overdue, each status). The destructive Leave and Remove actions use an icon and wording as well as the error colour.

**Dates**: use a `<time datetime>` for each date, written in the person's locale. Tabular numerals.

**Photos**: alt text from context (8.3). Decorative initials circles are `aria-hidden`. The photo viewer is a labelled dialog.

**Reduced motion**: row insertion and sheet movement become a short cross-fade; the check-off flourish is off.

**Titles**: `document.title` "{Screen} – Hearthlist": "Jobs", "{job title}", "Household", "Account", "Set up", "Join a household". Focus moves to the h1 on every screen change.

## 15. Fairness, privacy, integrity

**Fairness (my standing duty)**
- Same screens and the same rights for every member. No "owner", "admin" or "head of household" word, no role badge, no permission that only the person who started the household has. The only asymmetry is the one that protects fairness: you can't check your own work.
- Assignment is never silent: History says who assigned what. **Hand back** needs no reason and no explanation.
- Reopen asks "what still needs doing?", not "what went wrong".
- Fair share shows counts in a fixed order, with no ranking, and says plainly it isn't a score.
- Empty-state and invite copy say "someone you live with", not "your partner", so households of any shape feel included.

**Privacy** (`privacy` skill)
- Photos stay in the private bucket and show through signed URLs; the picked photo is re-encoded in the browser to WebP with EXIF dropped before upload; nothing about a photo goes in a URL, a toast or a log.
- Invite codes are secrets: not in `next`, not in logs, removed from the address bar, shown once, `no-referrer` on the join page `[Vera]`.
- The invite share text has no household name, address or email.
- No notification, email or SMS exists in v2. The copy never says anyone "will be told".
- No analytics events are specified here. If PostHog is added later, IDs and event names only, never job titles or notes.

**Content integrity**
- No counts of users, no testimonials, no "trusted by". The only numbers on screen are the household's own (jobs, dates, fair share), and they are real.
- "Ideas to start" chips are examples, labelled as ideas, not data.
- No "vetted", "verified pro", "book", "quote", "reminder" or "notification" promise anywhere. Pro Match is called "isn't available yet".
- "Photos are only visible to people in your household" appears only after Vera confirms the storage policy.

## 16. What I need from Theo (ADR 0005), and the default I used

| Id | Question | Default in this spec |
|---|---|---|
| T1 | Status names and allowed transitions | Open, In progress, Done, Checked (final), Reopened, Needs a pro, Removed (final). Mark done allowed from Open and In progress. Done to In progress allowed ("Not done yet"). Needs a pro to Open allowed. If `assigned` and `claimed` stay as statuses, the UI shows both as "Open" plus the assignee |
| T2 | Who may assign, claim, take over, edit, remove, check and reopen | Anyone in the household for all of them, except the person who marked it done can't check or reopen it unless alone |
| T3 | Where the display name lives (`profiles` or `household_members`) and whether Google prefill is allowed | One name per person, asked once, editable on Account. Needs to be readable by household members only |
| T4 | Invite: code format and length, link shape, one or many waiting invites, cancel, show-once (hashed), the redeem RPC's errors (expired, used, not found, rate limit), and whether a preview of the household name is available before joining | Link `/app/join/?code=…`; code of about 8 characters in groups; many waiting invites with a small cap; cancel allowed; the name returned on success only |
| T5 | Repeat rule storage, and when the next job is created (on Done or on Checked) | Interval choices in 7.2; next job created when this one is finished. Copy says "finished" so it holds either way |
| T6 | Room and category enums; severity | Lists in 7.2 and 7.3; no severity input in v2 |
| T7 | History source (an events table) and the wording for former members | Lines in 8.4 |
| T8 | Fair-share query: counted statuses, "completed by" and "done at" fields, rolling 30 days, time zone | As 9.4 |
| T9 | Leave: what happens to assigned jobs, the last member, and rejoining; the "one household per person" error | As the 9.5 copy: assigned jobs go back to unassigned; last member deletes the household |
| T10 | Limits: title, note and reason lengths, member cap, waiting-invite cap, photo size | Not shown in UI except where an error says so |
| T11 | Where the band is computed, and the due date type (date only vs timestamp, household time zone) | The UI gets the band word and a date; the number never reaches the browser if avoidable |
| T12 | Live updates (Realtime) or refetch only | Refetch, as 6.6 |
| T13 | Conflict and duplicate handling: stale status error shape, idempotency key on create and invite | A distinct "job changed" error the UI can show; a repeated create doesn't add two jobs |

## 17. Open questions

| # | Question | Who |
|---|---|---|
| Q1 | Keep **Add** as a button when the five-tab bar arrives, instead of a tab? Recommended yes (HIG) | Owner, later |
| Q2 | Where does Household live in the final bar (tab, or inside Profile)? | Owner, later |
| Q3 | Should anyone be able to remove a job, or only the person who added it? Default: anyone, with history | Theo, owner |
| Q4 | Rename household in v2? Left out to keep scope small | Owner |
| Q5 | One invite error message, or the three? (12.3) | Vera |
| Q6 | Is Edit job in v2? Recommended yes | Maren, Juno |
| Q7 | Camera blocked on an installed iPhone web app: the real recovery path | Quinn (real device), Juno |
| Q8 | Is a Checked job reopenable? Default no | Theo |

## 18. What each agent gets from this

**Sable (visual)**: draw every id in section 4 in light and dark, and with the states listed. Specifically: tab bar with three tabs; the labelled **Add job** pill above it; filter chips (radio semantics, wrap); the job card with band chip, status chip, assignee circle (and the "Nobody yet" dashed one), due text with overdue icon; section headings with counts; the empty-state card with idea chips; the four sheets (Add, Mark done, Reopen, Assign) with grabber and Cancel/Save; the two alert styles; the photo box, preview, skeleton and error; the invite sheet (large grouped code, Copy buttons, Share); the Household rows; the fair-share rows with **no** bars, ranking or colour difference between members; the install and invite cards; first-run choice cards. Status chips need icon plus text; Urgent and Soon must not rely on Honey, Coral or Terracotta alone (`app.md` §1).

**Juno (build)**: routes in 3.3; the screens and states above; the copy in section 12 verbatim; the focus and announcement rules in 14; the offline mode in 11 (read-only, refuse changes); photos processed in the browser; one file input for Take photo (`capture`) and one for Choose photo (no `capture`); `navigator.share` only when present; no dead buttons. The old Home page's "What's here today" content is removed. UI words: "job", never "chore" (the table may be `chores`).

**Quinn (test)**: section 19 lists scenarios; every id in section 4 and each of its states needs an axe pass and a keyboard pass, phone viewport and 200 % text. Two real-device checks: camera blocked on the installed iPhone app, and `navigator.share` on iPhone and Android.

## 19. Scenarios for Quinn

1. First run: sign in with no household; F1; Log out works; create with the default name; create with an empty name (error); Google sign-in prefilled name edited.
2. Join: paste a full link; paste only a code; code with spaces and dashes; expired; used; cancelled; wrong; too many tries; already in a household; arriving signed out, log in, then join; email confirmation in another browser (code lost, link reused).
3. Add: title only, under 10 seconds; with photo (camera and library); photo prepare failure; repeat without a due date; discard confirmation; offline save refused with the draft kept; double tap Save adds one job.
4. Board: grouping and sort (Urgent, Soon, Everything else, due date, no date last); Ready to check group; each filter and its empty state; offline cache with "Last updated"; error and retry; two devices see each other's change after Refresh.
5. Actions: every row of the 8.2 table, for each actor (assignee, other member, completer, alone); Mark done without a photo is refused; upload failure keeps the photo; "job changed meanwhile" when two people act at once; Reopen needs a reason; Not done yet; Checked has no actions; Remove confirm and Keep job.
6. Needs a pro: Keep on the board; Close; Handle it ourselves; no wording promises pros, quotes or dates.
7. Household: member list on both devices; Invite sheet: Copy link, Copy code, Share (where available), clipboard blocked, show-once, Cancel invite; Leave with others and as the last member; the other member's list updates; fair-share counts match what was done, 30-day cutoff, zero shown plainly, order is never by count.
8. Accessibility: tab and arrow keys through filters; focus return from every sheet; reduced motion; 320 px and 200 % text; screen-reader names on cards and quick buttons; alt text on photos.
9. Content: grep the shipped screens for "notified", "reminder", "vetted", "chore", "task", exclamation marks, "Oops".

## Handoff
Status: done (design complete, depends on ADR 0005 where marked `[T#]`)
Changed: `docs/design/flows/job-board.md` (new); `docs/design/flows/app-shell.md` (v2 update note, tabs, Home retired)
Verified: read against the v2 brief, `01` §2.1 and §3.1, `app-shell.md`, `auth.md` §2 and §14, the product document's voice section and my HIG notes. Not built, so nothing was run. No Apple pages re-fetched.
Needs: ui-designer-apple-liquid-glass → visuals for every screen id in section 4 (see section 18)
Needs: mobile-pwa-expert → build per sections 3, 5 to 11, 14 and the copy deck in 12; read-only offline (section 11)
Needs: qa-engineer → scenarios in section 19 and the two real-device checks
Needs: software-architect → answers to T1 to T13 in section 16 (esp. T1 statuses, T2 who may check, T4 invite details, T9 leave rules)
Needs: security-expert → Q5 (one invite error message or three), `no-referrer` and no-logging of the invite code on `/app/join/`, and a go-ahead for the "only people in your household can see these photos" line
Risks / open questions: Q1 to Q8 above. The knowledge file `knowledge/ux-designer-apple-hig/docs/01-hig-navigation-sheets-alerts.md` still says v1 is Home and Account only and example 1 says the after photo is optional with a toast Undo; both conflict with this brief (agent-builder to update).

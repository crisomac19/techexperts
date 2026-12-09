# Flow spec: The household job board (v2, Phase 2a)

Owner: Wren (UX). Status: draft for review, 2026-12-09, aligned with `docs/adr/0005-v2-job-board.md` (Theo, status proposed). Design only: nothing here is built yet. Sable draws it, Juno builds it in `site/app/`, Quinn tests it.
Format: `ux-flows` skill. Builds on `docs/design/flows/app-shell.md` (v1 shell, updated for v2), `docs/design/flows/auth.md` (log in, S8 session ended, §14 fairness), `docs/01-use-case-and-scoring.md` §2.1 and §3.1, and the v2 brief.
HIG pages used: Tab bars, Sheets, Alerts, Writing, Privacy, Onboarding (`knowledge/ux-designer-apple-hig/docs/`, fetched 2026-12-07). No Apple page was re-fetched for this spec.

**v2.2 update (2026-12-09).** "Needs a pro" is no longer a placeholder: it leads to **Find pros nearby**, specified in `docs/design/flows/find-a-pro.md` (ADR 0006). The changes to this file are marked "v2.2". Everything else is unchanged.

**Marks.** "ADR §n" means the rule comes from ADR 0005. `[Q#]` is an open question (section 17). If the ADR changes, the lines that cite it change.

## 1. Goal

Jessica opens the app at 11 p.m. with one hand free. She wants the list out of her head, and she wants her partner to see it without her having to say it. So:

- A new person sets up or joins a household on one screen in about 20 seconds.
- Adding a job takes a title and one tap: under 10 seconds.
- Nobody has to ask "did you do it?", because finishing a job shows a photo.
- The board says what is open, who has it and what is overdue, in plain words, and never keeps score or blames anyone.

What is Jessica trying to get done right now? Usually one of three things: get a job out of her head (Add), see what is on her plate (Jobs, Mine), or show that something is finished (Mark done with a photo).

## 2. Decisions at a glance

| # | Decision | Why |
|---|---|---|
| 1 | **Three tabs: Jobs, Household, Account.** Home is retired as a tab; `/app/` is the Jobs screen. | Section 3 |
| 2 | **Add is a labelled button above the tab bar, not a tab.** | HIG: tab bars are for navigation, not actions. Add opens a sheet |
| 3 | First run is its own screen with no tab bar, with **Log out** in the top bar. | Setup is a task; a wrong account must be escapable |
| 4 | Status words: Open, In progress, Done, Checked, Reopened, Needs a pro. The assignee is shown separately. `open` and `assigned` both read "Open". | ADR §2 |
| 5 | **Any member except the person who finished a job can check or reopen it** (`can_check`). Even a creator's own finished job waits for their partner. Only a one-member household checks automatically. | ADR §2 and §10 Q1 |
| 6 | Offline: the board reads from cache, every change button is dimmed with one plain line, nothing is queued. | ADR §7, section 11 |
| 7 | Mark done always needs an after photo. There is no undo: Done only moves forward, or back through **Reopen** by the person who added the job. | ADR §2 has no "undo done" |
| 8 | Fair share is counts only, in a fixed order that is never ranked. | Section 9.4 |
| 9 | Jobs are removed ("cancelled"), never deleted. | ADR §1 |
| 10 | No promise of reminders or notifications. **v2.2:** pros appear only as Find pros nearby (Google listings Hearthlist hasn't checked, no booking), never as "vetted" or "booked". | `content-integrity`; reminders and notifications don't exist; Pro Match is not built |

## 3. Navigation

### 3.1 Tabs

| Option | For | Against |
|---|---|---|
| A. Stay at two tabs (Home, Account), board on Home | No change | Household has no home: members, invite and leave would hide inside Account, which is about the login |
| B. **Jobs, Household, Account** (chosen) | Three real destinations, three questions: "what is on the list?", "who is in this?", "who am I?". Matches the final bar's first tab. No tab for something that doesn't exist | Household isn't in the final five-tab bar (3.2) |
| C. Board, Add, Household, Account | One tap to Add | HIG: a tab bar is not for actions. Add opens a sheet, not a place, so the selected state would be wrong afterwards |

| Tab | Label | Icon | Route |
|---|---|---|---|
| 1 | Jobs | checklist | `/app/` (large title "Jobs"; "the board" means this screen) |
| 2 | Household | two people | `/app/household/` |
| 3 | Account | person in a circle | `/app/account/` (unchanged) |

Rules as `app-shell.md` §8: 49 px plus the safe area, 44 px targets, labels always visible, selected cue not by colour alone, `<nav aria-label="Main">` of real links with `aria-current="page"`, never hidden or disabled. It shows on Jobs, Job detail, Household and Account. It does **not** show on first run, the invite landing, auth screens or N1. Sheets and alerts sit over it. UI copy says "job", never "task" or "chore".

### 3.2 Later

The final bar in `auth.md` §3 is Home, Jobs, Add, Pros, Profile. Recommendations for the owner (Q2, Q3): keep **Add** a button, not a fifth tab; fold **Household** into Profile or keep it as a tab if room allows; Account becomes Profile (`app-shell.md` Q2). Nothing here is needed now.

### 3.3 Routes

| Route | Screen | Tab bar | Signed out |
|---|---|---|---|
| `/app/` | B1 Jobs (or F1 if she has no household) | yes | `/app/login/?next=/app/` |
| `/app/job/?id=<uuid>` | B4 Job detail (query string: no build step or redirect needed; a later notification link `/app/jobs/<id>` needs a redirect, Nico) | yes | log in, then back |
| `/app/job/pros/?id=<uuid>` | v2.2: B11 Find pros (`find-a-pro.md`) | yes | log in, then back |
| `/app/household/` | G1 Household | yes | log in, then back |
| `/app/account/` | A1 Account | yes | log in, then back |
| `/app/start/` | F1, F2, F3 (first run: one page, three views) | no | log in, then back |
| `/app/join/#code=XXXXX-XXXXX` | F4 invite landing (signed out) or F3 prefilled (signed in). Network-only (ADR §5, §7) | no | works signed out |

Any signed-in page with no household sends her to `/app/start/`, except `/app/account/` (Log out must always be reachable).

## 4. Screen inventory and states

"Permission denied" means the server says no (session ended, left the household, not allowed) as well as a blocked camera. "Updating" is the state in 12.12 when the API reports a missing function or table (ADR §9); every screen that reads or writes data has it and shows the same card (U1). Copy for every cell is in section 12 under the screen's id.

| Id | Screen | Empty | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|---|
| F1 | Set up household (choice) | n/a | Skeleton for 1 s while the app checks | "Couldn't check your household" with Try again | Needs a connection; one line, nothing to do offline | S8 | F2 or F3 |
| F2 | Start a household | Name prefilled "Our home" | Button busy "Creating…" | Name missing; couldn't create; `already_in_household` | Button dimmed with the offline line, fields kept | S8 | B1 empty, toast "Household created." |
| F3 | Join a household | Empty code field, or prefilled from a link | Button busy "Joining…" | `invalid_code`, `too_many_attempts`, `already_in_household`, `household_full`, `bad_input` | As F2 | S8 | B1, toast "You're in." |
| F4 | Invite landing (signed out) | n/a | n/a | Fragment missing: points to F3 | Network-only: shows the offline line | n/a | Log in or Create account |
| B1 | Jobs board | Four variants (6.5) | Skeleton cards | "Couldn't load the board" | Cached board, change buttons dimmed, "Last updated" | Not a member: E1 | List |
| B2 | Add job (sheet) | Empty form, title focused | Save busy | Title missing; repeat needs a date; couldn't save; photo didn't upload; `limit_reached` | Save dimmed with the offline line, draft kept | S8 | Sheet closes, toast "Added", focus on Add job |
| B3 | Photo picker (inside B2, B5, B4) | No photo yet | "Preparing photo…" | Can't prepare; camera blocked | Works (on the device); upload waits for Save | Camera blocked copy | Preview with Replace and Remove |
| B4 | Job detail | n/a | Skeleton header and photo boxes | "Couldn't load this job" | Cached text; photos "Photos need a connection"; actions dimmed | E1; "This job was removed" | Updated status |
| B5 | Mark done (sheet) | After photo missing | Save busy "Uploading photo…" | Photo missing; upload failed; `photo_missing`; `bad_state` | Dimmed, photo and note kept | S8 | Sheet closes, toast "done" |
| B6 | Reopen (sheet) | Reason empty | Busy | Reason missing; `bad_state`; `not_allowed` | Dimmed, reason kept | S8 | Sheet closes, toast "Reopened" |
| B7 | Assign (sheet) | n/a | Busy on the tapped row | Couldn't assign; `bad_state`; `not_allowed` | Rows dimmed | S8 | Sheet closes, toast |
| B8 | Needs a pro (sheet, v2.2: **Mark and find pros** or **Only mark it**) | n/a | Busy | Couldn't save | Both buttons dimmed | S8 | Closes, status changes; Find pros opens |
| B11 | Find pros (page, v2.2) | See `find-a-pro.md` §4 | | | | | |
| B12 | Pro card on B4 (v2.2) | See `find-a-pro.md` §4 | | | | | |
| B9 | Remove job (alert) | n/a | Busy | Couldn't remove; `not_allowed` | Button dimmed | S8 | Back to B1, toast |
| B10 | Photo viewer (dialog) | n/a | Skeleton | "Couldn't load this photo" with Try again | "Photos need a connection" | n/a | Full photo |
| G1 | Household | "It's just you for now" | Skeleton rows | "Couldn't load your household" | Members and fair share from cache; Invite, Cancel invite and Leave dimmed | Not a member: E1 | Lists |
| G2 | Invite someone (sheet) | n/a | "Making your invite…" | Couldn't make; `limit_reached`; `household_full`; copy failed | Dimmed | S8 | Link and code shown |
| G3 | Leave (alert, three variants) | n/a | Busy | Couldn't leave; `not_allowed` | Dimmed | S8 | F1, toast "You left the household." |
| G5, G6 | Pro search area (section of G1) and ZIP code (sheet), v2.2 | See `find-a-pro.md` §4 | | | | | |
| G4 | Fair share (section of G1) | "Nothing finished in the last 30 days yet" | Skeleton | Part of G1's error | Cached, "Last updated" | n/a | Counts |
| A1 | Account | As v1, plus a Name row (10) | As v1 | As v1 | As v1 | S8 | As v1 |
| E1 | "You're not in a household" | n/a | n/a | n/a | n/a | It is the denied state | F1 |
| U1 | "Hearthlist is being updated" | n/a | n/a | It is the error | n/a | n/a | Try again works |

## 5. First run

### 5.1 Rules

After any successful sign-in the app asks whether she belongs to a household. If not, she goes to `/app/start/` (F1), keeping her `next` (a job link from a partner, opened by someone with no household, goes to F1; settled in the P3 review, E1 is kept only for a person who is in a household but can't see that job).

- One screen to choose, one short form to finish. No carousel, no tour, no permission asks (HIG Launching, Onboarding, Privacy).
- The **display name** is asked once, in the same form as the household name or the code, so there is no extra screen: "What should we call you?" It is stored per household (`household_members.display_name`, 1 to 40, ADR §1). I folded it into the form instead of a separate step: it is one submit, nothing is asked twice (WCAG 3.3.7), and `create_household` and `redeem_invite` both take it as a parameter. If Juno finds a reason for a separate step, only the layout changes. Google sign-in may prefill the first name from the account's provider data; she can edit it.
- The person who starts a household and the person who joins see equivalent screens. Neither is called "owner" or "admin" anywhere (ADR gives the first member an internal `owner` role; it never shows).
- No tab bar. The top bar has **Log out** at the trailing edge, for someone who signed in with the wrong account.
- No alert at launch, no reminder prompt, and the install card waits for the first job (6.7).

### 5.2 Wireframes

```
F1                                    F2                                  F3
+------------------------------+      +------------------------------+    +------------------------------+
| Hearthlist            Log out|      | < Back                       |    | < Back                       |
|                              |      |                              |    |                              |
| Let's set up your home  (h1) |      | Start a household       (h1) |    | Join a household        (h1) |
| One shared job list for the  |      |                              |    |                              |
| people who live there.       |      | Household name               |    | Invite link or code          |
|                              |      | [Our home                 ]  |    | [XXXXX-XXXXX              ]  |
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

The two choices are equal-weight cards (a real fork). Each is one control, 44 px or taller, with its explanation inside its accessible name.

### 5.3 Steps

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | F1 | **Start a household** | F2, focus on the h1 |
| 2 | F2 | Edits the household name (prefilled "Our home", selected on focus; 1 to 60 characters), types her name, taps **Create household** | Busy "Creating…". The browser's time zone is sent with it (it decides what "today" means for due dates; she never sees it). On success: B1 empty state, toast "Household created.", focus on the h1 |
| 3 | F2 | Leaves a field empty | Inline error on the field, focus moves to it |
| 4 | F1 | **Join a household** | F3, focus on the code field |
| 5 | F3 | Pastes a link or types a code, adds her name, taps **Join household** | The app takes the code out of a pasted link (the text after `code=`, or the whole text), then upper-cases it, drops spaces and hyphens, and reads O as 0 and I or L as 1 (ADR §5; typing it by hand always works). On success: B1, toast "You're in. Welcome to {household}." The household's name comes with the success answer; nothing names it before she joins (ADR §5) |
| 6 | F3 | Code is bad | Inline error under the code field (12.3), focus on it, the text stays |

**One household each.** The helper under the code field says: "If you started an empty household by mistake, joining replaces it." (ADR §5: a household with only her in it and no jobs is removed when she joins another.) If her household has other people or any jobs, the answer is `already_in_household` and F3 shows a card: "You're already in a household with people or jobs in it. Leave it first if you'd like to join this one." with **Go to Household** and **Not now**. The code is kept for this session only.

**Arriving by link.** The link is `/app/join/#code=XXXXX-XXXXX`. The page reads the fragment, removes it from the address bar at once, and keeps it in `sessionStorage` (`hl.carry.invite`, ADR §5), so it never reaches a server log or a `Referer`.

| # | State | What happens |
|---|---|---|
| a | Signed in, no household | F3 with the code prefilled, focus on the name field (or on **Join household** if the name is known) |
| b | Signed in, already in a household | As "One household each" above |
| c | Signed out | F4: "You've been invited to join a household." "Log in or create an account to accept. If you're asked to confirm your email, open this link again afterwards." **Log in** and **Create account**, same weight. After auth she lands on `/app/join/` and (a) or (b) applies. If the confirmation link opens in another browser, the carried code is gone: F3 opens empty with its helper, and the original link still works. F4 names no household and no inviter before she is logged in (`auth.md` §14) |

### 5.4 Accessibility of first run

- Focus lands on each view's h1 (`tabindex="-1"`). F3 prefilled from a link: focus on the name field.
- Errors have an icon and text, are linked with `aria-describedby`, and the first is announced once.
- "What should we call you?" uses `autocomplete="nickname"`. The code field: `type="text"`, `autocapitalize="characters"`, `autocorrect="off"`, `spellcheck="false"`, paste allowed, never auto-submits.
- `document.title`: "Set up – Hearthlist", "Start a household – Hearthlist", "Join a household – Hearthlist".

## 6. B1 The Jobs board

### 6.1 Layout at 390 px

```
+--------------------------------------+
| Jobs                                 |  large title, h1
+--------------------------------------+
| [offline banner / update banner]     |
| (All) (Mine) (Unassigned) (Done)     |  filter chips, one selected
| Updated 9:41 p.m.        [Refresh]   |
|                                      |
| [ invite card / install card ]       |  only when they apply (6.7)
|                                      |
| Ready to check · 1              (h2) |  only jobs I can check
| +----------------------------------+ |
| | Replace bathroom fan filter      | |
| | Bathroom · Done Dec 8 by Sam     | |
| | [Done]                           | |
| +----------------------------------+ |
| Urgent · 1                      (h2) |
| +----------------------------------+ |
| | Drip under kitchen sink          | |
| | Kitchen · Overdue · Dec 2        | |
| | [Urgent] [Open]    (o) Nobody yet| |
| | [ Claim ]                        | |
| +----------------------------------+ |
| Soon · 2                        (h2) |
| Everything else · 4             (h2) |
|                       [ + Add job ]  |  labelled button above the tab bar
+--------------------------------------+
| [ Jobs ]  [ Household ]  [ Account ] |
+--------------------------------------+
```

### 6.2 Grouping and sorting

The band comes from the database: the `chore_board` view returns `urgency_band` (`urgent`, `soon` or none), `urgency_rank` and `is_overdue`, and never the score (ADR §3). The browser shows the word, never a number. Groups, in order, each an `h2` with a real count:

1. **Ready to check**: Done jobs where the row's `can_check` is true (she is a member and did not finish it herself). Oldest first. Hidden if none.
2. **Urgent**, 3. **Soon**, 4. **Everything else**: active jobs (Open, In progress, Reopened, Needs a pro) by `urgency_rank`, then due date (no date last), then created time. Same order as the ADR's board order.

A Done job she finished herself is not on All (she can't check it); it lives in the Done filter, so nobody sees a pile of jobs they can do nothing about. "Today" and "overdue" use the household's time zone (the view's `is_overdue`, and the same rule for "Due today" and "Due tomorrow"), not the phone's.

A job with no band shows no band chip. A band is never the only cue (icon plus word).

### 6.3 Filters

| Filter | Shows |
|---|---|
| All | Ready to check, then every active job |
| Mine | Active jobs where I am the assignee |
| Unassigned | Active jobs with no assignee |
| Done | Done and Checked jobs finished in the last 30 days, newest first, "Done by {Name}" and the date. No groups. Removed jobs never appear |

Default All, remembered for the session only. `role="radiogroup"` with `aria-label="Show"`, each chip `role="radio"`, arrow keys inside, 44 px high, wrapping at 320 px or 200 % text. After a change a polite "Showing 3 jobs." Focus stays on the chip.

### 6.4 The card

| Part | Content |
|---|---|
| Title | Up to 2 lines then an ellipsis (3 at large text); it is the link to B4 and its hit area covers the card |
| Meta line | Room (if any), a dot, then the due text: "Due today", "Due tomorrow", "Due Dec 12", "Overdue · Dec 2", or nothing. Overdue has an icon and the word. Tabular numerals |
| Chips | Band chip (Urgent or Soon, icon plus text) if any, then the status chip (always, icon plus text) |
| Assignee | Initials circle (`aria-hidden`) and first name; or a dashed circle and "Nobody yet" |
| Quick action | **Claim** on a job nobody has (any member); **Mark done** on an active job that is mine. Nothing else on the card: tap it |
| Photo marker | "Photo" icon and word if the job has photos. No thumbnails on the list in v2 (photos load on the detail screen only, ADR §6) |
| Pro marker (v2.2) | "Pro saved" icon and words if the job has a saved pro, next to the Photo marker. **No name** on the board (ADR 0006 §3: Google's terms forbid storing it, and the list costs no Google call) |

Accessible name of the title link: "{title}, {room}, {due text}, {band}, {status}, {assignee}", plus ", pro saved" when it applies (v2.2). Quick buttons: "Claim: {title}", "Mark done: {title}".

**No swipe in v2.** If it is added later, it only repeats a visible button (WCAG 2.5.7, HIG).

### 6.5 States

| State | What she sees |
|---|---|
| Loading | Large title, filters, three skeleton cards for up to 1 s. Polite "Loading jobs…" after 1 s |
| Empty, no jobs | Warm card (12.4), **Add job**, and three idea chips that open B2 with the title filled: "Replace HVAC filter", "Test smoke alarms", "Clean gutters", under "Ideas to start" (examples, not data) |
| Empty, a filter has nothing | A short line under the chips (12.4) |
| All caught up | Jobs exist but none are active: "All caught up." with a link to the Done filter |
| Error | In the list's place: "Couldn't load the board. Check your connection and try again." **Try again** |
| Updating | U1 in the list's place |
| Offline | Banner with the one line (11), "Last updated {time}", change buttons dimmed |
| Permission denied | Not a member: E1. Session ended: S8 |
| Update ready | v1 banner: "A new version is ready." **Reload** |

### 6.6 Freshness

No live updates in v2 (ADR §7). The board refetches on load, when the app returns to the foreground (`visibilitychange`), on coming back online, and after every action. A visible **Refresh** button does the same; pull-to-refresh, if added, never replaces it. A refresh that changes nothing says nothing. A card under a finger stays put until the pointer is released.

### 6.7 Cards above the list

One at a time, none on the empty first-run board:

1. **Invite card.** When the household has one member and at least one job: "Jobs are easier to share. Invite someone you live with." **Invite someone** (opens G2) and a quiet **Not now** that hides it for 30 days on this device.
2. **Install card.** As `app-shell.md` §6, moved here from Home, after the household has a job. Never offline, never in the installed app.

### 6.8 The Add job button

A labelled pill, "+ Add job", 44 px tall at least, trailing edge, above the tab bar and safe area. It is the screen's one primary action; while the empty-board card (6.5) is showing, the pill is hidden so there is one **Add job**, the card's. In the DOM it follows the filter chips and comes before the list. The list has `padding-bottom` and `scroll-padding-bottom` for it and the tab bar, so a focused card is never covered (WCAG 2.4.11). At 200 % text the label may wrap.

## 7. B2 Add a job

### 7.1 Sheet

A bottom sheet over B1: grabber, **Cancel** (leading) and the title "Add a job" in the top bar, and **Save** as a full-width button in a footer pinned to the bottom of the sheet (v2.1, owner request: the primary action is reachable without scrolling back up). Swipe down equals Cancel. Opens medium; grows when "More details" opens.

```
+--------------------------------------+
| Cancel        Add a job              |
|--------------------------------------|
| What needs doing?                    |
| [ Fix the dripping faucet          ] |  focused on open
|                                      |
| [ Take photo ] [ Choose photo ]      |  optional
|                                      |
| Who's on it?                         |
| (o) Open to anyone  ( ) Me  ( ) Sam  |
|                                      |
| > More details                       |
|   Room        [ Kitchen            ] |
|   Category    [ Other             v] |
|   How serious [ Normal            v] |
|   Due date    [ mm/dd/yyyy         ] |
|   Repeat      [ Doesn't repeat    v] |
|   Notes       [                    ] |
|--------------------------------------|
| [              Save               ] |  footer, pinned
+--------------------------------------+
```

**The minimum is a title.** Open, type, **Save**: three taps and a few words, well under 10 seconds.

### 7.2 Fields

Limits are from ADR §1.

| Field | Control | Required | Default | Notes |
|---|---|---|---|---|
| Title | Text, "What needs doing?" | Yes | empty, focused | 1 to 120 characters; trimmed; Enter submits |
| Photo (before) | **Take photo** (file input with `capture="environment"`) and **Choose photo** (file input without `capture`, so the library opens) | No | none | `accept="image/*"`. No permission pre-prompt (HIG Privacy). It is resized and re-encoded in the browser (EXIF dropped, ADR §6). Preview via a `blob:` URL with **Replace** and **Remove** |
| Who's on it? | Radio group | No | **Open to anyone** | Open to anyone, Me, then each other member. When a member other than her is picked, a line: "It will show on {Name}'s list." |
| Room | Text with suggestions (`<datalist>`) | No | empty | Free text up to 40 (ADR §1). Suggestions: Kitchen, Bathroom, Bedroom, Living room, Laundry, Basement, Attic, Garage, Yard, Outside, Whole home |
| Category | Select, grouped | No | **Other** | 7.3 |
| How serious is it? | Select | No | **Normal** | Minor, Normal, Serious (`low`, `normal`, `high`). Under Category |
| Due date | Native date input | No | none | A past date is allowed; it shows Overdue. A **Clear** text button |
| Repeat | Select | No | Doesn't repeat | 7.4. Needs a due date |
| Notes | Multi-line | No | empty | Up to 1000 characters |

Nothing is asked twice (WCAG 3.3.7). The sheet remembers nothing between openings.

**Open is the default** so nobody gets a job by accident; one tap on the card claims it. Only the person who added a job, or the person who has it, can later give it to someone else (ADR §2).

### 7.3 Categories

Keys from ADR §1; labels are mine. The select has three groups so the meaning of "safety" is visible. The first two groups are the ones the urgency score uses.

| Group | Key | Label |
|---|---|---|
| Safety first | `gas` | Gas smell or leak |
| | `electrical_hazard` | Electrical hazard |
| | `water_leak_active` | Water leaking now |
| | `smoke_co_detector` | Smoke or CO alarm |
| | `broken_lock` | Lock that won't secure |
| Can spread damage | `leak` | Slow leak or drip |
| | `roof` | Roof |
| | `gutter` | Gutters |
| | `mold` | Mold |
| Everyday | `plumbing` | Plumbing |
| | `electrical` | Electrical |
| | `appliance` | Appliance |
| | `heating_cooling` | Heating and cooling |
| | `walls_paint` | Walls and paint |
| | `floors` | Floors |
| | `doors_windows` | Doors and windows |
| | `yard_garden` | Yard and garden |
| | `cleaning` | Cleaning |
| | `pests` | Pests |
| | `other` (default) | Other |

When a Safety first category is picked, a calm note appears under it (`role="note"`, not an alert): "If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board." It sits next to **How serious is it?**, which is where a safety job becomes Urgent (7.5).

### 7.4 Repeat

| Label | Stored (`repeat_unit`, `repeat_every`) |
|---|---|
| Doesn't repeat | none |
| Every day | `day`, 1 |
| Every week | `week`, 1 |
| Every 2 weeks | `week`, 2 |
| Every month | `month`, 1 |
| Every 3 months | `month`, 3 |
| Every 6 months | `month`, 6 |
| Every year | `month`, 12 |

(ADR §10 Q6: any `month` 1 to 12, `week` 1 to 52, `day` 1 to 365, so these are all allowed.) A repeat needs a due date; without one the error "Pick a due date so we know when to repeat it." opens the section.

**Monthly drift.** Month steps use database date arithmetic, so a series that starts on the 31st falls on the 28th after February and stays there (ADR §1). When the repeat is in months and the due day is the 29th, 30th or 31st, a note shows under Repeat: "Short months move this earlier. A job due on the 31st lands on the 28th after February and stays there." (no fix is offered in v2).

**When the next one appears.** When a repeating job is marked done (not when it is checked), the next one is created, due after today in the household's time zone (a long-lapsed series skips dates already past), with the same assignee if still a member (ADR §4). Removing a job stops its repeats. The detail screen says so (8.5).

### 7.5 Urgency floors (my answer to Theo)

I agree with both floors in ADR §3: a safety category is at least **Soon**, and safety plus **Serious** is **Urgent**. Without them a new gas job would show no band, which would be wrong. Two consequences for the UI, both built into this spec:

- A new safety job shows **Soon** until it is overdue or marked Serious. So **How serious is it?** sits right under Category, always visible when More details is open, and the emergency note sits beside it.
- The word "Soon" on a gas leak must not suggest it can wait: the note says to call first, and the band chip is only a sort order, not advice. Copy never explains the band.

I keep the severity question optional and neutral ("Minor, Normal, Serious") so it doesn't become something two people argue about.

### 7.6 Steps

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | B1 | **Add job** (or an idea chip) | B2 opens, title focused (prefilled for an idea chip) |
| 2 | B2 | Types a title, **Save** | Busy; the sheet closes; toast "Added: {title}."; the card appears in its group; focus returns to **Add job** |
| 3 | B2 | **Cancel** with nothing entered | Closes |
| 4 | B2 | **Cancel** or swipe with a title, photo or other entry | Action sheet "Discard this job?" with **Discard job** (destructive) and **Keep editing** |

**Saving with a photo** (ADR §6): prepare the image, create the job (the browser supplies the job's id, so a double tap can't add two), upload the photo, attach it. If the job exists but the upload fails, the sheet still closes and the toast says "Added: {title}. The photo didn't upload." with **Try again** (the photo is still in memory); otherwise the detail screen offers **Add a before photo**. Nothing she typed is lost.

### 7.7 States

| State | What she sees |
|---|---|
| Empty | The form, title focused |
| Loading | **Save** busy "Saving…", `aria-busy` on the form |
| Error: no title | Inline under the field, focus on it |
| Error: repeat without a date | Inline under Due date, disclosure opens, focus there |
| Error: couldn't save | Banner at the top of the sheet, draft kept |
| Error: `limit_reached` | "This household has the most open jobs it can hold. Finish or remove some, then add more." |
| Error: photo can't be prepared | Under the photo row |
| Updating | U1 card in the sheet; draft kept |
| Offline | **Save** dimmed (`aria-disabled`) with the one line (11). The photo buttons still work |
| Permission denied | Camera blocked: 12.5. Session ended: S8, draft kept if possible |
| Success | Sheet closes, toast, card in place |

## 8. B4 Job detail

### 8.1 Layout at 390 px

```
+--------------------------------------+
| < Jobs                          More |  More = action sheet, only if it has items
| Drip under kitchen sink              |  h1
+--------------------------------------+
| [Urgent] [Open]                      |
| Nobody has this yet.                 |
|                                      |
| [ Claim ]                            |  the one primary action, if any
| Assign to...                         |  secondary, text buttons, 44 px
|                                      |
| Details                         (h2) |
| Room        Kitchen                  |
| Category    Water leaking now        |
| Due         Overdue · Dec 2          |
| Repeats     Every 3 months           |
| Added by    Sam, Dec 1               |
| Notes       ...                      |
|                                      |
| Photos                          (h2) |
| Before   [ photo, tap to enlarge ]   |
| After    appears when it's done      |
|                                      |
| History                         (h2) |
| Sam added this job. Dec 1, 8:12 p.m. |
+--------------------------------------+
| [ Jobs ]  [ Household ]  [ Account ] |
+--------------------------------------+
```

The primary action sits in the content near the top, not in a sticky bar, so it never fights the tab bar or the keyboard. A person with no allowed action sees none and no placeholder button.

**v2.2:** when the job is Needs a pro, a **Needs a pro** card sits under the status line with the one button **Find pros nearby**. When a pro is saved, the **Pro** card (`find-a-pro.md` §8) sits in the same place, above Details, with Call, Text, Website, **Change pro** (only in Needs a pro) and **Remove pro**.

### 8.2 What each person can do, by status

Actors: **Creator** (`created_by`), **Assignee**, **Any member**, and for checking, **a checker** (any member except the one who finished the job, `can_check`). Rules are ADR §2 and §10, one RPC per action. First names only.

| Status | Primary | Other buttons | In More |
|---|---|---|---|
| **Open, nobody on it** | **Claim** (any member) | **Mark done** (any member, B5; the person becomes the assignee). **Assign to…** (creator) | Edit (creator), Needs a pro (any member), Remove from board (creator) |
| **Open or Reopened, assigned to me** | **Mark done** (B5) | **I'm on it** (starts it), **Hand back**, **Assign to…** (the assignee may assign) | Edit, Needs a pro; Remove if I am also the creator |
| **In progress, mine** | **Mark done** | **Hand back**, **Assign to…** | As above |
| **Assigned to someone else** | none | **Assign to…** if I am the creator | Needs a pro (any member); Edit and Remove if I am the creator |
| **Done** | For a checker: **Looks good** | For a checker: **Reopen** (B6). The person who finished it sees "Someone else in the household can check this off." and no button | none |
| **Checked** | none | none | none |
| **Needs a pro** | **Find pros nearby** (any member; v2.2, `find-a-pro.md`), or **Change pro** if one is saved | **I'll handle it** (any member, if nobody has it: it takes the job on). **Assign to…** (creator or the assignee; "Nobody" puts it back to Open). **Mark done** (the assignee, or anyone if nobody has it) | Remove from board (creator) |
| **Removed** | The page says "This job was removed." with **Back to jobs** | | |

Consequences I designed around:

- **Mark done goes from any active job** (ADR §2). **I'm on it** is optional and exists only for a job that is assigned or reopened.
- **Only the assignee finishes an assigned job.** A partner who wants to help uses **Assign to…** (as creator) or asks for it to be handed back. This is stricter than I first drew it, and it is the ADR's rule; it also means credit in fair share always goes to the person who had the job.
- **Checking never needs the creator.** A creator's own finished job waits for their partner like any other. Only in a one-member household is a job Checked at once, because nobody else exists (ADR §10 Q1); the toast is still the normal "done" toast and History shows both lines.
- **Done only moves forward.** There is no "Not done yet". Because a mis-tap on **Mark done** can't be taken back by the person who tapped it, B5 needs a deliberate photo, which already makes it hard to do by accident. If a checker thinks it isn't finished, **Reopen** with a reason does it (B6).
- **Checked and Removed are final in v2** (ADR §2 and §10 Q4). A mis-tap on **Looks good** can't be undone, so the button's label is plain and the toast says what happened.
- **Hand back** needs no reason. The assignee can always give a job back without explaining.
- **Edit** (title, room, category, severity, due date, repeat, notes) is allowed to the creator and the assignee. It reuses B2 with **Cancel** and **Save**, titled "Edit job". It never changes status or people.
- **Fairness on checking.** Nobody checks their own work, and nobody's checking power depends on who added the job, so a travelling partner never stalls the board. Wording stays neutral ("can check this off", never "waiting for approval"). Repeats and fair share don't wait for checking either (ADR §3, §4).

### 8.3 Photos

- **Before** and **After**, each a box that opens B10. Photos load only here, by downloading from the member's own session and showing a local object URL (ADR §6); no photo address ever appears on the page. Loading: skeleton. A failed load: "Couldn't load this photo." with **Try again**. Offline or not yet cached: "Photos need a connection." (not cached in v2).
- With no before photo, any member can **Add a before photo** (Take photo or Choose photo) while the job is active (ADR §2, `add_chore_photo`). Photos can't be removed or replaced after upload in v2 (no delete or update, ADR §6); the picker's **Remove** only works before saving. A job can hold 10 photos at most (`limit_reached`).
- After photo: "The after photo appears when the job is done." until then. The completion note, if any, is its caption.
- Alt text from context (`accessibility-wcag22`): "Before photo for: {title}, added by {Name}, Dec 1." and "After photo for: {title}, by {Name}, Dec 8."
- The line "Only people in your household can see these photos." may appear under the Photos heading **only after Vera confirms the storage policies** (`content-integrity`).

### 8.4 B5 Mark done (sheet)

Title "Mark done", job title under it. **Cancel** and **Mark done** (prominent).

```
+--------------------------------------+
| Cancel          Mark done            |
|--------------------------------------|
| Drip under kitchen sink              |
| After photo (required)               |
| A photo lets everyone see it's done, |
| so nobody has to ask.                |
| [ Take photo ] [ Choose photo ]      |
| Note (optional)                      |
| [                                  ] |
|--------------------------------------|
| [            Mark done            ] |  footer, pinned
+--------------------------------------+
```

| # | User action | System response |
|---|---|---|
| 1 | **Mark done** with no photo | Inline error under the photo row, focus on **Take photo**; the job is unchanged |
| 2 | Adds a photo, **Mark done** | Busy "Uploading photo…"; upload, then the done step with the note (up to 500 characters). Success: sheet closes, toast "{title}: done. That's one less thing.", focus on the status chip (B4) or the next card (B1) |
| 3 | Upload fails | Sheet stays, photo and note kept: "The photo didn't upload, so the job isn't marked done yet. Check your connection and try again." **Try again** |
| 4 | `photo_missing` | "The photo didn't arrive. Add it again, then try once more." Same sheet |
| 5 | `bad_state` | "This job changed while you were looking. Here's the latest." Sheet closes, B4 refreshes |

The first time a person opens this sheet, a tip shows once: "Tip: a clear photo of the finished job is all anyone needs." (remembered per device).

**Cancel with a photo or note chosen** asks first, the same alert as Edit (12.5): "Discard your changes?", **Discard changes**, **Keep editing**. With nothing entered it closes at once.

### 8.5 Repeat, notes and History on the detail screen

- **Repeats** row: "Every 3 months. The next one is added when this one is marked done." After it is done and the next exists: "Next: {Dec 19}", a link to it.
- **History** lists the job's events, newest first, from `chore_events` (ADR §10 Q5). Each line is a name and a fact, plus the date and time. There is no free text in events.

| Event | Line |
|---|---|
| `created` | {Name} added this job. · with an assignee: {Name} added this job for {Name2}. · for themselves: {Name} added this job and took it. |
| `claimed` | {Name} claimed it. |
| `assigned` | {Name} assigned it to {Name2}. |
| `unassigned` | {Name} handed it back. |
| `started` | {Name} started it. |
| `done` | {Name} marked it done, with a photo. |
| `verified` | {Name} checked it off. |
| `reopened` | {Name} reopened it. (the latest reopening also shows its reason underneath: "{reason}") |
| `needs_pro` | {Name} marked it Needs a pro. |
| `pro_saved` (v2.2) | {Name} saved a pro for this job. (a change is also a save; the event holds no business name, ADR 0006 §4) |
| `pro_removed` (v2.2) | {Name} removed the saved pro. |
| `cancelled` | {Name} removed it from the board. (only on the removed page) |

Edits and photo additions are not events, so History doesn't show them. The person's own lines say "You". Dates in the locale, `<time datetime>`. The reopen reason is plain text, never HTML. A member who left shows as "A former member". History is neutral about assignment: it says what happened and never who "dumped" a job.

### 8.6 B6 Reopen (sheet)

For any checker (any member except the one who finished it), from Done. Reopening is where partners can feel blamed, so it asks "What still needs doing?", not "what went wrong". Title "Reopen this job"; **Cancel** and **Reopen** (prominent); required multi-line reason, up to 300 characters; three fill-in chips (Not finished yet, Needs another look, It came back) that put their text in the field. Helper: "A short note is plenty. It shows on the job." Empty reason: "Add a short note so the next person knows what's left." Result: status Reopened, the assignee stays, the photos stay, a note at the top of B4: "Reopened by {Name}: "{reason}"", toast "Reopened. The note is on the job." Nothing says "notified" or "told": there are no notifications in v2. The assignee finds it on **Mine**.

### 8.7 B7 Assign (sheet)

Title "Assign this job". A list of buttons, "Me" first, then others alphabetical, plus **Nobody (open to anyone)** if it has an assignee. Tapping one assigns at once (busy on that row, then closes). **Cancel** in the toolbar. Toasts: "On your list: {title}." (me), "Assigned to {Name}.", "Handed back to the board." Shown only to the creator or the assignee.

### 8.8 B9 Remove from board (alert)

Rare, and final in v2 (ADR §2), so an alert (HIG Alerts), for the creator only. Title **Remove this job?**; body "It leaves the board for everyone." plus, if it repeats, "It also stops the repeats."; buttons **Remove job** (destructive) and **Keep job** (focused). Then B1 and the toast "Removed from the board." Photos stay with the job as history (ADR §6). The words "Remove" and "board" avoid "Delete" (nothing is deleted) and **Cancel** (it would collide with the sheets' Cancel).

### 8.9 B10 Photo viewer

A `<dialog>` with the photo fit to the screen, a 44 px **Close** button, Escape closes, focus returns to the photo button. Pinch zoom is the browser's. The caption is the note. **Before** and **After** are separate buttons; no swipe gallery.

### 8.10 States

| State | What she sees |
|---|---|
| Loading | Title from the card if she tapped it, skeleton for the rest |
| Error | "Couldn't load this job. Check your connection and try again." **Try again** |
| Offline | Text from cache with "Last updated {time}"; photos "Photos need a connection."; buttons dimmed with the one line |
| Permission denied | Not a member: E1. Job removed, or `not_found`: "This job was removed." Session ended: S8 |
| Job changed meanwhile (`bad_state`) | "This job changed while you were looking. Here's the latest." The screen refreshes, focus on the status chip |
| Not allowed (`not_allowed`) | The matching line in 12.11. The screen refreshes |
| Updating | U1 |
| Success | Status chip and buttons update, toast |

## 9. Household

### 9.1 G1 layout at 390 px

```
+--------------------------------------+
| Household                            |  h1
+--------------------------------------+
| Our home                         (h2)|  household name, read-only in v2
| Members                          (h2)|
| (S) Sam (you)                        |
| (R) Ryan                             |
| [ Invite someone ]                   |  one primary action
| Invite waiting                   (h2)|  only if one exists
| Made Dec 9 · expires Dec 16          |
|    [ Make a new invite ] [ Cancel ] |
| Finished in the last 30 days     (h2)|
| Sam    5 jobs                        |
| Ryan   3 jobs                        |
| Counts jobs marked done. Jobs come   |
| in all sizes, so this isn't a score. |
| Pro search area                  (h2)|  v2.2
| ZIP code            33701   [ Edit ] |
| [ Leave household ]                  |  plain row, error-colour text and icon
+--------------------------------------+
```

**v2.2 Pro search area:** one ZIP for the household, any member may add or edit it, used only to search Google for local businesses (`find-a-pro.md` §5). It sits above Leave household. There is no member removal in v2: nobody can remove another member. Renaming the household is not in v2 either (`[Q7]`).

### 9.2 Members

Each row: initials circle (decorative), first name, "(you)" on her own row. No role, no "owner", no join date. The person first, then others alphabetical. A household holds up to 8 people (ADR §1).

### 9.3 Invite someone (G2)

No email is sent in v2. The code and link are shared by any messenger.

| # | User action | System response |
|---|---|---|
| 1 | **Invite someone** (G1, or the invite card) | The sheet opens at once with "Making your invite…" and one invite is created (ADR §5) |
| 2 | — | The sheet shows the link, the code as `XXXXX-XXXXX`, **Copy link**, **Copy code**, and **Share…** if `navigator.share` exists |
| 3 | **Copy link** or **Copy code** | The clipboard is written inside the tap. Polite status "Link copied." or "Code copied." If the clipboard is blocked: "Couldn't copy. Press and hold the link to copy it." (the text is selectable) |
| 4 | **Share…** | `navigator.share({ title, text, url })` with the text in 12.9. If she cancels (AbortError) nothing shows. Where `navigator.share` doesn't exist the button isn't rendered, so there is no dead button |
| 5 | **Close** | Focus returns to **Invite someone**; G1 shows the waiting invite |

Rules (ADR §5):
- **One live invite at a time.** Making a new one revokes the old. The sheet says so: "Making a new invite stops the old one working."
- **The code is shown once.** Only a hash is kept, so G1's waiting row shows dates, **Make a new invite** and **Cancel invite**, never the code. The sheet says: "For safety, the code is only shown now. Need it again? Make a new invite."
- **Cancel invite** needs no alert (easy to redo): toast "Invite cancelled."
- The code works for one person for 7 days. Up to 10 invites a day, and not when the household has 8 people: `limit_reached` and `household_full` have their own copy (12.9).
- Wording is "someone you live with", never "your partner".
- Anyone with the link or code can join, so the sheet says: "Anyone with this link or code can join. Send it only to the person you mean."

### 9.4 Fair share (G4)

A neutral count of jobs finished by each current member in the last 30 days (the `household_fair_share` view, ADR §3: status Done or Checked, completed by them, a reopened job stops counting). It lets two people see the load; it is not for judging anyone.

- One row per member: "{Name}  {n} jobs" or "1 job", same size and colour for everyone. **The order is fixed**: her first, then others alphabetical. Never sorted by count; no rank, percentage, "most" or "least", bar, trophy, "ahead" or "behind", goal or total.
- The honest line under it: "Counts jobs marked done. Jobs come in all sizes, so this isn't a score."
- Zero is "0 jobs", no special styling and no message.
- Empty (no one finished anything): "Nothing finished in the last 30 days yet. Finished jobs show up here."
- A member who left isn't listed. Screen readers hear "Sam, 5 jobs."

### 9.5 Leave the household (G3)

The **Leave household** row is plain, at the bottom, error-colour text with an icon. Uncommon and not undoable without a new invite, so an alert (HIG Alerts). Three cases (ADR §5):

| Case | Alert |
|---|---|
| Others remain | **Leave this household?** "You'll lose access to its jobs and photos. Jobs assigned to you go back to the board. To come back, you'll need a new invite." **Leave household** (destructive), **Stay** (focused) |
| She is the only member and there are no jobs at all | **Delete this household?** "You're the only member and there are no jobs yet. Leaving closes this household." **Delete household** (destructive), **Cancel** (focused) |
| She is the only member and the household has jobs | An informational alert: **This household can't be closed yet** "You're the only member, and it still has jobs. Deleting a household isn't available yet." **Got it**. (ADR: `not_allowed`.) The client counts the household's jobs first, so it never sends a request that will fail |

After confirming: busy, then F1 with the toast "You left the household." (or "Household deleted."), focus on the h1. A partner who stays sees her disappear on their next refresh; her jobs are back on the board.

### 9.6 States

| State | What she sees |
|---|---|
| Empty (alone) | Her row only, then "It's just you for now. Invite someone you live with and the list is shared." with **Invite someone** |
| Loading | Skeleton rows |
| Error | "Couldn't load your household. Check your connection and try again." **Try again** |
| Updating | U1 |
| Offline | Banner with the one line; members and fair share from cache with "Last updated"; **Invite someone**, **Cancel invite** and **Leave household** dimmed |
| Permission denied | Not a member: E1. Session ended: S8 |
| Success | The lists |

## 10. A1 Account (changes from v1)

Unchanged: Email row, This device (Install), Learn more, **Log out**, help line, placeholders. Added, when she is in a household: a **Name** row in "You" showing the display name with an **Edit** button, which opens a small sheet ("Your name", field "What should we call you?", **Cancel** and **Save**). It calls `set_display_name` (ADR §5), so a typo is fixable. Nothing else: no link to the console, no role. The v1 Home text "What's here today / Not here yet" goes with Home.

## 11. Offline: read from cache, writes disabled

ADR §7: no outbox in v2. The one plain line, shown wherever a change is blocked:

**"You're offline. You can look, but changes need a connection."**

| Part | Behaviour |
|---|---|
| Reading | B1, B4 (text), G1 and A1 open from the last good copy (stored in `localStorage` under the user's id, no photos) with the banner and "Last updated {time}". A fresh install with nothing saved shows F1 or N1's offline wording |
| Photos | Boxes say "Photos need a connection." |
| Change buttons | Dimmed and marked `aria-disabled="true"`, **not** removed and not the `disabled` attribute, so keyboard and screen-reader users can still reach them. They are described by the banner line (`aria-describedby`), and activating one does nothing but announce the line politely. This keeps the design rule that nothing is silently dead and nothing looks tappable and fails |
| In a sheet | The sheet stays open, keeps what she typed and any photo she picked, and shows the line at the top. **Save** is dimmed the same way |
| A write fails mid-flight | The form keeps its content; the error says what failed with **Try again** |
| Coming back | "You're back online." once; the board refetches; dimmed buttons come back |
| Never | A "Saved" or "Added" message for something that has not reached the server. No hidden queue. No "will sync later" text |

### 11.1 Answers to Sable's open items (settled 2026-12-09)

**a. Reason lines (`span.btn__why`) under dimmed write controls.** Short, kind, one next step. Offline set:

| Control | Reason line |
|---|---|
| Add job | Back online to add jobs. |
| Save (Add, Edit) | Back online to save. |
| Claim · I'll handle it | Back online to claim this. |
| Mark done | Back online to mark this done. |
| I'm on it · Hand back · Assign to… | Back online to change who has this. |
| Looks good | Back online to check this off. |
| Reopen | Back online to reopen this. |
| Needs a pro (More) | Back online to change this job. |
| Edit job | Back online to edit this. |
| Add a before photo | Back online to add a photo. |
| Remove job | Back online to remove this. |
| Invite someone · Make a new invite | Back online to make an invite. |
| Cancel invite | Back online to cancel this invite. |
| Leave household | Back online to leave. |
| Search · Search again · Mark and find pros (v2.2) | Back online to search. |
| Save to this job · Change pro · Remove pro (v2.2) | Back online to save this pro. · Back online to change the pro. · Back online to remove the pro. |
| Add ZIP code · Edit (ZIP) · Remove ZIP code (v2.2) | Back online to change the ZIP code. |
| Only mark it (v2.2) | Back online to change this job. |
| Create household · Join household | Back online to set this up. |
| Edit name | Back online to change your name. |

Copy link and Copy code are not writes and stay enabled offline. The reason is also in the control's `aria-describedby`, and activating a dimmed control announces it politely. "Being updated" set: every write control uses one line, "Not ready yet. Try again in a little while."

**b. "Being updated".** Banner (when the screen still has content to show): "This part is being updated. Try again in a little while." (Sable's wording; I adopt it). When there is nothing to show, the U1 card in 12.12 replaces the screen; its body now reads "This part is being updated. Nothing you did caused it. Try again in a little while."

**c. Add is a sheet**, not a full screen (HIG: a brief, occasional focused task; Cancel and Save; it keeps the board visible and the title field one tap from open). It grows to full height only when More details is open. A full screen would hide the board and add a back step.

**d. The invite code is never shown again.** Only its hash is kept (ADR §5). The waiting-invite row on Household shows dates and two buttons: **Make a new invite** (revokes the old one and shows the new code once, same sheet) and **Cancel invite**. The sheet says "For safety, the code is only shown now. Need it again? Make a new invite."

**e. "2 changes waiting" is dropped.** There is no outbox (ADR §7), so nothing waits. The offline banner body is the one line in 12.1; its meta line (`p.banner__meta`) shows "Last updated {time}". Also remove two tags from `.tag`'s examples: **Waiting to sync** (nothing syncs later) and **Owner** (no role is shown, 15).

**f. Fair share has no bars.** A bar next to a count invites comparison between people. Rows are name and count only (9.4). If Sable wants a visual, it is the same size for everyone and carries no scale; my recommendation is none.

## 12. Copy deck (every string)

Sentence case. "Job", never "task" or "chore". "Household" for the tab and the thing; "your household" only in sentences. First names only. Straight apostrophes. No exclamation marks, no "Oops", no "Error". Nothing says notified, reminded, vetted or booked, because none of that exists in v2.

### 12.1 Common

| Where | Text |
|---|---|
| Tabs | Jobs · Household · Account |
| Buttons | Cancel · Save · Close · Try again · Refresh · Not now · Reload · Got it (information alerts only) |
| **Offline line** (banner, dimmed buttons, sheets) | You're offline. You can look, but changes need a connection. |
| Back online (status) | You're back online. |
| Updated | Updated {time} · Last updated {time} (offline) |
| Update banner | A new version is ready. · Reload |
| Session ended | S8 as in `auth.md` §9 |
| Generic can't save | Couldn't save. Check your connection and try again. |
| Generic can't load | Couldn't load this. Check your connection and try again. |
| Missing name | Someone |
| Former member | A former member |

### 12.2 First run (F1 to F4, E1)

| Element | Text |
|---|---|
| F1 h1 / lede | Let's set up your home · One shared job list for the people who live there. |
| F1 cards | **Start a household** / Make a new job list. Just give it a name. · **Join a household** / Use an invite link or code from someone you live with. |
| F1 top button | Log out |
| F1 loading (sr) | Checking your household… |
| F1 error | Couldn't check your household. Check your connection and try again. · Try again |
| F2 h1 | Start a household |
| F2 labels | Household name · What should we call you? |
| F2 default / hint | Our home · Your first name is fine. Everyone in the household sees it. |
| F2 button / busy | Create household · Creating… |
| F2 errors | Add a name for your household. · Add the name we should show to the others. |
| F2 can't create | Couldn't create your household. Check your connection and try again. |
| F2 toast | Household created. |
| F3 h1 | Join a household |
| F3 label / hint | Invite link or code · Paste the link, or type the code you were sent. |
| F3 replace note | If you started an empty household by mistake, joining replaces it. |
| F3 button / busy | Join household · Joining… |
| F3 empty error | Paste the link or type the code. |
| F3 toast | You're in. Welcome to {household}. |
| F3 already-in card | You're already in a household with people or jobs in it. Leave it first if you'd like to join this one. · Go to Household · Not now |
| F4 h1 / body | You've been invited to join a household · Log in or create an account to accept. If you're asked to confirm your email, open this link again afterwards. |
| F4 buttons | Log in · Create account |
| F4 no code | This link is missing its code. Use Join a household and type the code instead. · Go to Join a household |
| E1 | You're not in a household · You may have left it, or this link is for a different one. You can start a new household or join one with an invite. · Set up a household |

### 12.3 Invite errors (under the code field; `role="alert"` once; focus on the field)

ADR §5 gives one `invalid_code` answer for no match, expired, used or revoked, so there is one message and it reveals nothing about the household or inviter. This closes Q5.

| Code | Text |
|---|---|
| `invalid_code` | That code didn't work. It may have expired or been used already. Check it, or ask for a new invite. |
| `too_many_attempts` | Too many tries. Wait about 15 minutes, then try again. |
| `already_in_household` | See the card in 12.2 |
| `household_full` | This household is full, so it can't take anyone else yet. |
| `bad_input` (name) | Add the name we should show to the others. |
| Couldn't check | Couldn't check that invite. Check your connection and try again. |

### 12.4 Jobs board (B1)

| Element | Text |
|---|---|
| Title / filter label (sr) | Jobs · Show |
| Filters | All · Mine · Unassigned · Done |
| Filter result | Showing {n} jobs. · Showing 1 job. |
| Headings | Ready to check · Urgent · Soon · Everything else (each with " · {n}") |
| Empty | Nothing on the list yet. · Every home has a list. Add the first thing on your mind. It only needs a name. · Add job |
| Ideas | Ideas to start · Replace HVAC filter · Test smoke alarms · Clean gutters |
| Empty, Mine | Nothing on your list. Take one from Unassigned, or enjoy the quiet. |
| Empty, Unassigned | Every job has someone on it. |
| Empty, Done | Nothing finished yet. Finished jobs show up here for 30 days. |
| All caught up | All caught up. Nothing is waiting. |
| Card | {Name} · Nobody yet · Due today · Due tomorrow · Due {Dec 12} · Overdue · {Dec 2} · Done {Dec 8} by {Name} · Checked {Dec 9} · Photo · Pro saved (v2.2) |
| Quick actions | Claim · Mark done |
| Chips | Urgent · Soon · Open · In progress · Done · Checked · Reopened · Needs a pro |
| Invite card | Jobs are easier to share. Invite someone you live with. · Invite someone · Not now |
| Loading (sr) / error | Loading jobs… · Couldn't load the board. Check your connection and try again. · Try again |

Toasts

| Event | Text |
|---|---|
| Added | Added: {title}. |
| Added, photo failed | Added: {title}. The photo didn't upload. · Try again |
| Claimed (self) | On your list: {title}. |
| Assigned to another | Assigned to {Name}. |
| Handed back | Handed back to the board. |
| Started | Marked as in progress. |
| Done | {title}: done. That's one less thing. |
| Checked | {title} is checked off. |
| Reopened | Reopened. The note is on the job. |
| Needs a pro | Marked as Needs a pro. |
| Handled | On your list: {title}. |
| Removed | Removed from the board. |
| Edit saved | Saved. |
| Before photo added | Photo added. |

### 12.5 Add and edit a job (B2, B3)

| Element | Text |
|---|---|
| Titles / buttons | Add a job · Edit job · Cancel · Save · Saving… |
| Title label / placeholder / error | What needs doing? · e.g. Fix the dripping faucet · Add a name for this job. |
| Photo | Photo (optional) · Take photo · Choose photo · Replace · Remove · Preparing photo… |
| Photo can't prepare | That photo couldn't be prepared. Try a different one. |
| Assign | Who's on it? · Open to anyone · Me · {Name} · It will show on {Name}'s list. |
| Disclosure | More details |
| Room | Room · e.g. Kitchen |
| Category | Category · groups: Safety first · Can spread damage · Everyday · labels in 7.3 |
| Severity | How serious is it? · Minor · Normal · Serious |
| Due | Due date (optional) · Clear |
| Repeat | Repeat · options in 7.4 · Pick a due date so we know when to repeat it. |
| Month drift note | Short months move this earlier. A job due on the 31st lands on the 28th after February and stays there. |
| Notes | Notes (optional) |
| Safety note | If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board. |
| Discard (Add) | Discard this job? · What you've entered won't be saved. · Discard job · Keep editing |
| Discard (Edit, Mark done) | Discard your changes? · What you've entered won't be saved. · Discard changes · Keep editing. Shows only when something was entered or changed |
| Add a before photo (sheet) | Add a before photo · Photo · A before photo helps whoever takes it on. · Save · Take or choose a photo first. · toast: Photo added. |
| Camera blocked | Hearthlist can't use the camera. Choose a photo from your library instead, or allow the camera for this site in your phone's settings. |
| Photo upload failed | Job saved. The photo didn't upload. Try again, or add it later from the job. |

The camera copy shows when the browser reports the camera as blocked (Permissions API `camera: denied`, or `NotAllowedError` if a custom capture is built). A plain `<input capture>` falls back by itself. The exact path in an installed iPhone web app is **not verified** (Q8, Quinn's real-device list), so the copy names no menu.

### 12.6 Job detail (B4)

| Element | Text |
|---|---|
| Nav | Jobs · More |
| Assignment line | Nobody has this yet. · {Name} has this. · You have this. |
| Buttons | Claim · I'll handle it · Assign to… · Mark done · I'm on it · Hand back · Looks good · Reopen |
| Done, the person who finished it | Someone else in the household can check this off. |
| More | Edit job · Needs a pro · Remove from board · Cancel |
| Details labels | Room · Category · Severity · Due · Repeats · Added by · Notes |
| Repeat line | {Every 3 months}. The next one is added when this one is marked done. · Next: {Dec 19} |
| Reopened note | Reopened by {Name}: "{reason}" |
| Photos | Before · After · No before photo yet. · Add a before photo · The after photo appears when the job is done. · Couldn't load this photo. · Photos need a connection. |
| Alt text | Before photo for: {title}, added by {Name}, {Dec 1}. · After photo for: {title}, by {Name}, {Dec 8}. |
| History | History · lines in 8.5 |
| Removed page | This job was removed. · Back to jobs |
| Error | Couldn't load this job. Check your connection and try again. · Try again |

### 12.7 Mark done, Reopen, Assign, Remove

| Element | Text |
|---|---|
| B5 | Mark done · Cancel · Mark done · Uploading photo… · After photo (required) · A photo lets everyone see it's done, so nobody has to ask. · Note (optional) |
| B5 errors | Add an after photo to finish this job. · The photo didn't upload, so the job isn't marked done yet. Check your connection and try again. · Try again |
| B5 tip | Tip: a clear photo of the finished job is all anyone needs. |
| B6 | Reopen this job · Cancel · Reopen · What still needs doing? · Not finished yet · Needs another look · It came back · A short note is plenty. It shows on the job. · Add a short note so the next person knows what's left. |
| B7 | Assign this job · Me · {Name} · Nobody (open to anyone) |
| B9 | Remove this job? · It leaves the board for everyone. · It also stops the repeats. · Remove job · Keep job |

### 12.8 Needs a pro (B8), v2.2

The full copy deck for this feature, including the ZIP, search, result card, saved pro, History and error map, is `docs/design/flows/find-a-pro.md` §12. The two strings that replace the v2 placeholder:

| Element | Text |
|---|---|
| Sheet title / toolbar | Needs a pro · Close |
| Body | Mark this job as Needs a pro, then look up local businesses on Google. You choose who to call. Hearthlist doesn't book anyone for you. |
| Buttons | **Mark and find pros** (pinned footer, primary) · Only mark it (quiet, in the body) |
| Card on the detail screen | Needs a pro · Look up local businesses on Google, then call or text them yourself. Hearthlist doesn't book anyone for you. This job stays on the board until someone takes it on or marks it done. · **Find pros nearby** |

The v2 lines "Pro Match isn't available yet", "It's the part of Hearthlist that will help you find a local pro…" and "Waiting for a pro" are removed.

### 12.9 Household (G1 to G3) and sharing

| Element | Text |
|---|---|
| Title / headings | Household · Members · Invite waiting · Finished in the last 30 days |
| Own row | {Name} (you) |
| Empty alone | It's just you for now. Invite someone you live with and the list is shared. |
| Button | Invite someone |
| Waiting row | Made {Dec 9} · expires {Dec 16} · Make a new invite · Cancel invite |
| Fair share | {Name}  {n} jobs · {Name}  1 job · Counts jobs marked done. Jobs come in all sizes, so this isn't a score. · Nothing finished in the last 30 days yet. Finished jobs show up here. |
| Leave | Leave household · three alerts in 9.5 · You left the household. · Household deleted. |
| Invite sheet | Invite someone · Making your invite… · Send this link, or share the code. It works for 7 days and for one person. · Link · Code · Copy link · Copy code · Share… |
| Statuses | Link copied. · Code copied. · Couldn't copy. Press and hold the link to copy it. |
| Notes | Making a new invite stops the old one working. · For safety, the code is only shown now. Need it again? Make a new invite. · Anyone with this link or code can join. Send it only to the person you mean. · Hearthlist doesn't send email for you. Share it any way you like: text, chat or in person. |
| Share | Title: Join on Hearthlist · Text: Join our household on Hearthlist. Open the link, or use this code: {code} |
| After cancel | Invite cancelled. |
| Errors | Couldn't make an invite. Check your connection and try again. · Couldn't leave the household. Check your connection and try again. · Couldn't load your household. Check your connection and try again. |
| `limit_reached` (invites) | You've made a lot of invites today. Try again tomorrow. |
| `household_full` | This household is full, so it can't take anyone else yet. |

The share text carries no household name, address or email.

### 12.10 Account additions (A1)

Row: Name · {Name} · Edit (accessible name "Edit name"). Sheet (confirmed in the P3 review): title Your name · label What should we call you? · hint Everyone in the household sees it. · Cancel · Save · empty: Add the name we should show to the others. · 1 to 40 characters, `autocomplete="nickname"` · toast Saved.

### 12.11 Server error codes (ADR §2, §5): one meaning each, no blame

The client maps each code to words; the raw code is never shown. Always paired with the screen's **Try again** or a next step.

| Code | Where | Text |
|---|---|---|
| `not_found` | A job | This job was removed. (the page, with **Back to jobs**) |
| `not_found` | Anything else (the ADR also uses it for "not your household") | We can't find that. It may have been removed. |
| `not_allowed` | Edit, assign, hand back or remove | You can't do that on this job. Only the person who added it, or the person who has it, can. (ADR 0005 §11: creator or current assignee; no names, so it stays true when they are the same person) |
| `not_allowed` | Check or reopen | Someone else in the household checks the jobs you finish. |
| `not_allowed` | Anything else | You can't do that on this job. |
| `not_allowed` | Leave (last member, jobs left) | The "can't be closed yet" alert (9.5) |
| `bad_state` | Any job action | This job changed while you were looking. Here's the latest. |
| `bad_input` | A form (usually caught first on the device) | Something didn't look right. Check what you entered and try again. |
| `photo_missing` | Mark done, add photo | The photo didn't arrive. Try again, and we'll send it once more. |
| `limit_reached` | Adding a job | This household has the most open jobs it can hold. Finish or remove some, then add more. |
| `limit_reached` | Adding a photo | This job has the most photos it can hold. |
| `limit_reached` | Invites | You've made a lot of invites today. Try again tomorrow. |
| `invalid_code`, `too_many_attempts`, `already_in_household`, `household_full` | Join | 12.3 and 12.2 |
| Unknown or network | Anywhere | Couldn't save. Check your connection and try again. (or "Couldn't load this.") |

### 12.12 "Being updated" (U1)

Shown when the API says a function or table is missing (PostgREST `PGRST202` or Postgres `42P01`, ADR §9): the owner has not run the migrations yet, or is part way through. It is a card in place of the screen's content, with the tab bar still showing and no technical words.

| Element | Text |
|---|---|
| Title | Hearthlist is being updated |
| Body | This part is being updated. Nothing you did caused it. Try again in a little while. |
| Button | Try again |
| Details (closed disclosure) | The shared job list isn't ready yet. (no codes, no names of functions or tables) |

`role="alert"` on the title once. In a sheet, the card replaces the form's content and keeps the draft. It does not show on first run's checking step as an error: F1 shows U1 instead of the two choices.

## 13. "Needs a pro" (v2.2: Find pros nearby)

Until v2.2 this status was an honest placeholder. Now it leads to a search of real Google listings. **Pro Match, quotes, booking and payments are still not built.** The full flow is `docs/design/flows/find-a-pro.md`; this section keeps the status behaviour.

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | B4 | **More**, **Needs a pro** (on any active job except one already marked; any member) | B8 opens: title, one body paragraph (12.8), **Mark and find pros** (pinned footer, primary), **Only mark it**, **Close** in the toolbar |
| 2 | B8 | **Mark and find pros** | Status becomes Needs a pro, toast "Marked as Needs a pro.", the sheet closes and B11 Find pros opens (focus on its h1) |
| 3 | B8 | **Only mark it** | Status becomes Needs a pro. Sheet closes, toast, chip and the Needs a pro card on B4 with **Find pros nearby** |
| 4 | B8 | **Close** | Nothing changes |
| 5 | B4 | **Find pros nearby** (Needs a pro card) | B11 (`find-a-pro.md`) |
| 6 | B4 | **I'll handle it** (any member, if nobody has it), or **Assign to…** (creator or assignee; Nobody puts it back to Open) | The job is Open or assigned again. A saved pro stays on the job; search, save and Change pro work only while the job is Needs a pro |
| 7 | B4 | **Mark done** | B5 as usual |

What it still doesn't do: no booking, no quote, no price, no date, no payment, no chat, no Hearthlist score, no "vetted", "verified", "licensed" or "trusted" about any business. Results are Google listings that Hearthlist hasn't checked, with Google's attribution (ADR 0006 §5).

## 14. Accessibility notes (WCAG 2.2 AA)

**Focus order**
- B1: skip link, h1, banner, filter group (one tab stop, arrows inside), Refresh, cards in order (title link, then its quick button), tab bar; **Add job** follows the filters in the DOM (a labelled region "Add a job"), so a keyboard user reaches it early. Same order in every state.
- B4: skip link, back link, More (the navigation bar's trailing button, as on iOS), h1, status and assignment, primary action, other buttons, details, photo buttons, History, tab bar.
- G1: skip link, h1, members, **Invite someone**, waiting invite (**Cancel invite**), fair share, **Leave household**, tab bar.

**Sheets and alerts**: `<dialog>` or equivalent, focus moves in (title field for B2 and Edit, the field for Reopen and Your name, sheet title for the rest), is trapped, Escape means Cancel or Close, focus returns to the opener. Alerts focus the safe choice. One sheet at a time; the page behind is inert.

**Sheets with a primary action (v2.1)**: Add a job, Edit job, Mark done, Reopen, Add a before photo and Your name keep **Cancel** and the title in the top bar and put the one primary button (Save, Mark done, Reopen) full width in a footer pinned to the bottom of the sheet. **v2.2** adds Needs a pro (primary **Mark and find pros**) and ZIP code (primary **Save**). Sheets without one (Assign, Invite, More) are unchanged. Rules:
- Tab order: Cancel (top), then the opening focus, the fields, the footer button last; Shift+Tab from the first field reaches Cancel. The footer is the last child of the dialog.
- Escape, a backdrop tap and a swipe down all mean Cancel, and the discard guards (12.5) run the same way.
- The footer button is a submit button of the form (Enter in a text field submits).
- A focused field is never hidden behind the footer (WCAG 2.4.11).
- Offline or "being updated": the button is dimmed (`aria-disabled`), and its reason line (11.1a) shows in words **under the button, inside the footer**, so it is seen where the finger is. The sheet's one-line banner at the top stays too.
- This differs from Apple's usual toolbar Done or Save; it is a deliberate choice for one-handed reach on a phone, with Cancel kept at the top leading edge where people expect it.

| After this action | Focus goes to |
|---|---|
| Add job saved | **Add job** (toast announced) |
| Claim on a card | The card's title link |
| Mark done from a card | The next card's quick action; if none, the previous card's quick action; then the "All caught up" heading; then the h1 |
| Any action on B4 | The status chip (`tabindex="-1"`) |
| Filter change | Stays on the chip |
| Invite cancelled | **Invite someone** |
| Leave | The h1 of F1 |
| Mark and find pros | The h1 of B11 (`find-a-pro.md` §13) |
| Save a pro from B11 | The Pro card heading on B4 |

**Announcements**: toasts are `role="status"`, 6 s, pause on hover or focus (WCAG 2.2.1). Offline and online use the shared polite banner. Form errors: `role="alert"` once for the first, each linked by `aria-describedby`. Uploads: a polite "Uploading photo…", not a repeating percentage. A dimmed (`aria-disabled`) button announces the offline line when activated.

**Non-drag**: no drag or swipe in v2; sheets close with **Cancel** or **Close** as well as a swipe.

**Targets and text**: 44 by 44 px minimum for everything including chips; reflow at 320 px and 200 % text; the Add job button and tab bar never cover a focused control.

**Status without colour**: chips, overdue, and the destructive Leave and Remove actions all have an icon and words.

**Dates**: `<time datetime>` in the locale, tabular numerals; "today" uses the household's time zone.

**Photos**: context alt text (8.3); initials circles are `aria-hidden`; the viewer is a labelled dialog.

**Reduced motion**: row insertion and sheets use a short cross-fade; the check-off flourish is off.

**Titles**: "{Screen} – Hearthlist"; focus moves to the h1 on every screen change.

## 15. Fairness, privacy, integrity

**Fairness**
- The same screens for every member. No "owner", "admin" or role badge anywhere (the first member's `owner` role in the ADR never shows).
- The one asymmetry protects fairness: you can't check your own work. Only the person who added a job edits, reassigns or removes it (with the assignee), and anyone else can still claim a job nobody has. Copy says "can check this off", never "waiting for approval".
- Nothing can be handed to someone with a reason demanded: **Hand back** needs none. A job given to someone shows on their **Mine** with "Added by {Name}".
- Reopen asks "what still needs doing?", not "what went wrong".
- Fair share shows counts in a fixed order, unranked, and says it isn't a score.
- Invite and empty-state copy says "someone you live with".

**Privacy** (`privacy` skill, ADR §5, §6)
- Photos are private; the member's own session downloads them and shows a local object URL; no photo address appears in a page; they are re-encoded in the browser (EXIF dropped).
- The invite code travels in a URL fragment, is removed from the address bar, is kept only in `sessionStorage`, is shown once, and isn't put in `next` or logs.
- The share text has no household name, address or email.
- No notification, email or SMS exists; copy never says anyone "will be told".
- No analytics events are specified here. If added, IDs and event names only, never titles or notes.

**Content integrity**
- No user counts, testimonials or "trusted by". The numbers on screen are the household's own.
- "Ideas to start" chips are labelled as ideas.
- No "vetted", "verified", "background-checked", "licensed", "insured", "trusted", "book", "quote", "reminder" or "notification" promise. Pro results are Google listings that Hearthlist hasn't checked, shown with Google's attribution and in Google's order; "Pro Match" does not appear in the UI (v2.2, `find-a-pro.md` §14).
- The photo-privacy line waits for Vera.

## 16. How this follows ADR 0005, and what I still need from Theo

| ADR | In this spec |
|---|---|
| §1 data model, limits, 8 members, 500 active jobs, 10 photos | Field limits in 7.2; `limit_reached` and `household_full` copy |
| §1 categories | 7.3 labels for every key |
| §1 repeat rule, monthly drift | 7.4, with a note under Repeat |
| §2 transitions and who | 8.2 (only the assignee finishes an assigned job; the creator edits, reassigns and removes; any non-finisher checks and reopens; no "Not done yet") |
| §10 Q1: any member except the finisher checks; auto-check only for a one-member household | 6.2, 8.2 |
| §10 Q4: Checked is final | 8.2 |
| §10 Q5: `chore_events` | 8.5 |
| §10 Q6: repeat ranges | 7.4 |
| §10 `my_household` view | 16 |
| §2 error vocabulary | 12.11 |
| §3 band, floors, fair share | 6.2, 7.5, 9.4. I agree with both floors |
| §4 repeat on done | 7.4, 8.5 |
| §5 invite code, fragment link, one live invite, no preview, auto-removal of an empty household, leave rules | 5.3, 9.3, 9.5, 12.3 |
| §6 photos | 7.2, 8.3, 8.4 |
| §7 offline | 11 |
| §9 "being updated" | U1, 12.12 |

Settled by ADR §10 (2026-12-09): who checks (any member except the finisher), Checked is final, a minimal event log, repeat ranges, and the household view. No asks for Theo remain from me.

**`public.my_household`** (one row, or none before the first household): `household_id`, `name`, `timezone`, `my_role`, `my_display_name`, `member_count`, `has_chores`. The UI uses `name` for G1's heading and the join toast; `my_display_name` for the Account Name row; `member_count` for the invite card, the empty Household state and the leave alert; `has_chores` for the leave alert (9.5). "May I check this job?" comes from each `chore_board` row's `can_check`, never from the household.

## 17. Open questions

| # | Question | Who |
|---|---|---|
| Q1 | Creator-only check and reopen: acceptable fairness, or any member except the doer? | Settled (ADR §10) |
| Q2 | Keep **Add** a button in the final five-tab bar? Recommended yes | Owner, later |
| Q3 | Where does Household live in the final bar? | Owner, later |
| Q4 | Is Checked reopenable? Default no | Settled (ADR §10) |
| Q5 | Do we want an event log so History can show claims and assignments? | Settled (ADR §10) |
| Q6 | `month` with `repeat_every` above 1 | Settled (ADR §10) |
| Q7 | Rename household in v2? Left out | Owner |
| Q8 | Camera blocked on an installed iPhone web app: the real recovery path | Quinn (real device), Juno |
| Q9 | Is Edit job in v2? It costs one existing form and an existing RPC (`update_chore`); recommended yes | Maren, Juno |

## 18. What each agent gets from this

**Sable (visual)**: every id in section 4, light and dark, with the listed states. Specifically: three-tab bar; the labelled **Add job** pill; filter chips (radio semantics, wrap); the job card (band chip, status chip, initials circle and the dashed "Nobody yet" one, due text with overdue icon); headings with counts; the empty card with idea chips; the four sheets (Add, Mark done, Reopen, Assign) with grabber and Cancel/Save; the alert styles, including an information-only alert with **Got it**; **dimmed (`aria-disabled`) buttons** that still pass contrast for their text; photo box, preview, skeleton and error; the invite sheet (grouped code, Copy buttons, Share); the Household rows; fair-share rows with no bars, ranking or colour difference between members; the install and invite cards; first-run choice cards; the U1 card. Chips need icon plus text; Urgent and Soon can't rely on Honey, Coral or Terracotta alone (`app.md` §1).

**Juno (build)**: routes 3.3; the screens and states above; the copy in section 12 verbatim; the permission table 8.2 (the RPC refuses anything else, so the buttons are a courtesy, not the lock); focus and announcements in 14; offline per 11; the invite link in a fragment per 5.3; photos processed in the browser; two file inputs (`capture` and none); `navigator.share` only when present; no dead buttons; error codes mapped per 12.11; U1 on `PGRST202` and `42P01`. The table is `chores`; the UI says "job".

**Quinn (test)**: section 19; each id and state needs an axe pass and a keyboard pass at phone width and 200 % text. Real-device checks: camera blocked on the installed iPhone app, and `navigator.share` on iPhone and Android.

## 19. Scenarios for Quinn

1. First run: sign in with no household; Log out works; create with the default name; empty name error; Google prefill edited; U1 when migrations are missing.
2. Join: paste a full link; paste only a code; spaces, hyphens and lower case; O/0 and I/1 typos; wrong code; expired or used (same message); 5 failures then `too_many_attempts`; household full; already in a household with people (card); her own empty household replaced on joining; signed-out link then log in; confirmation in another browser (code lost, link reused); the fragment is gone from the address bar after reading.
3. Add: title only under 10 seconds; with camera and library photos; prepare failure; repeat without a date; monthly note on the 31st; safety category shows the note; discard confirmation; offline: **Save** dimmed with the line and the draft kept; double tap adds one job; 500-job limit.
4. Board: grouping and sort (Urgent, Soon, Everything else; due date; no date last; a new gas job shows Soon; gas plus Serious shows Urgent); Ready to check only where `can_check` is true; every filter and empty state; offline cache with "Last updated"; two devices after Refresh.
5. Actions: every row of 8.2 for each actor (creator, assignee, other member); Mark done without a photo refused; upload failure keeps the photo; `bad_state` when two people tap Claim at once; `not_allowed` messages; the finisher can't check or reopen (their own Done job shows the "Someone else…" line); a creator's own finished job waits for the partner; in a one-member household it goes straight to Checked; Checked can't be reopened; Reopen needs a reason and the assignee keeps the job; Checked has no buttons; Remove confirm, Keep job, repeat stops.
6. Repeats: marking a repeating job done creates the next with the right date, once; a long-lapsed series skips past dates.
7. Needs a pro: Mark and find pros; Only mark it; Close; I'll handle it; Find pros nearby and the saved pro per `find-a-pro.md` §18; no wording promises booking, quotes, dates or vetting.
8. Household: members on both devices; Copy link, Copy code, Share (where available), clipboard blocked, code shown once, new invite stops the old, Cancel invite; Leave with others; alone with no jobs (delete); alone with jobs (information alert); fair-share counts, 30-day cutoff, reopened job stops counting, order never by count.
9. Accessibility: arrows through filters; focus return from every sheet; dimmed buttons reachable and announcing the line; reduced motion; 320 px and 200 % text; names on cards and quick buttons; photo alt text.
10. Content: search shipped screens for "notified", "reminder", "vetted", "chore", "task", "Oops", exclamation marks, raw error codes.

## Handoff
Status: done (aligned with ADR 0005 including §10, still "proposed")
Changed: `docs/design/flows/job-board.md` (new); `docs/design/flows/app-shell.md` (v2 update)
Verified: read against the v2 brief, `01` §2.1 and §3.1, `app-shell.md`, `auth.md`, the product document's voice section, my HIG notes and ADR 0005 (all 162 lines). Not built, so nothing was run.
Needs: ui-designer-apple-liquid-glass → visuals for every id in section 4 (see 18)
Needs: mobile-pwa-expert → build per 3, 5 to 11, 14 and the copy in 12
Needs: qa-engineer → scenarios in section 19 and the two real-device checks
Needs: software-architect → none from this spec (ADR §10 settled Q1, Q4, Q5, Q6 and the household view)
Needs: security-expert → the photo-privacy line in 8.3, and that the join page keeps the fragment out of everything
Risks / open questions: Q2, Q3, Q7, Q8, Q9 remain (Q1, Q4, Q5, Q6 settled by ADR §10). Knowledge file `knowledge/ux-designer-apple-hig/docs/01-hig-navigation-sheets-alerts.md` still says Home and Account only and lists Add as a tab; example 1 says the after photo is optional and offers a toast Undo. Both conflict with this brief and the ADR (agent-builder to update).

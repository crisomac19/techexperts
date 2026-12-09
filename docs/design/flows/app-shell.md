# Flow spec: The v1 app shell (Home, Account, "can't start", install prompt)

Owner: Wren (UX). Status: draft for review, 2026-12-08, card W0-W of the v1 plan. Design only: nothing here is built or live.
Format: `ux-flows` skill. Builds on `docs/design/flows/auth.md` (log in, log out, S8 session expired, section 13 installed iPhone notes) and `docs/02-pwa-installability.md`. Scope: D24 in `docs/decisions.md`. Sable draws it, Juno builds it in `site/app/`.

Sources checked 2026-12-08: Apple, "Bookmark a website in Safari on iPhone" (Add a website icon to your Home Screen): https://support.apple.com/guide/iphone/bookmark-favorite-webpages-iph42ab2f3a7/ios . OneSignal, "iOS web push setup": https://documentation.onesignal.com/docs/en/web-push-for-ios (on iOS 26 and later the add sheet has an **Open as Web App** switch that is on by default; if it is turned off, iOS saves a bookmark). Apple HIG: Tab bars, Launching, Onboarding, Writing, Privacy (`knowledge/ux-designer-apple-hig/docs/`).

> **v2 update (2026-12-09).** The v2 job board changes this shell; the full spec is `docs/design/flows/job-board.md`. What changes here: (1) the tab bar is **Jobs, Household, Account** (section 2 option B still holds, with Home replaced by Jobs); (2) `/app/` is now the Jobs screen, so the **H1 Home** screen (section 5) is retired, with its "What's here today / Not here yet" text; (3) the install card (section 6) moves to the Jobs screen and shows after the household has a first job; (4) a person with no household sees first run (`/app/start/`) with no tab bar; (5) the offline banner on data screens uses the single line in job-board.md 12.1. N1, I2, Account (plus a Name row) and the tab-bar rules in section 8 are unchanged. Where this file and job-board.md disagree, job-board.md wins for v2.

## 1. Goal

A person who has an account opens `/app/`, logs in, and lands on a calm screen that tells her the truth: she is in, and what exists today. She can add the app to her Home Screen without being nagged, and she can log out in one tap. When the app can't start, the screen says so plainly, says it isn't her fault, and gives her a next step.

Nothing here claims a feature that doesn't exist (`content-integrity`). No jobs, no reminders, no pros, no pricing, no counts, no testimonials.

Words: **Log in**, **Log out** (auth.md §1). "Home" and "Account".

## 2. Navigation decision: two tabs, Home and Account

D24 asks for "one signed-in Home/Account screen". Default of this card: a tab bar with **Home** and **Account**. I follow it, and here is the reasoning so Maren can overrule it.

| Option | For | Against |
|---|---|---|
| A. No tab bar, one screen with an Account section underneath (the literal D24 reading) | One route. Least to build | Log out sits below the fold. When Jobs and Pros arrive, navigation has to be added and every habit changes |
| B. Two tabs: Home, Account (recommended, the card's default) | Log out is always one tap from anywhere. The shell matches the final bar. HIG: a tab bar is for navigation, so Home and Account are two real destinations. Costs one more route | Two small screens. A two-tab bar looks sparse |
| C. The final five tabs, with Jobs, Add and Pros "coming soon" | Looks finished | Breaks the card's rule and `content-integrity`: tabs for features that don't exist. HIG says never hide or disable tabs, so empty tabs would have to exist and explain themselves, which is noise |

Decision: **B.** Two tabs, no tab ever hidden or disabled, none for a feature that doesn't exist. When the real features land, **Home** stays, **Account** is renamed **Profile**, and Jobs, Add and Pros join it (the five-tab bar in auth.md §3 and the product document). That rename is the only churn.

If Maren prefers A, nothing else changes: the Account content (section 5) becomes the lower half of Home, **Log out** moves into it, and the tab bar is removed.

Auth screens (log in, create account, forgot, reset, callback, S9, and the "can't start" screen) never show the tab bar (auth.md §3).

## 3. Screen inventory and states

| Screen | Path | Empty | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|---|
| N1 Can't start | any `/app/*` page, before Supabase | n/a: it only shows on failure | "Getting Hearthlist ready…" | It is the error screen | Its own offline wording (4.2) | n/a | The app opens (4.3) |
| H1 Home | `/app/` | The normal content (5.1): nothing to add yet is the truth | Skeleton for the greeting card (5.1) | "Couldn't load your account." (5.4) | Opens from cache with a banner | A dead session goes to S8 (auth.md §9) | Home |
| A1 Account | `/app/account/` | Email row always present | Email row skeleton | As H1 | As H1; **Log out** works | As H1 | Account |
| I1 Install card | on H1 only | n/a | n/a | n/a | Hidden offline (can't install without a connection) | n/a | Card gone, "Installed." |
| I2 Install sheet | opened from A1's **Install Hearthlist** row | n/a | n/a | n/a | n/a | n/a | Closed with **Done** |

Routes under `/app/`: `/app/` (Home), `/app/account/` (Account). Both end with a slash (auth.md §2). A signed-out visit to either goes to `/app/login/?next=<path>`. Both inside the PWA scope.

## 4. N1 "Hearthlist can't start" (the "not configured" state)

### 4.1 When it shows

Every `/app/` page, including the log-in page, first asks the server for the public settings it needs to talk to Supabase: `GET /api/public-config`, which returns exactly the project URL and the publishable key (`docs/api/auth.md` §7). If that call fails, nothing that follows can work, so the app shows N1 and never a blank page, a spinner that never ends, or a half-built log-in form.

The landing page and the info pages never call it and never show N1.

### 4.2 What she sees

```
+--------------------------------------+
|                                      |
|            (Hearthlist logo)         |
|                                      |
| Hearthlist can't start right now (h1)|
|                                      |
| Something isn't ready on our side.   |
| Nothing you did caused it.           |
|                                      |
| [          Try again               ]  |  primary, 44 px
|                                      |
| > Details                            |  disclosure, closed
|   Couldn't load the app's settings.  |
|   Code: 503                          |
|                                      |
| Setting this up yourself? Open the   |
| setup guide.                         |  link to /guide/
|                                      |
| Need help? Email [HELP EMAIL]        |  same place as auth screens
+--------------------------------------+
```

| Cause | How the page knows | Title | Body | Button |
|---|---|---|---|---|
| Server answered, but not with the settings (any 5xx, a 404, a body without both values, or a refusal) | Response received, not the expected JSON | Hearthlist can't start right now | Something isn't ready on our side. Nothing you did caused it. | **Try again** |
| The request never got an answer (timeout, connection reset) while the phone says it's online | `fetch` threw, `navigator.onLine` is true | Hearthlist can't start right now | We couldn't reach Hearthlist. Check your connection, then try again. | **Try again** |
| The phone is offline and the app has no saved settings and no saved login | `navigator.onLine` is false | You're offline | Hearthlist needs a connection to start. Connect and try again. | **Try again** |

Rules:
- **Try again** repeats the call once and shows "Getting Hearthlist ready…" (skeleton and polite status). It never retries by itself more than once, and never on a timer, so a tired person isn't watching a countdown.
- Slow (over 10 s): body adds "This is taking longer than usual." and the button stays.
- The **Details** disclosure shows two plain lines: "Couldn't load the app's settings." and "Code: {HTTP status or 'no answer'}". It never shows the server's response text, a URL, a key name or a variable name. The owner who set it up gets the fix from the Guide (the link under it).
- Offline with a saved login and saved settings: the app opens from cache as usual (auth.md §3, "being offline never logs anyone out"), so N1 does not show. N1's offline variant only covers a first start with nothing saved.
- N1 has no tab bar, no navigation bar, no other links, and no Log in or Log out.
- Setup guide link text: "Setting this up yourself? Open the setup guide." (links to `/guide/`, the main site's own page).

### 4.3 Steps

| # | Screen | Action | Response |
|---|---|---|---|
| 1 | N1 | Taps **Try again** | "Getting Hearthlist ready…". If the settings load, the page she asked for opens with the focus on its h1. If not, N1 returns with the same copy and focus on the h1 |
| 2 | N1 | Opens **Details** | The two lines above. No announcement |
| 3 | N1 | Taps the setup guide link | `/guide/` (leaves the app's scope; on an installed iPhone app this opens in the browser view) |

### 4.4 Accessibility

- Focus: on the h1 when N1 appears (`tabindex="-1"`). Tab order: **Try again**, **Details**, the guide link, the help line.
- Announcement: N1 appears with `role="alert"` on the title once. After **Try again**, polite status "Getting Hearthlist ready…", then the destination's h1 gets focus, or N1's title is announced again if it fails.
- `document.title`: "Hearthlist can't start – Hearthlist".
- The page stays readable at 320 px and 200 % text, with no horizontal scroll.
- Error state uses an icon and text, never colour alone.

## 5. H1 Home

### 5.1 Layout at 390 px

```
+--------------------------------------+
| (status bar / safe area)             |
| Home                                 |  large title, h1 (nav bar)
+--------------------------------------+
| [offline banner, only when offline]  |
|                                      |
| +----------------------------------+ |
| | You're in.                       | |  h2
| | Your account is ready. The shared| |
| | job list for your home isn't     | |
| | built yet.                       | |
| +----------------------------------+ |
|                                      |
| [ install card, section 6, only when |
|   it applies ]                       |
|                                      |
| What's here today               (h2) |
| - Your account                       |
| - This home screen                   |
|                                      |
| Not here yet                    (h2) |
| A shared job list, reminders and     |
| quotes from local pros. None of      |
| these work yet.                      |
|                                      |
| [ Inside Hearthlist ]                |  link-style button to /how-it-works/
+--------------------------------------+
| [ Home ]            [ Account ]      |  tab bar, 49 px + safe area
+--------------------------------------+
```

What is Jessica trying to get done right now? In v1: nothing but find out she is in and the app is real. So the screen is short, honest and kind. There is no "Add your first job" button, because there is nothing to add to.

Copy (exact):

| Element | Text |
|---|---|
| Large title | Home |
| Greeting card h2 | You're in. |
| Greeting card body | Your account is ready. The shared job list for your home isn't built yet. |
| h2 | What's here today |
| List | Your account · This home screen |
| h2 | Not here yet |
| Body | A shared job list, reminders and quotes from local pros. None of these work yet. |
| Link | Inside Hearthlist (goes to `/how-it-works/`; the page's name and the reason for it are in `info-pages.md` §2) |

No name in the greeting: v1 asks for none and `profiles` stores none (data-profiles.md §1). First run asks "What should we call you?" later (auth.md §5), so this card says "You're in." not "Welcome, Jessica".

"Not here yet" is the one forward-looking line. It is allowed because it says plainly none of it works. Nothing says "coming soon" with a date, nothing counts users, nothing says "free" or shows a price.

### 5.2 States

| State | What she sees | Copy |
|---|---|---|
| Empty | The normal content. It is the empty state | as above |
| Loading | Large title, then a skeleton of the greeting card (title bar, two lines) for up to 1 s. The page does not wait for any network call to show the title | Polite status only if it takes longer than 1 s: "Loading…" |
| Error (can't read the account) | A card in the greeting card's place, with the tab bar still showing | "Couldn't load your account. Try again." Button **Try again** |
| Offline | Banner above the greeting card; content from cache | "You're offline. Everything here still works." (nothing here needs a connection except the info links) |
| Permission denied | The session is dead: S8 (auth.md §9), "You've been logged out. Log in to pick up where you left off." | |
| Success | The content | |
| Update ready | A slim banner under the title, never a modal, never reloading by itself | "A new version is ready." Button **Reload** |

### 5.3 Steps

| # | Action | Response |
|---|---|---|
| 1 | Logs in (S4) or opens the installed app with a saved session | H1. Focus on the h1. `document.title` "Home – Hearthlist" |
| 2 | Taps **Account** in the tab bar | A1. Focus on the h1 |
| 3 | Taps **Inside Hearthlist** | `/how-it-works/` in the browser (outside the app's scope) |

## 6. Install prompt (I1 card, I2 sheet)

### 6.1 Principles

- Ask in context, never at launch (HIG Launching, Privacy): the card shows only on Home, only after the screen has been visible, and never on log in, create account, N1 or the first frame.
- It is inline content, not an alert and not a modal. It never covers the tab bar or a focused control (WCAG 2.4.11).
- One action at most per card (HIG sheets and Privacy). A quiet **Not now** dismisses it.
- iOS has no install API and no install event, so there it is instructions only. Android and desktop Chromium may offer a real **Install** button.
- It says what you get, not what we want. It makes no promise about reminders or anything else that doesn't exist yet.
- Dismissal is remembered on this device for 30 days (`localStorage`, a timestamp; no account data). It comes back after that, once. The same help is always available from Account (6.5), so dismissing never loses it.
- It is hidden when already installed: `matchMedia('(display-mode: standalone)').matches` or `navigator.standalone === true`. It is hidden offline.

### 6.2 Which card, and when (platform branch)

| Where she is | Card |
|---|---|
| Installed app (standalone) | None |
| iPhone or iPad, any browser, not installed (including an iPad that reports itself as a Mac with touch) | iOS card (6.3) |
| Android, or desktop Chromium, and the browser has fired `beforeinstallprompt` (the page keeps the event and calls `preventDefault()` so it can use it later) | Install-button card (6.4) |
| Android, no `beforeinstallprompt` (already installed from a different profile, criteria not met, Firefox) | Manual card (6.4b) |
| Desktop Safari or Firefox, or anything else | No card. Account still has the row, which opens the manual sheet |

### 6.3 iOS card

```
+--------------------------------------+
| Add Hearthlist to your Home Screen   |  h2
|                                      |
| 1. Tap Share (or open the page menu, |
|    then tap Share).     [share icon] |
| 2. Scroll down and tap Add to Home   |
|    Screen.                           |
| 3. Leave Open as Web App on, if you  |
|    see it, then tap Add.             |
| 4. Open Hearthlist from your Home    |
|    Screen.                           |
|                                      |
|                        [ Not now ]   |  text button, 44 px
+--------------------------------------+
```

- The steps are real numbered text (`<ol>`). The share icon is an inline image with `alt="Share"`; the step reads the same without it.
- Step 3 matters: on iOS 26 and later, turning **Open as Web App** off saves a bookmark, not an app (OneSignal, above). On earlier iOS that switch doesn't exist, hence "if you see it".
- Step 1 covers both Safari layouts: the Share button, or the page menu (the "…" button) then Share (Apple, above).
- It works in Safari, Chrome, Edge and Firefox on iPhone (OneSignal, above). No browser name appears in the copy.
- No illustration is required. If Sable draws one, it is labelled as an illustration of the iPhone Share sheet.
- After she adds it and opens the Home Screen icon she lands at S4 in installed mode with the line "Log in once more to use Hearthlist on your Home Screen." (auth.md §13). That is expected and not an error.

### 6.4 Android and desktop card (with the real prompt)

```
+--------------------------------------+
| Install Hearthlist                   |  h2
| Open it from its own icon, full      |
| screen, like any other app.          |
|                                      |
| [          Install               ]   |  primary, 44 px
|                        [ Not now ]   |
+--------------------------------------+
```

| # | Action | Response |
|---|---|---|
| 1 | Taps **Install** | The saved event's `prompt()` runs (it must run from this tap). The browser shows its own dialog. The card stays until the answer |
| 2a | Accepts | The card goes. Polite status: "Installed. Open Hearthlist from your home screen." (on desktop: "Installed.") |
| 2b | Dismisses the browser dialog | The card stays hidden for this visit, comes back after 30 days like **Not now**. No message |
| 3 | Taps **Not now** | The card goes, the time is saved |

6.4b (no event): same layout, no **Install** button. Body: "Open your browser's menu, then tap Install app or Add to Home screen." Button: **Not now**. The wording is general on purpose, because each browser names it differently.

### 6.5 Account row and I2 sheet

On Account, a row **Install Hearthlist** (a tappable row, 44 px) shows in browser display mode, on any platform that has a card or manual steps. It opens I2, a bottom sheet with a grabber, the same title and steps as the right card above, no **Not now**, and a **Done** button in the sheet's toolbar. Swipe down, **Done** and Escape close it. Focus goes to the sheet's title on open and returns to the row on close. When already installed the row is replaced by the plain line "Installed on this device."

### 6.6 States of the install card

| State | What she sees |
|---|---|
| Empty | n/a: it is shown or it isn't |
| Loading | n/a: it appears only after Home has painted. It must not move content that she is reading: reserve its space or insert it below the greeting card |
| Error | If `prompt()` throws, the card changes to the manual wording of 6.4b. No error message |
| Offline | Hidden |
| Permission denied | n/a: installing is not a permission |
| Success | Card gone, status "Installed." |

### 6.7 Accessibility

- The card is a `<section aria-labelledby>` with an h2. Not a dialog, no focus trap, no autofocus.
- The status ("Installed.") is a polite `role="status"`.
- **Not now** and **Install** are real `<button>`s, 44 by 44 px, and keep the 2 px Hearth Teal focus ring.
- When the card is inserted, focus does not move. When it is dismissed, focus moves to the greeting card's heading (the nearest stable place) so keyboard focus doesn't fall to the top of the page.
- The card text stays readable at 200 % text; the steps wrap.

## 7. A1 Account

### 7.1 Layout at 390 px

```
+--------------------------------------+
| Account                              |  large title, h1
+--------------------------------------+
| [offline banner, only when offline]  |
|                                      |
| You                             (h2) |
| +----------------------------------+ |
| | Email                            | |
| | name@example.com                 | |  read-only, wraps, selectable
| +----------------------------------+ |
|                                      |
| This device                     (h2) |
| +----------------------------------+ |
| | Install Hearthlist             > | |  row, only in the browser (6.5)
| +----------------------------------+ |
|                                      |
| Learn more                      (h2) |
| +----------------------------------+ |
| | Inside Hearthlist              > | |  /how-it-works/
| | Resources                      > | |  /resources/
| | Setup guide                    > | |  /guide/
| +----------------------------------+ |
|                                      |
| +----------------------------------+ |
| | Log out                          | |  normal text, not red
| +----------------------------------+ |
|                                      |
| Need help? Email [HELP EMAIL]        |
| [TERMS LINK] · [PRIVACY LINK]        |  placeholders until real
| Version {version}                    |  small, from the service worker
+--------------------------------------+
| [ Home ]            [ Account ]      |
+--------------------------------------+
```

Why these rows: the email so she can tell which account she is in (shared phones); Install for those who dismissed the card; the three info pages (they open in the browser, outside the app's scope); Log out. Nothing else exists to show. No role, no admin badge, no "Agents" row, no link to the console of any kind (A13, auth.md §2). No Change password row yet (auth.md Q5, later spec).

Row copy: **Install Hearthlist** · **Inside Hearthlist** · **Resources** · **Setup guide** · **Log out**. The info rows end with the text "(opens in your browser)" read by screen readers through `aria-label`, e.g. "Resources, opens in your browser". The page label **Inside Hearthlist** is the owner's to confirm (`info-pages.md` §2.1); if it changes, change it here too.

Terms and Privacy stay bracketed placeholders (`[TERMS LINK]`, `[PRIVACY LINK]`) until those documents exist (auth.md §14). `[HELP EMAIL]` stays a placeholder until the owner supplies it.

### 7.2 Log out

As auth.md §7: **Log out** is a plain row, not red. One tap, no alert. Result: S4 with the status line "You're logged out." and focus on the h1. In v1 there is no offline outbox, so the "Some changes haven't synced" action sheet does not exist yet; it arrives with the first feature that queues changes. Push is not linked in v1, so there is nothing to unlink.

### 7.3 States

| State | What she sees | Copy |
|---|---|---|
| Empty | The email row is always there | |
| Loading | Skeleton in the email row until the session is read (usually instant from the stored session) | |
| Error | The session can't be read | "Couldn't load your account. Try again." Button **Try again**. If the session is gone: S8 |
| Offline | Banner. Everything works. **Log out** works (it clears the device's login and goes to S4, which then says it needs a connection to log in again, auth.md §3) | "You're offline. Everything here still works." |
| Permission denied | S8 | |
| Success | The screen | |

### 7.4 Steps

| # | Action | Response |
|---|---|---|
| 1 | Taps **Account** | A1, focus on the h1 |
| 2 | Taps **Install Hearthlist** | I2 (6.5) |
| 3 | Taps an info row | The page opens in the browser |
| 4 | Taps **Log out** | S4 with "You're logged out." |

## 8. Tab bar

| Tab | Label | Icon | Selected cue |
|---|---|---|---|
| 1 | Home | house | Filled icon, bold label, 3 px bar above the label, `aria-current="page"` |
| 2 | Account | person in a circle | Same |

- 49 px high plus `env(safe-area-inset-bottom)`; each tab at least 44 px wide and tall; labels always visible. Needs `viewport-fit=cover`.
- Order: Home, then Account. The bar is a `<nav aria-label="Main">` with two links, not a tablist (they are real pages).
- It never hides when the keyboard opens on these screens (there are no fields here). The page has `scroll-padding-bottom` for the bar.
- Liquid Glass treatment is Sable's, with the reduced-transparency fallback.

## 9. Focus order, announcements and titles

- Home: skip link, large title (h1, focus target), the greeting card, the install card if shown (**Not now** or **Install**, or the steps), the info link, the tab bar (Home, Account).
- Account: skip link, h1, the Install row, the three info rows, **Log out**, the help line, the Terms and Privacy placeholders (text until real), the tab bar.
- Each screen change: update `document.title` ("Home – Hearthlist", "Account – Hearthlist") and move focus to the h1.
- Banners (offline, update ready) are polite `role="status"`, announced once. Offline: "You're offline." Back online: "You're back online." once.
- Screens work at 320 px and 200 % text. Nothing needs a drag or swipe (WCAG 2.5.7); the sheet has **Done**.
- Dark mode and reduced motion follow the design system; nothing in the shell animates except the sheet and the tab-bar selection, and both stop under reduced motion.

## 10. What this spec deliberately leaves out

Reminders and the **Turn on reminders** step (nothing sends them in v1, and the ask would be a false promise). First-run household naming. Display names. Change-password. Anything about jobs, photos or pros. The console. These come with their own specs when their features exist.

## 11. Open questions

| # | Question | Who decides |
|---|---|---|
| Q1 | Two tabs (recommended) or one screen with no tab bar (D24's literal reading)? Section 2 | Maren, owner |
| Q2 | Rename **Account** to **Profile** when the five-tab bar arrives? Recommended yes | Owner |
| Q3 | Should the install card mention reminders once they exist? On iPhone, push only works in the installed app, so the reason gets stronger then. Not now | Owner, later spec |
| Q4 | `/api/public-config` is still marked "open: endpoint or file?" in `docs/api/auth.md` §7. N1 assumes the endpoint. If the architect chooses a committed file, N1 still covers a failed load, but "Code: {status}" changes | Theo, Iris, Rafa |
| Q5 | The "Version {version}" line needs a source (the service worker's cache name). Juno decides; drop it if it costs more than a line of code | Juno |
| Q6 | Where `[HELP EMAIL]` points before the owner picks an address | Owner |
| Q7 | The iOS Share steps were checked against Apple's Safari page (2026-12-08). Other browsers on iPhone (Chrome, Edge, Firefox) are covered by OneSignal's guide only. Real-device check in the existing iPhone test list | Quinn |

# Flow spec: Find pros nearby (v2.2)

Owner: Wren (UX). Status: draft for review, 2026-12-09, **reconciled with `docs/adr/0006-find-pros-nearby.md` (Theo, status proposed) the same day**; my answers to its questions W1 to W8 are in section 15a. Design only: nothing here is built. Sable draws it, Juno builds it in `site/app/`, Quinn tests it.
Format: `ux-flows` skill. Builds on `docs/design/flows/job-board.md` (v2, §8.2 permissions, §11 offline, §12 copy deck, §14 focus and the v2.1 pinned sheet footer) and `docs/design/flows/job-board-review.md` §9.
Source of the decision: the owner's choice of 2026-12-09 (below). Where this spec and ADR 0006 differ, the ADR's data, error and attribution rules win and the spec follows them. What I still need from Theo is in section 15.
HIG pages used: Sheets, Alerts, Writing, Privacy (`knowledge/ux-designer-apple-hig/docs/`, fetched 2026-12-07). No Apple page was re-fetched. Google rules: ADR 0006 §3 and §5 (which cite Google's policy page, checked 2026-12-09), `google-maps-policy` skill and `docs/01-use-case-and-scoring.md` §3.3 to §3.4. I did not read Google's pages myself.

## 0. The owner's choice, as I read it

- From a job marked **Needs a pro**, the household searches real local businesses on Google (Places) by the job's trade plus the household's ZIP code. One ZIP is saved on the household, asked for once, editable on the Household tab. Never a street address, never a location permission.
- Results show the business name, Google rating and review count, a link to its reviews on Google Maps, phone and website, with Google's attribution.
- The person taps to call or text (or opens the website) themselves, then can **save the pro they picked on the job**. Their partner sees "Pro: {name}" on the job with Call and Website buttons. A saved pro can be changed or removed.
- No booking, payments, chat or pro accounts.
- Content integrity: these are Google listings. Hearthlist doesn't check them. Copy never calls them vetted, background-checked, licensed or trusted, and says so kindly and plainly.

What is Jessica trying to get done right now? Her sink is leaking, it is 11 p.m., and she wants a number to call in the morning that her partner can also see. She does not want to type an address, grant location, read a wall of text, or wonder whether the app is vouching for a stranger.

## 1. Goal

From "this needs a pro" to "we have someone to call, and we both can see who", in as few taps as possible, without Hearthlist promising anything it can't back.

- First time: **Find pros nearby**, type a ZIP once, see results. Three taps and five digits.
- Next time: one tap on **Find pros nearby** shows results at once (the ZIP is remembered, the trade comes from the job).
- After calling, one tap on **Save to this job**, and the partner sees it.
- Nothing is booked, charged or sent from Hearthlist. The person makes the call.

## 2. Decisions at a glance

| # | Decision | Why |
|---|---|---|
| 1 | **Find pros is a pushed page (B11), not a sheet.** Route `/app/job/pros/?id=<uuid>`, back link to the job, tab bar showing. | It is a scrolling list people compare, leave to make a call and come back to. HIG (my notes): sheets are brief and occasional; a multi-step pro task is a pushed screen. A page also survives the browser's Back button. So the pinned sheet footer does not apply to results (13.4) |
| 2 | **Any member can find, save and change a pro while the job is Needs a pro, and remove it while the job is active.** | Section 9 (ADR 0006 §4) |
| 3 | **The search runs by itself on arrival** when the ZIP and the trade are both known. Otherwise a short form comes first. | The tap on **Find pros nearby** already said what she wants. Saves one tap |
| 4 | **ZIP is asked inline on the search page, once.** Edited from Household, or from a **Change** link on the search page. Any member may set it. | Section 5 |
| 5 | **Call is always shown when Google lists a phone. Text is shown on touch devices only.** Google does not say whether a number can receive texts, so we don't pretend to know. | Section 7.3 |
| 6 | **Only the Google place ID is stored on the job** (ADR 0006 §3: Google's terms forbid saving business names). The job page re-fetches the name, phone and website each time it opens, shows the name under a constant "Saved pro" heading with Call, Text, Website and a Google Maps link, and works offline only as "A pro is saved. Connect to see their details." | Section 8 |
| 7 | **Remove: a toast with Undo while the job is Needs a pro; an alert when it isn't.** Undo is a second save, which the server allows only in Needs a pro. | HIG Alerts: confirm only what can't be undone (8.3) |
| 8 | **The honest note sits above the results, outside Google's container, always visible, and is repeated short on the saved pro.** | The person reads it before choosing, not after; ADR 0006 §5.3 keeps Hearthlist copy out of the Google block |
| 9 | **The feature is called "Find pros nearby", never "Pro Match".** | Pro Match implies matching and scoring that does not exist. It stays reserved for the later product |
| 10 | **Results are in the order Google returns them. No Hearthlist score, no "best", no sort controls.** | We have nothing to rank on except Google's data, and ranking would imply a judgment |
| 11 | **Search needs the network, and says so.** Saved pros are readable offline only as far as section 8.5 allows. | Offline cannot call Google |
| 12 | **Nothing is stored from Google except the place ID.** Results live in memory for the open page only; the saved pro's details live in memory for one visit to the job. | ADR 0006 §3 |

## 3. Entry points

| # | Where | Who sees it | What it does |
|---|---|---|---|
| E1 | **B4 job detail, a job in status Needs a pro with no saved pro.** The "Waiting for a pro" card becomes the **Needs a pro** card (12.2) with one primary button, **Find pros nearby**. This replaces the v2 line "Pro Match is coming" (ADR W8). | Any member | Opens B11 |
| E2 | **B8, the Needs a pro sheet** (More, then Needs a pro, on an active job not yet marked). Its primary button is now **Mark and find pros**. A quiet **Only mark it** keeps the old behaviour. | Any member | Marks the job Needs a pro, then opens B11 |
| E3 | **B4, a job that already has a saved pro.** The **Pro** card (B12, section 8) replaces the Needs a pro card. **Change pro** (only while the job is Needs a pro) opens B11; **Remove pro** (any active status) removes it. | Any member | B11 or remove |
| E4 | **Household tab, a new Pro search area row (G5).** Add or edit the ZIP code. It does not search. | Any member | G6 sheet |
| E5 | **Partner's phone, same job.** A partner opening the job sees the Pro card with no steps. No notification exists in v2 (copy never says anyone "was told"). | Any member | Call, Text, Website |

Other places I considered and left out:

- **The Jobs board card gets one marker, "Pro saved"** (icon and words, like the existing "Photo" marker), when the job has a saved pro, and no name (ADR 0006 §3: board rows cost no Google call and can't show a name). No button. Its words join the card's accessible name.
- **A Pros tab, or the Account tab.** No. The tab bar stays Jobs, Household, Account (`job-board.md` §3).
- **A job that isn't marked Needs a pro.** The owner scoped the search to jobs marked Needs a pro, so a plain job gets no button. Marking it is one step (E2).
- **Add job.** No "needs a pro" switch on the Add sheet in v2.2 (Q3).
- **Done, Checked, removed jobs.** A saved pro stays visible on a Done or Checked job (read-only: Call, Text, Website, no Change or Remove). A removed job shows nothing.
- **Status changes** (ADR 0006 §4). If someone takes the job on (**I'll handle it**) or it is assigned, the saved pro stays on the job as a record of who was called. **Remove pro** stays available while the job is active. **Search, save and Change pro work only while the job is Needs a pro.** To pick a different pro after the job moved on, a member marks it Needs a pro again (More, Needs a pro); the Pro card says so (8.2).

## 4. Screen inventory and states

New ids continue `job-board.md` §4. "Denied" means the server says no (session ended, left the household, not allowed). "Updating" is U1 (the migration isn't run). Copy for every cell is in section 12.

| Id | Screen | Empty | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|---|
| B8 | Needs a pro (sheet, changed) | n/a | Busy on the tapped button | Couldn't save | Both buttons dimmed with reason lines | S8; not a member E1 | Closes; B11 opens, or toast only |
| B11 | Find pros (page) | No ZIP: the ZIP ask (P1). Job category Other: the form, not searching | "Finding pros near {ZIP}…" with skeleton cards | Generic error; not set up; rate-limited; paused (12.5) | "Searching needs a connection" with the form kept | S8; job removed or not a member (B4's lines) | Results, or no results |
| B12 | Pro card (on B4) | n/a (it only shows when a pro is saved) | "Loading their details…" | Per code (8.5): couldn't load, business gone, rate-limited, paused | "A pro is saved. Connect to see their details." | S8; `not_allowed`; `bad_state` | Updated card, toast |
| G5 | Pro search area (section of G1) | "Not set yet" with **Add ZIP code** | Part of G1's skeleton | Part of G1's error | Value from cache; **Add or Edit** dimmed | Not a member E1 | The ZIP |
| G6 | ZIP code (sheet) | Empty field (set) or the saved ZIP (edit) | Save busy "Saving…" | Format; couldn't save | **Save** dimmed with reason | S8 | Closes, toast |

## 5. The ZIP flow

### 5.1 Rules

- **One ZIP per household.** Five digits, stored as text so a leading zero survives. It is not a street address and not a location. The app never asks the browser for the device's location, and never shows a location permission prompt (HIG Privacy: ask for only what you need).
- **Asked once, inline,** the first time anyone in the household searches, on the search page itself (P1). Nothing is asked at launch, at sign-up, or on the Household tab unless she goes there.
- **Remembered for everyone.** Once saved, the search page shows "Searching near {ZIP}" and never asks again (WCAG 3.3.7 Redundant Entry).
- **Any member may set, edit or remove it,** with no role named anywhere (section 9).
- **The ZIP tells her who can see it:** "Everyone in your household can see and change it."
- **Used for one thing:** searching Google for businesses. Said in the hint, not in a long policy. The server reads the household's ZIP itself; the browser never sends it with a search (ADR 0006 §2).

### 5.2 Validation

| Input | Result |
|---|---|
| Empty | "Add a 5-digit ZIP code." Focus on the field |
| Letters, or fewer or more than 5 digits | "Use 5 digits, like 12345." |
| Spaces around it | Trimmed, no error |
| A pasted ZIP+4 (`12345-6789`) | The first five digits are used, no error (she didn't do anything wrong) |
| Five digits that aren't a real ZIP | Saved as typed. There is no ZIP lookup (ADR 0006 §1: the ZIP goes into the Google query), so a wrong ZIP shows as "Nothing found", whose help text says to check the ZIP (12.5) |

The database accepts exactly five digits (ADR 0006 §4: ZIP+4 is refused there), so the browser trims a pasted ZIP+4 to its first five before sending. Field: `type="text"`, `inputmode="numeric"`, `autocomplete="postal-code"`, `maxlength="10"` (so a ZIP+4 can be pasted), `pattern` not used for validation (errors are ours, not the browser's bubble), paste allowed. Enter submits. It never auto-submits when the fifth digit is typed. A server `bad_input` shows the same "Use 5 digits" line.

### 5.3 First time, on the search page (P1)

```
B11, no ZIP yet                              
+--------------------------------------+
| < Drip under kitchen sink            |
| Find pros                       (h1) |
+--------------------------------------+
| Where should we look?           (h2) |
| Add the ZIP code for your home.      |
| Hearthlist uses it to search Google  |
| for businesses near you. It never    |
| asks for your street address or your |
| location.                            |
|                                      |
| ZIP code                             |
| [ 12345                            ] |
| 5 digits. Everyone in your household |
| can see and change it.               |
|                                      |
| [      Save ZIP code and search    ] |
+--------------------------------------+
| [ Jobs ]  [ Household ]  [ Account ] |
+--------------------------------------+
```

| # | User action | System response |
|---|---|---|
| 1 | **Save ZIP code and search**, valid | Busy "Saving…". `set_household_zip` stores it, then the search starts (the function reads the ZIP from the household). A polite status "ZIP code saved." then "Finding pros near {ZIP}…" |
| 2 | Invalid | Inline error, focus on the field (5.2) |
| 3 | Offline | Button dimmed with "Back online to save." (it is a write and a search) |
| 4 | `zip_missing` on a later search (a partner cleared it meanwhile) | The ZIP ask appears again in place of the results |
| 5 | Couldn't save | Banner on the page with **Try again**; the ZIP typed stays |

Only the Save button here, plus the page's back link. One primary action (HIG).

### 5.4 Change it from the search page

Once set, the line "Searching near 12345" has a **Change** text button (44 px, accessible name "Change ZIP code"). It opens the same field inline in place of the line, with **Save** and **Cancel**, and the sentence "This changes it for everyone in your household." On Save the new ZIP is stored and the search runs again. I chose inline over a sheet: a sheet on a page is a second layer for one field. There is no "just for this search" ZIP in v2.2 (Q4).

### 5.5 Edit it on the Household tab (G5, G6)

```
G1, new section (above Leave household)
+--------------------------------------+
| Pro search area                  (h2)|
| ZIP code            33701   [ Edit ] |
| Used only to look up local           |
| businesses. Everyone in the          |
| household can change it.             |
+--------------------------------------+

G6 sheet
+--------------------------------------+
| Cancel          ZIP code             |
|--------------------------------------|
| ZIP code                             |
| [ 33701                            ] |
| 5 digits. Hearthlist uses it to      |
| search Google for businesses near    |
| you. It never asks for your street   |
| address or your location.            |
| [ Remove ZIP code ]  (quiet)         |
|--------------------------------------|
| [              Save               ] |  footer, pinned (v2.1)
+--------------------------------------+
```

- G5 is last before **Leave household**. When there is no ZIP the row reads "Not set yet. Add your ZIP code so Hearthlist can search for businesses near you." with **Add ZIP code**.
- G6 follows the v2.1 pinned-footer pattern exactly (`job-board.md` §14): Cancel and title at the top; the one primary, **Save**, full width in the footer; Escape, backdrop tap and swipe mean Cancel; focus opens on the field; the discard guard "Discard your changes?" runs only if the field changed.
- **Remove ZIP code** is a quiet button, no alert (she can type it again in five seconds). Toast "ZIP code removed." After removal the next search asks again (5.3).
- Success: sheet closes, toast "ZIP code saved.", focus on the **Edit** (or **Add**) button.
- No household history line (ADR 0006 §4: no event; the last writer wins). It is a household setting, not a job event.

## 6. B11 Find pros (the page)

### 6.1 Layout at 390 px, results

```
+--------------------------------------+
| < Drip under kitchen sink            |  back link to the job
| Find pros                       (h1) |
+--------------------------------------+
| [offline banner / update banner]     |
| If this is an emergency, call 911 or |  only for the Safety first categories
| your gas or electric company first.  |
|                                      |
| Searching near 33701      [ Change ] |
| Trade                                |
| [ Plumber                         v] |  starts from the job's category
| Picked from the job's category.      |
| Change it if it's not right.         |
| What's the job? (optional)           |
| [                                  ] |
| [             Search               ] |
|                                      |
| These are Google listings. Hearthlist|  Hearthlist's note, outside Google's block
| hasn't checked these businesses and  |
| can't vouch for them. Before any     |
| work, ask for a quote and ask about  |
| licensing and insurance. Ratings come|
| from Google Maps. Google doesn't     |
| verify reviews.                      |
|                                      |
| Results for plumber near 33701  (h2) |
| +----------------------------------+ |  Google's block (border)
| | Google Maps                      | |  attribution row (logo or text)
| | Example Plumbing 1          (h3) | |
| | Mission District, San Francisco  | |
| | 4.7 on Google · 213 reviews      | |
| | See reviews on Google Maps  [↗]  | |
| | (415) 555-0142                   | |
| | [ Call ] [ Text ] [ Website ↗ ]  | |
| | [      Save to this job        ] | |
| +----------------------------------+ |
| ... up to 10                         |
+--------------------------------------+
| [ Jobs ]  [ Household ]  [ Account ] |
+--------------------------------------+
```

The form is at the top and stays after results, so changing the trade or words is a tap away without scrolling. The Search button reads **Search again** once results are showing.

### 6.2 Trades, and the job category map

Fifteen trades, fixed by ADR 0006 §2 (the keys and query phrases are Rafa's constants; the labels are mine). Adding a trade is a one-line change for Rafa and a label here (W2).

**Trades:** Plumber · Electrician · Heating and cooling · Roofer · Gutters · Mold remediation · Locksmith · Appliance repair · Painter · Flooring · Windows and doors · Landscaper · House cleaner · Pest control · Handyman.

| Job category (key) | Starts as (trade key) | Note |
|---|---|---|
| `gas` Gas smell or leak | Plumber (`plumber`) | Emergency note shown |
| `electrical_hazard` Electrical hazard | Electrician (`electrician`) | Emergency note shown |
| `water_leak_active` Water leaking now | Plumber | Emergency note shown |
| `smoke_co_detector` Smoke or CO alarm | Handyman (`handyman`) | Emergency note shown |
| `broken_lock` Lock that won't secure | Locksmith (`locksmith`) | Emergency note shown |
| `leak` Slow leak or drip | Plumber | |
| `roof` Roof | Roofer (`roofer`) | |
| `gutter` Gutters | Gutters (`gutter`) | |
| `mold` Mold | Mold remediation (`mold`) | |
| `plumbing` Plumbing | Plumber | |
| `electrical` Electrical | Electrician | |
| `appliance` Appliance | Appliance repair (`appliance_repair`) | |
| `heating_cooling` Heating and cooling | Heating and cooling (`hvac`) | |
| `walls_paint` Walls and paint | Painter (`painter`) | |
| `floors` Floors | Flooring (`flooring`) | |
| `doors_windows` Doors and windows | Windows and doors (`windows_doors`) | |
| `yard_garden` Yard and garden | Landscaper (`landscaper`) | |
| `cleaning` Cleaning | House cleaner (`house_cleaning`) | |
| `pests` Pests | Pest control (`pest_control`) | |
| `other` Other | Handyman (`handyman`) | A starting point, not a match: the hint says "Pick the kind of work." and the search does **not** run by itself |

Rules:
- The trade is a **suggestion she confirms**, never hidden: the select is always visible, with the hint under it.
- Native `<select>`, in the order above (one hand, long list, familiar). Her change is kept for the visit to this page only; the job's category is never changed by it.
- The five Safety first categories show the same calm note as the Add sheet (`job-board.md` §7.3): "If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board." (`role="note"`, not an alert.) ADR §9 W4 names three categories; I keep all five so this page matches the Add sheet. It is advice, not a statistic, so I haven't added a source link; if the orchestrator wants one, it must be a real page (never invented) and is added to both screens.
- **The job's title, notes, room and photos are never sent to Google.** Only the trade, the household's ZIP (read by the server) and the words she types in the field below.

### 6.3 "What's the job?" (W3: keep, optional)

Optional, up to 60 characters. Label **What's the job? (optional)**, hint "A few words help, like water heater or burst pipe. Sent to Google with the search. Please don't add names or addresses." Empty by default; nothing is pre-filled from the job. The server accepts only letters, digits, spaces and `' - & , .`, so the browser checks the same set first: "Use letters, numbers and spaces only." (a small set of punctuation is allowed silently; the message is deliberately short). Kept: it is the one way to say "water heater" without a trade of its own, and it's optional.

### 6.4 Steps

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | B4 | **Find pros nearby** | B11 opens, focus on the h1. If the household has a ZIP and the trade is a real choice (not Other): the loading state starts at once (status "Finding pros near {ZIP}…"). If there is no ZIP: the ZIP ask (5.3). If the category is Other: the form, not searching |
| 2 | B11 | Waits | Three skeleton cards under the heading; the Search button is busy; `aria-busy` on the results region |
| 3 | B11 | — | Results appear, up to 10, in Google's order (ADR 0006 §2: no re-ranking, no "load more"). A polite status "{n} results for {trade} near {ZIP}." Focus **stays where it was** (the h1), because she didn't act on the page |
| 4 | B11 | Changes the trade or words, **Search** | Loading, then results. Focus moves to the results heading (13.2) because she acted |
| 5 | B11 | **Call** or **Text** | The phone's own call or messages app opens (`tel:` or `sms:`). Hearthlist never learns whether she called. Nothing re-renders when she comes back |
| 6 | B11 | **Website** or **See reviews on Google Maps** | Opens in a new tab with `rel="noopener noreferrer"` |
| 7 | B11 | **Save to this job** | Busy on that button. On success: back to B4, toast "Saved to this job.", focus on the Saved pro heading |
| 8 | B11 | Back link | B4, unchanged |

**Auto-search rules (cost and calm).** Every search is a billed Google call, and the household has 10 searches an hour per person and 30 a day (ADR 0006 §2). So the search runs by itself **only** when she arrives from **Find pros nearby**, **Mark and find pros** or **Change pro** with a ZIP and a trade that isn't the Other starting point. It never runs by itself when she returns to the page in the same visit (results are still in memory), after an error, when offline, when rate-limited, or when the app comes back to the foreground. Returning from a phone call must not refetch. If the app was unloaded while she was on the call, the page opens with the form and the line "Your last search wasn't kept. Search again." (results are never stored).

### 6.5 States of B11

Each state maps to a code in ADR 0006 §2's error table (12.10).

| State | What she sees |
|---|---|
| **Needs a ZIP** (none saved, or `zip_missing`) | The ZIP ask (5.3) in place of the form and results |
| **Ready** (no auto-search: Other, or after an error) | Form, Search button, and under it "Pick a trade, then search." No results area |
| **Loading** | Form (Search busy "Searching…"), the status "Finding pros near {ZIP}…", three skeleton cards. After 8 seconds the status adds "This is taking a little longer." (the client gives up at 12 s) |
| **Results** | The note, the Google container (attribution row, cards), up to 10 |
| **No results** | "Nothing found for {trade} near {ZIP}." and "Try a different trade, or fewer words. If the ZIP code isn't right, change it." The form stays; the note and attribution row are hidden (nothing to attribute) |
| **Error** (`upstream_error`, `upstream_timeout`, network) | In the results' place: "Couldn't search. Check your connection and try again." **Try again** |
| **Server problem** (`server_error`) | "Something went wrong on our side. Try again in a little while." **Try again** |
| **Offline** | Banner: "You're offline. Searching for pros needs a connection." The Search button is dimmed (`aria-disabled`) with "Back online to search." under it. The form keeps what she typed. Anything already on screen stays until she leaves |
| **Rate-limited** (`rate_limited`, `retry_after_seconds`) | "That's a lot of searches for now. Try again in about {time}." with the time from the server (12.5). **Try again** stays available; pressing it early gets the same message |
| **Paused** (`unavailable`: the kill switch or Google's daily cap) | "Finding pros is paused. Try again later." (the ADR's wording) with **Back to the job** |
| **Not set up** (no Google key yet) | Card: "Pro search isn't set up yet." / "Hearthlist can't look up local businesses yet. Nothing you did caused this. The job stays marked Needs a pro, so you can come back to it." **Back to the job**. ADR 0006 has no separate code for a missing key (`server_error`) or for the kill switch (`unavailable`), so today both would read as a problem or as "paused". I ask Theo for a distinct `not_set_up` answer (15, item 1) |
| **Updating** (the ZIP function or table isn't there, ADR 0005 §9) | U1 in the results' place |
| **Permission denied** | Session ended (`unauthorized`, `forbidden`): S8. `not_found`: the B4 line "This job was removed." with **Back to jobs** |
| **Job changed** (`bad_state`: it isn't Needs a pro any more) | "This job changed while you were looking. Here's the latest." and back to B4 |

Not-set-up and paused never say "API", "key", "quota" or "Google billing".

## 7. The result card

### 7.1 Content and order (W5)

One `<li>` per business, in a `<ul>`, up to ten, in the order Google returns them. Top to bottom:

| # | Part | Detail |
|---|---|---|
| 1 | Business name | `h3`, the Google display name, **never clamped**: it wraps (Sable's visual spec §2 row 9; truncating hides information) |
| 2 | Area | `area` from Google (a short address such as "Mission District, San Francisco"), when present. It tells two same-named businesses apart and shows how near they are. Plain text, not a street address of the household's |
| 3 | Rating and reviews | "4.7 on Google · 213 reviews", with a decorative star |
| 4 | Reviews link | "See reviews on Google Maps" with an external-link icon. Opens Google Maps in a **new tab** (`target="_blank"`, `rel="noopener noreferrer"`). The link is the response's `maps_url` (ADR 0006 §5.5 calls it "View on Google Maps"; I kept "See reviews on Google Maps" because the owner asked for a link to the reviews) |
| 5 | Phone number | `phone_display`, as plain text. Hidden if Google lists none; then "No phone number listed." |
| 6 | Actions row | **Call**, **Text** (touch devices), **Website** (with external-link icon) |
| 7 | Save | **Save to this job**, full width, the card's one primary action |

No hours, photos, "open now", price, distance or category tags. Closed businesses are dropped by the server.

### 7.2 Rating and review count

- Visible: `4.7 on Google · 213 reviews` (the ADR's wording). One review: `1 review`. Over 999: locale grouping, `1,204 reviews`. Rating to one decimal, tabular numerals.
- No rating, or no reviews: "No Google rating yet." No stars, no "0".
- **Screen readers** hear one sentence and nothing else: "Rated 4.7 out of 5 on Google, 213 reviews." (the visible text is `aria-hidden`; a visually hidden span carries the sentence.) With none: "No Google rating yet."
- Never colour-coded, never a badge, "top rated" label or Hearthlist score.

### 7.3 Call and Text

| Control | Shown when | Link | Accessible name |
|---|---|---|---|
| **Call** | Google lists a phone | `tel:` + `phone_href` | "Call: {name}" |
| **Text** | Google lists a phone **and** the device is touch-first (`(any-pointer: coarse)`) | `sms:` + `phone_href`, **no prefilled message** | "Text: {name}" |
| **Website** | The response has an `http` or `https` website | link, new tab | "Website: {name}, opens in a new tab" |

My choice on Text: **show it on phones, whether or not the number takes texts,** because Google doesn't say if a number is mobile or landline, and guessing wrong would hide the button from the people who need it. On a desktop browser there is no messages app to open, so Text is hidden; Call and the printed number remain. No `sms:` body: it would need her address or job to be useful, and we send neither. The cost of showing Text on a landline is one message that goes nowhere; Quinn checks it on a real phone and Q6 asks the owner. All three are real links (`<a>`), styled as buttons, 44 px high, never running script on tap.

### 7.4 Save to this job

- A tap saves it (`save_chore_pro`, only while the job is Needs a pro; no alert, the pro is a pointer). On success: back to B4, toast "Saved to this job.", focus on the Saved pro heading. **Final:** the toast has no name, so no Google data crosses between pages (review of the build, call a).
- If a pro is already saved (she came from **Change pro**), that business's card shows **Saved to this job** (a bookmark icon plus text in the text colour, not a button, not a check, not green) and the other cards offer **Save to this job**, which replaces it. Toast: "Saved to this job, in place of the one before." The B4 card shows "Saved by {Name}, {date}", so a change is never silent between partners (section 9). Because no name is carried between pages, the toast can't name either business, and History says only "saved a pro".
- Busy per card ("Saving…"); a second tap is ignored. `bad_state` (the job left Needs a pro) uses "This job changed while you were looking. Here's the latest." and returns to B4.
- Saving never calls, texts, books or sends anything.

### 7.5 Google's block and attribution (ADR 0006 §5, which wins)

- **Google content looks separate from Hearthlist content.** The attribution row and the cards sit inside one bordered container (the "Google block"). Hearthlist's own words (the note, the headings, the Save buttons' toasts) sit outside it. The note therefore sits **above** the block, not inside.
- **The attribution row** is the first row inside the block: the official Google Maps logo, unmodified, 16 to 19 px high, self-hosted under `site/app/`, in the variant that suits the surface; where it doesn't fit, the text "Google Maps" (`translate="no"`, no wrapping, weight 400, 12 to 16 px, at least 4.5:1 contrast). Sable picks logo or text per surface. The logo's alt text is "Google Maps".
- **Third-party attributions:** if a result carries any, each provider name is shown next to the Google Maps attribution, as a link to `provider_uri` when present.
- The saved pro on B4 has the same container (8.1). **The attribution stands alone as exactly "Google Maps"**: no lead words such as "Results from" or "Contact details from" (the mark is unaltered; the heading and the honest note already say these are Google listings). It appears at the top of the panel and again at the bottom of a long results panel (Sable's §2 row 3; Vera confirms "near the top or bottom").
- No map, no geolocation. The CSP stays as it is (a self-hosted logo, links that are navigations).

### 7.6 The honest note (Hearthlist's words, above the block)

Always visible; never collapsed, dismissed or hidden at large text. `role="note"`. Wording (the owner's example, joined to ADR 0006 §5.4 and §5.6):

"These are Google listings. Hearthlist hasn't checked these businesses and can't vouch for them. Before any work, ask for a quote and ask about licensing and insurance. Ratings come from Google Maps. Google doesn't verify reviews."

Why "ask about licensing and insurance" and not "ask for proof of license": the rule differs by state and trade (a house cleaner may need none), and the ADR forbids calling any business licensed or insured. Asking is advice to her, not a claim about them. This is the sentence for Theo or Vera to veto if they think "licensing" and "insurance" read as a promise; the fallback is the ADR's line alone ("Hearthlist hasn't checked these businesses.").

## 8. B12 The saved pro on the job page

### 8.1 Layout at 390 px, details loaded

```
B4, under the status and primary action, above Details
+--------------------------------------+
| Saved pro                        (h2)|  constant heading, every state
| +----------------------------------+ |  Google's block
| | Google Maps                      | |
| | Example Plumbing 1          (h3) | |
| | 4.7 on Google · 213 reviews      | |
| | (415) 555-0142                   | |
| | [ Call ] [ Text ] [ Website ↗ ]  | |
| | See reviews on Google Maps  [↗]  | |
| +----------------------------------+ |
| Saved by Sam, Dec 9                  |
| From Google. Hearthlist hasn't       |
| checked this business.               |
| [ Change pro ]    [ Remove pro ]     |
+--------------------------------------+
```

Reads as "Saved pro, Example Plumbing 1" to a screen reader. The `h2` "Saved pro" is Hearthlist's and is constant, so focus always has a target (loading, offline, error and `place_gone` have no name). The name is an `h3` inside Google's block (ADR §5.3, and Sable's `docs/design/visual/find-a-pro.md` §2 row 5). That satisfies the owner's "Pro: {name}" in meaning: the partner sees the pro's name directly under "Saved pro".

### 8.2 What it shows

| Part | Detail |
|---|---|
| Heading | `h2` "Saved pro" (constant) |
| In Google's block | The attribution row (just "Google Maps"); the name as an `h3`, never clamped; the area line; **the same rating line as a result card** ("4.7 on Google · 213 reviews", fetched live on this visit so it is not stale; I accepted Sable's option); the phone as text; **Call**, **Text**, **Website** as in 7.3; "See reviews on Google Maps"; any third-party attribution |
| Saved by | "Saved by {Name}, {Dec 9}" (the person's own: "Saved by you, {Dec 9}"). It comes from our table, not Google, so it shows even when the details can't load |
| Honest line | "From Google. Hearthlist hasn't checked this business." |
| **Change pro** | Only while the job is Needs a pro (W7). When it isn't, in its place: "To pick a different pro, mark this job Needs a pro again." (More, Needs a pro) |
| **Remove pro** | While the job is active. Error colour with an icon, quiet |
| Terminal jobs (Checked, removed from the board) | Read-only: no Change or Remove. This includes **Done**: `remove_chore_pro` works only while the job is active (Open, Assigned, In progress, Reopened, Needs a pro), so a Done job shows the pro read-only |

**When it loads** (ADR 0006 §3): the card asks `POST /api/pros/saved` when she opens the job and a pro is saved, **once per visit**, and holds the answer in memory. Refreshes after other actions on the same visit (claim, edit) don't call Google again. She can press **Try again** if it failed. The board shows only a "Pro saved" marker.

### 8.3 Change and remove

| # | User action | System response |
|---|---|---|
| 1 | **Change pro** (Needs a pro only) | B11 opens with auto-search as in E3. The saved business, if it appears, shows **Saved to this job** |
| 2 | **Remove pro**, job is **Needs a pro** | The pro is removed at once (`remove_chore_pro`). The card goes back to the Needs a pro card. Toast "Removed the saved pro." with **Undo**, 8 seconds, paused on hover or focus (WCAG 2.2.1). Focus goes to **Find pros nearby** |
| 3 | **Undo** | `save_chore_pro` with the same place ID, which the page still holds. Toast "Put the pro back." Focus on the Saved pro heading; the details load again |
| 4 | **Undo**, but the job left Needs a pro in the 8 seconds | The server answers `bad_state`: "Couldn't put it back. The job changed. You can mark it Needs a pro and search again." |
| 5 | **Remove pro**, job is **Open, Assigned, In progress or Reopened** | **An alert**, because Undo is impossible: `save_chore_pro` works only in Needs a pro. Title "Remove this pro?" Body "They leave this job. To add one again, mark the job Needs a pro and search." Buttons **Remove pro** (destructive) and **Keep pro** (focused) |
| 6 | Undo after the toast is gone | Not offered |

The ADR's rules decide this: remove works in any active status; save only in Needs a pro (ADR 0006 §4). So Undo exists only in the one status where it can work, and the alert covers the rest, which is the fallback I listed. The toast and alert use "the pro", not the name, so the name never lingers in a toast history or a log.

### 8.4 History lines (`chore_events`)

Added to the table in `job-board.md` §8.5. ADR 0006 §4: events carry no place ID and no name, so the owner's "{Name} saved {Pro} for this job." can't be used.

| Event | Line |
|---|---|
| `pro_saved` (a first save, or a change: both are a save) | {Name} saved a pro for this job. |
| `pro_removed` | {Name} removed the saved pro. |

Nothing in History says anyone "booked", "hired" or "was told". Marking the job Needs a pro already writes `needs_pro`.

### 8.5 States of the Pro card

Codes are from ADR 0006 §2.

| State | What she sees |
|---|---|
| Loading | Heading "Saved pro", "Saved by {Name}, {date}", and "Loading their details…" (a skeleton block in Google's panel). No name, no Call |
| Loaded | As 8.1 |
| **Offline** | "A pro is saved. Connect to see their details." with "Saved by {Name}, {date}". **Remove pro** and **Change pro** dimmed with reasons (12.9). No Call: without the details there is no number to dial |
| `place_gone` (410) | "This business isn't on Google Maps any more." and "You can remove it from this job and find another." with **Remove pro**, and **Change pro** if the job is Needs a pro |
| `rate_limited` (429) | "That's a lot of lookups for now. Try again in about {time}." with **Try again** |
| `unavailable` (503) | "Finding pros is paused. Try again later." (no button: pressing again can't help) |
| `upstream_error`, `upstream_timeout`, network | "Couldn't load their details. Check your connection and try again." **Try again** |
| `server_error` | "Something went wrong on our side. Try again in a little while." **Try again** |
| `bad_state` (no pro saved any more) | "This job changed while you were looking. Here's the latest." The page refreshes |
| Permission denied | S8, or `not_found` ("This job was removed.") |
| Updating | U1 |

In every failure and offline state the message is Hearthlist's own text, shown under the heading and outside Google's panel (there is nothing from Google to put in it), `role="alert"` once for failures. The heading, "Saved by" and the honest line still show, so the partner knows a pro was chosen even when Google's details can't load.

## 9. Permissions

These match ADR 0006 §4 (the RPCs enforce them; the buttons are a courtesy).

| Action | Who | Job status | RPC |
|---|---|---|---|
| Open Find pros and search | Any member | Needs a pro | `pro_search_begin` |
| Save a pro, or change it (a second save) | Any member | **Needs a pro only** | `save_chore_pro` |
| Remove a pro | Any member | Any active status (Open, Assigned, In progress, Reopened, Needs a pro; not Done) | `remove_chore_pro` |
| See the saved pro's details | Any member | Any status | `pro_details_begin`, then `POST /api/pros/saved` |
| Set, edit, remove the household ZIP | Any member | n/a | `set_household_zip` |
| Mark Needs a pro | Any member (unchanged) | Active | unchanged |

On a terminal job (Checked, removed from the board) the saved pro is read-only.

**Not** "same as editing the job" (creator or assignee). My reasons:
- Jessica must be able to do this alone at 11 p.m. when Ryan is travelling, even if he created the job.
- Tying it to creator or assignee would make one partner ask permission to write down a plumber's number: the kind of small asymmetry the household spec avoids.
- Because any member can change it, **transparency stands in for permission:** "Saved by {Name}, {date}" on the card, a History line for every save and removal, and (in Needs a pro) Undo on remove.

Errors: `not_found` for a non-member (the same answer as no such job), `bad_state` when the status is wrong. The server doesn't need to know who created or has the job.

## 10. Changes to existing job-board screens

These edits have been **folded into `docs/design/flows/job-board.md`** (2026-12-09, after ADR 0006). This table is the list of what changed.

| Where | Change |
|---|---|
| B8 (`job-board.md` §8.2, §12.8, §13) | The placeholder says "Pro Match isn't available yet". Replace with 12.2. It gains a pinned-footer primary, **Mark and find pros**, and a quiet **Only mark it** (the old **Keep on the board**). Needs a pro joins the sheets-with-a-primary list in §14 (v2.1) |
| B4 "Waiting for a pro" card (§12.8) | Becomes the Needs a pro card (12.2), with **Find pros nearby**. Its old line "Pro Match isn't available yet" goes |
| B4 layout (§8.1) | The Pro card (B12) sits under the status and primary action, above Details |
| §13 "Needs a pro: an honest placeholder" | No longer a placeholder. The sentence "no list of pros, no Places data, no phone number" no longer holds; the lines "no booking, no price, no quote, no date, no 'vetted'" still do |
| §8.5 History | Two new lines (8.4) |
| G1 (§9.1) | A new Pro search area section above Leave household (5.5) |
| B1 card (§6.4) | A "Pro saved" marker, no name (3) |
| §11.1a reasons | New offline reason lines (12.9) |
| §15 content integrity | "No Places data" no longer applies. "No vetted, verified pro, book, quote, reminder or notification promise" still does |
| `knowledge/ux-designer-apple-hig/docs/03-hig-privacy-permissions.md` | Its Location row ("Find pros near me", "Share your location") conflicts with the owner's choice (no location permission). The owner's choice wins; agent-builder should update it. Not edited by me |

## 11. Offline

Per `job-board.md` §11: the board reads from cache, changes are blocked, nothing is queued. This feature adds one thing: **searching is a read that needs the network**, so it gets its own line rather than the "changes need a connection" line.

| Part | Behaviour |
|---|---|
| Line for search | "You're offline. Searching for pros needs a connection." (banner on B11) |
| Search button | `aria-disabled="true"` (not removed, not `disabled`), reason "Back online to search." in `aria-describedby`; activating it announces the line politely |
| Form | Keeps what she typed and the trade |
| Results already shown | Stay on screen until she leaves; **Call**, **Text** keep working (they leave the app); **Website** and **See reviews** open a tab that fails by itself, which is the browser's job. **Save to this job** is dimmed ("Back online to save this pro.") |
| Results later | Not stored, so they are gone on return. Said plainly in 6.4 |
| Saved pro on B4 | "A pro is saved. Connect to see their details." (8.5). The place ID may sit in the cached board, so the card knows a pro exists; the name and number are never cached |
| ZIP | G5 shows the value from cache; **Add**, **Edit** and **Save ZIP code** are dimmed with reasons (12.9) |
| Coming back | "You're back online." once. **No automatic search.** She presses **Search** when she wants it (it spends quota) |

## 12. Copy deck (every string)

**This section is final and the single source of truth for Juno** (reconciled with ADR 0006, D31 and Sable's `docs/design/visual/find-a-pro.md` §2 on 2026-12-09). Where Sable's visual spec and this section differ on words, this section wins.

Same rules as `job-board.md` §12: sentence case; "job", never "task" or "chore"; first names only; straight apostrophes; no exclamation marks, "Oops" or "Error". **These words never appear about these businesses:** vetted, verified, background-checked, licensed, insured, trusted, certified, approved, recommended, top-rated, best, guaranteed, "Hearthlist pro". The one use of "licensing and insurance" is advice to her to ask (12.6). Nothing says booked, hired, quoted, or "we'll notify". "Pro Match" does not appear. "Pros" is used for the feature and the loading line the owner wrote; listings are called "businesses" or "results".

### 12.1 Common additions

| Where | Text |
|---|---|
| Buttons | Find pros nearby · Mark and find pros · Only mark it · Search · Search again · Searching… · Save to this job · Saved to this job · Saving… · Call · Text · Website · Change · Change pro · Remove pro · Keep pro · Undo · Save ZIP code and search · Add ZIP code · Edit · Remove ZIP code · Back to the job · Back to jobs |
| Page title / h1 | Find pros – Hearthlist · Find pros |
| Back link | {job title} (accessible name "Back to {job title}") |
| Card marker (B1) | Pro saved |

### 12.2 Needs a pro: sheet and card (B8, B4)

| Element | Text |
|---|---|
| Sheet title / toolbar | Needs a pro · Close |
| Sheet body | Mark this job as Needs a pro, then look up local businesses on Google. You choose who to call. Hearthlist doesn't book anyone for you. |
| Sheet buttons | **Mark and find pros** (pinned footer, primary) · Only mark it (quiet, in the body) |
| Toast | Marked as Needs a pro. (both buttons) |
| Card (no saved pro) | Needs a pro · Look up local businesses on Google, then call or text them yourself. Hearthlist doesn't book anyone for you. This job stays on the board until someone takes it on or marks it done. · **Find pros nearby** |
| Error | Couldn't save. Check your connection and try again. (as B8 today) |

### 12.3 The ZIP code (P1, inline change, G5, G6)

| Element | Text |
|---|---|
| P1 heading / body | Where should we look? · Add the ZIP code for your home. Hearthlist uses it to search Google for businesses near you. It never asks for your street address or your location. |
| Label / placeholder / hint | ZIP code · 12345 · 5 digits. Everyone in your household can see and change it. |
| P1 button / busy | Save ZIP code and search · Saving… |
| Status | ZIP code saved. |
| Search line | Searching near {ZIP} · Change (accessible name "Change ZIP code") |
| Inline change note | This changes it for everyone in your household. · Save · Cancel |
| Errors | Add a 5-digit ZIP code. · Use 5 digits, like 12345. · Couldn't save the ZIP code. Check your connection and try again. |
| G5 | Pro search area · ZIP code · {33701} · Edit (accessible name "Edit ZIP code") · Used only to look up local businesses. Everyone in the household can change it. |
| G5 empty | Not set yet. Add your ZIP code so Hearthlist can search for businesses near you. · Add ZIP code |
| G6 | ZIP code · Cancel · Save · 5 digits. Hearthlist uses it to search Google for businesses near you. It never asks for your street address or your location. · Remove ZIP code |
| Toasts | ZIP code saved. · ZIP code removed. |
| Discard (only if the field changed) | Discard your changes? · What you've entered won't be saved. · Discard changes · Keep editing |

### 12.4 Search form (B11)

| Element | Text |
|---|---|
| Safety note (Safety first categories) | If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board. |
| Trade label / hint | Trade · Picked from the job's category. Change it if it's not right. · (Other) Pick the kind of work. |
| Trades (in this order) | Plumber · Electrician · Heating and cooling · Roofer · Gutters · Mold remediation · Locksmith · Appliance repair · Painter · Flooring · Windows and doors · Landscaper · House cleaner · Pest control · Handyman |
| Details label / hint | What's the job? (optional) · A few words help, like water heater or burst pipe. Sent to Google with the search. Please don't add names or addresses. |
| Details error | Use letters, numbers and spaces only. |
| Ready line | Pick a trade, then search. |
| Not kept | Your last search wasn't kept. Search again. |

### 12.5 States (B11)

`{time}` for a rate limit comes from `retry_after_seconds`: under 90 seconds "a minute"; under 90 minutes "{n} minutes"; otherwise "{n} hours" (rounded up).

| State | Text |
|---|---|
| Loading | Finding pros near {ZIP}… · slow: This is taking a little longer. |
| Result status (polite) | {n} results for {trade} near {ZIP}. · 1 result for {trade} near {ZIP}. |
| No results | Nothing found for {trade} near {ZIP}. · Try a different trade, or fewer words. If the ZIP code isn't right, change it. |
| Offline | You're offline. Searching for pros needs a connection. · reason: Back online to search. |
| Generic error | Couldn't search. Check your connection and try again. · Try again |
| Server problem | Something went wrong on our side. Try again in a little while. · Try again |
| Rate-limited | That's a lot of searches for now. Try again in about {time}. · Try again |
| Paused | Finding pros is paused. Try again later. · Back to the job |
| Not set up (needs Theo's distinct answer) | Pro search isn't set up yet. · Hearthlist can't look up local businesses yet. Nothing you did caused this. The job stays marked Needs a pro, so you can come back to it. · Back to the job |
| Updating | U1 as `job-board.md` §12.12 |
| Job changed | This job changed while you were looking. Here's the latest. |
| Session ended | S8 as `auth.md` §9 |

### 12.6 Results and the result card

| Element | Text |
|---|---|
| The honest note (Hearthlist's words, above Google's block) | These are Google listings. Hearthlist hasn't checked these businesses and can't vouch for them. Before any work, ask for a quote and ask about licensing and insurance. Ratings come from Google Maps. Google doesn't verify reviews. |
| Results heading | Results for {trade} near {ZIP} (trade in lower case) |
| Attribution row | Google Maps (the official logo; text "Google Maps" where it doesn't fit; logo alt text "Google Maps") |
| Area | {Mission District, San Francisco} (Google's, when present) |
| Rating (visible) | {4.7} on Google · {213} reviews · {4.7} on Google · 1 review · No Google rating yet |
| Rating (screen reader) | Rated {4.7} out of 5 on Google, {213} reviews. · Rated {4.7} out of 5 on Google, 1 review. · No Google rating yet. |
| Reviews link | See reviews on Google Maps · accessible name: See reviews on Google Maps for {name}, opens in a new tab |
| Phone | {(415) 555-0142} · No phone number listed. |
| Actions | Call · Text · Website · accessible names: Call: {name} · Text: {name} · Website: {name}, opens in a new tab |
| Save | Save to this job · accessible name: Save to this job: {name} · after: Saved to this job (bookmark icon plus text, no fill) |
| Toasts | Saved to this job. · Saved to this job, in place of the one before. |
| Errors | Couldn't save this pro. Check your connection and try again. · `bad_state`: Job changed (12.5) |
| Offline reason | Back online to save this pro. |

### 12.7 The saved pro (B12) and the board marker

| Element | Text |
|---|---|
| Heading | Saved pro (constant `h2`, every state) |
| In Google's block | Google Maps (logo or text, nothing else in the row) · {name} (`h3`) · {area} · {4.7} on Google · {213} reviews · {phone} · Call · Text · Website · See reviews on Google Maps (names and rating strings as 12.6) |
| Saved by | Saved by {Name}, {Dec 9} · Saved by you, {Dec 9} |
| Honest line | From Google. Hearthlist hasn't checked this business. |
| Change | Change pro (accessible name "Change pro for this job") · when the job isn't Needs a pro: To pick a different pro, mark this job Needs a pro again. |
| Remove | Remove pro (accessible name "Remove pro from this job") |
| Loading | Loading their details… |
| Offline (final) | A pro is saved. Connect to see their details. (no name, no Call; Sable's draft "Pro saved. Connect…" is replaced by this line) |
| `place_gone` (final) | This business isn't on Google Maps any more. · You can remove it from this job and find another. · Remove pro · (Change pro, only in Needs a pro) |
| `rate_limited` (final) | That's a lot of lookups for now. Try again in about {time}. · Try again (`{time}` as 12.5) |
| `unavailable`, the "paused" state (final) | Finding pros is paused. Try again later. (no button) |
| Network, `upstream_error`, `upstream_timeout` | Couldn't load their details. Check your connection and try again. · Try again |
| `server_error` | Something went wrong on our side. Try again in a little while. · Try again |
| Remove toast (Needs a pro) | Removed the saved pro. · Undo |
| Undo toast / failure | Put the pro back. · Couldn't put it back. The job changed. You can mark it Needs a pro and search again. |
| Remove alert (any other status) | Remove this pro? · They leave this job. To add one again, mark the job Needs a pro and search. · Remove pro · Keep pro |
| Board card marker | Pro saved (adds ", pro saved" to the card's accessible name) |

### 12.8 History (added to `job-board.md` §8.5)

| Event | Line |
|---|---|
| `pro_saved` | {Name} saved a pro for this job. |
| `pro_removed` | {Name} removed the saved pro. |

### 12.9 Offline reason lines (added to `job-board.md` §11.1a)

| Control | Reason line |
|---|---|
| Search · Search again · Mark and find pros | Back online to search. |
| Save to this job | Back online to save this pro. |
| Change pro | Back online to change the pro. |
| Remove pro | Back online to remove the pro. |
| Add ZIP code · Edit (ZIP) · Save ZIP code and search · Remove ZIP code | Back online to change the ZIP code. |
| Only mark it | Back online to change this job. |

"Being updated" reason, as the job board: "Not ready yet. Try again in a little while." **Find pros nearby** is a link to a page, so it works offline (B11 opens with the offline line). Only the search is blocked.

### 12.10 Error map: one meaning each, no blame

Aligned with the ADR 0006 §2 error table. The client maps each code to words; the raw code is never shown.

| Status, code | Where | Text |
|---|---|---|
| 400 `bad_input` | Search, ZIP | Usually caught on the device first. ZIP: Use 5 digits, like 12345. Details: Use letters, numbers and spaces only. Otherwise: Something didn't look right. Check what you entered and try again. |
| 401 `unauthorized`, 403 `forbidden` | Any | S8 (session ended) |
| 404 `not_found` | Job | This job was removed. (with **Back to jobs**) |
| 409 `bad_state` | Search, save, undo, saved pro | This job changed while you were looking. Here's the latest. (Undo: 12.7) |
| 409 `zip_missing` | Search | The ZIP ask (5.3), no error text |
| 410 `place_gone` | Saved pro | This business isn't on Google Maps any more. (with **Remove pro**) |
| 429 `rate_limited` (+ `retry_after_seconds`) | Search, saved pro | That's a lot of searches for now. Try again in about {time}. · saved pro: That's a lot of lookups for now. Try again in about {time}. |
| 502 `upstream_error`, 504 `upstream_timeout`, network, client timeout (12 s) | Search | Couldn't search. Check your connection and try again. |
| 502 / 504 / network | Saved pro | Couldn't load their details. Check your connection and try again. |
| 503 `unavailable` (kill switch `PROS_ENABLED=false`, or Google's daily cap) | Search, saved pro | Finding pros is paused. Try again later. |
| 500 `server_error` (includes a missing key today) | Search, saved pro | Something went wrong on our side. Try again in a little while. |
| Missing function or table (`PGRST202`, `42P01`) | ZIP, saved pro | U1: Hearthlist is being updated |
| `not_allowed` (RPC) | Remove, save | You can't do that on this job. |
| Couldn't save, any | Save, ZIP, remove | Couldn't save. Check your connection and try again. (specific lines in 12.3, 12.6) |
| No results (not an error) | Search | Nothing found for {trade} near {ZIP}. |

"Pro search isn't set up yet" (12.5) needs its own answer from the server; see 15, item 1.

## 13. Focus and announcements

### 13.1 Opening and leaving

| Moment | Focus goes to |
|---|---|
| **Find pros nearby** (or **Change pro**) opens B11 | The h1 "Find pros" (`tabindex="-1"`). Title "Find pros – Hearthlist" |
| **Mark and find pros** succeeds | The h1 of B11 (the sheet closes first; the opener is gone, so focus doesn't return to B4) |
| **Only mark it** succeeds | The status chip on B4 (as today) |
| Back link | The **Find pros nearby** or **Change pro** button that opened it |
| **Save to this job** succeeds | B4's Saved pro heading (`tabindex="-1"`), toast announced |
| **Remove pro** (toast path, Needs a pro) | The Needs a pro card's **Find pros nearby** |
| **Remove pro** (alert path) | The alert focuses **Keep pro**; after **Remove pro**, the status chip |
| **Undo** | The Saved pro heading |
| Pro card details load | Nothing moves; a polite status "Details loaded." is **not** announced (it would repeat on every visit); failures use `role="alert"` once |
| G6 opens | The ZIP field (as Your name). Escape, backdrop and swipe mean Cancel; focus returns to **Edit** or **Add ZIP code**. After Save, focus on that same button |
| Inline **Change** on B11 | The ZIP field. After Save or Cancel, back on **Change** |

### 13.2 Order and live regions on B11

- Tab order: skip link, back link, h1, safety note (not focusable), **Change**, trade select, "What's the job?", **Search**, the honest note (not focusable), results heading, attribution row (not focusable), then each card in turn (reviews link, **Call**, **Text**, **Website**, **Save to this job**), tab bar. No **Add job** pill on this page.
- **Loading:** a polite status "Finding pros near {ZIP}…" the moment it starts. The button's busy state is also `aria-busy`. Nothing repeats.
- **Results ready:** a polite status "{n} results for {trade} near {ZIP}." If **she pressed Search**, focus moves to the results `h2` (`tabindex="-1"`). If the search started by itself on arrival, focus stays on the h1 and only the status speaks. Moving focus unasked would pull her away from what she may be reading.
- **No results, error, rate-limited, paused, not set up:** `role="alert"` once on the message's title, so it is spoken when it appears; the form stays reachable.
- **ZIP errors:** inline, linked with `aria-describedby`, `aria-invalid`, `role="alert"` once for the first, focus on the field (`job-board.md` §14).
- **Toasts:** `role="status"`, 6 s (8 s with Undo), paused on hover or focus. The Undo toast's button is reachable by keyboard before it disappears.
- **Returning from a call:** nothing is announced, nothing re-renders, focus stays on the button she used. The page doesn't refetch on `visibilitychange`.

### 13.3 Other accessibility notes

- **Links, not buttons, for anything that leaves the app** (Call, Text, Website, reviews). External links have the icon and the words "opens in a new tab" in the accessible name.
- **Names that include the visible label** (WCAG 2.5.3): "Call: {name}", "Save to this job: {name}", "See reviews on Google Maps for {name}, opens in a new tab", "Website: {name}, opens in a new tab".
- **Rating** is read as one sentence (7.2); the star is decorative; colour is never the only signal.
- **Targets** 44 by 44 px, including **Change**, the trade select and every action in the card row; the row wraps at 320 px and at 200 % text (three buttons plus Save stack).
- **Focus not obscured** (WCAG 2.4.11): the tab bar covers the bottom, so the list has `padding-bottom` and `scroll-padding-bottom`.
- **No drag or swipe.** Nothing on these screens is gesture-only.
- **Contrast:** the Google logo in dark mode uses Google's own dark-surface version; the note and caption text pass 4.5:1 on the glass surface at its worst background (Sable).
- **Reduced motion:** skeleton pulse off, a cross-fade for the results.
- **Redundant entry** (WCAG 3.3.7): ZIP once; the trade comes from the job; "What's the job?" is the only thing typed, and is optional.
- **Language:** phone numbers are text, not images, so they can be selected and read; the number formats in the device's locale.

### 13.4 Why the pinned sheet footer doesn't apply to results

The v2.1 pinned footer (`job-board-review.md` §9) is for a **sheet with one primary action** that sits at the bottom, reachable by thumb. B11 is a page with a scrolling list and up to ten cards, each with its own **Save to this job**. There is no single primary action, so there is no footer. The tab bar already sits at the bottom, and nothing floats over the list.

The pinned footer **does** apply to the small sheets in this feature: **B8** (primary **Mark and find pros**) and **G6** (primary **Save**). For both, the rules in `job-board.md` §14 stand: Cancel or Close at the top, the primary last in tab order, Enter submits where there is a text field, nothing hidden behind it (2.4.11), and the offline or "being updated" reason shown in words under the button inside the footer.

## 14. Fairness, privacy and integrity

**Fairness**
- Any member can do everything here; no screen says who "owns" the job or the household.
- "Saved by {Name}" and a History line make every change visible, with no blame in the words.
- The ZIP is shared by everyone and says so.
- Results have no Hearthlist ranking. The order is Google's, and the note says the ratings come from Google Maps and aren't verified.

**Privacy** (`privacy` skill)
- **No location permission, no street address.** The ZIP is a coarse area. It is the only location the household gives, and it is stored on the household, not on a person.
- **What Google sees:** the ZIP (inside the query, sent by our server, never by the browser), the trade phrase, and the words she types. Never the job's title, notes, room, photos, the household's name, any member's name or any email, and no device location (ADR 0006 §5.8). The words field says "Sent to Google with the search."
- **Nothing from Google is kept except the place ID** (ADR 0006 §3). Results and the saved pro's details live in page memory only: no `localStorage`, `sessionStorage`, IndexedDB, service worker cache, log or analytics event. Her form entries (trade, words) may be kept for the visit. The place ID may sit in the cached board.
- **Logs and analytics:** no ZIPs, search words, place IDs, business names or phone numbers. If events are added, `pro_search` and `pro_saved` with ids only, never the trade, ZIP, query or business (ADR 0006 §5.8).
- **Tapping Call or Text is the person's act.** Hearthlist records nothing about it and sends no message, ever. `sms:` carries no prefilled text.
- **The Privacy Policy and Terms must say that searches go to Google Maps and link Google's terms** before any real household uses this (ADR 0006 owner question 3; `privacy` skill rule 8). The owner supplies the legal text; Juno builds the pages.

**Content integrity** (`content-integrity`)
- No "vetted", "verified", "background-checked", "licensed", "insured", "trusted", "certified", "approved", "recommended" or "top-rated" about these businesses (ADR 0006 §5.6). The only mention of licensing is advice to her to ask. Not in the UI, the toasts, the History lines, alt text, the loading line or the empty states.
- The rating and review count are Google's, labelled as Google's, with Google's attribution visible. No star badge, no "Hearthlist score".
- No testimonials, counts, "popular" or "most booked". Nothing is invented. The examples in this spec (Example Plumbing 1, 4.7, 213, a 555 number) are illustrations; the build must never ship them as data. Seed or mock data in tests must be visibly fake.
- The feature is not live until the owner ships it. Until then, the landing page, the product document and `netlify/lib/system-prompt.mjs` don't say users can find pros (`hearthlist-product`: update all three together, at launch). The product document still has "vetted pro" and "Finding vetted pros near you…" copy that conflicts with this spec; the owner's rule wins for this feature (Handoff).
- "Pro Match" stays out of the UI.

## 15. Open for Theo (after reconciling with ADR 0006)

My first draft assumed some things the ADR has now settled. Settled and followed here: only the place ID is stored (§3); the ZIP column and `set_household_zip` for any member (§4); `save_chore_pro` in Needs a pro only, `remove_chore_pro` in any active status; History without a name; two functions; the error table; the 10 and 30 search limits and 60 and 100 lookup limits; no ZIP lookup (so no `no_such_zip`); the kill switch `PROS_ENABLED`; the attribution rules in §5. What I still need:

1. **A distinct "not set up" answer.** The owner asked for an honest "Pro search isn't set up yet" when there is no Google key. The ADR maps a missing key to 500 `server_error`, and `PROS_ENABLED=false` to 503 `unavailable` (which I show as "Finding pros is paused. Try again later."). Shipping dark with the kill switch would then promise "tomorrow", which isn't true. Ask: one extra code, for example 503 `not_set_up`, for both a missing key and the kill switch, and keep `unavailable` for Google's daily cap. The copy for it is in 12.5. Until then both read as the ADR says.
2. **Undo after Remove.** I checked the RPCs: `remove_chore_pro` works in any active status, `save_chore_pro` only in Needs a pro. So Undo works only while the job is Needs a pro (a toast with Undo); in every other active status the screen uses an alert (8.3). Confirm that is intended, and that Undo failing with `bad_state` (the job moved on within 8 seconds) is the right answer.
3. **The place ID on the board.** I need the board to know "a pro is saved" without a Google call, for the **Pro saved** marker and for the offline card. `listChorePros` (a read of `chore_pros`) can supply it; confirm that is what Ada's P1 provides, and whether `chore_board` should carry a boolean instead.
4. **Once per visit.** `/api/pros/saved` is one call per visit to the job, held in memory (§3), so B4 must not call it again after claim, edit or other refreshes. Juno builds to that; please confirm 60 views a day per person is enough for a partner who opens the job often (it is for me).
5. **"Gutters" and "Windows and doors" labels** for the keys `gutter` and `windows_doors`. Mine; change them if Rafa's phrases suggest better words.
6. **The honest note's last two sentences** ("Ratings come from Google Maps. Google doesn't verify reviews.") are the ADR's §5.4 wording, joined with the owner's example. Vera can veto "ask about licensing and insurance" (7.6); the fallback is the ADR's line alone.
7. **Logo asset.** The official Google Maps attribution asset must be unmodified, in the variant that suits light and dark, self-hosted under `site/app/`. Sable chooses; Juno hosts; Vera confirms the CSP stays as it is.

## 15a. Answers to W1 to W8 (ADR 0006 §9)

| # | Answer |
|---|---|
| W1 | **Both.** Inline on the Find pros page the first time (5.3), and on the Household tab (G5, G6, 5.5). Any member may set it. Once saved, the search page shows "Searching near {ZIP}" with a **Change** link (5.4) |
| W2 | **Fifteen trades, as the ADR lists them,** labelled in 12.4 and mapped from every job category in 6.2. The default comes from the category and the select is always visible. Other starts as Handyman, a starting point, and does not search by itself. Smoke or CO alarm also starts as Handyman (the ADR's choice; I had Electrician) |
| W3 | **Keep it,** as "What's the job? (optional)", 60 characters, with the allowed characters checked on the device (6.3). It is the only way to say "water heater" without a trade of its own |
| W4 | **Wording:** "If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board." Shown for the five Safety first categories, so it matches the Add sheet (the ADR names three). It is advice, not a statistic, so there is no source link; if one is wanted it must be a real page, added to both screens. The orchestrator decides |
| W5 | **Order:** name, area, Google rating and review count, reviews link, phone, actions (Call, Text, Website), Save to this job. Ten results, no "load more", Google's order (7.1). The reviews link says "See reviews on Google Maps" where the ADR's example says "View on Google Maps" |
| W6 | **Saved-pro card states:** loading, loaded, offline ("A pro is saved. Connect to see their details."), `place_gone` (with Remove pro), `rate_limited`, `unavailable`, plus the network, `upstream_*`, `server_error` and `bad_state` cases (8.5, 12.7) |
| W7 | **Agreed.** **Change pro** shows only while the job is Needs a pro; elsewhere the card says to mark the job Needs a pro again, and Remove pro stays while the job is active (8.2, 9) |
| W8 | **Done.** "Pro Match is coming" goes. The Needs a pro card and the B8 sheet carry the entry point, **Find pros nearby** (12.2). "Pro Match" does not appear anywhere |

## 16. Open questions for the owner

Unchanged in substance; they stay open and the build uses my recommended defaults. Q2 is now answered by the ADR (the board card carries a "Pro saved" marker, no name) and Q5 by the ADR's `area` field.

| # | Question | Default the build uses |
|---|---|---|
| Q1 | May a household save a pro found **outside** Hearthlist (a name and number typed by hand)? ADR 0006's alternatives list this as a possible later step (the household's own text isn't Google data) | No. Not in v2.2 |
| Q2 | A "Pro: {name}" line on the Jobs board card? | **Answered by the ADR:** only "Pro saved", no name |
| Q3 | A "needs a pro" switch on the Add job sheet? | No |
| Q4 | A one-off ZIP for a single search? | No. One ZIP per household |
| Q5 | A town name on each result to tell businesses apart? | **Answered by the ADR:** the `area` line is shown |
| Q6 | Text button on touch devices even though Google doesn't say if a number takes texts? | Show it; Quinn checks a landline on a real phone |
| Q7 | Should Remove always use an alert? | No: Undo toast in Needs a pro, alert otherwise (8.3) |
| Q8 | Reword the product document's "vetted pro", badges and "Finding vetted pros near you…" copy? | Yes, before the page or chat helper mention this feature. I won't change the product document |

Also from the ADR's own owner list: who may set the ZIP (the build uses any member, as I do), the Google daily caps of 30 a day each (the build and the copy assume them), and the Privacy Policy and Terms before any real household uses this.

## 16a. Reconciled with Sable's visual spec (`docs/design/visual/find-a-pro.md` §2)

| Sable's row | Verdict | Reason |
|---|---|---|
| Attribution is just "Google Maps", no lead words | **Accepted** | The mark stays unaltered; the heading and the honest note already say these are Google listings |
| Constant `h2` "Saved pro", name as an `h3` inside Google's panel | **Accepted** (better than my "Pro: {name}") | No name exists in loading, offline, `place_gone` or error states, so a constant heading gives focus and screen readers one stable target, and Google's name stays inside Google's panel (ADR §5.3). The partner still sees the name directly under "Saved pro" |
| Offline and loading saved-pro states with no name and no Call | **Accepted** | ADR §3: the name and number aren't stored. I had already designed this; the offline line is "A pro is saved. Connect to see their details." |
| Optional rating line on the saved pro | **Accepted: show it** | It is fetched live each visit (ADR §3), so it isn't stale, and a partner deciding whether to call benefits. It is the same line as the result card |
| Bookmark icon plus text for "Saved to this job", not a check | **Accepted** | A tick or green beside a business reads as approval (ADR §5.6) |
| Not in the table but in her spec: names never clamped; attribution repeated at the bottom of a long results panel | **Accepted** | Truncating hides information; "top or bottom" of the content satisfies Google, pending Vera |

## 17. What each agent gets from this

**Sable (visual).** B8 (changed sheet with a pinned footer), B11 in all its states, the result card, the Pro card on B4, G5 and G6, light and dark. Specifics:
- **Google's block** is a bordered container holding the attribution row and the cards; Hearthlist's note and headings sit outside it (7.5).
- The logo or the text "Google Maps" per surface (ADR 0006 §5.1 sizes and contrast).
- External-link icon; link-buttons for Call, Text, Website at 44 px, wrapping at 320 px.
- **Save to this job** as the card's one primary; **Saved to this job** as a non-button state.
- **Remove pro** in the error colour with an icon, quiet.
- The note as a calm bordered block (information, not a warning).
- The "Pro saved" marker on the board card, like the Photo marker.
- Nothing that looks like approval: no check marks, shields or "verified" shapes on a business.

**Juno (build).**
- Routes (B11 `/app/job/pros/?id=`); the copy in 12 verbatim; the permission table 9; focus and announcements 13; offline 11.
- The two function calls: one per search, one **per visit** to the job for the saved pro (8.2).
- No Google data stored anywhere on the device except the place ID. No `localStorage`, `sessionStorage`, IndexedDB or service worker cache for results or details.
- `tel:` and `sms:` as real links, Text only with `(any-pointer: coarse)`, no `sms:` body; external links with `rel="noopener noreferrer"`; the trade map 6.2; the auto-search rules 6.4; U1 on `PGRST202` and `42P01`.
- Do not edit copy for "vetted" or similar words.

**Rafa, Ada, Vera, Nico.** As ADR 0006 §8. Nothing in this spec adds a column or a function beyond the ADR, except the "not set up" answer in 15.1.

**Quinn (test).** Section 18.

## 18. Scenarios for Quinn

Use the invented fixtures from ADR 0006 §7 ("Example Plumbing 1", 555-01xx numbers); no real business appears in a screenshot.

1. **ZIP first time:** open Find pros with no ZIP; empty, letters, 4 digits, 6 digits, ZIP+4 paste (trimmed to five); save a valid ZIP and see the search start by itself; the ZIP is on Household for both members; no location prompt at any point; a `zip` in the request has no effect.
2. **ZIP edit:** Household **Edit**, change, **Remove ZIP code**; the partner sees it after Refresh; the next search asks again after removal; `zip_missing` after a partner clears it mid-visit shows the ZIP ask; offline dims every ZIP control with its reason.
3. **Entry:** from a Needs a pro job; from **Mark and find pros** (the job becomes Needs a pro, B11 opens); **Only mark it**; a job with a saved pro shows the Pro card and the "Pro saved" marker on the board; a Done job shows the pro read-only, with no Remove (the RPC allows it only while the job is active); a Checked or removed job has no Change or Remove; no entry on a job that isn't marked.
4. **Trade map:** every category in 6.2 starts as the listed trade; Other starts as Handyman and doesn't auto-search; changing the trade doesn't change the job's category; the safety note shows for the five Safety first categories.
5. **Search states** (mock the functions): loading with the polite status; 10 results in Google's order; 1 result; no results; `upstream_error`; `upstream_timeout`; `rate_limited` with each retry range (under 90 seconds, minutes, hours); `unavailable`; `server_error`; offline (line, dimmed Search, form kept); U1; session ended. No state says "API", "key" or "quota".
6. **Result card:** name, area, rating line, reviews link, phone, Call, Text, Website, Save; a result with no rating, no phone, no website; one review; 1,204 reviews; the rating read as one sentence; third-party attributions shown; links open correctly (`tel:` and `sms:` on a real iPhone and Android, including a landline; reviews and website in a new tab with `noopener`); Text hidden on a desktop pointer; Google's block is visually separate and the note is outside it.
7. **No refetch:** call, return; results unchanged, no new request, focus unmoved. Reload while on the page: the form and "Your last search wasn't kept."
8. **Save, change, remove:**
   - Save only while Needs a pro; the partner sees the "Saved pro" heading with the name under it, "Saved by {Name}", Call and Website through `/api/pros/saved`; History says "saved a pro" with no name.
   - Change shows the saved result as **Saved to this job** and replaces it.
   - Remove in Needs a pro: toast with Undo; Undo restores; Undo after the job moved on fails with the plain line.
   - Remove in Open: the alert; on a Done job, no Remove button, **Keep pro** focused.
   - Any member (creator, assignee, other) can do each.
9. **Saved pro states:** loading, offline ("A pro is saved. Connect to see their details."), `place_gone` with Remove, `rate_limited`, `unavailable`, `upstream_error`; the details are fetched once per visit, not after a claim or edit.
10. **No Google data on the device:** after a search and a saved view, `localStorage`, `sessionStorage`, IndexedDB and the service worker cache hold no name, phone, website, rating or address; only the place ID may appear.
11. **Accessibility:** focus order and returns in 13; headings; names that include the visible label; reflow at 320 px and 200 % text; the tab bar never covers a focused control; reduced motion; axe on every id and state.
12. **Content scan** of shipped screens, toasts, alt text, History and aria-labels for: vetted, verified, background, licensed and insured (outside the "ask about licensing and insurance" line), trusted, certified, recommended, best, top, guaranteed, "Pro Match", "book", "notified", exclamation marks, raw error codes, "API", "quota".

## Handoff
Status: done (reconciled with ADR 0006; W1 to W8 answered in 15a; §10 edits folded into `job-board.md`)
Changed: `docs/design/flows/find-a-pro.md` (reconciled); `docs/design/flows/job-board.md` (v2.2 edits: B1 card marker, B4 layout and Pro card, B8, History, G1, offline reasons, copy deck, focus, content integrity, scenarios). `site/app/` untouched.
Verified: read ADR 0006 in full and checked every spec rule against its §2 error table, §3 storage, §4 RPC statuses and §5 attribution rules; grepped both docs for stale strings (`no_such_zip`, a named saved pro in History, "Pro Match is coming", "Ace Plumbing"). Not built, so nothing was run.
Needs: software-architect → 15.1 (a distinct "not set up" answer for a missing key and the kill switch; keep `unavailable` for Google's daily cap), 15.2 (confirm Undo works only in Needs a pro), 15.3 (the board's "a pro is saved" source)
Needs: ui-designer-apple-liquid-glass → visuals per section 17 (Sable already started from the first draft: the changes since are Google's block container, the area line, "4.7 on Google · 213 reviews", the "Pro saved" board marker, and the alert for Remove outside Needs a pro)
Needs: mobile-pwa-expert → build per sections 3 to 9, 11 to 13 and the copy in 12; fetch saved-pro details once per visit; store no Google data
Needs: security-expert → the honest note's wording (7.6, 15.6); no Google data on the device (section 14)
Needs: qa-engineer → scenarios in section 18
Needs: orchestrator → Q1 to Q8 stay open with the defaults in section 16; W4: does the emergency line need a source link; the Privacy Policy and Terms before any real household uses this; keep the product document, landing page and system prompt silent about this feature until it ships
Risks / open questions: (1) With no distinct "not set up" code, shipping with `PROS_ENABLED=false` reads as "paused, try again later" (15.1). (2) Because the name can't be stored, the offline card and History can't name the pro, so the partner learns who it is only online. (3) Any member can replace a partner's saved pro while the job is Needs a pro; "Saved by", History and Undo are the mitigation. (4) `knowledge/ux-designer-apple-hig/docs/03-hig-privacy-permissions.md` still lists a "Find pros near me" location permission that the owner's choice replaces; other knowledge conflicts from the job-board spec remain (agent-builder).

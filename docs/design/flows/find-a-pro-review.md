# Review: Find pros nearby build (B8, B11, B12, G5, G6, board marker, History, landing)

Reviewer: Wren. Date: 2026-12-09. Against `find-a-pro.md` (section 12 FINAL), `docs/api/pros.md`, ADR 0006 and Sable's `docs/design/visual/find-a-pro.md`.

**How this was checked: from the code and the spec only. The build was not run.** `netlify dev` can't reach `dl.deno.land` in this sandbox (`tests/local/README.md`), so nothing below was seen on a screen, with a screen reader or on a phone. Files read: `pros-copy.mjs`, `pros-model.mjs`, `pros-api.mjs`, `pages/pros.mjs`, `pages/job.mjs` (pro parts), `pages/household.mjs` (G5), `components/pro-parts.mjs`, `saved-pro.mjs`, `zip-sheet.mjs`, `job-actions.mjs` (B8), `job-card.mjs`, `css/pros.css` (focus, targets, reduced motion), `core/toast.mjs`, `sw.js`, `site/index.html` (lines 535, 546, demo section).

## 1. Verdict

**Approved to ship to test accounts, with 0 High, 1 Medium and 4 Low findings.** The build follows the spec closely: the search runs by itself only on arrival, never on Back, reload or after an error; results live in page memory only; saved details are fetched once per visit; Google content sits in its own panel with "Google Maps" at the top and the bottom and Hearthlist's honest note outside it; no name is stored or carried between pages; no banned word describes a business. The Medium is a landing-page item that predates v2.2. Re-run section 6 on a real device once `netlify dev` works.

| Severity | Count |
|---|---|
| High | 0 |
| Medium | 1 |
| Low | 4 |

## 2. Juno's three calls

| Call | Verdict | Why |
|---|---|---|
| (a) Post-save toast has no pro name | **Confirmed.** | The flash carries only a code (`pro_saved` or `pro_replaced`). A name would need storage or a URL, which breaks "Google content in memory only". "Saved to this job." plus the card below it, which shows the name, is enough. I changed my spec (7.4, 12.6) to the nameless toasts. |
| (b) "books a pro" to "looks for a pro" (line 535); "Booking a pro" to "Finding a pro" (line 546) | **Confirmed.** | Nothing is booked in the app (D31); both lines promised a feature that doesn't exist. I added them to the rewording file as rows 33 and 34 (section 1a). |
| (c) No Remove pro on Done jobs | **Confirmed; my spec was wrong.** | ADR 0005 section 2 lists the active statuses as open, assigned, in_progress, reopened, needs_pro, and `remove_chore_pro` allows only those. Done is not active. A Done job shows the pro read-only. I corrected 3 (status changes), 8.2, 8.3 row 5, 9 and 18. |

Also accepted: paused text is "Try again later." not "Try again tomorrow." The kill switch isn't a daily cap, so "tomorrow" was untrue. Spec updated in 12.5, 12.7, 12.10 and 15.1.

## 3. Findings

| # | Severity | Screen | What happens | Cause | Exact fix | Owner |
|---|---|---|---|---|---|---|
| F1 | Medium | Landing, demo section | "Read the transcript" links to `#transcript`, and no element has that id. The link goes nowhere. The intro still says "see how a real household sets up Hearthlist", which suggests a recording exists; the play button honestly says "The 2-minute tour is coming soon." | Pre-existing markup that v2.2 did not touch, except line 535 | Until a real tour exists: remove the "Read the transcript" link, and change the intro to "A two-minute tour is coming soon." Keep the honest toast. Not a blocker for test accounts, but it must go before the page is public | Juno, with the owner's yes on the wording |
| F2 | Low | Code comment | `site/app/js/data/chores.mjs:91` still says 'the app shows "Pro Match is coming"'. The phrase is banned (W8) and a content scan will find it | Old comment | Change to "flags the job for a pro (the app then offers Find pros nearby)" | Juno |
| F3 | Low | Saved pro card, Done job | No Remove pro, and the card says nothing about why | Correct per (c), but the card's last line is only shown when `active && !needsPro`, so a Done job shows no explanation | Fine to leave: Done is read-only like Checked. If Quinn finds partners confused, add "This job is done, so the pro stays as a record." Decide after testing | Wren, later |
| F4 | Low | Landing, `<button data-action="play-demo">` | Its label says "2:10 · Captions available. Play 2-minute Hearthlist tour" and the button shows "2:10 · Captions available", but there is no video and no captions | Placeholder | Same fix as F1: relabel "Tour coming soon" and drop the duration and captions claims | Juno |
| F5 | Low | Search page, search by Enter in "What's the job?" | Not verifiable from code alone whether Enter in the text field submits the form (the form has novalidate and a Search button; the field sits inside it) | Not run | Quinn: press Enter in the field on a real phone keyboard ("Go") and confirm one search starts | Quinn |

## 4. Screen by screen

| Screen | Spec | Build | Notes |
|---|---|---|---|
| B8 Needs a pro (sheet) | Pinned primary Mark and find pros; quiet Only mark it | Matches. Both buttons dimmed while one runs; `bad_state` closes and refreshes | Good |
| B11 Find pros (page) | Redirect if not Needs a pro; auto-search on arrival only; safety note; ZIP inline; trade select; "What's the job?"; 8 s slow line; focus to results only after Search | Matches | Not run |
| Results panel | Google Maps top and bottom; honest note outside; no names clamped; rating "4.7 on Google · 213 reviews" with spoken version | Matches | Rating is visible text aria-hidden plus a visually hidden spoken twin: fine |
| Result card | Call always, Text only on coarse pointers, Website, Reviews link, Save | Matches; `sms:` has no body; links checked again in the browser | Text is hidden by CSS `any-pointer: coarse`, so a touch laptop shows it; acceptable |
| Save | Back to job, flash, focus on Saved pro heading | Matches; `bad_state` goes to the job with "job changed", `not_found` to removed page | Good |
| B12 Saved pro | Constant "Saved pro" h2; name in the Google panel; "Saved by"; honest line; Change pro only in Needs a pro; Remove while active | Matches, with (c) | |
| B12 states | loading, loaded, offline, gone, rate-limited, paused, generic, server, not set up | All present; only the retryable ones get Try again and role=alert | Good |
| G5 Pro search area | Add or Edit; hint | Matches | Edit has a longer accessible name that starts with the visible word |
| G6 ZIP sheet | Pinned Save; ZIP+4 trimmed; Remove ZIP; discard guard | Matches; `autocomplete="postal-code"`, numeric keypad, `maxlength` 10 | Good |
| Board marker | "Pro saved", no name | Matches; also added to the card's accessible name | |
| History | Two lines, no name | Matches | |
| Landing rewording | 32 rows plus (b) | Lines 535 and 546 done; no "vetted" or "Pro Match" found in `index.html` or the app by grep | F1 and F4 remain |
| Service worker | `/api/*` never cached; new files precached | Matches | Google data is never cached |

## 5. Permissions and destructive actions

| Action | Who | Built as | OK |
|---|---|---|---|
| Search, save, change | Any member, only in Needs a pro | RPC state check; B11 redirects otherwise | Yes |
| Set, change, remove ZIP | Any member | G6 sheet | Yes |
| Location permission | None asked | None in code | Yes |
| Remove pro, Needs a pro | Any member | Immediate, toast with Undo for 8 s, paused on hover and focus | Yes |
| Remove pro, Open to Reopened | Any member | Alert, **Keep pro** focused | Yes |
| Remove pro, Done | Nobody | Not offered | Yes, call (c) |
| Undo after the job moved on | Any member | `bad_state` gives "Couldn't put it back..." | Yes |

## 6. Focus, names and announcements (from code; confirm on a device)

- Arriving on B11: focus on the h1; the arrival toast "Marked as Needs a pro" is polite.
- After a typed Search: focus to the results heading. After an auto-search: focus stays put and the count is spoken politely.
- After Save: back on the job, focus on the "Saved pro" heading, toast polite.
- Visible label is inside the accessible name on Call, Text, Website, Reviews, Save, Change, Remove (2.5.3).
- Compact buttons are 44 px (`--target`). Toast pauses on hover and focus (2.2.1). Reduced motion is handled in `pros.css`.
- Errors use `role="alert"` once, and only when there is text.
- Not confirmed without running: focus not obscured by the pinned sheet footer on a 320 px wide screen with the keyboard open; Dynamic Type at 200 percent; VoiceOver reading order inside the Google panel.

## 7. Spec changes made

- `find-a-pro.md`: nameless toasts (7.4, 12.6); paused text "Try again later." everywhere; Remove pro is not offered on Done jobs (3, 8.2, 8.3, 9, 18).
- `docs/design/copy/v2.2-vetted-rewording.md`: added rows 33 and 34 (section 1a).

## 8. Not checked

The build was never run, so no screens, no screen reader, no real phone, no live Google results, no offline pass. I did not read `css/pros.css` line by line for contrast; colour tokens come from Sable's spec. I did not read the server functions (Rafa, Vera and Quinn own that). `tests/unit/pros-model.test.mjs` and `pros-api.test.mjs` exist; I did not run them.

## Handoff
Status: done
Changed: `docs/design/flows/find-a-pro-review.md` (new); `docs/design/flows/find-a-pro.md` (toasts, paused text, Remove on Done); `docs/design/copy/v2.2-vetted-rewording.md` (rows 33, 34). Nothing in `site/` edited.
Verified: read the build files listed above against the spec and ADR. Greps found no "vetted" or "Pro Match" in the shipped pages. The app was not run (no `netlify dev` here).
Needs: mobile-pwa-expert (Juno) -> F1 and F4 (demo section: dead `#transcript` link, "Captions available" and duration with no video) and F2 (stale "Pro Match" comment in `data/chores.mjs:91`)
Needs: qa-engineer (Quinn) -> run `find-a-pro.md` section 18 on a phone profile once `netlify dev` works; include F5 (Enter in "What's the job?") and the 320 px, keyboard-open and 200 percent text checks
Risks / open questions: (1) F1 and F4 are not blockers for test accounts but must be fixed before the page is public. (2) "Try again later." is now the final paused wording; Sable's visual spec and any tests that expect "tomorrow" need the same change. (3) Everything here is code review only.

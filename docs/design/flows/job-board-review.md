# P3 review: the v2 job board, built (Wren)

Reviewed 2026-12-09 against `docs/design/flows/job-board.md` (ADR 0005 §10 and §11 version). Owner: Wren. For: the orchestrator, to batch to Juno. Nothing in `site/app/` was edited.

**How it was run.** `node tests/local/run.mjs main` on `http://localhost:8888`, real-SQL Supabase mock. Playwright (Chromium) scripts kept outside the repo. Two fresh users (Avery, who made the household; Blake, who joined by invite) so no other session's data was touched, 12 jobs across every status, at 390 and 1280 px, plus 320 px and 200 % text for overflow. Offline used `context.setOffline` with the service worker active. "Being updated" was forced by answering `42P01` and `PGRST202`. Errors were forced with 500s and aborted uploads. Not run: a real iPhone, VoiceOver, TalkBack, a real camera, `navigator.share` (headless has none), dark mode. "VoiceOver-style names" below means accessible names, descriptions and live-region text read from the DOM, not a real screen reader.

## 1. Verdict

**Not ready for sign-off.** The flows, permission table and copy are close: every row of 8.2 matched, destructive confirmations are right, offline and "being updated" behave. Three things must be fixed first (H1 to H3). Then the Medium items; the Lows can ride along.

| Severity | Meaning | Count |
|---|---|---|
| High | Wrong evidence, a fairness break, or a required rule a person can't perceive | 3 |
| Medium | A real person is slowed or lost, or the screen says something untrue | 5 |
| Low | Polish, spec drift, or a gap with a safe fallback | 12 |

## 2. The known issue: after photo on Mark done

**Required. Confirmed.** Checked three ways:

- B5 shows "After photo (required)". Pressing **Mark done** with no photo refuses: "Add an after photo to finish this job." and the job stays unchanged (status Open, no history line).
- Same from the card's quick **Mark done** (the card opens the same B5).
- The server refuses too: `complete_chore` with a null, empty or made-up path answers `photo_missing`. So the button is a courtesy, as the spec says.

One problem sits next to it: see **H3** (the refusal is silent for a screen reader).

## 3. Juno's invented copy: decisions

| Item | What was built | Decision | Why |
|---|---|---|---|
| Edit job discard | "Discard your changes?" / "What you've entered won't be saved." / **Discard changes** / **Keep editing** | **Confirmed.** | Plain, no blame, destructive button named for what it does, safe choice focused. Opens only when something changed (tested: Cancel with no change closes at once). I added the Add variant's body line to the spec too, since 12.5 had the title and buttons only. |
| "Saved." toast after an edit | Toast "Saved.", focus to the status chip | **Confirmed.** | It appears only after the server answers, so it never claims what hasn't happened (11, "Never"). Add and Done toasts name the job because the job is new or finished; an edit can change the title, so a bare "Saved." is the safer word. |
| Name sheet | Title "Name", label "Name shown to your household" | **Changed.** Title **Your name**, label **What should we call you?**, hint **Everyone in the household sees it.** | The same question is asked on F2 and F3 in those words; one question, one wording (consistent identification, and Jessica sees it once). The audience Juno's label wanted to say moves into the hint, where F2 already puts it. Spec 10 and 12.10 already said this; the build drifted. |
| Account Name row | Row "Name", the name under it, an **Edit** button (accessible name "Edit name"), dimmed offline with "Back online to change your name." | **Confirmed.** | The visible word "Edit" is inside the accessible name "Edit name" (WCAG 2.5.3). Offline line matches 11.1a. Only the field's limit and the input styling need fixing (M3, L12). |

Also invented and now accepted (small, in the same tone): the **Add a before photo** sheet ("Add a before photo", "Photo", hint "A before photo helps whoever takes it on.", toast "Photo added."), and the Add form's photo hint (same sentence). One word order fix, see L6.

## 4. Findings

Each has: severity, screen, what happens, fix. Evidence is what I saw in the browser. "Owner" is who changes it.

### High

**H1 · B4 Job detail, Photos · The checker is shown the old after photo after a reopen.**
- Saw: Blake marks J3 done with a red photo. Avery reopens it. Blake marks it done again with a blue photo. Avery opens the job to check it: the After box shows the **red** one (read the pixels). The note shown is the new note, so text and picture disagree.
- Cause: `jobPhotos` returns rows oldest first and `renderPhotos` takes the first `after` row (`S.photos.find(kind === "after")`).
- Why it matters: the whole point of Mark done is that the photo is proof. The person checking approves or reopens on the wrong evidence, and Blake gets "reopened" for a job he fixed.
- Fix: show the **newest** `after` photo (last by `created_at`), with its own alt text date. Keep the older ones off the screen in v2 (spec 8.3 says photos stay; they stay in storage). Check the same for a second `before` row. Add a test: reopen, redo with a different image, the new image shows.
- Owner: Juno (`site/app/js/pages/job.mjs`), Quinn (test).

**H2 · G1 Household · A "Remove" button for the other member shows only to the person who made the household.**
- Saw: Avery (created the household, role `owner`) sees **Remove** beside Blake; Blake sees no such button on Avery. Confirm alert "Remove Blake?" / "Blake will lose access to the household's jobs and photos. Their jobs go back to the board." / **Remove** / **Keep**.
- Why it matters: the spec says nobody can remove another member in v2 (9.1), and the same screens for every member with no owner power (15). This gives one partner a power the other doesn't have, on the screen about the household. ADR 0005 §11.1 still has this as an open owner decision (owner-only vs any member).
- Also wrong in it: the offline reason line on **Remove** reads "Back online to leave." (it copies Leave); the toast "Blake was removed." names no next step; none of this copy is in 12.9.
- Fix now: set `ENABLE_REMOVE_MEMBER = false` in `pages/household.mjs` until the owner decides. If the owner picks option (a) (any member can remove any other), show it to everyone and I will write the copy then (proposed: title "Remove {Name} from the household?", body "{Name} will lose access to its jobs and photos. Their jobs go back to the board.", buttons "Remove {Name}" and "Keep"). If the owner picks owner-only, that asymmetry is the owner's call and I'd want it written down in 15.
- Owner: Juno (flag), owner via the orchestrator (decision).

**H3 · B5 Mark done, B2/B5 photo field · The "add a photo" refusal can't be heard.**
- Saw: with no photo, focus moves to the hidden **Take photo** file input. That input's `aria-describedby` is only the hint; the error text is attached (`aria-describedby`, `aria-invalid`) to the *other* input, **Choose photo**. Neither the polite status nor the alert region receives any text. A screen-reader user taps Mark done, focus moves, nothing is said. Same pattern on **Add a before photo** ("Choose or take a photo first.").
- Why it matters: this is the one rule the whole screen is about, and the person is told nothing (WCAG 3.3.1, 4.1.3).
- Fix: in `photo-picker.mjs` set `aria-invalid` and `aria-describedby` to the error on **both** inputs, and also call `showAlert` into the sheet's `role="alert"` slot (or `announce`) once, so it is spoken when the refusal happens. Keep the visible error as is (icon, words, red border: it looked right at 390 and 1280).
- Owner: Juno.

### Medium

**M1 · B1 Jobs board · After Mark done on a card, focus is lost.**
- Saw: tapping **Mark done** on a card, finishing the sheet: focus lands on the page root (the next Tab starts from "Skip to content"). Spec 14: the next card's quick action, or the "All caught up" heading.
- Cause: the sheet returns focus to the card button, which the refresh has replaced.
- Fix: before refresh set `S.focus` to the next card's quick action (or `#caught-up`, else the h1). The Claim path already does this correctly (focus stays on the card's title link).
- Owner: Juno.

**M2 · G2 Invite sheet · Closing it loses focus.**
- Saw: **Close** after making an invite: focus ends on `body`. Spec 14 and 9.3 step 5: back on **Invite someone**.
- Cause: `onMade` reloads the page and the opener button is replaced while the sheet is open.
- Fix: after the reload set `S.focus = "#invite-btn"` (the pattern **Cancel invite** already uses), or have the sheet return focus by id.
- Owner: Juno.

**M3 · A1 Account, Name sheet · The field accepts 60 characters; the server allows 40.**
- Saw: 50 characters, **Save**: the sheet stays with "Something didn't look right. Check what you entered and try again." (the server's limit is 1 to 40, ADR §1 and the migration). F2 and F3 allow 40.
- Fix: `maxlength="40"`; `autocomplete="nickname"` (F2 and F3 use it; the build has `name`); copy per section 3. Add the hint "Everyone in the household sees it."
- Owner: Juno.

**M4 · B4 and B1 · A reopen note and the Done lines say "You" with a capital in the middle of a sentence.**
- Saw: banner "Reopened by You: "Needs another look"" (the person who reopened it sees this), "Done by You.", and in the Done filter "Done Dec 9 by You". History lines are right ("You reopened it.").
- Fix: one helper, lower-case "you" after "by" (the History code already does this with `nm(uid, true)`). Spec 8.6 says "Reopened by {Name}"; for the viewer it reads "Reopened by you: "..."".
- Owner: Juno.

**M5 · All screens that name the assignee-or-creator rule · "{Name} added it, so {Name} can." is no longer true.**
- Saw: a stale Assign tap by someone who just lost the job: "You can't do that on this job. Blake added it, so Blake can." The rule now (ADR §11) is: the creator **or the current assignee**. The sentence is true in a two-person household only when the creator is also the assignee.
- Fix: replace with **"You can't do that on this job. Only the person who added it, or the person who has it, can."** and drop the `creatorName` argument in `errorText`. I have updated spec 12.11 to this line. Also map the `who` actions (Hand back, I'm on it) to the same line; today they fall through to the generic "You can't do that on this job." (acceptable, but then the two read differently for the same refusal).
- Owner: Juno (`lib/copy.mjs`, `components/job-actions.mjs`, `components/job-form.mjs`).

### Low

**L1 · B1 · Ready to check cards don't say who finished or when.** 6.1 and 12.4 show "Done Dec 8 by Sam" on them; the build shows only the chip and the assignee. A checker should see the finisher without opening the job. Add the meta line ("Done {Dec 8} by {Name}") for `can_check` cards. Juno.

**L2 · B1 / F1 · The "Loading jobs…" and "Checking your household…" polite announcements are missing.** The skeleton shows, `aria-busy` is set, but nothing is said after 1 s (6.5, 12.2). The filter chips are also absent while loading (6.5 says large title, filters, skeletons); the page is correct once loaded. Juno.

**L3 · B1 empty board · Two controls called "Add job" on one screen** (the floating pill and the card's button). One primary action per screen (HIG). Recommendation: hide the floating pill while the "Nothing on the list yet." card shows; the card's button, filled, is where a first-time person looks. I will say so in 6.8. Juno.

**L4 · B5 · Cancelling Mark done discards a chosen photo and note with no question.** A backdrop tap after taking a photo loses it. Add the same guard as Add and Edit when a photo or note is present: "Discard your changes?" / "What you've entered won't be saved." / **Discard changes** / **Keep editing**. (This is a spec gap on my side; the copy above is final.) Juno.

**L5 · B5 · After `photo_missing`, the copy says "Add it again" but the photo is still showing.** The retry re-uploads the same photo, which is the better behaviour; change the line to "The photo didn't arrive. Try again, and we'll send it once more." Juno (`errorText`, 12.11 updated).

**L6 · Add a before photo sheet · "Choose or take a photo first."** Buttons read **Take photo**, **Choose photo**; say it in that order: "Take or choose a photo first." Juno.

**L7 · B3 · The "camera blocked" copy (12.5) isn't built.** The file input falls back by itself, so nobody is stuck; the copy only helps where the camera is blocked. Leave until Quinn's real-device check (Q8). No fix now.

**L8 · A1 Account / F1 first-run · The Name field styling differs from the other fields** (uses `.input`, other sheets use `.field__input`: square corners, double border in the 390 px screenshot). Sable to confirm the intended field style; Juno to use the shared class.

**L9 · B1 offline · The Add job pill doesn't look dimmed.** At 390 px offline the pill looks the same as online (the cards' **Claim** do look dimmed). It is correctly `aria-disabled` and announces "Back online to add jobs." Sable: a visible dimmed state for the pill.

**L10 · B1 · "Updated {time}" doesn't change to "Last updated {time}" when the phone goes offline while the page is open** (it does after a reload). Cosmetic; re-render the line on the `offline` event. Juno.

**L11 · B4 · More is the second tab stop, before the action buttons.** Spec 14 puts it after. I accept the build's order (it is the navigation bar's right-hand button, as in iOS) and have changed 14. No fix.

**L12 · F1 to B4 · A job link opened with no household goes to F1, not E1.** The build is the shorter path and I prefer it; spec 3.3 and 8.10 disagreed with themselves. I have settled it in the spec (E1 only if ever needed; the unused `notInHouseholdCard` can stay or go, Juno's call). No fix.

## 5. Screen by screen

"Pass" = matched the spec at 390 and 1280. Numbers refer to section 4 above.

| Id | Flow order | States seen | Copy vs §12 | Notes |
|---|---|---|---|---|
| F1 | Pass: top bar Log out, h1 focus, two equal cards | Pass | Pass | |
| F2 | Pass: prefilled "Our home", errors focus the first bad field | Pass (empty errors, can't-create not forced) | Pass | |
| F3 | Pass: prefilled from a carried code, focus on code | Pass: invalid code, too many tries, empty | Pass | |
| F4 | Pass: no household named before login | Pass: missing code | Pass | |
| E1 | Not reachable (L12) | n/a | Card copy matches | |
| B1 | Pass: grouping, filters, quick actions, ready group only where `can_check` (the finisher's own Done job is only in Done: correct) | Empty, filters empty, loading (L2), error 500 with Try again, updating, offline, back online: pass | Pass except L1, M4 | Card names read "title, room, due, band, status, assignee"; quick names "Claim: title". Chips 44 px high, arrow keys work, "Showing n jobs." announced |
| B2 | Pass: title focused, Save with title only, who note "It will show on Blake's list.", safety note, drift note, repeat needs a date (focus there) | Empty error, updating (draft kept), offline (button dimmed), discard alert | Pass; discard confirmed (section 3) | Focus returns to the Add pill after save |
| B3 | Pass | Prepare failure message; camera blocked not built (L7) | Pass | H3 for the add-before sheet |
| B4 | Pass: primary action near top, no sticky bar | Error, removed page (and bad id), offline (text from cache, photos "Photos need a connection."), `bad_state` toast and refresh | Pass except M4, M5 | H1 for photos. History lines and reopen note correct |
| B5 | Pass | Missing photo (H3), upload failed keeps photo and note, `photo_missing`, `bad_state` | Pass | After photo required (section 2). Tip shows once |
| B6 | Pass: required reason, chips fill the field, assignee keeps the job | Empty reason | Pass | |
| B7 | Pass: Me first, others, "Nobody (open to anyone)" | | Pass | |
| B8 | Pass: one primary button, Close in the toolbar | | Pass | |
| B9 | Pass: alert, **Keep job** focused, repeat line when it repeats, then B1 with toast and focus on the h1 | | Pass | |
| B10 | Pass: dialog, Close focused, Esc returns focus to the photo | | Alt text "Before photo for: {title}, added by {Name}, {Dec 9}." | |
| G1 | Pass except H2 | Offline seen (Invite, Cancel invite, Leave dimmed). Alone, loading and updating read from code only | Pass | Fair share: fixed order, own row first, no ranking, "job" and "jobs" |
| G2 | Pass: made once, code shown once, one live invite | Making, error path read in code, clipboard blocked in headless (fallback line shows) | Pass | M2. `Share…` absent in headless: expected |
| G3 | Pass: others remain, alone with jobs; alone-no-jobs read in code only | | Pass | |
| G4 | Pass: fixed order, own first, no bars | Empty state read from code only | Pass | |
| A1 | Pass | Offline | Name sheet changed (section 3) | M3, L8 |
| U1 | Pass: card with Try again and the closed Details line, tab bar still showing | On board; in a sheet it shows the banner and note and keeps the draft (spec 12.12 says the card replaces the form; the build is gentler and I accept it) | Pass | |

### Permission table 8.2 (as Avery and Blake, creator and non-creator)

Observed buttons and More items, for each actor and status. Every row matched the spec and ADR §11.

| Case | Primary and buttons | More |
|---|---|---|
| Open, nobody, **creator** | Claim, Mark done, Assign to… | Edit job, Needs a pro, Remove from board |
| Open, nobody, **other member** | Claim, Mark done | Needs a pro |
| Assigned to me, I **created** it | Mark done, I'm on it, Hand back, Assign to… | Edit job, Needs a pro, Remove from board |
| Assigned to me, **someone else created** it | Mark done, I'm on it, Hand back, Assign to… | Edit job, Needs a pro (no Remove) |
| Assigned to someone else, I **created** it | Assign to… | Edit job, Needs a pro, Remove from board |
| Assigned to someone else, I **didn't** | none | Needs a pro |
| Done, I **finished** it | none; "Someone else in the household can check this off." | none |
| Done, **I didn't** finish it | Looks good, Reopen | none |
| Checked | none | none (no More) |
| Needs a pro, nobody has it | I'll handle it, Mark done | none unless creator |
| Reopened, mine | Mark done, I'm on it, Hand back, Assign to… | as above |

Edit and Assign for the assignee who didn't create the job: present, as ADR §11 says. A stale page (two devices): second **Claim** gets "This job changed while you were looking. Here's the latest." and refreshes. A hand-back after losing the job: "You can't do that on this job." (M5). A finisher can't check their own job; a creator's own finished job waits for the partner. The one-member auto-check was not run (needs a one-person household): Quinn's scenario 5.

### Destructive and risky actions

| Action | Confirm | Safe choice focused | Visible control | Notes |
|---|---|---|---|---|
| Remove from board | Alert | **Keep job** | Yes (More) | Repeat line shown when it repeats |
| Leave household | Alert (3 variants) | **Stay** | Yes | |
| Cancel invite | None (by design) | n/a | Yes | Toast "Invite cancelled." |
| Looks good (final) | None | n/a | Yes | Plain label and toast; Checked can't be undone (ADR §10 Q4) |
| Discard Add or Edit | Alert, only when something changed | **Keep editing** | n/a | L4 for Mark done |
| Remove member | Alert | **Keep** | Owner only | H2 |

### "Every action has a visible control"

Pass. Nothing is swipe-only (there is no swipe or drag in v2). Claim, Mark done, I'm on it, Hand back, Assign to…, Looks good, Reopen, Needs a pro, Edit, Remove, Add before photo, Refresh, Invite, Copy link, Copy code, Cancel invite, Leave: all are buttons with 44 px height or more (cards' quick buttons measure 44). Offline, each dimmed control stays focusable, keeps its name, points at its reason (`aria-describedby`) and announces it when activated.

### Focus and names (read from the DOM)

- Sheets and alerts: focus moves in (title field for Add and Edit; sheet title for others; the safe choice for alerts), Escape means Cancel or Close, focus returns to the opener except in M1 and M2.
- After actions on B4 focus goes to the status chip (verified for Claim, Reopen, Check, Needs a pro, Edit, Assign). After Add job saved: the Add pill. After Remove: the page h1.
- Toasts are polite statuses; offline and back online use the shared banner ("You're back online." appears once).
- 320 px and 200 % text: no horizontal overflow on Jobs, Job detail, Household or Account; Add sheet's Save stays visible.
- Tab order on B4: back link, More, actions, photos, tab bar (L11).

## 6. Spec changes I made (so Juno's copy check has one source)

In `docs/design/flows/job-board.md`: 12.5 gains the Edit discard strings, the Add form's body line and the before-photo sheet strings; 12.4 gains "Saved." and "Photo added."; 12.10 gets the confirmed Name sheet; 12.11 gets the new `not_allowed` and `photo_missing` lines; 3.3 and 14 reconciled with L11 and L12; 6.8 says to hide the pill on the empty board (L3). Nothing else in the spec changed.

## 7. Not checked

- Real iPhone or Android: camera blocked path (Q8), `navigator.share`, clipboard permissions, the installed app.
- VoiceOver and TalkBack. The names, descriptions and live text above are from the DOM.
- Dark mode, reduced motion (the CSS has the media query; I didn't toggle it).
- Alone-and-no-jobs delete, alone-and-jobs alert (read from code; the alone-with-jobs alert was not opened), one-member auto-check, 500-job and 8-person limits, repeat creation date maths, long-lapsed series, EXIF stripping: Quinn's list.
- Axe scans: not run in this pass.

## Handoff
Status: done (review complete; 3 High, 5 Medium, 12 Low; build not ready for sign-off until H1 to H3 are fixed)
Changed: `docs/design/flows/job-board-review.md` (new); `docs/design/flows/job-board.md` (copy confirmed and reconciled, see section 6). `site/app/` untouched.
Verified: ran `tests/local/run.mjs main` and drove it with Playwright at 390, 320, 1280 px and 200 % text; every screen id in section 4 of the spec except the cases listed under "Not checked"; permission table 8.2 for creator, assignee and other member; offline, error, loading, "being updated" and stale-page cases; the after photo requirement through the UI and the RPC (`photo_missing` on null, empty and made-up paths). No axe scan, no real device, no screen reader.
Needs: mobile-pwa-expert → fix H1, H2 (flag), H3, M1 to M5 and the Lows in section 4, using the copy in section 3 and 12 as updated
Needs: qa-engineer → add a test for H1 (reopen, redo with a different image, new image shows), H3 (the refusal is described on the focused input and announced), M1 and M2 focus returns; scenario 5 one-member auto-check; real-device camera blocked check (Q8)
Needs: ui-designer-apple-liquid-glass → L8 field style for the Name sheet, L9 a visible dimmed state for the Add job pill
Needs: orchestrator → owner decision on ADR 0005 §11.1 (who may remove a member); H2 stays hidden until it is made
Risks / open questions: Knowledge file `knowledge/ux-designer-apple-hig/docs/01-hig-navigation-sheets-alerts.md` and example 1 still say Add is a tab and the after photo is optional with an Undo toast (conflict with the brief and ADR; agent-builder to update). The mock server was started in this session; a household with 9 jobs and a second member appeared on the seeded user while I worked, so another session may be using the same mock: I used my own users and jobs only.

## 8. Re-review: Juno's two judgment calls (2026-12-09)

Decided from the spec and the descriptions he gave; I did not run the build again (no server was started, so there is nothing to stop).

**(a) Photo error linked on both inputs and also announced once: confirmed.** Spec 14 already asks for exactly this ("`role="alert"` once for the first, each linked by `aria-describedby`"). The link is what makes the error reachable when someone moves back to the field later; the single polite announcement covers the moment of refusal, when focus may not move at all (for example if focus was already on the input). A screen reader may say it twice on some pairs, which is a small cost against hearing nothing, the H3 bug. Two conditions: keep it **polite** (never assertive), and announce it only when the refusal happens, not on every focus. Quinn to check once with VoiceOver on the real device; if it reads badly there, drop the announcement and keep the link.

**(b) Focus after Mark done: next card, then previous card, then `#caught-up`, then the h1: confirmed.** The previous-card step keeps a person's place in the list when the job they finished was the last one, instead of jumping to the top. Focus alone never activates anything, so landing on a neighbour's **Claim** is safe. I have added the previous-card step to spec 14.

No change requested. Quinn's H3 and M1 tests should cover both orders.

## 9. v2.1 sheet footer: Save and Mark done pinned to the bottom (2026-12-09)

**Verdict: approved, with one change (F1).** Checked on the running build (own ports, `QA_PORT_OFFSET=200`, own scratch; my server stopped afterwards) at 390 and 320 px: Add a job, Edit job, Mark done, Reopen, Add a before photo, Your name, and the unchanged More and Assign.

| Check | Result |
|---|---|
| Focus on open | Add and Edit: the title field. Mark done and Add a before photo: the sheet title. Reopen and Your name: their field. Matches spec 14 (updated to list these) |
| Tab order | Cancel at the top, then opening focus, fields, footer button last. Tab past the button leaves the dialog (the browser's wrap), then Cancel. Shift+Tab from the first field reaches Cancel |
| Enter | Enter in the title field submits (empty gives "Add a name for this job.") |
| Escape and backdrop | Cancel on every sheet; closes at once when clean |
| Discard guards | Add: "Discard this job?" on Escape and on a backdrop tap. Edit and Mark done (with a note): "Discard your changes?" on both. Keep editing returns to the sheet with the entries intact |
| Reach | At 320 by 568 with More details open the Save button is on screen (top 508, bottom 552, 44 px). A focused Notes field ends 24 px above the footer, not under it |
| Unchanged sheets | More and Assign have no footer |
| HIG | Apple's sheets usually put Done or Save in the toolbar. A full-width bottom button is an accepted pattern for a short task sheet that scrolls, and the owner's reason (one hand, no scrolling back) is good for Jessica. Cancel stays top leading. Approved; written into 14 as a deliberate choice |

**F1 (Medium): the offline reason line is not visible under the button.** It is in the page for screen readers only (`visually-hidden`), because the footer Save still carries `data-why-hidden`. Sable's recipe and the CSS expect a visible `.btn__why` line under the button. Offline at 320 px, scrolled to Notes: the top banner is out of view and the Save is dimmed with no words, so a person can't tell why it won't work. Exact change for Juno: in `site/app/js/components/sheet.mjs`, remove `whyHidden: ""` from the footer Save button's `dataset`, so `refreshWrites` writes a visible `span.btn__why` after the button, inside `.sheet__footer` (already styled by `.sheet__footer .btn__why`). Keep the top banner. Re-check 2.4.11 with the line showing (the CSS adds 3.5rem for it). The same applies to the "being updated" line ("Not ready yet. Try again in a little while.").

**Spec changes:** `docs/design/flows/job-board.md` 7.1 text, the Add and Mark done wireframes, and 14 ("Sheets with a primary action"). Nothing else.

**Not checked:** iOS Safari (sticky footer inside a dialog, home-indicator inset; Sable lists this too), reduced transparency, 200 % text on every sheet, VoiceOver.

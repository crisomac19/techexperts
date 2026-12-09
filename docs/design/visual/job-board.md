# Visual spec: the v2 job board (components and every screen)

Owner: Sable. Files: `site/app/css/board.css` (new; Juno links it after `app.css`), small fixes in `app.css`, new tokens in `tokens.css`. Inputs: `docs/design/flows/job-board.md` (Wren; §4 screen ids, §11.1 answers, §18), ADR 0005, `docs/design/visual/app.md` (tokens, shell, sheet, banner). Section 3 is the component reference, section 4 the states, section 7 draws every screen id.

Load order: `tokens.css`, `app.css`, `board.css`. Tabs are **Jobs, Household, Account** (Home is retired; `/app/` is the Jobs board). `body.app-shell.app-shell--tabbed`; add `app-shell--fab` on B1 only.

**CSP note for Juno.** The main site allows no inline `style` attributes. Nothing here needs one: sizes are classes. Photos are `blob:` URLs after `download()` (ADR 0005).

**Class names are stable.** Renamed or removed since my first handoff: `.fair__bar` and `.fair__total` removed (no bars, no total); `.fair__note` added; the "2 changes waiting" meta line, the "Waiting to sync" tag and the "Owner" tag are no longer used. Everything else only grew.

## 1. Tokens added

| Token | Light | Dark | Use |
|---|---|---|---|
| `--hl-tint-primary`, `--hl-tint-primary-dark` | `#E1EEF1` | `#1B4B5A` | Primitives |
| `--color-primary-bg` | tint | tint dark | In-progress chip |
| `--fab-h` | 3.5rem | | Add job button height |

Both dark blocks got the lines (parity check passes).

## 2. Meaning of colour (fixed)

Red = Urgent. Amber = Soon. Green = done and checked. Blue = needs a pro (information). Teal = in progress and selected filter. Everything else neutral. No Honey, Coral or Terracotta carries a status. Every chip has an icon and words; tint and ring only add emphasis; chip text is always `--color-text`.

## 3. Class reference (for Juno)

### Chips
`<span class="chip" data-status="in_progress"><svg class="icon" aria-hidden="true">…</svg>In progress</span>`. `data-status` is the database value. Band: `data-band="urgent|soon"` (no chip when none; never the score).

| Value | Words | Heroicons (outline) | Look |
|---|---|---|---|
| `open` and `assigned` | **Open** (one chip; who has it is shown separately) | `hand-raised` | Outline only |
| `in_progress` | In progress | `play-circle` | Teal tint plus teal ring |
| `done` | Done | `check-circle` | Green tint |
| `verified` | **Checked** | `check-badge` | Green tint plus 2 px ring |
| `reopened` | Reopened | `arrow-uturn-left` | Neutral tint plus dark ring |
| `needs_pro` | Needs a pro | `wrench-screwdriver` | Blue tint |
| `cancelled` | Cancelled (removed jobs never show in v2) | `x-circle` | Neutral |
| band `urgent` | Urgent | `exclamation-triangle` | Red tint plus ring, bold |
| band `soon` | Soon | `clock` | Amber tint plus ring, bold |

`.tag` is a small neutral label ("You", "Photo"). No "Owner" or "Waiting to sync" tags.

### Job card (solid)
```html
<li class="job job--urgent">                      <!-- job--urgent | job--soon | none -->
  <div class="job__top">
    <div class="job__chips">chip(band) chip(status)</div>
    <span class="job__assignee"><span class="avatar avatar--sm" aria-hidden="true">RS</span>Ryan</span>
       <!-- nobody: <span class="avatar avatar--sm avatar--empty" aria-hidden="true">user icon</span>Nobody yet -->
  </div>
  <h3 class="job__title"><a class="job__link" href="/app/jobs/…">Fix the running toilet</a></h3>
  <ul class="job__meta"><li>map-pin Bathroom</li><li class="job__due--overdue">calendar Overdue · Dec 2</li><li>photo Photo</li></ul>
  <div class="job__actions"><button class="btn btn--primary btn--compact">Claim</button></div>   <!-- optional -->
</li>
```
The whole card is the tap target (stretched `.job__link`); `.job__actions` sits above it. No swipe. Old pattern `.job__avatar` (avatar only, name in meta) still works. Loading: `.skeleton.skeleton--card`. Pressed: sunken fill. Focus: 2 px ring around the card. Group headings use `.section-title` with a real count ("Urgent · 1"); wrap each group in `.job-group`.

### Filters, freshness
`.filters[role=radiogroup][aria-label=Show]` > `button.filter[role=radio][aria-checked="true|false"]`. Selected = filled teal (mint in dark), bold, 2 px ring. `.board__fresh` = "Updated 9:41 p.m." plus `button.btn.btn--quiet.btn--compact` Refresh. `fieldset.segmented.segmented--wrap` stays for Appearance in Account.

### Buttons
`.btn--compact` is 44 px, auto width, for cards, rows, banners and sheet bars. `.btn--critical` (with `.btn--quiet`) is red text. `.suggest` / `.suggest-list` are idea chips and fill-in chips (they put text in a field). `.card__actions` holds a card's primary plus quiet "Not now".

### Dimmed (`aria-disabled`) buttons: offline and "being updated"
Add `aria-disabled="true"` and `data-offline` (or `data-updating`) to any write control: `.btn` of every kind, `.fab`, `.list__row--action`. Never `disabled`, so keyboard and screen-reader users still reach it and hear the reason (`aria-describedby`, polite announcement on activation). Look: sunken fill, dashed edge, `--color-text-muted` label (still at least 5.0:1 on its fill), not-allowed cursor. The reason sits in `span.btn__why` under or inside it (Wren 11.1 has every line; while "being updated" shows, one line replaces them: "Not ready yet. Try again in a little while."). Copy link and Copy code are not writes and stay enabled.

### Add job button (glass)
`<button class="fab" type="button" aria-haspopup="dialog"><svg class="icon">plus</svg><span class="fab__label">Add job</span></button>`. Opens the B2 sheet. Fixed above the tab bar, trailing edge, aligned to the page column on wide screens. `app-shell--fab` on `body` makes page padding, toasts and scroll padding clear it (WCAG 2.4.11). Label always visible. Opaque with a 3 px outline under Reduce Transparency and Increase Contrast.

### Sheets (B2, B5, B6, B7, B8, G2, name edit)
`dialog.sheet` with `showModal()`. Toolbar: `div.sheet__bar` > `button.btn.btn--quiet.btn--compact.sheet__cancel` (Cancel or Close) and `h2.sheet__title`. **The primary action is not in the bar (v2.1):** a sheet with one (Save, Mark done, Reopen, Assign) ends with `div.sheet__footer` > `button.btn.btn--primary.sheet__save` (full width, 44 px or more), pinned to the bottom of the scrolling sheet; a `.btn__why` offline reason line sits under the button inside the footer. See "Sheet footer recipe" below. The bar is a 1fr / auto / 1fr grid, so the title is exactly centred; below 14rem of sheet width (320 px at 200 % text) Cancel sits on its own row above the title, both on the leading edge (container query). Body: `form.sheet__form` (single column grid). `p.sheet__note` for helper lines. A save in flight sets `aria-busy="true"` on the button and changes its label.

Form parts:
- `.field` with `input.field__input`, `select.field__input` (native arrow), `textarea.field__input` (6 rem), `.field__head` (label plus "Clear" text button), `.field__count` (characters left), `.field__input--code` (monospaced, uppercase, spaced: the join code).
- `fieldset.choices` > `legend.field__label` + `label.choice` > `input[type=radio]` + words (Who's on it?). 44 px rows; the checked one gets a 2 px teal ring and bold, plus the radio dot.
- `details.disclosure > summary` is the 44 px "More details" row.
- Photos in forms: `.picker__choices` holds Take photo and Choose photo (two `.btn--secondary`, each a `label.btn.picker__button` for its own `input.picker__input`); `.picker__preview` shows the chosen photo with Replace and Remove.
- Assign sheet (B7): `ul.list > li > button.list__row.list__row--action` with `.avatar.avatar--sm` and the name; `aria-busy` on the tapped row.

### Alerts (B9 Remove job, G3 Leave, information-only)
`<dialog class="alert" aria-labelledby aria-describedby>`: `h2.alert__title`, `p.alert__body`, `.alert__actions`. Centred, strong glass, text centred. Confirm: `.btn--destructive` first ("Remove job", "Leave household"), then the safe button `.btn--secondary` ("Keep job", "Stay"), which gets focus. **Information only** (G3 "can't be closed yet"): one `.btn--secondary` "Got it", no destructive button. Undoable actions skip the alert and use a toast with `<button class="toast__action">Undo</button>`.

### Photos
`figure.photo` (+ `photo--loading` with `aria-busy` and hidden "Loading photo"; `photo--broken` with "This photo didn't load." and Try again; `photo--private`; `photo--offline` "Photos need a connection."; `photo--empty` dashed "The after photo appears when the job is done."). The last three use the `.photo__placeholder` markup with an icon and one line. `.photo__label` (Before, After) has a solid backing. `.photo-pair` lays before and after side by side, stacked when narrow. `button.photo` opens the viewer. Always set `width` and `height` on `img`.

**Viewer (B10):** `<dialog class="viewer" aria-label="Photo">` > `button.viewer__close` (Close, 44 px), `img.viewer__img` (contain), `p.viewer__caption`. Always dark in both themes. Escape closes; focus returns to the photo button.

### Job detail (B4)
Navbar: `a.navbar__action` back ("‹ Jobs") and `button.navbar__action` More. Then `h1.page__title`, `.detail__chips`, a line saying who has it, `.detail__actions` (one `.btn--primary`, then `.btn--secondary` or `.btn--quiet` text buttons, each 44 px+), `section.card` Details with `dl.facts` > `.facts__row` > `dt`+`dd` (wraps at large text), a Photos section with `.photo-pair`, and `section.card` History with `ol.history` > `li` (text plus `time`). The reopen note is a plain `.banner` (neutral) at the top. "Waiting for a pro" is a `.card` with the Needs a pro chip.

### Household and invite
- Members: `ul.list > li.member` > `span.avatar[aria-hidden]` + `.member__main` (`p.member__name` "Sam (you)") — no role line, no tag. No remove button (none in v2).
- Waiting invite: `section.card` with `p.invite__meta` ("Made Dec 9 · expires Dec 16") and `.invite__actions` (Make a new invite, Cancel invite). Never the code.
- Invite sheet (G2): `p.invite__link` (selectable link), `p.invite__code` (XXXXX-XXXXX, monospaced), `.invite__actions` with Copy link, Copy code, Share (omit Share without `navigator.share`), `p.invite__meta` notes. `.btn[data-copied="true"]` for the "Copied" moment. Expired: `.invite--expired`.
- Leave household row: `button.list__row.list__row--action.list__row--critical` with a `trash` or `arrow-right-on-rectangle` icon and error-colour text.
- Fair share: see below.

### Fair share (counts only, no bars)
```html
<section class="card fair" aria-labelledby="fs"><h2 class="card__title" id="fs">Finished in the last 30 days</h2>
<ul class="fair__list"><li class="fair__row"><span class="fair__name">Sam (you)</span><span class="fair__count">5 jobs</span></li>…</ul>
<p class="fair__note">Counts jobs marked done. Jobs come in all sizes, so this isn't a score.</p></section>
```
Same size, weight and colour for everyone; fixed order; no bar, rank, total, percentage or colour difference (Wren 9.4). "0 jobs" has no special styling; "1 job" not "1 jobs".

### First run (F1) and E1
`.choice-cards` > two `a.choice-card` (or `button`) each with `.choice-card__title` (words plus a chevron icon) and `.choice-card__text`. Equal weight, stacked on a phone, side by side from about 30 rem. No tab bar: `body.app-shell` without `--tabbed`; top bar is `.navbar` with the brand and `a.navbar__action` Log out. F2 and F3 add a back link (`.navbar__action`, "‹ Back"). E1 "You're not in a household" is a `.card > .empty` with one primary button to F1.

### "Being updated" (U1) and banners
- **Card** (nothing to show): `section.card.updating[role=group]` > `span.status-icon` (info) + `h2.card__title` "Hearthlist is being updated" + body + `button.btn.btn--secondary` Try again + optional closed `details`. The tab bar stays. `role="alert"` on the title once.
- **Banner** (content still shows): `.banner.banner--updating[role=status]` with an info icon.
- **Offline banner:** `.banner.banner--offline.banner--sticky[role=status]` > `signal-slash` icon + `.banner__body` ("You're offline. You can look, but changes need a connection.") + `p.banner__meta` ("Last updated 9:41 p.m."). Solid, sticks under the nav bar.
- **Update ready:** `.banner--info` with Reload.
- Invite and install cards above the list: `.card` + `.card__actions`.

## 4. States

| Component | Default | Hover (pointer) | Pressed | Focus | Disabled | Loading | Error |
|---|---|---|---|---|---|---|---|
| Job card | White, shadow-1 | shadow-2 | Sunken | 2 px ring around card | n/a | `.skeleton--card` | n/a |
| Chip | per table | none | none | n/a | n/a | n/a | n/a |
| Filter chip | Outlined | Sunken fill | 98 % | 2 px ring | n/a | n/a | n/a |
| Add job | Strong glass, 2 px ring | 1 px lift | 97 % | ring, 3 px offset | Opaque, outlined | n/a | n/a |
| Button (any) | per `.btn` | per `.btn` | 98 % | ring | Dimmed, dashed, reason line | `aria-busy`, label "Saving…" | n/a |
| Sheet / alert | Strong glass | n/a | n/a | ring on controls | n/a | busy on its button | inline `.field__error` |
| Photo | Image + label | none | none | ring if tappable | n/a | Shimmer | Try again |
| Choice-card | White, shadow-1 | shadow-2 | Sunken | ring | n/a | n/a | n/a |

Light and dark exist for all of them. Reduce Transparency, Increase Contrast (2 px outlines, opaque glass), Reduce Motion (no shimmer, lift, scale, spring; sheets and alerts cross-fade 100 ms) and forced colors are handled at the end of `board.css`.

### Sheet footer recipe (v2.1: the primary action stays reachable while the sheet scrolls)
Markup: `dialog.sheet` > handle, `.sheet__bar`, note, body, `div.sheet__footer` > `button.btn.btn--primary.sheet__save` (+ optional `.btn__why`). The footer must be the **last direct child** of the dialog (the `:has(> .sheet__footer)` rule keys on it). The dialog itself is the scroller (`overflow: auto`, `max-height: 85dvh`); the footer is `position: sticky; bottom: 0` inside it. CSS: `board.css`, section "Sheet footer". No change to `app.css`.
- **Surface:** `--glass-surface-strong` (0.94 light, 0.95 dark) with the standard blur, a 1 px `--color-border` hairline on top and a 1rem gradient fade above it (`::before`, to the same surface) so content dissolves into the bar instead of being cut. Worst case under it is the sheet's own darkest text: offline reason line 5.10 (light) and 6.12 (dark), focus ring 10.07 and 5.26, button fill vs glass 5.00 and 5.26 (all in `check-app.mjs`).
- **No double gap:** a sheet with a footer drops its own bottom padding (`.sheet:has(> .sheet__footer) { padding-bottom: 0 }`); the footer carries `space-3 + safe-area-inset-bottom` as its own bottom padding, once, so the button clears the home indicator and there is no stacked padding. Chose this over a negative bottom margin because engines differ on whether `sticky; bottom: 0` starts at the scroller's padding edge or inside it (Chromium measured: inside, which made a 24 px gap with the negative-margin version). With no bottom padding the question does not arise. Without `:has` support the only effect is the old extra 24 px.
- **Sides:** full-bleed. Negative side margins equal the sheet's side padding (`max(space-4, safe-left/right)`) and the footer re-adds them as padding, so the button lines up with the fields.
- **Focus:** `.sheet { scroll-padding-bottom: 44 px + space-5 + safe-area }`, plus 3.5rem while a `.btn__why` line is showing, so a focused field scrolls clear of the footer (WCAG 2.4.11). Footer padding (16 px) is larger than the 2 px ring plus 2 px offset, so the ring is not clipped.
- **Reduced transparency, Increase Contrast, no backdrop-filter:** opaque `--glass-opaque`, no blur, fade to opaque; Increase Contrast adds a 2 px `--color-text` top edge. **Forced colors:** `Canvas` background, 2 px `CanvasText` top edge, no fade. Dark mode needs nothing extra (tokens).
- **Bar fallback:** below 14rem of sheet width the bar stacks Cancel above the title, both leading edge. Above it the 1fr / auto / 1fr grid keeps the title centred; a very long title wraps and may sit slightly off centre, never overlaps Cancel.
- **Checked** (Chromium, Add a job and Mark done, 320, 390 and 1280 px, 100 % and 200 % text, light and dark; scratch spec, not committed): footer bottom flush with the sheet bottom (gap 0), button 44 px (88 px at 200 % text, which is `--target` in rem), full footer width, title centre offset 0, no horizontal overflow, a focused Notes field ends above the footer in every case, focus ring on Save visible and unclipped (light and dark), Increase Contrast and forced colors apply. Not verified: iOS Safari (home indicator inset, sticky inside a dialog), `prefers-reduced-transparency` (not emulable here).

## 5. Contrast (WCAG 2.2 AA)

Script: `node docs/design/visual/css/check-app.mjs` (in the repo). It parses `tokens.css`, resolves light and dark, composites glass over 11 worst-case backdrops, and audits `app.css` and `board.css` for colour literals. Result: **282 checks, 282 pass, 0 fail.**

Lowest results (light, dark): chip text on its tint 14.1 to 15.0 and 8.8 to 15.5; chip icon on tint (3:1 needed) 4.37 to 5.00 and 4.83 to 10.33; selected filter chip label 5.71, 8.88; dimmed button label on its sunken fill 5.00 light, 10.33 dark; overdue date on card 5.44, 5.70; Leave household text on card 5.44, 5.70; Add job label on strong glass over the worst backdrop 10.07 and 5.26; toast Undo 11.55, 12.94; viewer text on dark 15.5 or better. Exact figures print from the script.

Browser check (Chromium, throwaway pages with every component, not committed): 320, 390 and 768 px, light and dark, 100 % and 200 % text, with the Add sheet, an alert and the viewer open, reduced motion: **0 horizontal overflow, 0 targets under 44 px, 0 axe violations** (`wcag2a` to `wcag22aa`). v1 auth screens at 320 px and 200 % text re-checked: 0 regressions. Fixes in `app.css` while testing (no change at 100 % text): `.page` and `.card` grids use `minmax(0, 1fr)`; `.empty` padding, art and widths are capped.

## 6. Not verified, open

- Real devices: blur on iOS Safari, one-thumb reach of Add job, `prefers-reduced-transparency`. axe cannot see glass, so glass contrast comes from the script.
- The viewer's pinch-zoom and the native `select` arrow in dark mode are browser behaviour, not tested on a phone.

## 7. Every screen id (Wren §4)

All screens: solid content, glass only on the tab bar, Add job, sheets, alerts and toasts. Every cell of Wren's state table uses one of the patterns below; copy is Wren's §12 verbatim.

| Id | Visual recipe |
|---|---|
| F1 Set up household | `main.page`, no tabs. Navbar: brand + Log out. `h1.page__title`, `p.page__lede`, `.choice-cards`. Loading: two `.skeleton--card`. Error and U1: `.card` with Try again. Offline: `.banner--offline`, no cards to tap. |
| F2 Start | Back link, `h1`, `form.form`: household name field (prefilled "Our home"), name field, `.btn--primary` "Create household". Busy: `aria-busy`, "Creating…". Errors: `.field__error`. Offline: dimmed button + `.btn__why`. |
| F3 Join | As F2 with `.field__input--code`; errors `invalid_code` and others under the field with `role="alert"` once. |
| F4 Invite landing | `main.auth` card (signed out): header, one line, two buttons (Log in primary, Create account secondary). |
| B1 Jobs | `.navbar`, `h1.page__title`, offline or update banner, `.filters`, `.board__fresh`, optional invite or install card, `.job-group`s (`h2.section-title` + `ul.job-list`), `.fab`, tab bar. Empty: `.card > .empty` with Add job and `.suggest-list` under "Ideas to start". Filter empty: one muted line. All caught up: `.empty` with a link. Loading: three `.skeleton--card`. Error and U1: card in the list's place. |
| B2 Add (sheet) | `.sheet` with `.sheet__bar` (Cancel, Add a job) and footer Save, `.sheet__form`: title field, `.picker__choices`, `.choices` (Who's on it?), `details.disclosure` (Room, Category, How serious, Due date with Clear, Repeat, Notes). Save busy or dimmed per state; draft kept. |
| B3 Photo picker | `.picker` as in section 3 (preview, Replace, Remove, busy "Preparing photo…", error `.field__error`, camera-blocked line). |
| B4 Job detail | As "Job detail" in section 3. Offline: cached text, `.photo--offline`, dimmed buttons with reason lines. Removed job: `.empty` "This job was removed" with Back to jobs. |
| B5 Mark done (sheet) | Sheet bar (Cancel, Mark done), footer button "Mark done", job title, required After photo picker ("After photo (required)" in the label), Note `textarea`, one-time tip as `.banner--info`. Busy "Uploading photo…". |
| B6 Reopen (sheet) | Bar (Cancel, Reopen), footer button "Reopen", required reason `textarea`, three `.suggest` fill-in chips, helper `.sheet__note`. |
| B7 Assign (sheet) | Bar (Cancel, Assign this job) (no footer: rows are the actions), `ul.list` of row buttons, "Nobody (open to anyone)" last. |
| B8 Needs a pro (sheet) | Bar (Close), three lines of text, `.btn--primary` "Keep on the board". No pro list, price or phone. |
| B9 Remove (alert) | `.alert`, destructive "Remove job" first, "Keep job" focused. |
| B10 Photo viewer | `.viewer`. |
| G1 Household | `h1`, household name `h2`, Members `ul.list` of `.member`, Invite someone `.btn--primary`, optional waiting-invite card, fair-share card, Leave household row. Alone: row plus `.empty` line "It's just you for now". Offline: dimmed Invite, Cancel invite, Leave. |
| G2 Invite (sheet) | Bar (Close), "Making your invite…" skeleton, then link, code, Copy link, Copy code, Share, notes. |
| G3 Leave (alert) | `.alert` x3: confirm, delete (only member, no jobs), information-only "Got it". |
| G4 Fair share | `.fair` card inside G1. Empty: one muted sentence. |
| A1 Account | v1 rows plus a Name row (`.list__row` with `.list__value` and an Edit button) that opens a small sheet (Cancel, Your name, Save). Tab bar now Jobs, Household, Account. |
| E1 Not in a household | `.card > .empty`, one primary button. |
| U1 Being updated | `.updating` card. |

## 8. P4 visual review (Sable, 2026-12-09)

Run against the real-SQL mock (`node tests/local/run.mjs main`, own scratch folder and `QA_PORT_OFFSET`), driven with Playwright from a script outside the repo. Every screen id in section 7 and every state in section 4 was opened at 320, 390 and 1280 px, light and dark (390 dark, others light), at 100 % and 200 % text (`html { font-size: 200% }`), plus reduced motion, increased contrast, reduced transparency and forced colors. Each page was checked for horizontal overflow, targets under 44 px, axe (`wcag2a` to `wcag22aa`), and a 40-Tab focus-ring walk.

**Fixed in `board.css` (CSS only):**

| Finding | Fix |
|---|---|
| Stray text `.btn__why. */` left a duplicate dimmed-button rule invalid (ignored by every browser) | Removed the broken block; the first rule (muted label) is the one in force |
| `.choice-card` buttons showed the browser's grey border and centred their text under a left-aligned title | `border: 0; font: inherit; text-align: left; width: 100 %` |
| Leave household row, and the Account Name and Log out rows, touched the card above (`.list` resets its margin and wins over `.stack > * + *`) | `.stack > * + .list { margin-top: var(--space-3) }` |
| Leave household row pushed its words to the far edge, away from its icon | `.list__row--critical { justify-content: flex-start }` |
| Assign sheet (B7) rows pushed the name to the far edge, away from the initials | `.list__row:has(> .avatar) { justify-content: flex-start }` |
| "Details" in the U1 card was 51 x 26 px | `.updating summary` is 44 px |
| Plain `.banner` (the Reopened note) lost its fill on a dark page and read as a stray bracket | Added the same 1 px hairline the offline banner has |
| Dimmed Add job looked almost like the live one | Dashed 2 px edge and muted label, like every dimmed button |
| Brand and nav actions sat at the window edge on 1280 px while content sat in the 40 rem column | Nav bar items line up with the page column (fill still spans the window) |
| Legend of "Who's on it?" was 2 px right of the fields | `.choices > legend { padding: 0 }` |
| Sheet toolbar stacked the title above Cancel and Save at 320 px and 100 % text | Container query now 15.5 rem (still stacks from about 125 % text at 320 px) |
| Tab labels ran into each other at 320 px and 200 % text; the page grew sideways | `minmax(0, 1fr)` columns, labels wrap or hyphenate, tighter padding when the bar is narrow for its text |
| "Log out" ran past the edge at 320 px and 200 % text (F1 to F3) | Nav bar wraps; actions do not shrink or wrap |
| A long word in a job title ("downspouts") pushed the page 36 px sideways at 320 px and 200 % text | `overflow-wrap: anywhere` on page, card and empty titles |
| Fill-in chips in the Reopen sheet were centred under a left-aligned field | Leading edge inside sheets |
| Member row put "Remove" on its own line at 320 px | Name column basis 6 rem |

**Needs a markup change (Juno):** see the Handoff of this review. Items: the Name input in the Account sheet, the Start and Join cards' chevron, the second "Needs a pro" chip, the doubled "Last updated" offline line, the Remove button, the E1 card.

**Answers recorded here:**
- E1 `notInHouseholdCard` (currently unused): yes, `section.card > .empty` (art, `h2.empty__title`, `p.empty__text`, one `a.btn.btn--primary`), the same as the empty board.
- Photo viewer: matches section 3 (dark in both themes, 44 px Close, contain, caption, focus returns).
- History list: matches (`ol.history > li`, text, optional quoted reason, `time`).
- `.banner__meta` "Last updated": the style matches, but the board and detail pages also repeat it in the "Updated" row. Show it once (in the banner).
- Section 3 says "No remove button (none in v2)"; the code ships an owner-only Remove behind `ENABLE_REMOVE_MEMBER` for an addition to ADR 0005 that Theo and Vera are still reviewing. Styled and 44 px; the spec follows the ADR once it is decided.

**Still not verified:** real devices (blur on iOS Safari, one-thumb reach of Add job, `prefers-reduced-transparency` in a real browser, Safari's own hyphenation of tab labels), a screen-reader pass, mid-range Android.


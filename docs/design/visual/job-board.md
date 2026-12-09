# Visual spec: the v2 job board components (wave 0)

Owner: Sable. File: `site/app/css/board.css` (new; Juno links it after `app.css`), plus small fixes in `app.css` and new tokens in `tokens.css`. Inputs: the v2 brief, ADR 0005 as relayed by the coordinator, `docs/design/visual/app.md` (tokens, shell, sheet, banner). Wren's `docs/design/flows/job-board.md` had not landed: screens (board, job detail, create, finish, household, fair share) get their final visuals once it does. Everything below is a component, built from tokens only.

Load order: `tokens.css`, `app.css`, `board.css`. `body.app-shell.app-shell--tabbed` plus `app-shell--fab` on screens that show the Add button.

**CSP note for Juno.** The main site allows no inline `style` attributes. Nothing here needs one: fair-share bars are `<progress>`, every size is a class. Setting styles from JavaScript (`el.style.x = ...`) is allowed, but is not needed either. Photos are `blob:` URLs after `download()` (ADR 0005), already allowed in `img-src`.

## 1. Tokens added (`tokens.css`)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--hl-tint-primary`, `--hl-tint-primary-dark` | `#E1EEF1` | `#1B4B5A` | Primitives |
| `--color-primary-bg` | tint | tint dark | Assigned and in-progress chips |
| `--fab-h` | 3.5rem | | Floating Add button height |

The `@media` dark block and the `[data-theme="dark"]` block both got the new line (parity check passes).

## 2. Meaning of colour, kept fixed

Error red = Urgent. Warning amber = Soon. Success green = done and verified. Info blue = "needs a pro" (information, not alarm). Teal = assigned and in progress. Everything else is neutral. No brand colour (Honey, Coral, Terracotta) carries a status. Every chip has an icon and words; the tint and ring only add emphasis, and chip text is always `--color-text`.

## 3. Class reference (for Juno)

### Chips
`<span class="chip" data-status="in_progress"><svg class="icon" aria-hidden="true">…</svg>In progress</span>`. Set `data-status` to the database value (no mapping needed). Urgency: `data-band="urgent"` or `"soon"`. No band chip when the band is none. Never show the score.

| Value | Words | Heroicons (outline) | Look |
|---|---|---|---|
| `open` | Open | `hand-raised` | Outline only |
| `assigned` | Assigned | `user` | Teal tint |
| `in_progress` | In progress | `play-circle` | Teal tint plus teal ring |
| `done` | Done | `check-circle` | Green tint |
| `verified` | Verified | `check-badge` | Green tint plus 2 px green ring |
| `reopened` | Reopened | `arrow-uturn-left` | Neutral tint plus dark ring |
| `needs_pro` | Needs a pro | `wrench-screwdriver` | Blue tint |
| `cancelled` | Cancelled | `x-circle` | Neutral tint, regular weight |
| band `urgent` | Urgent | `exclamation-triangle` | Red tint plus red ring, bold |
| band `soon` | Soon | `clock` | Amber tint plus amber ring, bold |

"Assigned" and "claimed" look the same (one chip, per ADR 0005). Chips are not interactive (no 44 px target needed). `.tag` is a smaller neutral label ("You", "Owner", "Waiting to sync").

### Job card (solid, never glass)
```html
<ul class="job-list">
  <li class="job job--urgent">                 <!-- job--urgent | job--soon | none; edge is extra, the chip is the word -->
    <div class="job__top">
      <div class="job__chips">  chip(band) chip(status)  </div>
      <span class="avatar avatar--sm job__avatar" aria-hidden="true">RS</span>   <!-- unassigned: class "avatar avatar--sm avatar--empty" with a user icon -->
    </div>
    <h3 class="job__title"><a class="job__link" href="/app/jobs/…">Fix the running toilet</a></h3>
    <ul class="job__meta">
      <li><svg class="icon">map-pin</svg>Bathroom</li>
      <li class="job__due--overdue"><svg class="icon">calendar</svg>Overdue, was Fri 5 Dec</li>   <!-- drop the class when not overdue -->
      <li><svg class="icon">user</svg>Ryan</li>                                                      <!-- or "Not assigned yet" -->
    </ul>
    <span class="tag job__sync">…Waiting to sync</span>                                                <!-- optional -->
    <div class="job__actions"><button class="btn btn--primary btn--compact">I've got this</button></div>   <!-- optional -->
  </li>
</ul>
```
- The whole card is the tap target (stretched link). `.job__actions` sits above it with real buttons, so swipe gestures always have a visible twin (WCAG 2.5.7). Do not nest links or buttons inside the title.
- The avatar is decorative; the assignee's name is always in the meta line as text.
- Group headings use `.section-title`; wrap each group in `.job-group`. Sort order is Wren's and the data's.
- Loading: `.skeleton.skeleton--card`. Pressed: sunken background. Focus: 2 px ring around the whole card.
- Large text: title, chips and meta wrap; the avatar drops to its own line.

### Buttons
`.btn--compact` (44 px, auto width, 14 px) for buttons inside cards, rows and banners. `.btn--critical` (with `.btn--quiet`) is red text for Remove and Cancel job.

### Filters
`fieldset.segmented.segmented--wrap` with the existing radio markup. Wraps when narrow, never scrolls sideways. Counts, if any, go in the label text ("Open 4").

### Floating Add button (glass)
`<a class="fab" href="/app/jobs/new/"><svg class="icon">plus</svg><span class="fab__label">Add job</span></a>`, a `button` if it opens a sheet. Fixed above the tab bar, on the right, aligned to the page column on wide screens. Add `app-shell--fab` to `body`: page bottom padding, toasts and scroll padding all clear it (WCAG 2.4.11). Label is always visible. Disabled offline: `aria-disabled="true"` (see section 4). Under Reduce Transparency and Increase Contrast it turns opaque with a 3 px outline.

### Photos
```html
<figure class="photo">                     <!-- photo--loading | photo--broken | photo--private -->
  <div class="photo__frame"><img class="photo__img" src="blob:…" width="400" height="300" alt="Before photo for: Fix the running toilet, by Jessica, 3 Dec"><span class="photo__label">Before</span></div>
  <figcaption class="photo__caption">Before: 3 Dec</figcaption>
</figure>
```
- **Loading** (`photo--loading`, `aria-busy="true"`): shimmer frame plus a visually hidden "Loading photo". Swap to the normal tile when the blob is ready.
- **Couldn't load** (`photo--broken`): `.photo__placeholder` with a `photo` icon, "This photo didn't load.", and `btn btn--secondary btn--compact` "Try again". The frame grows with text size.
- **Private** (`photo--private`): `lock-closed` icon, "Only your household can see this photo."
- `.photo__label` ("Before", "After") has a solid backing, so it passes on any photo. `.photo-pair` lays a before and after side by side and stacks them when narrow. Set width and height on `img` (no layout shift). Tappable tile: use `button.photo` or `a.photo`.

### Photo picker field
```html
<div class="field picker" aria-busy="false">
  <label class="field__label" for="after">After photo (required)</label>
  <span class="field__hint" id="after-hint">…</span>
  <div class="picker__preview" hidden> photo tile (Ready to add) + .picker__actions: Change photo, Remove (btn--quiet btn--compact btn--critical) </div>
  <input class="picker__input" id="after" type="file" accept="image/*" aria-describedby="after-hint">
  <label class="btn btn--secondary picker__button" for="after"><svg class="icon">camera</svg>Take or choose a photo</label>
  <!-- error: add .picker--invalid, aria-invalid on the input, and a .field__error with icon and words -->
</div>
```
The real file input stays focusable; its label draws the focus ring. States: empty, processing (`aria-busy="true"` on `.picker`, hint text "Getting your photo ready…", button cursor progress), preview, error. "(required)" is written in the label, never colour alone. The preview uses a `blob:` URL.

### Empty board
Inside a `.card`: `.empty` > `.empty__art` (aria-hidden), `.empty__title`, `.empty__text`, `.empty__actions` > `.btn.btn--primary` and `.empty__hint`. Same recipe for "nothing matches this filter" with a quiet "Clear filter".

### Member row
`ul.list > li.member` > `span.avatar[aria-hidden]` + `.member__main` (`p.member__name` with an optional `span.tag` "You", `p.member__role`) + optional `button.btn.btn--quiet.btn--compact.btn--critical.member__action`. Wraps when narrow.

### Invite code card (format XXXXX-XXXXX)
`section.card.invite` > `h2.card__title`, `p`, `p.invite__code` (monospaced, large, letter-spaced, select-all, wraps), `p.invite__meta` ("Works once. Expires in 7 days."), `.invite__actions` with `Copy` (`btn--secondary`, icon `clipboard-document`) and `Share` (`btn--primary`, icon `arrow-up-on-square`). Copy sets `data-copied="true"` and the label "Copied" for about 2 s, plus a toast. If `navigator.share` is missing, remove Share and let Copy fill the row (`auto-fit` grid does this). Expired or used: add `.invite--expired` and the word "Expired" in `.invite__meta`; the code is struck through and muted. Everything is a 48 px button; the actions stack when narrow.

### Fair share
```html
<section class="card fair" aria-labelledby="fs"><h2 class="card__title" id="fs">Jobs finished in the last 30 days</h2>
<ul class="fair__list"><li class="fair__row"><span class="fair__name">Ryan</span><span class="fair__count">3 jobs</span><progress class="fair__bar" max="12" value="3" aria-hidden="true"></progress></li></ul>
<p class="fair__total">12 jobs in total. Counts only.</p></section>
```
The text is the data; the bar is `aria-hidden` and one colour for everyone (no ranking, no red, no guilt copy). `max` is the largest count in the household, or the total. Zero shows an empty track and "0 jobs". Say "1 job", not "1 jobs".

### Destructive confirm sheet
Reuse `dialog.sheet`: `.sheet__title` ("Cancel this job?"), `.sheet__body` with the job name in `span.sheet__subject`, `.sheet__actions`: `btn btn--destructive` first ("Cancel job"), then `btn btn--secondary` ("Keep it"). `showModal()`; focus lands on Keep it (the safe choice); Escape closes; focus returns to the trigger. Where undo is possible, skip the sheet and use a toast with `<button class="toast__action">Undo</button>` after `.toast__text`.

### Offline and "being updated"
- **Offline banner:** `div.banner.banner--offline.banner--sticky[role=status]` > `signal-slash` icon + `.banner__body` ("You're offline. You can read your jobs. Changes need a connection." / `p.banner__meta`). Sticks under the nav bar; solid, not glass.
- **Writes are off offline (ADR 0005):** every write control gets `aria-disabled="true" data-offline`. It stays focusable and keeps full-contrast text; it loses its fill, gets a dashed outline and a not-allowed cursor. Say why in `span.btn__why` inside or right under it ("Back online to add jobs."). The floating Add button turns opaque and outlined the same way. Juno ignores activation on these (no `disabled`), and announces the reason on press.
- **Being updated** (a backend function is missing): `div.banner.banner--updating[role=status]` with an `information-circle` icon: "This part is being updated. Try again in a little while." Write controls use the same disabled-offline look. Calm and blameless, no alarm colours.

## 4. States

| Component | Default | Hover (pointer) | Pressed | Focus | Disabled | Loading | Error |
|---|---|---|---|---|---|---|---|
| Job card | White card, shadow-1 | shadow-2 | Sunken fill | 2 px ring around card | n/a | `.skeleton--card` | n/a |
| Chip | See table | none | none | n/a | n/a | n/a | n/a |
| Filter segment | Existing `.segmented` | none | none | 2 px ring | n/a | n/a | n/a |
| Add button (glass) | Strong glass, 2 px ring, bold label | 1 px lift | 97 % | 2 px ring, 3 px offset | Opaque, outlined, not-allowed | n/a | n/a |
| Photo tile | Image plus label | none | none | ring (if tappable) | n/a | Shimmer | "didn't load" plus Try again |
| Picker | Secondary button | lift | 98 % | ring on label | disabled-offline look | `aria-busy` | red border, icon, words |
| Invite card | Code plus two buttons | as `.btn` | 98 % | ring | expired state | n/a | n/a |
| Fair share | Text plus bar | none | none | none | n/a | `.skeleton` rows | n/a |

Light and dark both exist for all of them (tokens). Reduce Transparency, Increase Contrast, Reduce Motion (no shimmer, lift or scale) and forced colors are handled at the bottom of `board.css`.

## 5. Contrast (WCAG 2.2 AA)

Script: `node docs/design/visual/css/check-app.mjs` (new, in the repo). It parses `tokens.css`, resolves light and dark, composites glass over 11 worst-case backdrops, and audits `app.css` and `board.css` for stray colour literals. Result: **224 checks, 224 pass, 0 fail.**

Measured (light, dark): chip text on its tint 14.1 to 15.0 and 8.8 to 15.5 (lowest: teal tint in dark, 8.81); chip icon on tint (3:1 needed) 4.37 to 5.00 light and 4.83 to 10.33 dark (lowest: done and verified green, 4.37 light); overdue date on card 5.44, 5.70; Before/After label 15.46, 15.46; placeholder text on sunken 14.36, 15.46; fair-share bar fill against track 4.90, 8.88; invite code on sunken 14.36, 15.46 (expired, muted: 5.00, 10.33); offline banner text 14.36, 15.46; Add button label and ring on strong glass over the worst backdrop 10.07 (light, black) and 5.26 (dark, white); toast Undo 11.55 and 12.94; disabled Add button label 16.75, 10.62, ring 5.83, 5.19.

Browser check (Chromium, a test page of every component, not committed): 320, 390 and 768 px, light and dark, 100 % and 200 % text, with and without the sheet open, reduced motion: **0 horizontal overflow, 0 targets under 44 px (the stretched job link counts as the whole card), 0 axe violations** (`wcag2a` to `wcag22aa`). The v1 auth screens at 320 px and 200 % text are unchanged (re-ran the earlier check: 0 regressions).

Fixes made to `app.css` while testing (they change nothing at 100 % text): `.page` and `.card` grids use `minmax(0, 1fr)` so wide children cannot push the page past 320 px at 200 %; `.empty` padding, art and max widths are capped (rem widths grow with text size).

## 6. Not verified, and open

- Real devices: blur on iOS Safari, Add button reach with one thumb, `prefers-reduced-transparency`. Axe cannot see through glass, so glass contrast comes from the script.
- The photo test image was a flat colour; the label's solid backing is what guarantees contrast on real photos.
- Screens not drawn yet, waiting on Wren: board layout and group headings, job detail, create and finish forms, household screen, fair-share screen, "Pro Match is coming" placeholder, first-run create-household.
- Wren decides: copy for the disabled-offline reasons and the "being updated" banner; whether the Add button opens a sheet or a screen; whether the invite code can be shown again after creation (the code is stored hashed, so likely not).

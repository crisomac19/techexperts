# Visual spec: Ask Tim (v1, card T7; aligned with Wren's flow on card T18, 2026-12-15)

Owner: Sable. Files: `site/app/css/tim.css` (new; Juno links it after `board.css`, and after `pros.css` where that file is loaded), checks added to `docs/design/visual/css/check-app.mjs`. No token added: everything reuses `tokens.css`. Inputs: `docs/design/flows/ask-tim.md` (Wren), `docs/decisions.md` D39, `docs/design/visual/job-board.md` and `find-a-pro.md` (chips, banners, sheet footer, dimmed buttons), the knowledge notes on materials, colour and bars.

Load order on `/app/tim/`, the Jobs board and the job page: `tokens.css`, `app.css`, `board.css`, `tim.css`. Add `/app/css/tim.css` to the service worker precache next to `board.css`. Nothing here needs an inline `style` attribute (the main site CSP forbids them); two custom properties are set from script with `style.setProperty`, which the CSP allows (section 2).

**Copy.** Wren's copy deck (`ask-tim.md` section 9) wins on every string, including the level chip words (TM-70 to TM-74), which Wren approved in her section 5.6 with three of my four words changed. Card T18 changes: chip words and hidden prefix; the emergency card's taller body (fixed line, the server's message, Call 911); the search link has no offline state; bubbles for her messages only (unchanged).

## 1. Decisions, and where I differ from Wren's draft

| # | Decision | Why |
|---|---|---|
| 1 | **One new glass surface: the composer.** Strong glass (`--glass-surface-strong`), pinned over the conversation, with the same fade and hairline as `.sheet__footer`. Nothing else is glass: Tim's words, the cards, the video row, the nav-bar button and the job-page row are solid | Glass is for chrome that floats over content. A pinned composer is exactly that. Cards and text are content |
| 2 | **Her message is a bubble; Tim's is not.** Hers: right-aligned, primary tint, rounded with a squared tail corner. Tim's: a label row ("Tim · AI helper" with a small mark), then plain blocks on the page | The task asked for user and Tim bubbles; Wren's §13 said plain blocks would do. Steps need the full width on a 390 px phone, so a bubble around Tim's text would cost about 15 percent of it. The two read as different speakers by position, shape and label, not by colour alone |
| 3 | **Videos are one row: "Search YouTube for: {query}".** No title and channel rows | D39 (search links only, no YouTube API) replaces Wren §5.5's 1 to 3 video rows. The class set supports exactly one link per answer. No YouTube logo either: the words "YouTube" are enough and we copy no brand |
| 4 | **Emergency uses information blue, with weight instead of alarm colour.** First block, a full 2 px ring, a filled badge with the hand icon, an H5 bold title, and a Call 911 button that is the strongest control on the screen | Wren: never alarm red for these cards. Red means overdue or failed in this app, and a gas smell is not a failure. Unmistakable comes from size, position and contrast (14.5 to 1 text, 15.5 to 1 button), not from a loud hue |
| 5 | **Call 911 is dark-on-light, not teal.** Fill is `--color-text`, label `--color-bg` (swaps in dark mode) | The teal primary belongs to Find pros nearby below it. Two teal buttons would hide which one matters now |
| 6 | **The composer's disclaimer stays one fixed 13 px line block**, never collapsed when the keyboard opens | Wren TM-22 and `content-integrity` rule 7. It costs about 3 lines of height on a 320 px phone; I judged it worth it |
| 7 | **Level chip is in** (section 5.2), with Wren's words (TM-70 to TM-73) and the hidden prefix "Tim's rating:" (TM-74). It shows only once the level is known | A `diy` answer has no card, so the chip is the only cue before the first sentence, and a screen reader hears it first. The words say how Tim rates the job, never that it is safe |
| 8 | **Her messages are bubbles; Tim's are not** (unchanged, Wren agrees in her 5.6 (3)) | Steps need the full width at 390 px |
| 9 | **The search link has no dimmed state** | Wren 5.6 (4): a dimmed link looks broken and `aria-disabled` gives a screen-reader user no reason. Only Send dims offline |

## 2. Page shell and the composer

```
+----------------------------------------+  navbar (sticky, solid; glass only once scrolled, as everywhere)
| < Drip under kitchen sink    [New chat]|  Back link wraps; New chat is a quiet button
+----------------------------------------+
| Ask Tim                                |  .page__title (DM Serif Display, 30/36), tabindex -1
| (i) Drip under kitchen sink ·          |  .tim-context
|     Kitchen · Slow leak or drip        |
|                                        |
|                       [ It's a single  |  .msg--you  .msg__bubble
|                         handle tap   ] |
| (mark) Tim · AI helper                 |  .msg__head
| Good news: a drip is usually ...       |  .tim-text
| ...                                    |
+========================================+  glass edge (strong glass, fade above it)
| [ Describe what's happening   ][ Send ]|  .tim-composer
|                                120 left|
| Tim is an AI helper, not a licensed ...|  .tim-disclaimer
+----------------------------------------+  safe-area inset, or the keyboard
```

| Part | Spec |
|---|---|
| Column | `.page` single column, `--measure-page` (40rem), same side padding as every page. The nav bar and the composer's content line up with it; the composer's glass spans the window |
| Tab bar | Not rendered. `.app-shell--tim` also hides `.tabbar` and `.fab` and sets `--chrome-bottom: 0`. On the feature-off page (T2) Juno does not add the class, so the tab bar shows |
| Composer position | `position: fixed; left: 0; right: 0; bottom: var(--tim-kb, 0px)`; z-index 25 (nav bar 20, sheets 40, alerts 45, toasts 50). Padding: 8 px top, `max(16 px, safe-area)` sides, bottom `max(8 px, safe-bottom - keyboard)` so the home-indicator gap disappears when the keyboard is up |
| Script contract | Set on `document.documentElement`: `--tim-kb` = `max(0, innerHeight - visualViewport.height - visualViewport.offsetTop)` px, updated on `visualViewport` `resize` and `scroll`; `--tim-composer-h` = the composer's measured height (ResizeObserver). Defaults in CSS: `0px` and `9.5rem` |
| Clearance (WCAG 2.4.11) | `.tim.page` bottom padding = 16 px + composer height + keyboard. `html:has(.tim-composer)` sets the same `scroll-padding-bottom`. Toasts sit above the composer. Auto-scroll to the newest message only when she is already at the bottom (Wren §10) |
| Field | `<textarea class="field__input tim-input">`, 16 px text (no iOS zoom), 48 px minimum, `field-sizing: content` grows to four lines then scrolls; Juno adds a small script fallback where `field-sizing` is missing (Safari before 26, Firefox) |
| Send / Stop | One 48 px button, 88 px wide minimum, icon and word. **Send** is the primary button (arrow-up). **Stop** swaps in as `.btn--secondary` (stop icon). Focus moves with it (Wren §10) |
| Counter | Hidden until 480 characters. `{n} left`: 12 px muted. Over the limit: icon, `{n} over`, 14 px bold, error colour, and the `.field__error` line under the field |
| Stacking | Container `tim-composer`: below 17 rem of width (320 px at 200 % text) Send drops under the field, full width |

**Two layouts I weighed.** (A) Fixed glass composer over a page that scrolls (this spec). (B) A grid that fills `100dvh` with the log scrolling inside it and the composer as the last row, no glass. B cannot overlap anything, which is attractive, but it nests a scroller inside the page (scroll restoration, rubber-banding and `scroll-padding` all get awkward) and leaves the composer without the material the rest of the pinned chrome uses. **I pick A**, and B is the fallback if the keyboard contract in the first row of Section 2 misbehaves on a real iPhone (see section 9).

## 3. Messages

| Element | Class | Spec |
|---|---|---|
| Context chip | `.tim-context` | Info only, not a button. 14 px, sunken fill, 1 px hairline (the sunken fill equals the page in dark mode), small info icon. Markup: icon, `.tim-context__text` (`{title} · {room} · {category}` with a visually hidden "About this job:" prefix), optional `.tim-context__note` "This job is done." (bold). While the job loads: `.tim-context--loading` with one `.skeleton--line` |
| Her message | `.msg.msg--you > .msg__bubble` | Primary tint fill, `--color-text`, 18 px radius with a 4 px bottom-right corner, 85 % max width (75 % from 640 px), `pre-wrap` so her line breaks stay, `overflow-wrap: anywhere`. A hidden `<h3>` "You asked" sits before it |
| Tim's message | `.msg.msg--tim > .msg__head` + `.msg__body` | Head: 28 px round mark (tinted circle, 1 px teal ring, `wrench-screwdriver` icon in teal), then **Tim** (14 px, 600) and **· AI helper** (muted, 500). Never a photo or a face. A hidden `<h3>` "Tim answered" is the message heading |
| Tim's text | `.tim-text` | 16/1.6, `--color-text` on the page. `p`, `ol` (bold teal numerals, 8 px between steps), `ul` (muted bullets). Each paragraph or step fades in over 150 ms as it completes. Only these three element types, no links made from his words (Wren §5.1) |
| Thinking | `.tim-thinking` | Words "Tim is thinking…" (muted, 14 px) beside three dots (6 px, pulse 1.2 s). 44 px tall so the layout does not jump when text arrives. Reduce Motion: dots are static at 70 % opacity, the words stay |
| In-answer notices | `.banner` inside `.tim-status` | Stopped, rate-limited, paused, declined: plain `.banner` (offline style). Couldn't answer, cut off, server problem: `.banner--error` with **Try again** as `.btn--compact`. `role="alert"` once |
| Foot of a DIY answer | `.tim-foot` | **Copy** (`.btn--quiet`, clipboard icon) at the start, **Not working out? Find pros nearby** (`.btn--quiet`) at the end. Both 44 px; they stack at 320 px |

States of a Tim message (as with every control, each is a class or an attribute, not a new component):

| State | Look |
|---|---|
| Streaming | Text grows; **Stop** is in the composer; no caret, no cursor glyph |
| Complete | The search row and foot appear after the text |
| Stopped | Partial text, then the plain banner "Answer stopped." No cards, chip (unless the level had arrived) or search row; only the quiet pro link |
| Error | Partial text kept, then the error banner with Try again |
| Offline | The log stays readable; the composer's Send dims (section 4) |

## 4. Composer states

| State | Send / Stop | Field | Under the field |
|---|---|---|---|
| Empty | Dimmed (`aria-disabled="true"`, muted fill, label `--color-bg`) | Placeholder muted, 5.8 : 1 | Nothing |
| Typing | Primary teal (mint in dark); lift 1 px on hover; 98 % on press | 2 px focus ring, offset 2 | Counter from 480 |
| Over 600 | `aria-disabled="true"` (same muted fill), never `disabled` | Error border and inset line, as `.field--invalid` | Icon, "{n} over", then the message |
| Thinking / streaming | **Stop**, `.btn--secondary` | Dimmed text, still editable so she can draft her next question | None |
| Offline | `data-offline` plus `aria-disabled`: transparent fill, dashed edge (the shared dimmed-button style). **Send is the only offline-dimmed control on the page**; the search link, Copy and the pro links are not | Keeps her draft | `.btn__why` "Back online to send." |
| Rate-limited | Normal (pressing it early shows the same line) | Draft kept | The status line sits in Tim's place in the log, not here |
| Paused | The whole composer is replaced by **Back to the job** / **Back to jobs** (a normal `.btn--secondary`) | n/a | Disclaimer stays |

Focus ring: 2 px `--glass-focus` (deep navy light, mint dark) on the bar, `--color-focus` on the field via the shared `.field__input:focus-visible`. Loading is not a state of the composer (the log shows "thinking").

## 5. Level cards and the optional chip

All solid, all with an icon and words. None animates.

### 5.1 Cards

| Level | Block | Anatomy and tokens |
|---|---|---|
| `diy` | None (the chip says "Usually a DIY job") | Text, then the search row, then the foot |
| `diy_careful` | `.tim-note` "Before you start" | `--color-info-bg` fill, 4 px `--color-info` edge, `information-circle` icon in `--color-info`, title 16 px 600, then one fixed paragraph (TM-32) in `--color-text` 16 px. Reads like the info banner, at body size |
| `pro` | `.tim-pro` | Solid surface, 4 px `--color-primary` edge, shadow level 1, `wrench-screwdriver` icon 24 px in teal, title H5 500 ("This one is best left to a pro."), `.tim-pro__body` (one fixed paragraph, 16 px `--color-text`, TM-30: "A pro is the safer choice for this one. Hearthlist can't book anyone..."; Tim's reason is in his text above, not here), one full-width `.btn.btn--primary` (**Find pros nearby** or **Add job and find pros**). Pro already saved: same card, `.btn--secondary` **Back to the job** |
| `emergency` | `.tim-safe` first, then Tim's safe actions, then `.tim-pro` | `.tim-safe`: `--color-info-bg` fill, **2 px `--color-info` ring all round**, 40 px filled badge (`--color-info` fill, `--color-bg` glyph, `hand-raised` icon at stroke 2), title H5 **700**, then the body in three parts (see 5.1a), then `.btn.tim-call` **Call 911** (`phone` icon, dark fill, 48 px; Juno renders it only on touch screens). `role="alert"` once |

"Never alarm red" is enforced by a check: the pro, careful and emergency rules may not reference `--color-error`.

**Alternative for the emergency card (not chosen).** Option B tints it with the Warning colours (amber fill, amber ring). It reads as urgent faster, but amber means "due soon" on every job card, so a gas leak would look like a job that is due soon. Option A (chosen) borrows no meaning from the job board. If the owner wants it louder, the lever is the ring (3 px) and the badge (48 px), not a hue.

### 5.1a The emergency card's taller body (TM-33)

Three parts, top to bottom, inside the one `role="alert"` card:

| Part | Class | Spec |
|---|---|---|
| Fixed line | `p.tim-safe__line` | "If this is an emergency, call 911 or your gas or electric company first." 16 px, 600, `--color-text`. Always shown, even if the server message is missing |
| Server message | `p.tim-safe__message` | Plain text exactly as sent (`textContent`), 16 px 400, `white-space: pre-line` so its line breaks stay, `overflow-wrap: anywhere`, **never clamped or scrolled**. A 1 px `--color-info` rule above it with 16 px of space separates it from the fixed line (a rule and weight, not colour alone). Omitted when empty (no empty rule) |
| Call 911 | `a.btn.tim-call` | Unchanged: full width, 48 px, touch screens only. It follows the message, so it is the last thing in the card and the strongest control |

The card grows with the message (about 12 lines at 320 px with a 200-character message) and scrolls with the page: it is not pinned, so it never fights the composer. When it comes with an error, it sits above the error banner (flow 5.4). The same card, same classes, serve both cases.

### 5.2 Level chip (words from Wren, TM-70 to TM-73)

A `.chip` in the right of `.msg__head`, riding on the shared chip (text always `--color-text`, icon carries the accent). Markup: `span.chip[data-level]` > icon, `span.visually-hidden` "Tim's rating: " (TM-74), then the words. It exists only once the `level` line has arrived: no chip while thinking, none on a stopped or errored answer with no level, never on her messages. A missing level shows as `pro` ("Best left to a pro"). `.msg__head` wraps, so at 320 px or large text the chip drops under "Tim · AI helper" instead of clipping.

| `data-level` | Words | Icon | Look |
|---|---|---|---|
| `diy` | Usually a DIY job (TM-70) | `check-circle` | Outline, muted icon (like Open) |
| `diy_careful` | DIY, with care (TM-71) | `information-circle` | Info tint |
| `pro` | Best left to a pro (TM-72) | `wrench-screwdriver` | Primary tint, teal ring |
| `emergency` | Safety first (TM-73) | `hand-raised` | Info tint, 2 px info ring, bold |

## 6. Search row

`<section class="tim-videos" aria-labelledby>` with `h3.tim-videos__title` (TM-41 "Want to see it done?", 16 px 600), then one link, then `p.tim-fineprint` (TM-45).

| Part | Spec |
|---|---|
| Link | `a.tim-link target="_blank" rel="noopener noreferrer"`, a 3-column grid: `magnifying-glass` icon, text, `arrow-top-right-on-square` icon. 48 px minimum, 12 px radius, sunken fill, 1 px `--color-field-border` edge (3:1 on the page) |
| Text | `.tim-link__label` "Search YouTube for:" (14 px muted) over `.tim-link__query` (16 px 600, `--color-link`, **underlined**, two lines at most with an ellipsis; the full phrase is in the accessible name) |
| Hover | Fill goes to the solid surface, shadow level 1, underline thickens to 2 px (hover devices only) |
| Pressed | Surface fill |
| Focus | 2 px `--color-focus` ring, 2 px offset |
| Disabled (offline) | **No such state** (Wren 5.6 (4)). The link is a plain `.tim-link`, not a `.btn`, so the shared `[data-offline]` dimming cannot reach it, and `tim.css` has no offline rule. A check fails the build if one is added. Only Send dims offline |
| No thumbnails, no embed, no logo, no play button | Verified by a check (no `img`, `thumbnail` or `url()` in `tim.css`) |

## 7. Entry points

**Nav-bar button (Jobs board).** `a.navbar__action.navbar__action--tim` with the `wrench-screwdriver` icon and the words "Ask Tim", trailing in the navigation bar. A solid primary-tint pill with a 1 px teal ring, `--color-text` label (14 px, 600), 44 px tall. It stays solid when the bar turns to glass, so its label needs no glass check. Hover: surface fill. Pressed: 98 %. Focus: the existing bar rule (`--glass-focus` once scrolled). At 200 % text it wraps under the title instead of clipping (the bar already allows wrapping). It is a link to `/app/tim/`.

**Job-page row.** `section.card.tim-row`: `.tim-row__head` (40 px tinted mark with the same icon, then TM-01 "Not sure how to fix it?" at 500 weight), then `a.btn.btn--secondary.tim-row__go` **Ask Tim** full width (48 px; accessible name TM-03). Secondary style, so the job page keeps one primary button. It sits under `.detail__actions` and above Details. It is a plain card: no glass, no tab bar interaction. At large text the head wraps and the button stays full width.

## 8. Contrast (`node docs/design/visual/css/check-app.mjs`: 652 pass, 0 fail)

Ratios are the lower of light and dark, measured; glass pairs are against the worst of 11 backdrops (white, black, the seven brand colours and two neutrals).

| Pair | Min | Result |
|---|---|---|
| Tim text, her bubble text (primary tint), context chip text | 4.5 | 8.8 to 15.5 |
| Emergency body: fixed line and server message on the info tint; rule above the message vs the tint | 4.5; 3 | 9.3; 4.5 or better (same pairs as the title and ring) |
| "AI helper", thinking line, fine print on the page | 4.5 | 5.4 |
| Before you start and Make it safe first: text on the info tint | 4.5 | 9.3 |
| Emergency ring and info edge vs the page; ring vs card | 3 | 4.8 and 5.2 |
| Emergency badge glyph on its fill; badge fill vs the card tint | 3 | 4.8 and 4.5 |
| Call 911 label on its fill; fill vs the info tint | 4.5; 3 | 15.5; 9.3 |
| Pro card title, fixed body, edge vs card and page | 4.5, 4.5, 3 | 10.6, 10.6, 5.3 |
| Video row: link, label, icons on the sunken row; edge vs page | 4.5, 4.5, 3, 3 | 4.9, 5.0, 5.0, 5.4 |
| Composer on strong glass: disclaimer, counter, offline line | 4.5 | 5.1 (worst: black) |
| Composer on strong glass: "{n} over" error text | 4.5 | 4.8 (worst: black, light); 4.9 dark |
| Composer: focus ring; field border; Send fill; Stop edge | 3 | 10.1; 5.1; 5.0; 5.1 (light, worst backdrop black); 4.5 to 5.3 (dark, worst backdrop white) |
| Opaque fallback (Reduce Transparency, Increase Contrast): disclaimer, error | 4.5 | 5.8 and 5.4 |
| Send label; Send dimmed (label on muted fill) | 4.5 | 5.7; 5.4 |

The check also verifies the structure that fails silently in a browser: 44 px targets, the composer's pin, safe-area use, z-index, glass budget (exactly one blurred surface), page and scroll padding, the 13 px disclaimer, the iOS 16 px field, no thumbnails, no error colour on the calm cards, every system-setting block, and that the only animations are the fade and the dots. It also audits `tim.css` for colour literals (none).

## 9. System settings

| Setting | What changes |
|---|---|
| Dark mode | Tokens only. Bubble tint becomes `--hl-tint-primary-dark`, cards use the dark tints, the Call 911 fill becomes light on dark. Info colours shift to the lighter info token |
| Reduce Transparency, Increase Contrast, no `backdrop-filter` | Composer becomes opaque (`--glass-opaque`), the fade matches; Increase Contrast adds a 2 px top rule and 2 px edges on bubble, chip, row and card |
| Reduce Motion | No message fade, no paragraph fade, dots static, no hover lift, no press scale; the shared 100 ms cross-fade rules cover the rest. Whole paragraphs appear as they complete (Wren §4.2) |
| Forced colors | Composer on `Canvas` with a 2 px rule; every card, bubble and the badge get a real border; the emergency card gets a 3 px border; Call 911 uses `ButtonText`; links use `LinkText` |
| 200 % text, 320 px | Send under the field; foot stacks; the safe-card head aligns top; chips and ideas wrap; the video query clamps at two lines |

### 9a. Long job title in the Back link (v2.4, card T35, QA F4)

Bug: board.css makes `.navbar__action` nowrap and non-shrinking, so a 96-character title gave a 701 px page at 320 px and pushed the composer row off screen (WCAG 1.4.10).

Fix (`tim.css`, "back link with a long job title"):
- `.navbar` gets `min-width: 0; max-width: 100%`.
- `.navbar .navbar__action--back`: `flex: 1 1 0; max-width: max-content; min-width: var(--target)`. Basis 0 makes the bar's wrapping count the link as 44 px, so it stays on the same row as "New chat" instead of wrapping under it; the cap stops it growing past its text, so a short title keeps a tight hit area.
- `.navbar__back-text` (the span Juno adds inside the link, after the chevron): one line, `overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0`. The chevron icon is `flex: none`.
- `#navbar-more { flex: none }` and its button `white-space: nowrap`: "New chat" never shrinks and keeps its 44 px height and a text-width target.
- The focus ring sits on the link (the span clips nothing outside itself), so it is not cut off.

Accessibility (Juno's markup): the ellipsis is visual only. The full title must stay in the DOM text of the span and in the link's `aria-label="Back to {title}"` (already set in `tim.mjs`), so screen readers and Voice Control hear it whole. Add `title="{job title}"` on the link only if Juno wants a pointer hover tooltip; it is not relied on. Do not write the truncated text in JS.

Measured (Chromium, 320 px, 96-character title, scripts off): page `scrollWidth` 320; Back link 173 x 44; "New chat" 107 x 44 on the same row. Quinn's `ask-tim-a11y.spec.mjs` "320 px and 640 px" must be re-run once Juno's span is in; its later assertions (answer, emergency, pro, fallback at 320 px) have not run yet.

Other navbars that show a title: the job page's Back link is the fixed word "Jobs" (no title, no bug). The pros page ("Find pros nearby") shows the job title in `#back`, but `pros.css` already lets that link wrap with `overflow-wrap: anywhere` (v2.2), and `tim.css` is not loaded there, so it wraps rather than truncates and does not overflow. No change. If Juno ever adds the span to pros, it also needs `pros.css` to stay: the span is `nowrap` only where `tim.css` loads.

## 10. Markup recipe (class contract for Juno)

```
<body class="app-shell app-shell--tim">
  <header class="navbar"> a.navbar__action.navbar__action--back#back > svg.icon + span.navbar__back-text (job title or "Jobs"; `aria-label="Back to {title}"` on the link) · #navbar-more > button.btn.btn--quiet "New chat" (once there is a message)
  <main class="page tim" id="main">
    h1.page__title[tabindex=-1] "Ask Tim"
    p.tim-context   (job chat only)
    section.msg.msg--tim  (greeting)  .msg__head, .msg__body > p, p.tim-privacy
    section.tim-ideas > h2.section-title "Ideas to start" + ul.suggest-list > li > button.suggest
    div.tim__log[role=log][aria-live=off][aria-label="Conversation with Tim"]
      article.msg.msg--you > h3.visually-hidden + p.msg__bubble
      article.msg.msg--tim > h3.visually-hidden + .msg__head + .msg__body
          [.tim-safe] [.tim-note] .tim-text [.tim-pro] section.tim-videos .tim-foot
  </main>
  <form class="tim-composer" aria-label="Ask Tim"> .tim-composer__inner > .tim-composer__row (.tim-field > textarea.field__input.tim-input + .tim-counter, button.btn.btn--primary.tim-send) + p.field__error + p.btn__why + p.tim-disclaimer
  <div class="toast-region">
```

Icons needed in `site/app/js/core/dom.mjs` (Heroicons v2 outline, MIT, 24 px grid, `currentColor`): already present are `wrench-screwdriver`, `hand-raised`, `information-circle`, `phone`, `magnifying-glass`, `arrow-top-right-on-square`, `clipboard-document`, `exclamation-circle`, `check-circle`. **New, two:** `arrow-up` = `M4.5 10.5L12 3m0 0l7.5 7.5M12 3v18` and `stop` = `M7.5 7.5h9v9h-9z` (drawn with the shared round joins). **No Tim image file:** the mark is the existing `wrench-screwdriver` icon in a tinted circle (brand teal, no person, no face), so it takes the token colours in both themes.

## 11. Not verified

- **No browser here:** I have not seen `tim.css` rendered. The numbers come from the contrast script, and the structure checks are string tests on the CSS. Quinn or Juno should look at it at 320, 390 and 1280 px, light and dark, with the keyboard up.
- **iOS keyboard and the pinned composer.** `visualViewport` is the standard fix, but iOS Safari and the installed Home Screen app differ. Needs a real iPhone (installed and in Safari). If it fails, fall back to layout B in section 2.
- **`field-sizing: content`** is new; the script fallback for older Safari and Firefox is Juno's.
- **`-webkit-line-clamp` on the video query** clips at two lines; the full phrase is in the accessible name, as Wren specified, but a screen-magnifier user sees the clamp.
- **Emergency card with a long message** is checked by string tests and arithmetic, not seen. Wren/Tim should keep the server message short (a few sentences); the layout holds any length.

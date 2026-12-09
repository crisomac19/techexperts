# Visual spec: Job notifications (v2.3)

Owner: Sable. Files: `site/app/css/notify.css` (new; Juno links it after `board.css` on Account and on Job detail, and adds it to the service worker precache), `site/app/icons/onesignal-default-256.png` (new), checks added to `docs/design/visual/css/check-app.mjs`. **No token was added.** Inputs: `docs/design/flows/notifications.md` (Wren; FINAL copy NT-01 to NT-52, copy ids are used below), `docs/decisions.md` D33 (7) and (8), `docs/design/visual/job-board.md` (sheets, footer, chips, dimmed buttons), `docs/design/visual/find-a-pro.md` (format), `docs/api/onesignal-notes.md` (the icon).

Load order on Account (A1) and Job detail (B4): `tokens.css`, `app.css`, `board.css`, `notify.css` (B4 also loads `pros.css`). Nothing needs an inline `style` attribute (the main site CSP forbids them).

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **No glass is added.** The Account section and the two Job detail cards are solid content. The explainer (N2) is the existing glass `.sheet` with its pinned `.sheet__footer`, so Reduce Transparency, `backdrop-filter` and Increase Contrast fallbacks already apply | HIG: glass is the floating layer, never content |
| 2 | **"On" is teal (mint in dark), not green.** Success green means "done" in this app; an alert switched on is not a finished job | One colour, one meaning (HIG color) |
| 3 | **"Blocked" is neutral and firm** (lock icon, strong text colour, outline), not red. Nothing went wrong and nobody is at fault | Wren 5.4: never makes it sound like her fault |
| 4 | **The switch is a native `<input type="checkbox" role="switch">`**, invisible, covering the whole 56 px row. The visible track and thumb are decoration (`aria-hidden`). The app had no switch component | Free keyboard, Space, label click, forced colours and screen-reader state; the row is the target, not the 52 px track |
| 5 | **Three cues for the switch state:** the word On or Off, the thumb position, and a check mark in the thumb when on. Never colour alone | WCAG 1.4.1 |
| 6 | **The contextual cards are solid with a 4 px teal edge and a bell**, one primary button, one quiet "Not now". No scrim, no glass, no animation, never `role="alert"` or `dialog`, they take no focus | Wren 4.2 and 11: an offer, not an interruption |
| 7 | **Done-job photos: After spans the full width above Before** (option A). Option B: both stacked full width. I pick A: the decision is made on the After photo, Before is context, and the page stays short. Reduces to one column at 320 px; side by side from 640 px | Wren 10.1; Q6 accepted by D33 (7) |
| 8 | **Quiet button "Try again" in a banner, not a new component.** The section load error reuses `.banner--error` | Fewer parts |

Two things differ from Wren's draft. (a) NT-19 lists "Try again" for "card, sheet". Wren's table 5.2 says "button back" for the sheet. I drew the sheet's footer button as **Try again** (NT-19 as written). If Wren meant the original label, it is one string. (b) Wren drew `[ Turn on notifications > ]` with a chevron; the app has no chevron on filled buttons, so it is the standard full-width `.btn--primary` without one.

## 2. Meaning of colour here

Teal (mint in dark): On, the bell on cards, the on switch, **Turn on notifications**. Blue (info): the iPhone Home Screen tip only. Red: only the two inline error lines and the load-error banner. Neutral grey and the strong text colour: Off, On with both alerts off, Blocked, Not available here. Honey, Coral and Terracotta do not appear.

## 3. Icons (Heroicons v2 outline, MIT, fetched 2026-12-09 from `tailwindlabs/heroicons` `src/24/outline/`)

Add four paths to `ICONS` in `site/app/js/core/dom.mjs` (the rest already exist: `lock-closed`, `information-circle`, `exclamation-circle`, `offline`). 24 px grid, `currentColor`, stroke width comes from `.icon`.

| Name | Used for | Path |
|---|---|---|
| `bell` | On, On with no alerts, the cards | `M14.8569 17.0817C16.7514 16.857 18.5783 16.4116 20.3111 15.7719C18.8743 14.177 17.9998 12.0656 17.9998 9.75V9.04919C17.9999 9.03281 18 9.01641 18 9C18 5.68629 15.3137 3 12 3C8.68629 3 6 5.68629 6 9L5.9998 9.75C5.9998 12.0656 5.12527 14.177 3.68848 15.7719C5.4214 16.4116 7.24843 16.857 9.14314 17.0818M14.8569 17.0817C13.92 17.1928 12.9666 17.25 11.9998 17.25C11.0332 17.25 10.0799 17.1929 9.14314 17.0818M14.8569 17.0817C14.9498 17.3711 15 17.6797 15 18C15 19.6569 13.6569 21 12 21C10.3431 21 9 19.6569 9 18C9 17.6797 9.05019 17.3712 9.14314 17.0818` |
| `bell-slash` | Off | `M9.14314 17.0818C10.0799 17.1929 11.0332 17.25 11.9998 17.25C12.3306 17.25 12.6599 17.2433 12.9874 17.2301M9.14314 17.0818C7.24843 16.857 5.4214 16.4116 3.68848 15.7719C5.02539 14.2879 5.87549 12.3567 5.98723 10.2299M9.14314 17.0818C9.05019 17.3712 9 17.6797 9 18C9 19.6569 10.3431 21 12 21C13.2864 21 14.3837 20.1903 14.8101 19.0527M16.7749 16.7749L21 21M16.7749 16.7749C17.9894 16.5298 19.1706 16.1929 20.3111 15.7719C18.8743 14.177 17.9998 12.0656 17.9998 9.75V9.04919L18 9C18 5.68629 15.3137 3 12 3C9.5667 3 7.47171 4.44849 6.53026 6.53026M16.7749 16.7749L6.53026 6.53026M3 3L6.53026 6.53026` |
| `device-phone-mobile` | Needs the Home Screen app, iOS card | `M10.5 1.5H8.25C7.00736 1.5 6 2.50736 6 3.75V20.25C6 21.4926 7.00736 22.5 8.25 22.5H15.75C16.9926 22.5 18 21.4926 18 20.25V3.75C18 2.50736 16.9926 1.5 15.75 1.5H13.5M10.5 1.5V3H13.5V1.5M10.5 1.5H13.5M10.5 20.25H13.5` |
| `no-symbol` | Not available here | `M18.364 18.364C21.8787 14.8492 21.8787 9.15076 18.364 5.63604C14.8492 2.12132 9.15076 2.12132 5.63604 5.63604M18.364 18.364C14.8492 21.8787 9.15076 21.8787 5.63604 18.364C2.12132 14.8492 2.12132 9.15076 5.63604 5.63604M18.364 18.364L5.63604 5.63604` |

Status icon map: Off `bell-slash`; On and On-no-alerts `bell`; Blocked `lock-closed`; Needs the Home Screen app `device-phone-mobile`; Not available here `no-symbol`; errors `exclamation-circle`; offline line `offline`; NT-18 and NT-17 result `information-circle`.

## 4. The Account "Notifications" section (A1, under "This device")

Anatomy (all states):

```html
<section class="notify" aria-labelledby="notify-t">
  <h2 class="section-title" id="notify-t">Notifications</h2>             <!-- NT-01 -->
  <div class="card notify__card">
    <p class="notify__status" data-state="off|on|on-none|blocked|ios|unsupported" id="notify-status" tabindex="-1"><svg class="icon">...</svg><span>Off</span></p>
    <!-- state body, below -->
  </div>
</section>
```

`.notify__card` is the normal solid card with a 16 px gap (its side padding equals `.card`'s, so the full-bleed switch rows line up). `.notify__status` is a pill: icon plus words, 32 px high, text always `--color-text`. `tabindex="-1"` lets Juno move focus to it after the system prompt answers; a 2 px ring shows for keyboard users only (`:focus-visible`).

### 4.1 States

| State (flow id) | Pill (`data-state`) | Body | Actions |
|---|---|---|---|
| **Unsupported** (N-UNSUP) | `unsupported`, no-symbol, "Not available here" (NT-39) | `p.notify__text` NT-40, or NT-41 for an installed iPhone without push | none |
| **iOS not installed** (N-IOS) | `ios`, device-phone-mobile, "Needs the Home Screen app" (NT-36) | `p.notify__text` NT-37 | `.btn.btn--secondary` "See how" (NT-38): opens the install help |
| **Off** (N-OFF) | `off`, bell-slash, "Off" (NT-02) | `p.notify__text` NT-03 | `.notify__actions` > `.btn.btn--primary` "Turn on notifications" (NT-08): opens N2 |
| **Asking** (system prompt open, or linking) | unchanged (`off`) | unchanged | the same button with `aria-busy="true"` and the label "Turning on..." (NT-09): a 16 px ring spins before the label; repeat taps ignored in JS |
| **On** (N-ON) | `on`, bell, "On for this device" (NT-20) | `ul.switch-list` (section 5), `p.notify__note` NT-26 | `.btn.btn--quiet` "Turn off on this device" (NT-27) |
| **On, both off** | `on-none` (outline only), bell, "On, no alerts selected" (NT-21) | `p.notify__text` NT-22, then the same two switches, note, and quiet button | same |
| **Denied** (N-BLOCK) | `blocked`, lock-closed, "Blocked" (NT-29) | `p.notify__text` NT-30; `p.notify__how` with the one platform's steps (NT-31, NT-32 or NT-33), a sunken panel with text only; `p.notify__note` NT-34 | none |
| **Offline** | the last known state's pill | the last known body with every change control `aria-disabled="true"` plus `data-offline` (dimmed, section 5.4), and `p.notify__why` (offline icon plus NT-43) as the last child | none removed |
| **Loading** | none (no status word until known) | `.notify__skeleton`: `.skeleton.skeleton--pill`, `.skeleton--line`, `.skeleton--line-short`; the card has `aria-busy="true"` | none |
| **Error** | none | `div.banner.banner--error[role=alert]` > exclamation-circle, NT-42, `.banner__action` > `.btn.btn--secondary.btn--compact` "Try again" | Try again |
| **Turning on failed** (allowed, linking failed) | `off` | NT-03, then `p.notify__error[role=alert]` (icon plus NT-19 text) | primary button relabelled "Try again" (no new system prompt) |

Pill tints: `off` and `unsupported` sunken with a muted icon; `on` primary tint with a primary ring and icon; `on-none` no fill, a 1 px field-border ring, muted icon; `blocked` sunken with a 1 px strong ring and a strong icon; `ios` info tint with an info icon. Every pill is icon plus words, so colour is never the only cue.

At 320 px and 200 % text the card is one column, the pill wraps its words, and the buttons wrap their label (the side padding of a button in this file is `min(24 px, 4vw)`, otherwise "notifications" overflowed at 320 px and 200 %).

## 5. The two switch rows

### 5.1 Markup recipe

```html
<ul class="switch-list">
  <li>
    <label class="switch">                                     <!-- add aria-busy="true" while saving -->
      <input class="switch__input" type="checkbox" role="switch" id="sw-assigned"
             aria-labelledby="sw-assigned-l" aria-describedby="sw-assigned-h" checked>
      <span class="switch__text">
        <span class="switch__label" id="sw-assigned-l">Someone gives me a job</span>          <!-- NT-23 -->
        <span class="switch__hint" id="sw-assigned-h">Sent when another person assigns you a job. Not when you take one yourself.</span>
      </span>
      <span class="switch__control">
        <span class="switch__state" aria-hidden="true">On</span>                              <!-- NT-25; text, kept in step by JS -->
        <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
      </span>
    </label>
    <p class="notify__error" role="alert" hidden><svg class="icon">exclamation-circle</svg><span>Couldn't save that. Check your connection and try again.</span></p>   <!-- NT-28 -->
  </li>
  <!-- second row: "A job is ready to check" (NT-24) -->
</ul>
```

The input stays first in the DOM (the sibling selectors in the CSS depend on it). Name and description come from `aria-labelledby` and `aria-describedby`; the state word is `aria-hidden` because `role="switch"` already announces on or off. Do not nest the switch text in a second label.

### 5.2 Anatomy and size

| Part | Size | Notes |
|---|---|---|
| Row | full width of the card (bleeds to the card's edges), **min 56 px high**, 16 px vertical padding | The invisible input covers it, so the whole row is the target (44 px minimum met at any text size) |
| Label | 16 / 1.4, weight 600, `--color-text` | wraps, never truncates |
| Hint | 14 / 1.5, `--color-text-muted` | wraps, never truncates; the second hint is three lines at 390 px |
| State word | 14, weight 600, min 36 px wide, right aligned | "On" or "Off" |
| Track | **52 x 32 px, fixed px** (it does not grow with text) | radius full |
| Thumb | 24 px, 4 px inset | |
| Rows | separated by a 1 px `--color-border` hairline | |

### 5.3 States

| State | Track | Thumb | Other |
|---|---|---|---|
| Off | sunken fill, 2 px `--color-field-border` ring | `--color-text-muted`, left | word "Off" |
| On | `--color-primary` fill and ring | `--color-on-primary`, right (20 px), check mark in `--color-primary` | word "On" |
| Hover (pointer) | unchanged | unchanged | row fill `--color-surface-sunken` |
| Pressed | unchanged | thumb widens to 28 px (small, no motion under Reduce Motion) | |
| Focus | unchanged | unchanged | **2 px `--color-focus` ring inside the row** (offset -3 px, like list rows); where `:has()` is missing, the ring goes round the track instead |
| Saving (`aria-busy` on the label) | holds the new position | check mark replaced by a 12 px ring (stops turning under Reduce Motion) | cursor progress; JS ignores taps |
| Save failed | the switch goes back; `p.notify__error[role=alert]` appears under the row: icon, error colour, words (NT-28) | | |
| Offline or "being updated" | no fill, **2 px dashed** `--color-field-border` edge | muted thumb, check in the sunken colour | `aria-disabled="true"` plus `data-offline` on the input (never `disabled`), label, hint and state in muted text, cursor not-allowed, no hover fill. The click handler calls `preventDefault()` so the switch does not flip |

### 5.4 Narrow and large text

Below 15 rem of list width (240 px at 100 %, 480 px at 200 %, so a 320 px phone at 200 %) the control (word and track) drops under the label and hint on the leading edge. The hint is never clipped.

## 6. The explainer sheet (N2, opened from the Account row)

The existing glass `dialog.sheet` with `showModal()`, plus the class `notify-sheet`.

```html
<dialog class="sheet notify-sheet" aria-labelledby="n2-t">
  <div class="sheet__handle" aria-hidden="true"></div>
  <div class="sheet__bar"><button class="btn btn--quiet btn--compact sheet__cancel">Close</button><h2 class="sheet__title" id="n2-t" tabindex="-1">Job notifications</h2></div>   <!-- NT-05 -->
  <div class="stack">
    <p>Hearthlist can tell you when:</p>                                                   <!-- NT-06 -->
    <ul class="notify__list"><li>Someone gives you a job.</li><li>A job you added is finished, so you can check it.</li></ul>
    <p class="sheet__note">Turn either one off any time. Each one shows a first name ...</p>   <!-- NT-04 -->
  </div>
  <div class="sheet__footer">
    <p class="notify__error" role="alert" hidden>...</p>                                     <!-- NT-19, only on failure -->
    <p class="notify__next">Next, your device will ask if Hearthlist can send notifications.</p>   <!-- NT-07 -->
    <button class="btn btn--primary sheet__save">Turn on notifications</button>              <!-- NT-08; busy: NT-09; failed: "Try again" -->
  </div>
</dialog>
```

- The button and the line that says what happens next are **pinned together at the bottom**, so the sentence is always next to the button that triggers the system prompt. It is the only button besides **Close**.
- Glass is `--glass-surface-strong` (0.94 light, 0.95 dark), as every sheet. Opaque under Reduce Transparency and Increase Contrast; `Canvas` with a 2 px border in forced colours (all in `board.css`/`app.css` already).
- Focus lands on the title, is trapped, Escape and the backdrop mean Close, focus returns to the Account row (existing `makeSheet`).
- Footer height grows by the "next" line; `notify-sheet` raises `scroll-padding-bottom` to match (WCAG 2.4.11).
- Offline: the row that opens it is dimmed, so the sheet does not open. If she goes offline with it open, the button gets `aria-disabled` plus `data-offline` and `.btn__why` shows NT-43 under it.

## 7. The two contextual cards on Job detail (N1a, N1b)

```html
<section class="card notify-card" aria-labelledby="nc-t" data-variant="assign|assigned|ios">
  <div class="notify-card__head"><svg class="icon">bell</svg><h2 class="card__title" id="nc-t">Want to know when Ryan is done?</h2></div>   <!-- NT-10 / NT-12 -->
  <p>Get a notification when Ryan finishes a job you added, so you can check it. Turn it off any time.</p>                                       <!-- NT-11 / NT-13 / NT-14 -->
  <div class="notify-card__actions"><button class="btn btn--primary">Turn on notifications</button><button class="btn btn--quiet">Not now</button></div>
</section>
```

Placement: under the action block, above Photos and Details (Wren 4.2). Solid card, 4 px primary edge on the leading side, bell in primary at 24 px. The edge is extra; the heading and bell carry the meaning. The primary button is full width, 48 px; **Not now** is a 44 px quiet button centred beneath it. The card is inserted with no animation, no focus and no announcement.

| Variant or state | What changes |
|---|---|
| `assign` (N1a) / `assigned` (N1b) | NT-10/11 or NT-12/13; primary "Turn on notifications" |
| `ios` (iPhone or iPad in a browser tab) | Bell becomes `device-phone-mobile` in info colour; body NT-14; primary is **See how** (NT-15), which opens the install help sheet. No system prompt |
| Busy | Primary `aria-busy="true"`, label "Turning on..." (NT-09), ring before it |
| Failed | `p.notify__error[role=alert]` (NT-19) above the buttons; primary relabelled "Try again" |
| Result: allowed | Head, body and buttons replaced by `p.notify-card__result[data-kind="on"][tabindex="-1"]`: bell in primary plus NT-16, polite status, focus on this line |
| Result: "Don't allow" / closed | Same element, `data-kind="off"` or `"later"`, `information-circle` in muted, NT-17 or NT-18 |
| Offline | Card hidden (Wren 4.2 rule 5), not dimmed |

The result line has a keyboard-only focus ring (the button she pressed is gone). Nothing about the card changes under Reduce Motion because it has no motion.

## 8. Job detail for a Done or Checked job (Q6 accepted)

DOM and visual order for status `done` and `verified`: h1, chips, summary line, actions, (offer card if eligible), **Photos**, Details, History. The line is `p.detail__summary` (NT-47 for the checker, NT-49 once checked; NT-48 and NT-50 use the same class). Photos use `div.photo-pair.photo-pair--review`, **After first**:

```
< Jobs
Drip under kitchen sink
[Done]
Sam finished this on Dec 8. Look at the photo, then check it off or reopen it.
[ Looks good ]   [ Reopen ]
PHOTOS
+--------------------------------+
| After                          |   After spans the full width
|          (photo)               |
+--------------------------------+
+---------------+
| Before        |   Before at half width on a phone;
|   (photo)     |   from 640 px the two sit side by side
+---------------+
Details
```

At 320 px or large text (below 22.5 rem) both stack in one column. The order is changed in the DOM, never with CSS `order`, so focus and screen-reader order match the eye. Photo loading skeletons, the broken, offline and private placeholders and the viewer (B10) are unchanged. The primary action appears as soon as the job loads; the photo loads below it, so nothing jumps.

## 9. Interaction, system settings and text size

| Concern | What the CSS does |
|---|---|
| **Focus rings** | 2 px `--color-focus`, offset 2 px (buttons, status line, result line); inside the row for switches (offset -3 px). On the sheet, `--glass-focus` (existing) |
| **44 px targets** | Switch row 56 px (whole row); `.btn` 48 px; `.btn--quiet` 44 px (Not now, Turn off on this device); `.btn--compact` 44 px (Close, Try again). Measured in a browser: 0 controls under 44 px |
| **Light and dark** | Tokens only. Dark: teal becomes Soft Mint, tints become the dark tints; both blocks come from `tokens.css`, so the Settings override matches the system |
| **Forced colors** | Pills, cards and the steps panel get a 1 px `CanvasText` border (Blocked 2 px). The switch is drawn with system colours (`forced-color-adjust: none`): track `Canvas` with a `ButtonText` edge, thumb `ButtonText`; on: track `Highlight`, thumb `HighlightText`, check `Highlight`; dimmed: dashed `GrayText`. Focus uses `Highlight` |
| **Increase Contrast** | Card and pill edges 2 px in `--color-text`; switch track edge 2 px (3 px when on); steps panel gets a hairline. Sheet is already opaque |
| **Reduce Transparency** | Nothing in this file is glass; the sheet falls back to opaque as every sheet does |
| **Reduce Motion** | No thumb slide, no widen on press, no ring rotation (the ring stays still, the busy label and `aria-busy` carry it). The sheet cross-fades 100 ms (existing) |
| **200 % text** | Rows and cards wrap; the switch control drops under its words below 15 rem; button labels wrap with a last-resort break; the track stays 52 x 32 px |

## 10. Contrast (WCAG 2.2 AA)

`node docs/design/visual/css/check-app.mjs` now runs **516 checks, 516 pass, 0 fail** (was 401; 115 added). Added: every text, icon, ring, switch and focus pair above in light and dark; glass text, marker, error line and primary-button fill on the sheet over the 11 worst-case backdrops (white, black, navy, teal, sage, mint, honey, coral, terracotta and more); the opaque fallbacks; structural rules in `notify.css` (target sizes, fixed track size, the covering input, the check mark, focus ring with its `:has()` fallback, dashed offline edge, no `:disabled` styling, the narrow container rule, the Increase Contrast, forced colors and Reduce Motion blocks, no new glass, the only animation is the busy ring); and the colour-literal audit now covers `notify.css` (0 literals). I changed the track width to 40 px and the check failed, then restored it.

Lowest results: N2 footer error line on strong glass 4.76 (light, worst backdrop black) and 4.92 (dark); On icon on its tint 4.81 (3:1 needed); the switch focus ring on the hover fill 4.90; the on-switch track against the card, the sheet marker and the sheet button fill 5.00 against the 3:1 floor. Text on every pill tint is `--color-text` at well above 4.5.

**Browser run** (Chromium, a throwaway page with every state in this spec, not committed): 320, 390 and 1280 px; light and dark; 100 % and 200 % text; the sheet rendered inline. **0 horizontal overflow, 0 controls under 44 px, 0 clipped children, 0 axe violations** (`wcag2a` to `wcag22aa`). One real bug found and fixed: at 320 px and 200 % the "Turn on notifications" button overflowed by 23 to 27 px (its side padding is in rem); fixed with a viewport-capped padding. Plus one cosmetic fix: the quiet "Turn off on this device" button is pulled back so its words align with the copy above.

## 11. The OneSignal default icon

`site/app/icons/onesignal-default-256.png`: **256 x 256, RGB, no alpha, 2.3 KB.** Rendered from `icon-maskable.svg` (the existing full-bleed Deep Navy square with the Terracotta house and white flame), so it is the same mark as every app icon. Why this and not `icon-192.png` or `icon-512.png`: those have rounded transparent corners, which turn into odd light squares in a notification tray; the maskable version has none and keeps the mark inside the safe zone, so an OS mask does not clip it. No existing PNG was 256 px, so the file was derived (sharp, density 144, resized, flattened onto `#1E3A5F`).

Where it shows (`docs/api/onesignal-notes.md`): OneSignal's **Default Icon URL** in the Site setup, used in notifications on Chrome, Firefox and Edge. Safari, the browser's own prompt and the iOS Home Screen app do not use it (iOS takes the app's `apple-touch-icon`). The owner uploads it in the OneSignal dashboard; the code does not reference it, so no CSP or precache change.

## 12. Not verified, open

1. **Screen readers.** VoiceOver and TalkBack were not run. Axe cannot judge how the checkbox with `role="switch"` is announced on iOS Safari, or the focus move after the system prompt. Quinn, on the installed iPhone app.
2. **Real devices.** `prefers-reduced-transparency`, iOS rendering of the 52 x 32 track, one-hand reach, and `:has()` plus container queries on older iOS (`:has()` needs Safari 15.4, container queries 16). Without them the focus ring goes round the track and the control stays beside the words; long words still wrap.
3. **The sheet's failed-button label** (section 1, difference a). Wren to confirm.
4. **Icon on a real notification.** Whether Chrome shows the navy square or crops it was not checked. Owner, after uploading it.
5. **Playwright cannot toggle the system's reduced-motion, contrast and forced-colors in this spec's throwaway page**; those blocks are checked structurally by the script, not rendered.
6. **Copy.** Every string is Wren's FINAL text; I changed none.

## Handoff
Status: done
Changed: `docs/design/visual/notifications.md` (new), `site/app/css/notify.css` (new), `site/app/icons/onesignal-default-256.png` (new), `docs/design/visual/css/check-app.mjs` (notify.css section, notify.css in the literal audit). Not committed.
Verified: `node docs/design/visual/css/check-app.mjs`: 516 pass, 0 fail (mutation test: track width changed, check failed, restored). Chromium run of a throwaway page with every state at 320, 390 and 1280 px, light and dark, 100 % and 200 % text: 0 overflow, 0 targets under 44 px, 0 clipped, 0 axe violations. Viewed screenshots at 390 px light and dark. Not run: VoiceOver, TalkBack, a real phone, rendered Increase Contrast and forced colors.
Needs: Juno → build to section 4 to 8 recipes: link `notify.css` after `board.css` on Account and Job detail and add it to the service worker precache; add the four icon paths (section 3) to `dom.mjs`; the switch is a checkbox with `role="switch"` (input first in the DOM, `aria-busy` on the label, `aria-disabled` plus `data-offline` on the input, `preventDefault` when offline); set `data-state` on `.notify__status`; move the Photos section above Details for `done` and `verified` and use `photo-pair--review` with After first; add `.detail__summary` lines NT-47 to NT-50; no inline `style`.
Needs: Wren → confirm the sheet's failed button reads "Try again" (NT-19) or its normal label.
Needs: Quinn → screen-reader and real-device pass listed in section 12; axe on every state.
Needs: orchestrator → the owner uploads `site/app/icons/onesignal-default-256.png` as OneSignal's Default Icon URL.
Risks / open questions: section 12. Conflicts with `docs/decisions.md` or knowledge files: none found. One knowledge note is out of date for `agent-builder`: `knowledge/ui-designer-apple-liquid-glass/docs/04-hig-layout-buttons-bars-motion.md` lists the tab bar as "Jobs, Home, Pros, Household"; the app ships Jobs, Household, Account.

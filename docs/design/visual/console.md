# Visual spec: the Agent Console (C1 to C6, Agents, chat, proposals, diff, Approve)

Owner: Sable. Ready-to-copy file: `docs/design/visual/css/console.css` (one file, tokens included). Ines copies it verbatim to `console-site/` (for example `console-site/css/console.css`) and links it from every console page. Inputs: `docs/design/flows/agent-console.md`, `docs/design/flows/auth.md` §11 (Wren), `site/app/css/tokens.css` and `docs/design/visual/app.md` (mine).

## 1. Rules for the build

- **One stylesheet, no third-party requests.** System fonts only (`system-ui` for UI, a system serif for titles, `ui-monospace` for paths, diffs and code). No `@font-face`, so the CSP stays `'self'`. Optional brand-font upgrade is a commented block at the end of the tokens section: copy the four `.woff2` files from `site/assets/fonts/` to `console-site/assets/fonts/`, uncomment, set `--font-ui` and `--font-display`. Off by default.
- Viewport meta: `width=device-width, initial-scale=1, viewport-fit=cover`.
- **Theme follows the system** (`prefers-color-scheme`). No toggle, no `data-theme`.
- Colour values live only in the TOKENS section (`grep` check: 0 literal colours below it). Components use tokens.
- **Glass only on two things:** the phone decision bar and the dialog sheets. Everything else is solid.
- Class names for auth screens, forms, buttons, banners and skeletons are the same as `site/app/css/app.css`, so markup from the app's auth screens works unchanged.
- Icons: inline Heroicons outline, `class="icon"` (`currentColor`), decorative ones `aria-hidden="true"`. Chevron and logo markup below.
- Logo: the landing page's house and flame. Inline SVG with two classes, no hex in the HTML: `<svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true"><path class="logo__house" d="M4 15 16 5l12 10v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path class="logo__flame" d="M16 26c-3 0-5-2-5-4.6 0-2.6 2.6-4 3.4-6.4.6 1.8 1.6 2.4 2.4 3 .3-1 .4-2 .2-3 2.3 1.6 4 3.8 4 6.4 0 2.6-2 4.6-5 4.6z"/></svg>`

Variables Ines sets from script: `--kb` (on-screen keyboard height, from `visualViewport`: `innerHeight - visualViewport.height - visualViewport.offsetTop`, never below 0) on `document.documentElement`; optionally `--composer-h` and `--decision-h` from a `ResizeObserver` (defaults are measured values, see Verified).

## 2. Class reference

### Frame and layout
| Class | Use |
|---|---|
| `.skip-link` | First child of body, `href="#main"`; visible on focus. |
| `header.c-header` > `.c-header__inner` (`a.brand` + `button.btn.btn--quiet` Log out), `p.c-account` ("Logged in as" + `.c-account__email`), `nav.c-nav` | Header. Brand: `.brand__mark`, `.brand__name`, `.brand__tag` ("· Console"). Nav links are 44 px; `aria-current="page"` gives bold text, a 3 px underline and a darker colour. `.c-nav__count` is the number badge on Proposals (only above 0). |
| `.banners` | One region under the header, holding up to three `.banner`s in the spec order (offline, session ending, two-step change). Hidden when empty. |
| `main.c-main` (`--narrow` for single-column pages) | Content column. `tabindex="-1"` for focus on screen change. |
| `.page-head`, `.page-title` (h1), `.page-lede`, `.page-meta`, `.section-title` (h2), `.back-link` | Headings and the "< Agents" / "< Proposals" link (44 px). |
| `.card`, `.card__title`, `.empty` (`__title`, `__text`) | Solid blocks; empty, not-found and error cards. |
| `.split` > `.split__list` + `.split__detail` | From 768 px: list 360 px left, chat right (Agents and chat only). Single column on phones; the app shows one at a time. |
| `.review` > `.review__main` + `.review__aside` | P2 layout. One column under 1024 px; from 1024 px a right column (20 rem) that sticks to the top. |

### Auth screens (C1, C1b, C1c, C3, C4, S9)
Same classes as the app: `main.auth`, `.auth__banner`, `.auth__card`, `.auth__header`, `.auth__title`, `.auth__lede`, `.auth__links`, `.auth__alt`, `.auth__help`, `.auth__email`, `.status-icon--*`, `.form`, `.field` (`__label`, `__control`, `__input`, `__hint`, `__error`, `__toggle`), `.field--invalid`, `.btn--*`, `.link`, `.link--block`. Added for the console:
| Class | Use |
|---|---|
| `.field__input--code` | The one 6-digit code field: mono, 20 px, tabular, letter-spaced, 48 px high. `type="text"`, never six boxes. |
| `.eyebrow` | "Step 1 of 2" above the C3 title. |
| `.auth__note` | The in-place "Can't get a code?" note. |
| `ol.setup-steps` > `li` | C3 step 2: three numbered rows with a teal number disc drawn by CSS. Keep the real `<ol>`; the reset removes the native marker, so add `role="list"` to keep list semantics in Safari. |
| `.qr` | White quiet-zone box around the QR (white in dark mode too, so scanners read it). Holds the `<img alt="QR code for your authenticator app. The same setup is available as the key below.">`. |
| `code.setup-key` | The visible setup key in groups of four; wraps, one tap selects it. Pair with `.btn.btn--secondary.btn--sm` "Copy key". |

### Status, chips, badges
| Class | Use |
|---|---|
| `.chip` + `--pending` `--approving` `--approved` `--rejected` `--stale` `--failed` `--expired` `--neutral` | Status chip: icon then words, always. |
| `.badge` + `--new` `--changed` `--deleted` | File badge in plain words ("New file", "Changed", "Deleted"). |
| `.diffstat` > `.diffstat__add` + `.diffstat__del` | `+9 -4`. Always the characters. Add `<span class="visually-hidden">9 lines added, 4 removed</span>`. |
| `.spinner` | Ring with a gap, paired with words ("Approving…", "Wren is writing…"). Stops under reduced motion. |
| `.banner--*`, `.skeleton--*` | As the app. |

Chip table (Heroicons outline):

| Status | Text | Icon | Colour role |
|---|---|---|---|
| pending | Waiting for you | `clock` | warning |
| approving | Approving… | `.spinner` | info |
| approved | Approved | `check-circle` | success |
| rejected | Rejected | `x-circle` | neutral |
| stale | Out of date | `arrow-path` | warning |
| failed | Couldn't commit | `exclamation-triangle` | error |
| expired | Expired | `archive-box` (Heroicons has no "clock with line"; archive-box reads as "filed away" and differs from pending's clock) | neutral |
| unopened file | Not opened yet | none | neutral (`.chip--neutral`) |

### Agents (A1)
`ul.agent-list` > `li.agent-card` (`--active` in the two-pane view) with `h2.agent-card__name`, `.agent-card__role` (mono, wraps anywhere), `.agent-card__model` (`<b>` holds the full ID, then "(sonnet)"), `.agent-card__line`, `.agent-card__disclosures`, `.agent-card__action` (one `.btn--primary`, the card's only primary).

Disclosure: `.disclosure` > `button.disclosure__button[aria-expanded]` (label + `svg.icon` chevron-down, turns 180 degrees when open; the label also flips Show/Hide) + `.disclosure__panel`. Panels hold `ul.file-list` (Knowledge) or, for the prompt, `h4`, text, and `div.prompt-box[role=region][aria-label][tabindex=0]` (mono 14 px, pre-wrap, max 60 % of the screen, scrolls inside).

### Chat (A2)
| Class | Use |
|---|---|
| `section.chat` > `.chat__head` (back link, h1, model, note, **New chat**), `.chat__log[role=region]`, `form.composer` | Page: head, conversation, docked composer. |
| `.msg` + `--user` / `--agent`; `.msg__who` (visible speaker label), `.msg__body` | Bubbles. Who spoke is the **label**, never alignment or colour (user bubble is tinted teal and indented; agent is white and un-indented; both carry "You" / "Wren"). Plain text, line breaks kept. |
| `.code-block` | Triple-backtick blocks from a reply. Wraps, mono, `textContent`. `--scroll` is for the info pages' commands, not here. |
| `.tool-lines` > `.tool-line` (+ `--refused`) | Icon + words ("Read docs/decisions.md"). Three or more fold into a `.disclosure` "Looked at 5 files". |
| `.stream-note` | "Wren is writing…" with a `.spinner`. Words, not animation. |
| `.stream-end`, `.stream-actions` | "Stopped. This reply is unfinished." with **Continue** / **Ask something else**. |
| `.proposal-card` | "Proposal ready": kicker, title, `2 files · +9 -4`, primary **Review proposal**. Teal left edge. |
| `.run-card` (`--error`), `.run-card__steps`, `.run-card__time` | The long-run status card ("Still working…"), **Stop watching**. |
| `.jump-latest` | Pill that floats above the composer (sticky) when scrolled up. |
| `.starters` | Three starter buttons that fill the box. |
| `.composer`, `.composer__row`, `.composer__input`, `.composer__send`, `.composer__note`, `.composer__error` | Solid composer, sticky to the bottom (`bottom: var(--kb)`), safe-area padded. Label above, textarea (3 rows, grows to 6, 16 px) and the button **side by side** on phones (saves 52 px of a short screen); stacked under 360 px. |

**Send and Stop are one `<button class="btn btn--primary composer__send">`.** While streaming set `data-mode="stop"`, the label to "Stop" and `aria-label`; it turns into an outlined button with a 2 px text-colour border (calm, not red: stopping is safe). Focus never leaves it.

### Proposals (P1) and review (P2)
| Class | Use |
|---|---|
| `.list-group`, `ul.proposal-list` > `li` > `a.proposal-row` | Whole row is one link (44 px+): `.proposal-row__title`, `.proposal-row__meta`, `.chip`. |
| `.new-banner` | The "1 new proposal. Show it" banner. |
| `.diff-file` > `h3.diff-file__path`, `.diff-file__meta` (`.badge`, counts, chips), `.diff` | One section per file. |
| `.diff` > `.diff__line` (+ `--add`, `--del`, `--redacted`) > `.diff__ln` (aria-hidden, from 768 px), `.diff__mark` (aria-hidden: `+`, `-` or a space), `.diff__text` | The diff. Every changed line starts with its marker character in a narrow column and carries `<span class="visually-hidden">Added: </span>` or `Removed: ` inside `.diff__text`. Wrapped text hangs under the text. |
| `p.diff-file__meta` > `svg.icon`, text | Per-file note, e.g. "1 line has hidden characters." Warning icon (1 rem) plus words. |
| `span.chip.chip--pending.hidden-char` > `svg.icon`, text, inside `.diff__text` | A hidden or direction-changing character shown in place. Inline, so it wraps inside the `pre-wrap` line; icon and words, never colour alone. |
| `button.diff__fold`, `.diff__fold-note` | "Show 24 unchanged lines" (44 px) and "412 changed lines. Show the changes." |
| `.unopened`, `.summary-text` | The honest line under the decision area, and the agent's summary (`textContent`). |
| `.decision.decision--bar` > `.decision__caption`, `dl.decision__summary`, `.decision__actions` (**Reject** `.btn--secondary`, then **Approve** `.btn--primary`), then `button.link.link--block` "Open next" (hidden once every fold is open; centred under the buttons, 44 px) | Phone and tablet: fixed bar, glass, safe-area padded, buttons 12 px apart. From 1024 px: a solid card in the right column with the counts shown. DOM order is Reject then Approve in both layouts. |
| `.result` + `--success` `--warning` `--error` `--neutral`, `.result__title`, `.result__commit` | The committed, rejected and error panels that replace the bar. "Approved", never "live". |

### Dialog and sheets (C5, Reject, New chat)
`dialog.sheet` (open with `showModal()`) > `.sheet__handle` (decorative), `.sheet__title`, `.sheet__body`, `form.sheet__form` (code `.field`), `.sheet__actions` (add `--row` for Cancel / Approve side by side), optional `.banner` inside. Bottom sheet on phones, centred modal from 640 px. Strong glass, 94 to 95 % opaque.

## 3. Screen recipes

- **C1 / C1b / C1c:** `main.auth` > `.auth__banner` (session-ended `.banner--info`), `.auth__card` (`.auth__header` with h1 "Log in", `form.form`, `.auth__links`, primary button), `.auth__help`. No Google button on the console.
- **C3:** step 1 card with `.eyebrow`, `.auth__title`, copy, a `.btn--primary` Continue, `.link--block` Log out. Step 2: `ol.setup-steps` with `.qr`, `code.setup-key` + Copy key, and the code `.field`; primary "Verify and turn on"; `.link--block` Back.
- **C4:** card with title "Enter your code", the code field, primary Verify, `.link--block` links, `.auth__note` for "Can't get a code?".
- **A1:** header, `.banners`, `main.c-main` > `.page-head` (h1, lede, Reload list), `ul.agent-list`. Two panes from 768 px with the list in `.split__list` and the open chat in `.split__detail`. States: three `.skeleton--card`s; `.empty` card; error `.banner--error` with Try again; offline `.banner--offline`.
- **A2:** `.chat` as above. Empty: copy plus `.starters`. Streaming: `.msg--agent` with `.stream-note`; composer button in stop mode. Stopped: `.stream-end` + `.stream-actions`. Long run: `.run-card`.
- **P1:** `.page-head`, `.list-group` per group ("Waiting for you (2)", "Earlier (3)") with `.proposal-list`. Empty: `.empty` card with Go to Agents.
- **P2:** `.review` > `.review__main` (back link, h1, meta, skip link "Jump to Approve and Reject", Summary, Details disclosure, Files) + `.review__aside` (`.decision.decision--bar`). After a decision, replace the `.decision` with nothing and show a `.result` above Summary. Every other outcome in the flow's 7.7 table is a `.result--warning` or `--error` panel with its one button.
- **C5:** `dialog.sheet` with the proposal title and file count in `.sheet__body` (so the code is never typed blind), the code field, `.sheet__actions--row`. Wrong code: `.field--invalid`, dialog stays.
- **C6 / session banner:** a `.banner--warning` in `.banners`, **Log in again now** as `.btn--secondary.btn--sm`. The time is text.
- **S9:** the app's S9 markup, unchanged.

## 4. Behaviour of the CSS

| Setting | What changes |
|---|---|
| Reduce Transparency, Increase Contrast, no `backdrop-filter` | Decision bar and sheets become opaque with no blur; Increase Contrast adds 2 px solid outlines, 2 px field borders, thicker link underlines, and an outline on diff marker columns. |
| Reduce Motion | No spinner turn, shimmer, lift, press scale, slide, or smooth scroll. Sheets cross-fade in 100 ms. The chevron still flips (state, not decoration). |
| Forced colors | Tints vanish, so the `+` / `-` characters, a 3 px left border on changed lines, and borders on every block remain; focus ring `Highlight`. |
| Focus not obscured (2.4.11) | `html:has(.decision--bar)` and `html:has(.composer)` set `scroll-padding-bottom` to the bar's height. Verify on Safari 15.4+ (`:has`); older browsers only lose the padding. |
| Safe areas | Header, main, composer, decision bar, sheets pad with `env(safe-area-inset-*)`. |
| Reflow | 320 px and 200 % text: long paths, role names, diff lines, tokens and commands wrap (measured, 0 overflow). Under 360 px the decision buttons, dialog buttons and composer stack. |
| Targets | Every control is at least 44 x 44 (inputs and buttons 48). Measured. |

## 5. Diff colours

Colour is decoration only. Meaning is the marker character in its own column, the hidden "Added:" / "Removed:" label, and a 3 px edge bar. Added lines carry a green-leaning tint and removed lines a red-leaning tint (new tokens `--hl-diff-add*` and `--hl-diff-del*`, with dark counterparts). The marker character and line text use `--color-text` on the tints, so the text does not depend on the tint colour. Measured text contrast (light / dark): added line 14.57 / 10.04, added marker column 12.61 / 7.37, removed line 14.38 / 12.02, removed marker column 11.68 / 9.22 (all need 4.5).

## 6. Verified (contrast and render)

Script: `docs/design/visual/css/check.mjs` (run `node docs/design/visual/css/check.mjs`; Quinn can move it to `tests/`) (parses both CSS files, resolves `var()` chains for light and for the dark `@media` block, WCAG 2.x ratios; glass is composited over the worst of 11 backdrops: white, black, Dark Blue, Deep Navy, Teal, Sage, Mint, Honey, Coral, Terracotta, Light Gray; also fails on any literal colour below the tokens section). Result for both files: **302 checks, 302 pass, 0 fail.**

Console highlights (light / dark, minimum needed 4.5 text, 3 non-text), exact numbers are printed by the script (`node check2.mjs`):
- Text, muted text and links on page, card, sunken, code and fold backgrounds: pass.
- Diff: text on added and removed lines and on their marker gutters; line numbers; edge bars 3:1 against their lines: pass in both themes.
- Chips (8 kinds): text on tint and icon colour on tint (3:1): pass. Badges: pass. Diffstat `+` and `-` colours on cards: pass.
- Chat: text on user and agent bubbles, tool-line text, refused-tool error text: pass.
- Primary, hover and destructive buttons; input borders 3:1; focus ring 3:1 on page, card, code, sunken and user-bubble backgrounds: pass.
- Decision bar and sheets on glass over every backdrop: text, secondary-button border (3:1), links, muted text, error, focus ring and field border: pass. Opaque fallback: pass.

Browser (Chromium via the repo's Playwright, test pages `w2/console.html` and `w2/auth.html` built from these classes, in the scratchpad, not committed): light and dark, 320, 390 and 1024 px, reduced motion on, with the dialog open: **0 horizontal overflow, 0 axe violations** (tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`). The only elements under 44 px are non-interactive `<label>` text above fields. Measured heights: phone decision bar 109 px at 390 px (173 px at 320 px), composer 159 px at 390 px (215 px at 320 px); the `--decision-h` and `--composer-h` defaults reserve a little more than these. I looked at the 390 px screenshots.

**P4 part 2b (the built console client, Quinn's mocks, 11 browser variants x 13 screens, 143 screen states):** 320, 390 and 1280 px, light and dark, reduced motion on and off, plus 320 px at 200% text. 0 horizontal overflow, 0 axe violations (end state, after the sheet animation), no interactive element under 44 px (inline links excepted), a 2 px focus ring on every stop, no focus stop hidden behind the decision bar or composer. Measured: decision bar 161 px at 390 px and 225 px at 320 px (with "Open next"), so `--decision-h` is 10.5rem and 14.5rem (at 360 px and below); composer 171 px at 390 px, 227 px at 320 px, 151 to 207 px on short screens, so `--composer-h` is 11rem, 14.5rem, 9.5rem and 13rem. Sheet: slides up in 250 ms on phones and ends at `transform: none`; from 640 px and under reduced motion it fades (200 ms, 100 ms under reduced motion). Diff text on its tint: add 14.6:1 / 10.0:1 (light / dark), del 14.4:1 / 12.0:1, markers 11.7:1 or better / 7.4:1 or better.

## 7. Not verified, and decisions for others

- Real iPhone: `visualViewport` keyboard handling (`--kb`), blur quality, safe areas, `:has()` scroll padding, `field-sizing: content` on the textarea (Chrome-only today; elsewhere the textarea keeps 3 rows and Ines grows it in script).
- axe cannot see contrast through `backdrop-filter`; glass contrast comes from the script.
- **Layout deviation for Wren to accept:** the two-pane split (list left, detail right) is used for Agents and chat only. Proposals and the diff stay one column, because a 360 px list plus a diff plus a 20 rem decision column does not fit at 1024 px. The decision column appears from 1024 px.
- **Composer deviation:** the label, the box and Send / Stop are side by side on phones, not stacked, to keep the conversation visible above the keyboard. The visible label, 3 rows and the calm note are kept.
- `expired` uses the Heroicons `archive-box`, not a "clock with line".
- System fonts mean the console does not use Inter or DM Serif Display. If the owner wants brand fonts, it is a four-file copy (section 1).
- The tokens added here (`--hl-tint-teal`, `--hl-diff-*`) are not in `site/app/css/tokens.css`; they live only in `console.css` and `pages.css`. Merge later if the app wants them.

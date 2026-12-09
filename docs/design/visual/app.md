# Visual spec: the installable app (auth screens and signed-in shell)

> **v2 pointer:** for the job board (Jobs, Household and Account tabs, the labelled "Add job" button, sheets and job cards), `docs/design/visual/job-board.md` supersedes the "Home and Account" shell and the "no floating Add button in v1" line below. This v1 text is kept unchanged as history.

Owner: Sable. Files: `site/app/css/tokens.css`, `site/app/css/app.css`, `site/app/css/google-g.svg`. Inputs: `docs/design/flows/auth.md` §3 to §5 and §12 (Wren), the design system in `docs/hearthlist-product-document.md` Part 3. Wren's `docs/design/flows/app-shell.md` was not written yet: the shell below follows the agreed default (Home and Account only, no tab for features that don't exist). Reconcile when it lands.

Load order in every app page: `<link href="/app/css/tokens.css">` then `<link href="/app/css/app.css">`. Viewport meta needs `viewport-fit=cover`. No third-party fonts or scripts: Inter and DM Serif Display come from `/assets/fonts/` (same files as the landing page). Icons: inline Heroicons with `class="icon"` (`currentColor`, 20 px).

## 1. Tokens (`tokens.css`)

Only `tokens.css` holds hex values. `app.css` uses tokens only (grep-checked: 0 hex values).

| Group | Tokens |
|---|---|
| Brand primitives | `--hl-deep-navy`, `--hl-hearth-teal`, `--hl-sage-green`, `--hl-soft-mint`, `--hl-honey`, `--hl-coral`, `--hl-terracotta`, `--hl-dark-blue`, `--hl-medium-gray`, `--hl-light-gray`, `--hl-border`, `--hl-white`, `--hl-success/warning/error/info`, `--hl-gradient-warm` |
| Derived (added, contrast-checked) | `--hl-mist` (dark secondary text), `--hl-steel` (dark field border), `--hl-error-light`, `--hl-info-light` (dark error/info), `--hl-tint-*` and `--hl-tint-*-dark` (banner backgrounds), `--hl-sunken`, `--hl-sunken-dark` |
| Semantic (use these in components) | `--color-bg`, `--color-surface`, `--color-surface-sunken`, `--color-text`, `--color-text-muted`, `--color-border` (decorative hairlines only), `--color-field-border` (control edges, 3:1), `--color-primary`, `--color-primary-hover`, `--color-on-primary`, `--color-link`, `--color-focus`, `--color-success/warning/error/info` and `-bg`, `--color-scrim` |
| Glass | `--glass-surface` (bars), `--glass-surface-strong` (sheets), `--glass-inverse` (toasts), `--glass-text`, `--glass-text-inverse`, `--glass-active`, `--glass-active-bg`, `--glass-focus`, `--glass-border`, `--glass-opaque`, `--glass-blur`, `--glass-saturate` |
| Type | `--font-ui`, `--font-display`, `--font-google`; `--text-h1` (30, 36 from 640 px), `--text-h3` 24, `--text-h5` 20, `--text-body` 16, `--text-small` 14, `--text-caption` 12; `--lh-*` |
| Space / radius / size | `--space-1..7` (4, 8, 16, 24, 32, 48, 64), `--radius-sm/field/control/card/lg/full`, `--target` 44, `--field-h` 48, `--navbar-h`, `--tabbar-h`, `--measure-auth`, `--measure-page` |
| Elevation | `--shadow-1` (cards), `--shadow-2` (floating chrome), `--shadow-3` (sheets) |
| Motion | `--dur-fast` 150, `--dur-base` 200, `--dur-slow` 250, `--dur-reduced` 100, `--ease-out`, `--ease-spring` (small confirmations only) |
| Safe area | `--safe-top/right/bottom/left` |

Meaning is fixed (HIG, design system): Success green = done, Warning = due soon, Error = failed or invalid, Info = tips. Brand Honey, Coral, Terracotta never carry these meanings. Terracotta (3.37:1 on white) is never used for text.

### Dark mode and the Settings override
Default follows `prefers-color-scheme`. `<html data-theme="light|dark">` forces one; remove the attribute for "System". The dark token block appears twice (media query, and `[data-theme="dark"]`); the contrast script checks they are identical. Dark: surfaces Dark Blue (page) and Deep Navy (cards, sheets), text Light Gray, primary button flips to Soft Mint with Dark Blue label, links and focus ring Soft Mint, warning Honey. Decision for Wren and the owner (from the HIG notes): offer the toggle only as "Appearance: System / Light / Dark" in Account, using `.segmented`.

## 2. Class reference (for Juno)

Semantic names, BEM-style (`block__element`, `block--modifier`). State is set with ARIA attributes, not extra classes, where an attribute exists.

### Page frames
| Class | Use |
|---|---|
| `body.app-shell` | Every app page. Add `app-shell--tabbed` when a `.tabbar` is shown (reserves space for it and lifts toasts). |
| `.skip-link` | First child of body, `href="#main"`. |
| `main.auth` | Auth screens S1 to S9. Centred column, safe-area padding. Add `.screen` for the entry fade. |
| `.auth__banner` | Optional, above the card. Holds a `.banner` (offline, "You've been logged out", Google cancelled). |
| `.auth__card` | The solid card (4 px warm-gradient hairline on top, decorative). |
| `.auth__header` | `a.brand`, `h1.auth__title` (`tabindex="-1"`, display font), `p.auth__lede`. |
| `.auth__links` | Row for "Forgot password?" etc. |
| `.auth__alt` | "New here? Create account" row. |
| `.auth__legal` | Terms and Privacy line on S1. |
| `.auth__help` | Help line, always the last child of `main.auth` (WCAG 3.2.6). |
| `.auth__email` | The user's email inside S2 and S5 copy (wraps long addresses). |
| `.brand`, `.brand__mark`, `.brand__name` | Logo lockup. |
| `.status-icon` (`--success`, `--error`, `--warning`) | Round icon above the title on S2, S3, S6b, S9 (decorative, `aria-hidden`). |

### Forms and buttons
| Class | Use |
|---|---|
| `.form` | Form grid. |
| `.field` > `.field__label` + `.field__control` > `.field__input` | One field. Label always visible, above. Inputs are 48 px, 16 px text. |
| `.field__hint`, `.field__error` | Below the input; link with `aria-describedby`. `.field__error` holds an icon and text, and shows only inside `.field--invalid`. |
| `.field--invalid` | Red border plus icon plus text. Pair with `aria-invalid="true"`. |
| `.field--shake` | Add once on a failed submit (4 px shake, removed under reduced motion). |
| `.field__input--has-toggle` + `button.field__toggle` | Password field with Show/Hide. Toggle text "Show"/"Hide", `aria-pressed`, `aria-label="Show password"`. When the field is narrower than 14rem (320 px at 200 % text) the toggle drops under the input (`.field` is a container); otherwise it sits inside the right edge. |
| `.or-divider` | `<div class="or-divider"><span>or</span></div>`. |
| `.btn` + `--primary` / `--secondary` / `--quiet` / `--destructive` / `--auto` | Buttons, 48 px high (44 px for `--quiet`), full width unless `--auto`. One `--primary` per screen. |
| `.btn[aria-busy="true"]` / `[aria-disabled="true"]` | Loading: the button stays focusable, repeat taps ignored in JS, label changed to the progress text. |
| `.btn-google` > `.btn-google__logo` (`aria-hidden`) + `.btn-google__label` | Continue with Google (section 5). |
| `.link`, `.link--block` | Underlined text link. `--block` makes a stand-alone link a 44 px row. |
| `.visually-hidden` | Screen-reader-only text. |

### Feedback
| Class | Use |
|---|---|
| `.banner` + `--info` / `--success` / `--warning` / `--error` / `--offline` | `.banner > svg.icon + .banner__body (+ .banner__action)`. Use `role="status"` (or `role="alert"` once for credential errors). Text is always `--color-text`; the colour only tints the icon and left edge, and every banner has an icon and words. |
| `.skeleton` + `--title` / `--line` / `--line-short` / `--button` / `--card` | Loading placeholders (S3, S6, S7, Home). Shimmer stops under reduced motion. |
| `.toast-region` > `.toast` | `aria-live="polite"` region fixed above the tab bar. One short sentence. |

### Signed-in shell
| Class | Use |
|---|---|
| `.navbar`, `.navbar__title`, `.navbar__action` | Sticky top bar. Transparent at the top; set `data-scrolled="true"` (IntersectionObserver on a sentinel) and it becomes glass. |
| `main.page` | Content column (max 40 rem). Bottom padding already clears the tab bar and safe area. |
| `.page__title` (`h1`, display font, `tabindex="-1"`), `.page__lede`, `.section-title` | Headings. |
| `.card`, `.card__title` | Solid content block. Never glass. |
| `.empty`, `.empty__art`, `.empty__title`, `.empty__text` | Warm empty state with one first action (Home). `.empty__art` is decorative, `aria-hidden`. |
| `.profile`, `.avatar`, `.profile__name`, `.profile__email` | Account header (initials in the avatar). |
| `.list` > `li` > `.list__row` (`--action` for buttons and links) + `.list__value` | Account rows. "Log out" is a normal-colour `button.list__row--action` (flow spec: not red). |
| `.segmented` > `label.segmented__option` > `input[type=radio]` + `.segmented__label` | Appearance control. Wrap in a `fieldset` with a visually hidden `legend`. |
| `nav.tabbar` > `a.tabbar__item` (`.icon` + `.tabbar__label`) | Floating glass tab bar, 2 to 5 items, `aria-current="page"` on the active one. Navigation only. Starting set: Home, Account. Never hide or disable a tab. |
| `dialog.sheet` > `.sheet__handle`, `.sheet__title`, `.sheet__body`, `.sheet__actions` | Bottom sheet (the "Some changes haven't synced" action sheet). Use `showModal()` so focus is trapped and Escape closes; return focus to the Log out row. Use `.btn--destructive` for "Log out and discard", listed first, then Cancel. |
| `.screen` | Add to the new `main` on each screen change (rise-and-fade; opacity only under reduced motion). |

### Screen recipes (S1 to S9)
- **S1, S4:** `.auth__card` with header, `.btn-google`, `.or-divider`, `form.form` (fields, `.auth__links`, primary button), `.auth__alt`, then `.auth__legal` on S1. Google sits above the form (flow spec; open question Q1).
- **S2, S5 success:** header with `.status-icon--success`, `.auth__lede` containing `.auth__email`, a `.btn--secondary` (Resend), a `.link--block` (Use a different email / Back to log in).
- **S3, S6 loading, S7:** `.skeleton--title`, two `.skeleton--line`, `.skeleton--button`, with a visible status line ("Confirming your email…") in a `.banner--info` live region.
- **S3 and S6b error:** `.status-icon--error` or `--warning` plus one primary button.
- **S6:** one password field, hint "Use at least 12 characters.", primary "Save password".
- **S8:** `.banner--info` above the card ("You've been logged out…"), email pre-filled, focus on Password.
- **S9 "This page isn't available":** same card, `.status-icon`, h1, one `.btn--secondary` link. Identical for strangers and non-admins.
- **Home:** `.navbar`, `.page` with `.page__title`, `.empty` card, `.tabbar`. **Account:** `.page` with `.profile`, `.section-title`, `.list`, `.segmented` (if approved), the Log out row.

## 3. Component specs

Defaults: radius `--radius-control` 12 (buttons), `--radius-field` 8 (inputs), `--radius-card` 12, `--radius-lg` 16 (auth card, sheets). All states below exist for light and dark.

| Component | Sizes | Default | Hover (pointer only) | Pressed | Focus | Disabled / loading | Error |
|---|---|---|---|---|---|---|---|
| Primary button | 48 high, full width | Teal fill, white label (dark: Mint fill, Dark Blue label) | Fill to Deep Navy (dark: Honey), 1 px lift, shadow-2, 150 ms | 98 % scale | 2 px ring, 2 px offset | `aria-busy`: same colours, progress cursor, label "Logging in…" | n/a |
| Secondary | 48 high | Transparent, 1 px `--color-field-border` | Surface fill, lift | 98 % | ring | as primary | n/a |
| Quiet | 44 high | Link colour, no fill | Underline | none | ring | n/a | n/a |
| Destructive | 48 | Error fill, page-colour label | none | 98 % | ring | n/a | n/a |
| Text input | 48 high, 16 px text | White (dark: Deep Navy) with 1 px `--color-field-border` | none | none | 2 px ring plus teal/mint border | read-only not used | 1 px error border plus inner line, icon and message below, `aria-invalid` |
| Show/Hide | 44 x 48 inside the field | Link colour, 14 px 600 | none | none | ring | none | none |
| Banner | auto | See table | none | none | none | n/a | n/a |
| Tab bar | 52 px items, pill radius | Glass, label in `--glass-text` | none | none | 2 px `--glass-focus` ring, inset | n/a | n/a |
| Sheet | max 32 rem, max 85 dvh | Strong glass, 16 px top corners | none | none | ring | n/a | n/a |
| Toast | max 28 rem | Inverse glass | none | none | ring | n/a | n/a |

Layers: three elevations only (card, floating chrome, sheet). Glass appears on exactly four things: nav bar once scrolled, tab bar, sheets, toasts. Inputs, cards, rows, banners, the Google button and every text block are solid. There is no floating "+ Add job" button in v1 (no jobs yet); when it arrives it takes the tab bar's glass tokens and the same fallbacks.

## 4. Fallbacks and behaviour

| Setting | What changes |
|---|---|
| Reduce Transparency (`prefers-reduced-transparency`) and Increase Contrast (`prefers-contrast: more`) | Nav bar, tab bar, sheet and toast become opaque (`--glass-opaque`), blur removed. Under Increase Contrast also 2 px inputs and secondary buttons, 2 px solid outlines on bars, sheets, cards, and thicker link underlines. |
| `backdrop-filter` unsupported | Same opaque surfaces via `@supports not`. |
| Reduce Motion | No shake, shimmer, lift, press scale, spring or slide. Screens, sheets, toasts and field errors cross-fade in 100 ms. Colour transitions reduced to about 0. |
| Forced colors | Borders in `CanvasText`, focus ring `Highlight`, active tab outlined. |
| Safe areas | Page, auth, nav bar, tab bar, sheet and toast pad with `max(16 px, env(safe-area-inset-*))`. Tab bar floats 8 px above `safe-area-inset-bottom`. |
| Focus not obscured (2.4.11) | `scroll-padding-top` clears the nav bar, `scroll-padding-bottom` clears the tab bar. Juno: on `visualViewport` resize, call `scrollIntoView({block:"center"})` on the focused field so the keyboard does not cover it. |
| Touch targets | Every control is at least 44 x 44 (inputs and buttons 48). Measured below. |
| Reflow | Works at 320 px and 200 % text: no horizontal scroll and nothing clipped by the auth card, on login, signup, forgot and reset, light and dark, 320 and 390 px (measured; 100 % text is pixel-identical to before). Single-column grids use `minmax(0,1fr)`; `.auth` and `.auth__card` padding is capped in vw (5vw and 7.5vw equal 16 and 24 px at 320 px); the Google label and the brand wrap instead of clipping; links stack under 360 px. |
| Dynamic Type | All sizes in `rem`. I did not apply `font: -apple-system-body` because the HIG note marks it untested; test on a real iPhone first (open item). |

## 5. Continue with Google

Rules read from Google's branding guidelines ("Create a custom Sign in with Google Button", page last updated 2026-07-07, https://developers.google.com/identity/branding-guidelines) and followed:

| Rule | Implementation |
|---|---|
| Label from the approved list, "Continue with Google" | Same text on S1 and S4 |
| Light: fill `#FFFFFF`, 1 px inside stroke `#747775`, text `#1F1F1F`, 14/20 medium | `--google-light-*` tokens in `tokens.css`; label 14/20, weight 500 |
| Dark: fill `#131314`, stroke `#8E918F`, text `#E3E3E3` | `--google-dark-*`; the dark button is used when the app is dark |
| Standard-colour G, unaltered, never monochrome, 20 px, on the button's own fill | `google-g.svg` (four brand colours), `20 x 20` |
| Padding on web: 12 left, 10 between logo and text, 12 right | Exactly those values (label is centred in the 48 px-high button) |
| Aspect ratio of the logo preserved; button as prominent as other sign-in options | Fixed 20 px square; same width and height as the primary button |
| No Google logo alone, no "Google" alone as the label | Logo and full label always together |

Deviations to know about:
1. **Font.** Google specifies Google Sans Medium. It isn't among our self-hosted fonts and the CSP forbids loading it. The stack is `'Google Sans', 'Inter', system-ui…` so devices that have Google Sans use it and the rest show Inter Medium at the same 14/20. Decision for the owner: add a self-hosted Google Sans file (check its licence) or accept Inter. A Google brand check at OAuth verification may flag it.
2. **Height and shape.** Google's default is 40 px high; ours is 48 px for the 44 px target rule and parity with the primary button. Corners use our 12 px radius (Google allows scaling and offers rectangular or pill shapes; a custom radius isn't listed either way). Both are low risk, flagged for the verification review.
3. The `google-g.svg` paths are the standard Google "G" as I recall it, not downloaded from Google's asset bundle. Before production, Juno or the owner should replace the file with the one in Google's official `signin-assets.zip` (https://developers.google.com/static/identity/images/signin-assets.zip) and diff.

States: default; hover and pressed add Google's 8 % and 12 % state layer; busy shows "Opening Google…" with the 8 % layer and a progress cursor; focus uses the app's 2 px ring. Contrast: label 16.48:1 (light) and 14.47:1 (dark); stroke against the card 4.53:1 and 3.61:1 (needs 3:1).

## 6. Contrast results (WCAG 2.2 AA)

Method: `/tmp/claude-0/s/351589212989/scratchpad/sable/check.mjs` parses `tokens.css`, resolves the `var()` chains for the light theme and for `[data-theme="dark"]` (and fails if the `@media` dark block differs), and computes WCAG ratios. Glass is composited over the worst of 11 backdrops (white, black, Dark Blue, Deep Navy, Teal, Sage, Mint, Honey, Coral, Terracotta, Light Gray). Result: **90 checks, 90 pass, 0 fail.** (The script lives in the session scratchpad, not the repo; I can't write outside my area. Ask the orchestrator to route it to Quinn for `tests/`.)

| Pair | Light | Dark | Needs |
|---|---|---|---|
| Text on page / card | 15.46 / 16.75 | 15.46 / 10.62 | 4.5 |
| Muted text on page / card | 5.38 / 5.83 | 10.33 / 7.09 | 4.5 |
| Link on page / card | 5.27 / 5.71 | 8.88 / 6.10 | 4.5 |
| Error, success, warning, info text on card | 5.44, 4.96, 5.43, 5.23 | 5.70, 6.10, 7.06, 5.52 | 4.5 |
| Same four on page (lowest) | 4.58 (success) | 8.03 (info) | 4.5 |
| Primary button label | 5.71 | 8.88 | 4.5 |
| Primary hover label | 11.50 | 10.28 | 4.5 |
| Destructive label | 5.02 | 8.30 | 4.5 |
| Input border on card / page | 5.83 / 5.38 | 5.19 / 7.56 | 3 |
| Focus ring on card / page | 5.71 / 5.27 | 6.10 / 8.88 | 3 |
| Banner text on its tint (all four) | 14.5 to 15.0 | 9.3 to 13.3 | 4.5 |
| Banner icon on its tint (lowest) | 4.37 (success) | 4.83 | 3 |
| Tab / nav bar label on glass | 7.80 (worst: black) | 8.63 (worst: white) | 4.5 |
| Active tab label on glass | 5.36 | 4.96 | 4.5 |
| Active tab label on its pill | 4.72 | 6.39 | 4.5 |
| Sheet text, link, muted, error | 14.66, 5.00, 5.10, 4.76 | 9.17, 5.26, 6.12, 4.92 | 4.5 |
| Toast text | 11.55 | 12.94 | 4.5 |
| Focus ring on tab bar glass | 5.36 | 4.96 | 3 |
| Opaque fallback text / active | 16.75 / 11.50 | 10.62 / 6.10 | 4.5 |

Opacity values that make glass pass: light bar 72 %, dark bar 93 %, sheets 94 % (light) and 95 % (dark), toast 90 to 92 %. The dark bar needs more opacity than the knowledge example's 78 % because active labels in Soft Mint fail over a white backdrop at 78 %. This costs some translucency in dark mode; it only matters over bright photos.

Browser checks (Chromium, `google-chrome` headless, Playwright 1.63, with a test page of every component built from these classes, not committed): login and home screens at 320 px and 390 px, light and dark, reduced motion on: **0 horizontal overflow, 0 targets under 44 px, 0 axe violations** (tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`). I looked at the 390 px screenshots of login (light) and home with sheet (dark).

## 7. Not verified, and decisions needed

- Real device: blur quality on iOS Safari, `prefers-reduced-transparency` (not emulable here), `env(safe-area-inset-*)` on a notched iPhone, and the 11 p.m. one-hand reach of the Show button. Device test with Quinn and the owner's iPhone.
- axe cannot see contrast through `backdrop-filter`, so glass contrast comes from the script above, not from axe.
- Wren's `app-shell.md`: if it adds tabs beyond Home and Account, `.tabbar` already takes up to five.
- Brand mark: `.brand__mark` expects an inline SVG from Juno (`site/assets/favicon.svg` is a candidate). I have not drawn a new logo.
- Console screens (C1 to C6) are not styled here: the console has its own site and no CSS in this card. `tokens.css` can be copied for it.

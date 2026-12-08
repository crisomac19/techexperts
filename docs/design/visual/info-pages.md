# Visual spec: info pages (Inside Hearthlist, Resources, Setup guide), header and footer

Owner: Sable. Ready-to-copy file: `docs/design/visual/css/pages.css`. Juno copies it verbatim to `site/assets/css/pages.css` and links it from `/how-it-works/`, `/resources/` and `/guide/`. Inputs: `docs/design/flows/info-pages.md` (Wren), the landing page `site/index.html` and `site/assets/css/site.css`, `docs/design/visual/app.md` and `site/app/css/tokens.css` (mine). The label **Inside Hearthlist** is confirmed (D29), so the nav, footer, h1 and title use it.

## 1. Rules for the build

- **Standalone.** Do not also load `site.css`: it holds landing-only rules with `!important` (`header nav`, `main > section`, footer grid) that would break these pages. `pages.css` carries its own copy of the four `@font-face` rules (same `/assets/fonts/` files, no third party) and its own tokens.
- Head: viewport `width=device-width, initial-scale=1`; preload `inter-latin.woff2` and `dm-serif-display-latin.woff2` like the landing page; favicon `/assets/favicon.svg`; `<title>` "Inside Hearthlist – Hearthlist" and so on.
- Colour values live only in the TOKENS section (`check.mjs` fails on any literal colour below it).
- **How it sits with the landing page.** Light mode copies its look: white page, Deep Navy `DM Serif Display` headings, Hearth Teal links, a 72 px white header at 94 % with 8 px blur and a 1 px `#E3E7EC`-style hairline, a 32 px terracotta house logo with a 26 px serif wordmark, 15 px 500-weight nav links with a 2 px teal underline on the current one, the hero's four-colour wash, the honey pill, and the dark footer (`--hl-fog` text `#C9D3DE`, `--hl-slate-line` divider `#2A3B52`: the landing's own inline values, now tokens). The landing page has no dark mode; these pages follow the system, and in dark the footer separates from the page with its hairline.
- Header is sticky only from 1024 px, like the landing (not on phones: Wren). `scroll-padding-top` clears it.
- Logo: inline SVG with classes, no hex in the HTML: `<svg class="site-brand__mark" viewBox="0 0 32 32" aria-hidden="true"><path class="logo__house" d="M4 15 16 5l12 10v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path class="logo__flame" d="M16 26c-3 0-5-2-5-4.6 0-2.6 2.6-4 3.4-6.4.6 1.8 1.6 2.4 2.4 3 .3-1 .4-2 .2-3 2.3 1.6 4 3.8 4 6.4 0 2.6-2 4.6-5 4.6z"/></svg>`
- Icons: inline Heroicons outline, `class="icon"`, `aria-hidden="true"`.

## 2. Header and footer

```html
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header"><div class="site-header__inner">
  <a class="site-brand" href="/" aria-label="Hearthlist, home"> logo + <span class="site-brand__name">Hearthlist</span></a>
  <nav class="site-nav" aria-label="Primary">
    <a href="/how-it-works/" aria-current="page">Inside Hearthlist</a><a href="/resources/">Resources</a><a href="/guide/">Setup guide</a>
  </nav></div></header>
<main id="main" class="info-main"> ... </main>
<footer class="site-footer">
  <div class="site-footer__inner">
    <div class="site-footer__brand"><span class="site-footer__name">Hearthlist</span>
      <p class="site-footer__prelaunch">Hearthlist is pre-launch. It isn't open to the public yet.</p> <!-- one place; the owner removes it at launch -->
      <p>Need help? Email <span class="placeholder">[HELP EMAIL]</span></p></div>
    <nav class="site-footer__nav" aria-label="Footer"><h2>Learn</h2><ul><li><a href="/how-it-works/">Inside Hearthlist</a></li>...</ul></nav></div>
  <div class="site-footer__legal"><span><span class="placeholder">[TERMS LINK]</span> · <span class="placeholder">[PRIVACY LINK]</span></span><span>(c) <span class="placeholder">[YEAR]</span> <span class="placeholder">[LEGAL ENTITY NAME]</span></span></div>
</footer>
```
- Nav links wrap under the logo at 390 px, 44 px high, 16 px apart; no hamburger; no Log in, Sign In or trial button. Current page: `aria-current="page"`, bold plus a 2 px teal underline.
- Footer: Dark Blue, 14 px, links 44 px high, underline on hover and focus, ring Soft Mint (3:1 on the footer). Two columns from 768 px. Placeholders are `.placeholder` (honey tint, 1 px warning outline, bold) so they are visible, and plain text, never links.
- Proposal for the landing page (owner approves; Juno edits `site/index.html`): the landing footer already uses the same colours, so the three added items need no new CSS (`.hl-foot a` styles them).

## 3. Class reference

### Page frame
| Class | Use |
|---|---|
| `.page-hero` > `.page-hero__inner` (`.pill`, `h1.page-title[tabindex=-1]`, `p.page-lede`) | Title band with the landing hero wash. `.pill` only for "Pre-launch". |
| `.page-body` | Content container (max 75 rem, side padding 16, 24 from 768). |
| `.prose` | Reading column, 70 characters: `h2`, `h3`, `p`, `ul`, `ol`, links, inline `code`. |
| `.section`, `.section__title` | Wrapper for a section with its own `aria-labelledby`. |
| `.next-links` | The "Next" list: 44 px link rows. |
| `.placeholder` | Any bracketed placeholder (`[HELP EMAIL]`, `[DATE]`, `[CONFIRM BEFORE PUBLISHING: ...]`). |
| `.link` | Underlined text link outside `.prose`. |

### Inside Hearthlist
| Class | Use |
|---|---|
| `ul.status-list` > `li` (`.status-list__label` + `.chip`) | "What works today". `.chip--live` (check-circle, "Works today"), `.chip--notyet` (clock, "Not built yet"), `.chip--confirm` (exclamation-triangle, holds the `[CONFIRM BEFORE PUBLISHING]` placeholder). The words say live or not live; colour only tints. |
| `.callout` + `--note` | The "Who can change the site" aside if wanted. |

### Resources
| Class | Use |
|---|---|
| `nav.toc[aria-label="On this page"]` > `h2.toc__title` + `ul.toc__list` > `a` | Jump links. Two columns of 44 px buttons on a phone (one under 330 px), a sticky left list from 1100 px. Wrap in `.doc` (add `.doc--wide`) with the groups in `.doc__main`. |
| `section.resource-group[aria-labelledby]` > `h2[id][tabindex=-1]`, optional `.resource-group__intro`, `ul.link-list` | One per group (11). |
| `.link-list` > `li` > `a` > `span.link-list__label` + `span.link-list__host` | The link text is the label only; the host sits under it in small muted text ("docs.netlify.com"). For this-site links use `.link-list__local` ("This site"). One column on phones, two from 768 px, three from 1280 px with `.doc--wide`. |
| `.last-checked` | "Links last checked: `<span class="placeholder">[DATE]</span>`". |

### Guide
| Class | Use |
|---|---|
| `nav.toc[aria-label="Parts"]` | Parts list, as above. |
| `.progress` > `.progress__text[role=status]`, `progress.progress__bar[aria-hidden]`, `button.progress__clear` | "3 of 27 steps done." Only if script runs (hidden otherwise). The text carries the meaning; the bar is decoration. |
| `section.part[aria-labelledby]` > `h2`, `p.part__note`, `.callout`, `.steps` | A part. |
| `.steps` > `article.step[aria-labelledby]` (`--decided` for "Already decided": no checkbox) | The numbered steps. |
| `h3.step__title` > `span.step__num` ("Step 6a") + `span.step__name` | Number pill plus title, both inside the heading so the number is read. |
| `.step__facts` > `.step__fact` > `.step__label` ("Where", "Do", "You'll know it worked when", "Careful") | Same four lines in the same order. |
| `ol.step__do` | The "Do" list: a real numbered list from 1 inside each step, teal bold numerals via `::marker` (list semantics kept). |
| `.step__fact--careful` | Careful note: honey tint, warning left edge, bold label. |
| `.code-block` > `pre[tabindex=0][aria-label]` + `.code-block__bar` (`button.code-block__copy`, `span.code-block__status[role=status]`) | Command with Copy (44 px tab stop after the block). Long commands scroll sideways. |
| `label.step__done` > `input[type=checkbox]` + "Done" + `.visually-hidden` ": Step 6a" | Optional Done box. 44 px target (the label), 24 px box. The ticked box is the cue, never colour alone. |
| `ul.env-list` > `li.env` > `.env__head` (`code.env__name` + `span.chip.chip--secret` "Secret" with a lock-closed icon, or `chip--public` "Not secret") + `p.env__text` | Environment variables (Steps 6, 9 and others). A list, not a table: three columns do not fit 390 px. Names wrap anywhere; from 768 px the name and chip sit in a left column, the text on the right. |
| `.callout` + `--warning` (Part 9 banner), `--danger` ("If something goes wrong"), `--decided`, `--careful`, `--note` | Boxes with an icon, a bold title and words. |

## 4. Behaviour of the CSS

| Setting | What changes |
|---|---|
| Dark mode | Follows the system. Page Dark Blue, cards Deep Navy, links and focus Soft Mint, hero wash toned down. |
| Reduced motion | Smooth scroll off (it is only on under `no-preference`); transitions and animation about 0. |
| Reduce Transparency, Increase Contrast, no `backdrop-filter` | The sticky header becomes solid; Increase Contrast adds 2 px outlines on cards, callouts, steps and toc buttons, thicker underlines. |
| Forced colors | Borders on cards, chips, code and buttons; focus `Highlight`. |
| Reflow | 320 px viewport at 200 % text (`documentElement.style.fontSize = '200%'`): `scrollWidth` 320 on all three pages (measured). Grid tracks are `minmax(0, 1fr)`, the toc grid uses `minmax(min(10.5rem, 100%), 1fr)`, long words, URLs, hosts, variable names and headings wrap anywhere, and only `<pre>` blocks scroll, inside their own box. |
| Targets | Nav, footer links, toc buttons, link-list rows (min 56 px), Copy, Clear and Done are 44 px or more. Inline links inside a paragraph are exempt. |
| Focus | 2 px ring, 2 px offset: Hearth Teal (Soft Mint in dark; Soft Mint in the footer). Headings taking programmatic focus (`tabindex="-1"`) show no ring. |
| Print | Header, Copy and Clear hidden; footer unstyled. |

## 5. Verified

`node docs/design/visual/css/check.mjs` (same script as the console; it checks both CSS files): **302 checks, 302 pass, 0 fail**, including 0 literal colours below the tokens. Pages checks: body, muted, link and heading on white, Light Gray, sunken and code backgrounds (and the dark equivalents); the hero wash at its strongest alpha under heading, text, link and pill text; the sticky header (94 % white or Dark Blue) over the worst of 11 backdrops for nav text, brand, and the current-link underline (3:1); footer text, heading and focus ring; callout text, icon (3:1) and link on all four tints; placeholder on its tint; step number label; progress fill against track and against card (3:1); step rail against card (3:1); code text; focus ring on page and card.

Browser (Chromium via the repo's Playwright; test pages `w2/inside.html`, `w2/resources.html`, `w2/guide.html` built from these classes, in the scratchpad, not committed): light and dark at 320, 390 and 1024 px, reduced motion on: **0 horizontal overflow, 0 axe violations** (`wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`), 0 interactive targets under 44 px apart from inline links in a paragraph. I looked at the 390 px Guide screenshot (header, hero, toc, progress, a step with code and Careful, decided step, danger callout, footer).

## 6. Not verified, and open items

- The test pages carry sample text, not the real 181 links or 27 steps. Long-page performance and the sticky left list with all 11 groups are not measured. Quinn checks the real pages (axe, 320 px, 200 % text, keyboard).
- Fonts load from `/assets/fonts/` only on the real site; the test server symlinked them.
- Real-device checks: Safari blur on the sticky header, `:has()` (not needed for meaning), Done checkbox on iPhone.
- `.chip--notyet` uses a `clock` icon, `.chip--live` a `check-circle`: Juno inlines the Heroicons.
- Tokens added here (`--hl-fog`, `--hl-slate-line`, `--header-*`, `--hero-wash`, `--pill-*`, `--footer-*`) exist only in `pages.css`.

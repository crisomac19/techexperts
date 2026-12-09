# Visual spec: Find pros nearby (v2.2, card P6)

Owner: Sable. Files: `site/app/css/pros.css` (new; Juno links it after `board.css`), two tokens added to `site/app/css/tokens.css`, checks added to `docs/design/visual/css/check-app.mjs`. Inputs: `docs/design/flows/find-a-pro.md` (Wren, draft being reconciled with the ADR), `docs/adr/0006-find-pros-nearby.md` §2 to §5, `docs/design/visual/job-board.md` (sheets, footer, chips, dimmed buttons), Google's Places policies page (read 2026-12-09).

Load order on B4, B11 and G1: `tokens.css`, `app.css`, `board.css`, `pros.css`. Add `/app/css/pros.css` to the service worker precache next to `board.css`. Nothing here needs an inline `style` attribute (the main site CSP forbids them).

**Copy.** Strings in the recipes are placeholders that follow the ADR where it fixes wording (the rating line, "View on Google Maps", the honest note's last line, the offline pro line, `place_gone`). Wren's reconciled spec wins on every string, **except** the Google attribution, which is Google's text and fixed (section 4). Where my recipe differs from Wren's draft, section 2 says why.

## 1. Tokens added

| Token | Light | Dark | Use |
|---|---|---|---|
| `--gm-attr-text` | `#1F1F1F` (`--google-light-text`) | `#FFFFFF` (`--hl-white`) | Colour of the "Google Maps" attribution. Deliberately not `--color-text`: Google allows only black `#1F1F1F`, gray `#5E5E5E` or white |

It is in the `:root` block and in both dark blocks (the parity check passes). Everything else reuses existing tokens. **No glass is added**: B11 and B12 are solid content, B8 and G6 are the existing `.sheet` with its pinned `.sheet__footer`, so the Reduce Transparency and `backdrop-filter` fallbacks in `board.css` already cover them.

## 2. Decisions, and where I differ from Wren's draft

| # | Decision | Why |
|---|---|---|
| 1 | **No star icon or glyph.** The rating is text: `4.7 on Google · 213 reviews` (ADR §5.4). No colour, no weight change, no badge | The brief and `content-integrity`: Google's rating, not ours, and nothing that reads as a score |
| 2 | **All Google content sits in one `.gm-panel`**: bordered (1 px, 3:1), with a header strip holding the attribution. The note, the heading, "Saved by" and the Hearthlist buttons are outside it or beneath it | Google: attribution near the top or bottom, in the same visual container, content visually distinct. ADR §5.3: Hearthlist copy never sits inside |
| 3 | **Attribution at the top of the panel, repeated at the bottom of the results panel.** Not on every card | Google: near the top or bottom of the content. Ten cards make a long panel; a footer keeps one in view at the end. Per-card logos would multiply the 10 dp clear space ten times. Open item 1 for Vera |
| 4 | **The attribution stands alone as exactly "Google Maps".** Wren's "Results from Google Maps" and "Contact details from Google Maps" lose their lead words | The mark must be unaltered and unlabelled by us. The heading and the honest note already say these are Google listings |
| 5 | **The saved-pro card heading is a constant `h2` "Saved pro"; the business name is an `h3` inside the Google panel.** Wren drafted `h2` "Pro: {name}" | ADR §3: no name is stored, so loading, offline, `place_gone` and error states have no name. A constant heading gives focus a target in every state and avoids the heading changing after load |
| 6 | **Offline shows no name and no Call.** "Pro saved. Connect to see their details." | ADR §3 (Wren's draft assumed a cached name). Wren's reconciled spec decides the exact words |
| 7 | **The saved pro card may show the Google rating line.** Same component as the result card | It is fetched live per view now (ADR §3), so it is not stale. Optional: Wren decides; delete one `<p>` to drop it |
| 8 | **"Saved to this job" uses a `bookmark` icon, no fill, no edge, text colour.** Not a check mark, not green, not a filled pill | A tick beside a business reads as approval (Wren §17 and ADR §5.6). A filled pill looked like a dimmed Save button |
| 9 | **Business names are never clamped.** They wrap (`overflow-wrap: anywhere`) | HIG: minimise truncation; Wren's two-line clamp hides information |
| 10 | **Text button is hidden by CSS** (`.pro__text` shows in `(any-pointer: coarse)`), not by script | No JS needed; Juno still omits it when there is no phone |
| 11 | **Area line** (`shortFormattedAddress`, ADR output `area`) is shown, muted, under the name | The ADR returns it; it tells two same-named businesses apart (Wren Q5). Omit the `<p>` when missing |

## 3. Meaning of colour here

Neutral and teal only. The primary (teal, mint in dark) is **Save to this job** and **Search**. Red is the error text and **Remove pro** (as Leave household). Blue never appears. No Honey, Coral or Terracotta. The rating is `--color-text-muted`, never coloured.

## 4. Google Maps attribution

### 4.1 Sources (read 2026-12-09)

[Places API policies and attributions, "Google Maps attribution requirements"](https://developers.google.com/maps/documentation/places/web-service/policies#attributions) (page says last updated 2026-11-19 UTC). Read through Firecrawl; `developers.google.com` is not reachable from the agent network.

- Without a Google Map you "must include the Google logo, adhering to the provided style guidelines". Attribution "should take the form of the Google Maps logo whenever possible".
- **Text fallback:** "If the size of your interface does not support using the Google Maps logo, you can spell out **Google Maps** in text."
- **Text rules.** Don't change the capitalisation, don't wrap it onto lines, don't localise it, and set `translate="no"`. Font Roboto (loading optional), fallback any sans-serif already in the product; normal style; weight 400; colour white, black `#1F1F1F` or gray `#5E5E5E` at 4.5:1 or better on the background; size 12 to 16 sp; normal letter spacing.
- **Logo rules.** Official files only; don't modify; keep the aspect ratio. Use the **outlined** logo on a busy background (map, image) and the **non-outlined** logo on a plain background (solid colour, subtle gradient). Height **16 to 19 dp**. Clear space **10 dp left, right and top, 5 dp bottom**. Accessible contrast with the background. An accessibility label with the text **Google Maps**.
- **Placement.** Near the top or bottom of the content and within the same visual container (beside it for a single line). Google content must be visually distinct from other content (border, background, shadow or whitespace). Never remove, hide, obscure or modify it. Don't attribute Google content with non-Google content.
- **Third-party providers.** If a place carries `attributions`, show them next to the Google Maps mark (ADR §5.2).
- Reviews and ratings: tell people Google doesn't verify reviews (recommended). We show no review text, so no author attribution is needed.

### 4.2 Recommendation: ship the text attribution now, swap to the logo before real households

**What the CSS ships with: the text "Google Maps".** Why:
1. Google lists it as an allowed form, with exact styling rules, and it needs no asset, no cache entry and no CSP change.
2. **I could not obtain the official logo files here.** The asset zip is `https://developers.google.com/static/maps/documentation/images/Google_Maps_Attribution_Assets.zip` (linked under "Download Google Maps logos" on the policies page). The agent network answers 403 for that host and Firecrawl cannot return a zip. I did not draw or approximate the logo: Google forbids any modification, and an imitation would be exactly that.
3. It is the simpler path, as you asked.

**The honest caveat.** Google's wording prefers the logo ("whenever possible") and allows text where the interface cannot carry the logo. A strict reader can say our panel header can carry an 18 px logo. So: text is fine while the feature runs only for test accounts (ADR owner decision 3 already keeps real households off until the Terms and Privacy Policy exist). **Before a real household uses it, swap to the logo** (4.4). Open item 1 asks Vera and the owner to confirm this reading.

### 4.3 The text attribution (shipped)

```html
<span class="gm-attr" translate="no">Google Maps</span>
```
`.gm-attr`: Inter 400 (Roboto is optional; Inter is the allowed fallback, so no Google Fonts host is added), 0.875rem (14 px; it scales with text size like Google's sp), normal style and spacing, `white-space: nowrap`, colour `--gm-attr-text`. Contrast 14.14 on the panel header and 16.48 on a card in light; 16.75 and 11.50 in dark.

### 4.4 The logo (swap-in, unverified until the files are in the repo)

Steps for Juno or the owner (any machine with normal internet access):
1. Download the zip above. Read the licence text in it, if any.
2. Pick the **non-outlined** variants: the panel header is a plain solid fill. One for light surfaces, one for dark. If the zip has no dark-surface variant, keep the text attribution in dark mode (hide the logo in dark by CSS) rather than recolouring the logo.
3. Save them **unmodified** as `site/app/img/google-maps-light.svg` and `site/app/img/google-maps-dark.svg` (names are mine; the zip's file names are not verified). The CSP already allows `img-src 'self'`; add both to the service worker precache.
4. Replace the text span with this (the three pieces are all in `pros.css` already):
```html
<span class="gm-attr gm-attr--logo">
  <img class="gm-attr__img gm-attr__img--light" src="/app/img/google-maps-light.svg" alt="Google Maps" width="NN" height="18">
  <img class="gm-attr__img gm-attr__img--dark"  src="/app/img/google-maps-dark.svg"  alt="Google Maps" width="NN" height="18">
  <span class="gm-attr__fallback gm-attr" translate="no">Google Maps</span>
</span>
```
`NN` is the file's own width at 18 px high (keep the aspect ratio). CSS shows the light image by default and the dark one under `prefers-color-scheme: dark` **and** under the Settings override `data-theme="dark"`; `display: none` removes the hidden image from the accessibility tree, so the label is announced once. The fallback span shows only under **forced colors**, where an image keeps its own colours and can vanish on `Canvas`.
5. Height is a fixed **18 px** (inside 16 to 19), never `rem`: Google specifies dp, which does not scale with text. The header gets `padding: 10px 10px 5px` automatically (`:has(.gm-attr--logo)`), which is the required clear space.
6. Run `node docs/design/visual/css/check-app.mjs`; it checks the height range, the clear space and the light and dark image rules.
7. Contrast of the logo itself cannot be computed until the files are here: measure the logo's lightest and darkest pixels against `--color-surface-sunken` (a 3:1 minimum for an image of text is not defined, so use 4.5:1 to be safe) and record it in section 8.

## 5. Class reference and markup recipes (for Juno)

Icons are Heroicons v2 outline 24 (MIT), inline, `class="icon"`, `aria-hidden="true"`. Existing in `dom.mjs`: `arrow-top-right-on-square`, `information-circle`, `exclamation-triangle`, `exclamation-circle`, `check-circle`, `offline`, `refresh`, `wrench-screwdriver`, `x-mark`. **Add these five** (path data copied from the Heroicons repo, `src/24/outline/`, on 2026-12-09; they use the repo's current uppercase path style, which renders the same):

| Name | `d` |
|---|---|
| `phone` | `M2.25 6.75C2.25 15.0343 8.96573 21.75 17.25 21.75H19.5C20.7426 21.75 21.75 20.7426 21.75 19.5V18.1284C21.75 17.6121 21.3987 17.1622 20.8979 17.037L16.4747 15.9312C16.0355 15.8214 15.5734 15.9855 15.3018 16.3476L14.3316 17.6412C14.05 18.0166 13.563 18.1827 13.1223 18.0212C9.81539 16.8098 7.19015 14.1846 5.97876 10.8777C5.81734 10.437 5.98336 9.94998 6.3588 9.6684L7.65242 8.69818C8.01453 8.4266 8.17861 7.96445 8.06883 7.52533L6.96304 3.10215C6.83783 2.60133 6.38785 2.25 5.87163 2.25H4.5C3.25736 2.25 2.25 3.25736 2.25 4.5V6.75Z` |
| `chat-bubble-left` | `M2.25 12.7593C2.25 14.3604 3.37341 15.754 4.95746 15.987C6.04357 16.1467 7.14151 16.27 8.25 16.3556V21L12.326 16.924C12.6017 16.6483 12.9738 16.4919 13.3635 16.481C15.2869 16.4274 17.1821 16.2606 19.0425 15.9871C20.6266 15.7542 21.75 14.3606 21.75 12.7595V6.74056C21.75 5.13946 20.6266 3.74583 19.0425 3.51293C16.744 3.17501 14.3926 3 12.0003 3C9.60776 3 7.25612 3.17504 4.95747 3.51302C3.37342 3.74593 2.25 5.13956 2.25 6.74064V12.7593Z` |
| `globe-alt` | `M12 21C16.1926 21 19.7156 18.1332 20.7157 14.2529M12 21C7.80742 21 4.28442 18.1332 3.2843 14.2529M12 21C14.4853 21 16.5 16.9706 16.5 12C16.5 7.02944 14.4853 3 12 3M12 21C9.51472 21 7.5 16.9706 7.5 12C7.5 7.02944 9.51472 3 12 3M12 3C15.3652 3 18.299 4.84694 19.8431 7.58245M12 3C8.63481 3 5.70099 4.84694 4.15692 7.58245M19.8431 7.58245C17.7397 9.40039 14.9983 10.5 12 10.5C9.00172 10.5 6.26027 9.40039 4.15692 7.58245M19.8431 7.58245C20.5797 8.88743 21 10.3946 21 12C21 12.778 20.9013 13.5329 20.7157 14.2529M20.7157 14.2529C18.1334 15.6847 15.1619 16.5 12 16.5C8.8381 16.5 5.86662 15.6847 3.2843 14.2529M3.2843 14.2529C3.09871 13.5329 3 12.778 3 12C3 10.3946 3.42032 8.88743 4.15692 7.58245` |
| `bookmark` | `M17.5933 3.32241C18.6939 3.45014 19.5 4.399 19.5 5.50699V21L12 17.25L4.5 21V5.50699C4.5 4.399 5.30608 3.45014 6.40668 3.32241C8.24156 3.10947 10.108 3 12 3C13.892 3 15.7584 3.10947 17.5933 3.32241Z` |
| `magnifying-glass` | `M21 21L15.8033 15.8033M15.8033 15.8033C17.1605 14.4461 18 12.5711 18 10.5C18 6.35786 14.6421 3 10.5 3C6.35786 3 3 6.35786 3 10.5C3 14.6421 6.35786 18 10.5 18C12.5711 18 14.4461 17.1605 15.8033 15.8033Z` |
| `trash` | already used by Leave household in the job board; reuse it for Remove pro |

### 5.1 B8 Needs a pro (sheet, changed)

```html
<dialog class="sheet" aria-labelledby="np-t">
  <div class="sheet__handle"></div>
  <div class="sheet__bar"><button class="btn btn--quiet btn--compact sheet__cancel" type="button">Close</button><h2 class="sheet__title" id="np-t">Needs a pro</h2></div>
  <p class="sheet__body">Mark this job as Needs a pro, then look up local businesses on Google. You choose who to call. Hearthlist doesn't book anyone for you.</p>
  <button class="btn btn--quiet btn--compact sheet__alt" type="button">Only mark it</button>
  <!-- offline: aria-disabled="true" data-offline aria-describedby="…" and a sibling <p class="btn__why" id="…">Back online to change this job.</p> -->
  <div class="sheet__footer">
    <button class="btn btn--primary sheet__save" type="button">Mark and find pros</button>
    <!-- offline: aria-disabled data-offline + <p class="btn__why">Back online to search.</p> -->
  </div>
</dialog>
```
The primary is in the pinned footer (v2.1 recipe in `job-board.md` §4; the footer is the dialog's **last direct child**). **Only mark it** is a quiet, centred text button in the body, 44 px, so the two never look like equal choices. Busy: `aria-busy="true"` and label "Marking…" on the tapped button; the other is `aria-disabled`.

**B4 card (E1)**, replaces the "Waiting for a pro" card:
```html
<section class="card needs-pro" aria-labelledby="np-h">
  <h2 class="card__title" id="np-h">Needs a pro</h2>
  <p class="needs-pro__text">Look up local businesses on Google, then call or text them yourself. Hearthlist doesn't book anyone for you. This job stays on the board until someone takes it on or marks it done.</p>
  <a class="btn btn--primary needs-pro__go" href="/app/job/pros/?id=…">Find pros nearby</a>
</section>
```

### 5.2 B11 Find pros (page)

`main.page.stack` as the other pages, back link in the nav bar (`a.navbar__action`, "‹ {job title}"), tab bar showing, no Add job button. Order inside `main`:

1. `h1.page__title[tabindex=-1]` "Find pros".
2. Offline or update banner (`.banner--offline.banner--sticky`, `.banner--updating`) as on the board.
3. Safety note, only for the five Safety first categories: `<div class="banner pros-note" role="note"><svg class="icon">information-circle</svg><div class="banner__body"><p>If this is an emergency, call 911 …</p></div></div>`.
4. `<p class="visually-hidden" role="status" aria-live="polite" id="pros-status"></p>` (the polite announcements).
5. **One of** the ZIP ask, or the form.
6. The honest note (only when results are showing), then the results region.

**ZIP ask (P1)**
```html
<section class="card zip-ask" aria-labelledby="za-h">
  <h2 class="card__title" id="za-h">Where should we look?</h2>
  <p class="zip-ask__text">Add the ZIP code for your home. …</p>
  <div class="field">                    <!-- add field--invalid to show the error -->
    <label class="field__label" for="zip">ZIP code</label>
    <input class="field__input field__input--zip" id="zip" type="text" inputmode="numeric" autocomplete="postal-code" maxlength="10" placeholder="12345" aria-describedby="zip-h zip-e">
    <p class="field__hint" id="zip-h">5 digits. Everyone in your household can see and change it.</p>
    <p class="field__error" id="zip-e" role="alert"><svg class="icon">exclamation-triangle</svg><span>Use 5 digits, like 12345.</span></p>
  </div>
  <button class="btn btn--primary" type="button">Save ZIP code and search</button>
</section>
```
Busy: `aria-busy="true"`, "Saving…". Offline: `aria-disabled data-offline` plus `.btn__why` "Back online to save." `.field__input--zip` is capped at 12 rem and spaced; set `aria-invalid="true"` with `field--invalid`.

**Search form** (`form.card.pros-form`, `novalidate`)
```html
<form class="card pros-form" novalidate>
  <p class="zip-line"><span class="zip-line__text">Searching near <span class="zip-line__zip">94110</span></span>
    <button class="btn btn--quiet btn--compact" type="button" aria-label="Change ZIP code">Change</button></p>
  <div class="field"><label class="field__label" for="trade">Trade</label>
    <select class="field__input" id="trade" aria-describedby="trade-h">…</select>
    <p class="field__hint" id="trade-h">Picked from the job's category. Change it if it's not right.</p></div>
  <div class="field"><label class="field__label" for="words">Search words (optional)</label>
    <input class="field__input" id="words" maxlength="60" aria-describedby="words-h">
    <p class="field__hint" id="words-h">For example: water heater, emergency. Sent to Google with the search. Please don't add names or addresses.</p></div>
  <button class="btn btn--primary" type="submit">Search</button>   <!-- "Search again" once results show -->
</form>
```
Inline ZIP change replaces `.zip-line` with `form.zip-edit`: `.field` (ZIP, as above), `p.field__hint` "This changes it for everyone in your household.", `.zip-edit__actions` with `button.btn.btn--primary.btn--compact` Save and `button.btn.btn--quiet.btn--compact` Cancel. Offline Search: `aria-disabled="true" data-offline`, `.btn__why` "Back online to search."

**Honest note** (`.banner.pros-note[role=note]`, calm: sunken fill, hairline, grey bar, grey icon; never red, amber or blue):
```html
<div class="banner pros-note" role="note"><svg class="icon" aria-hidden="true">information-circle</svg>
  <div class="banner__body"><p>These are Google listings. Hearthlist hasn't checked these businesses.</p>
  <p>Before any work, ask for a quote and ask about licensing and insurance.</p>
  <p>Ratings come from Google Maps. Google doesn't verify reviews.</p></div></div>
```
It sits **above and outside** the Google panel. The last line is the ADR §5.4 line and covers Google's recommended review notice.

**Loading** (`aria-busy="true"` on the section; the status line speaks; the skeleton is `aria-hidden`):
```html
<section class="pros-results" aria-busy="true">
  <h2 class="pros-results__title">Finding pros near 94110…</h2>
  <ul class="pros-skeleton" aria-hidden="true">
    <li class="pros-skel"><span class="skeleton skeleton--title"></span><span class="skeleton skeleton--line-short"></span><span class="skeleton skeleton--line"></span>
      <div class="pros-skel__actions"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div></li>
    <!-- three of these -->
  </ul>
</section>
```
No Google panel and no attribution while loading: nothing from Google is on screen yet. Shimmer is off under Reduce Motion (`app.css`).

**Results**
```html
<section class="pros-results pros-results--in" aria-labelledby="res-h">
  <h2 class="pros-results__title" id="res-h" tabindex="-1">Plumber listings near 94110</h2>
  <div class="gm-panel">
    <div class="gm-panel__head">
      <span class="gm-attr" translate="no">Google Maps</span>
      <!-- only if Google returned attributions: -->
      <ul class="gm-third"><li><a class="link" href="…" target="_blank" rel="noopener noreferrer">Provider name</a></li></ul>   <!-- no link when provider_uri is missing: plain <li> text -->
    </div>
    <ul class="pros-list"> <li class="pro">…</li> … up to 10 … </ul>
    <div class="gm-panel__foot"><span class="gm-attr" translate="no">Google Maps</span> <!-- same third-party list again --></div>
  </div>
</section>
```
`pros-results--in` is added when new results render (200 ms cross-fade; 100 ms under Reduce Motion). Google's order, no numbering, no sort control, no badge.

**Empty, error, rate-limited, paused, not set up, updating** (no Google content, no attribution, no panel):
```html
<section class="card pros-state" role="group" aria-labelledby="st-h">
  <span class="status-icon status-icon--error"><svg class="icon">exclamation-triangle</svg></span>   <!-- error: --error; everything else: default (info) -->
  <h2 class="card__title pros-state__title" id="st-h" role="alert">Couldn't search</h2>              <!-- role=alert once, on the title; the empty state has none -->
  <p class="pros-state__text">Check your connection and try again.</p>
  <button class="btn btn--secondary" type="button">Try again</button>
</section>
```
| State | Icon and tone | Button |
|---|---|---|
| No results | `magnifying-glass`, info, no `role=alert` | none (the form is above) |
| Generic error (`upstream_error`, timeout, network) | `exclamation-triangle`, `status-icon--error` | Try again |
| `rate_limited` | `clock`, info; show the wait from `retry_after_seconds` in words | Try again |
| `unavailable` (paused) and `not_configured` | `information-circle`, info | Back to the job (`a.btn.btn--secondary`) |
| U1 updating | the existing `.updating` card | Try again |
Red is used only for a real failure, never for "paused" or "rate limited".

### 5.3 The result card (`li.pro`)

```html
<li class="pro">
  <h3 class="pro__name">Example Plumbing 1</h3>
  <p class="pro__area">Mission District, San Francisco</p>             <!-- omit if missing -->
  <p class="pro__rating">4.7 on Google · 213 reviews</p>              <!-- missing: "No Google rating yet." Screen reader: one sentence, see below -->
  <a class="link pro__reviews" href="{maps_url}" target="_blank" rel="noopener noreferrer"
     aria-label="View on Google Maps: Example Plumbing 1, opens in a new tab">View on Google Maps <svg class="icon">arrow-top-right-on-square</svg></a>
  <p class="pro__phone"><span class="pro__phone-part">(415)</span> <span class="pro__phone-part">555-0100</span></p>   <!-- none: <p class="pro__phone pro__phone--none">No phone number listed.</p> -->
  <div class="pro__actions">
    <a class="btn btn--secondary btn--compact" href="tel:+14155550100" aria-label="Call: Example Plumbing 1"><svg class="icon pro__ic-lead">phone</svg>Call</a>
    <a class="btn btn--secondary btn--compact pro__text" href="sms:+14155550100" aria-label="Text: Example Plumbing 1"><svg class="icon pro__ic-lead">chat-bubble-left</svg>Text</a>
    <a class="btn btn--secondary btn--compact" href="{website}" target="_blank" rel="noopener noreferrer" aria-label="Website: Example Plumbing 1, opens in a new tab"><svg class="icon pro__ic-lead">globe-alt</svg>Website <svg class="icon pro__ic-ext">arrow-top-right-on-square</svg></a>
  </div>
  <button class="btn btn--primary pro__save" type="button" aria-label="Save to this job: Example Plumbing 1">Save to this job</button>
</li>
```
- **Order is fixed**: name, area, rating, reviews link, phone, actions, Save. Omit a part when Google gave nothing; never show a placeholder dash.
- Split the phone display string at its first space into the two `.pro__phone-part` spans, so "(415) 555-0100" wraps as "(415)" and "555-0100" and never at the hyphen. No space: one span.
- Screen reader rating: visible text `aria-hidden="true"` plus `<span class="visually-hidden">Google rating 4.7 out of 5, 213 reviews.</span>` (Wren §7.2).
- **Text** is in the DOM only when there is a phone; CSS hides it on pointer-only devices. No `sms:` body.
- **Saved** (she came from Change pro and this is the saved business): replace the button with `<p class="pro__saved"><svg class="icon">bookmark</svg>Saved to this job</p>`. It is text, not a control.
- **Save busy:** `aria-busy="true"`, "Saving…", repeat taps ignored. **Save error:** append `<p class="pro__error" role="alert"><svg class="icon">exclamation-triangle</svg><span>Couldn't save this pro. Check your connection and try again.</span></p>`; the button stays. **Offline:** `aria-disabled="true" data-offline` and `<p class="btn__why">Back online to save this pro.</p>` right after it.
- Pressed, focus and hover come from `.btn` and `.link`. Call, Text and Website have no disabled state (Call works offline; the browser handles a failed tab).
- Container queries (not media queries) shrink the action row at large text: below 10 rem of card width the leading icons go (`.pro__ic-lead`), below 6.5 rem the arrow goes (`.pro__ic-ext`). The accessible names do not change.

### 5.4 B12 the saved pro (on B4)

```html
<section class="card pro-card" aria-labelledby="pro-h">
  <h2 class="card__title" id="pro-h" tabindex="-1">Saved pro</h2>
  <!-- ONE of: loaded panel, or a state block (below) -->
  <div class="gm-panel">
    <div class="gm-panel__head"><span class="gm-attr" translate="no">Google Maps</span><!-- + .gm-third if any --></div>
    <div class="gm-panel__body">
      <h3 class="pro__name">…</h3> <p class="pro__area">…</p> <p class="pro__rating">…</p> <p class="pro__phone">…</p>
      <div class="pro__actions">Call, Text, Website exactly as 5.3</div>
      <a class="link pro__reviews" …>View on Google Maps …</a>
    </div>
  </div>
  <p class="pro-card__meta">Saved by Sam, Dec 9</p>
  <p class="pro-card__honest">From Google. Hearthlist hasn't checked this business.</p>
  <div class="pro-card__manage">     <!-- only while the job is active; absent on Done and Checked -->
    <div class="pro-card__act"><button class="btn btn--quiet btn--compact" type="button" aria-label="Change pro for this job">Change pro</button></div>
    <div class="pro-card__act"><button class="btn btn--quiet btn--compact btn--critical" type="button" aria-label="Remove pro from this job"><svg class="icon">trash</svg>Remove pro</button></div>
  </div>
</section>
```
**State blocks** replace the panel (no Google content, so no attribution and no panel):
```html
<div class="pro-card__state" role="status" aria-busy="true">      <!-- loading -->
  <div class="pro-card__state-body"><span class="skeleton skeleton--title"></span><span class="skeleton skeleton--line"></span><p>Loading contact details…</p></div></div>

<div class="pro-card__state"><svg class="icon">information-circle</svg>     <!-- offline, place_gone, rate_limited, unavailable: same shell, other words -->
  <div class="pro-card__state-body"><p>Pro saved. Connect to see their details.</p></div></div>

<div class="pro-card__state pro-card__state--error" role="alert"><svg class="icon">exclamation-triangle</svg>     <!-- upstream error or timeout -->
  <div class="pro-card__state-body"><p>Couldn't load contact details. Check your connection and try again.</p>
  <button class="btn btn--secondary btn--compact" type="button">Try again</button></div></div>
```
| State | Block | Heading | Manage row |
|---|---|---|---|
| Loading | skeleton + "Loading contact details…" | Saved pro | Change and Remove shown, enabled (they need the network but the click can wait) |
| Loaded | the panel | Saved pro | as above |
| **Offline** | "Pro saved. Connect to see their details." (ADR §3) | Saved pro | Both dimmed: `aria-disabled="true" data-offline`, wrap each in `.pro-card__act` with a `<p class="btn__why">` ("Back online to change the pro." and "Back online to remove the pro.") |
| Failed (502, 504, 500) | error block with Try again | Saved pro | enabled |
| `place_gone` (410) | "This business isn't on Google Maps any more." | Saved pro | **enabled**; Remove pro is how she resolves it. Optionally make Change pro `.btn--secondary.btn--compact` here |
| `rate_limited` | "Too many looks at saved pros right now. Try again later." (Wren to word) | Saved pro | enabled |
| `unavailable` | "Finding pros is paused. Try again tomorrow." (ADR §2 table) | Saved pro | enabled |
| Job Done or Checked | any of the above | Saved pro | none |
The "Saved by" and honest lines show in every state. **Remove** has no alert (Wren §8.3); the Undo toast is the existing `.toast` with `.toast__action`.

### 5.5 G5 and G6, the Household ZIP row and its sheet

**G5** (a `section.card` in G1, last section above Leave household):
```html
<section class="card zip-card" aria-labelledby="g5-h">
  <h2 class="card__title" id="g5-h">Pro search area</h2>
  <div class="zip-card__row">
    <div class="zip-card__main"><span class="zip-card__label">ZIP code</span><span class="zip__value">33701</span></div>
    <button class="btn btn--secondary btn--compact" type="button" aria-label="Edit ZIP code">Edit</button>
  </div>
  <p class="zip-card__hint">Used only to look up local businesses. Everyone in the household can change it.</p>
</section>
```
Empty: add `zip-card--empty`, drop `.zip-card__main`, put `<p class="zip-card__hint">Not set yet. Add your ZIP code so Hearthlist can search for businesses near you.</p>` **before** the row, and the button reads **Add ZIP code** (no `aria-label` needed). Offline: the button is `aria-disabled="true" data-offline` with a `.btn__why` "Back online to change the ZIP code." after the row. Loading is part of G1's skeleton.

**G6** (sheet; the primary is the pinned footer, v2.1):
```html
<dialog class="sheet" aria-labelledby="g6-t">
  <div class="sheet__handle"></div>
  <div class="sheet__bar"><button class="btn btn--quiet btn--compact sheet__cancel" type="button">Cancel</button><h2 class="sheet__title" id="g6-t">ZIP code</h2></div>
  <form class="sheet__form" novalidate>
    <div class="field"><label class="field__label" for="g6-z">ZIP code</label>
      <input class="field__input field__input--zip" id="g6-z" type="text" inputmode="numeric" autocomplete="postal-code" maxlength="10" aria-describedby="g6-h g6-e">
      <p class="field__hint" id="g6-h">5 digits. Hearthlist uses it to search Google for businesses near you. It never asks for your street address or your location.</p>
      <p class="field__error" id="g6-e" role="alert">…</p></div>
    <button class="btn btn--quiet btn--compact btn--critical sheet__remove" type="button">Remove ZIP code</button>   <!-- only when a ZIP is set; no alert -->
  </form>
  <div class="sheet__footer"><button class="btn btn--primary sheet__save" type="submit">Save</button></div>
</dialog>
```
The footer button may sit outside the `<form>`: set `form="g6-form"` on it or handle Enter in the field as in the other sheets. Errors, busy and offline follow the Add and Name sheets.

## 6. States summary

| Component | Default | Hover (pointer) | Pressed | Focus | Disabled | Loading | Error |
|---|---|---|---|---|---|---|---|
| Result card | solid on the panel | none | n/a | rings on its controls | n/a | `.pros-skel` | `.pro__error` under Save |
| Call, Text, Website | outline `.btn--secondary` | per `.btn` | 98 % | 2 px ring | n/a (not rendered when unavailable) | n/a | n/a |
| Save to this job | `.btn--primary` | per `.btn` | 98 % | ring | dimmed, dashed, reason line | `aria-busy`, "Saving…" | inline error |
| Saved to this job | text + bookmark | none | none | none (not a control) | n/a | n/a | n/a |
| View on Google Maps | `.link` | thicker underline | n/a | ring | n/a | n/a | n/a |
| Google panel | 1 px border | none | none | n/a | n/a | not shown | not shown |
| Saved-pro card | panel + meta | none | none | n/a | Change, Remove dimmed offline | state block | state block |
| ZIP field | `.field__input` | none | n/a | 2 px ring | n/a | n/a | `.field--invalid` |
| Honest note | calm block | none | none | n/a | n/a | n/a | n/a |

Light and dark exist for every row through tokens.

## 7. Reduce Transparency, Increase Contrast, forced colors, text size

| Setting | What happens |
|---|---|
| **Reduce Transparency** | B11 and B12 have no glass, so nothing changes. B8 and G6 are `.sheet` with `.sheet__footer`: opaque, no blur (rules already in `board.css`) |
| **Increase Contrast** | `.gm-panel` gets a 2 px `--color-text` edge; its header, footer and the row dividers go to solid `--color-text`; the note and state blocks get a 2 px inset edge; the Call, Text and Website buttons get 2 px borders. The attribution text is already 14:1 |
| **Forced colors** | Panel, note, state blocks and skeleton get a real `CanvasText` border; the attribution takes `CanvasText`; if the logo is in use it is hidden and the text fallback shows; buttons use `ButtonText` borders; focus uses `Highlight` (app.css) |
| **Reduce Motion** | Results cross-fade in 100 ms (no 200 ms); shimmer is already off; no other motion on these screens |
| **Dark mode** | Tokens only. Google text is white; the panel header is `--color-surface-sunken` (Dark Blue) so white on it is 16.75:1 |
| **320 px at 200 % text** | Buttons stack one per row (`flex: 1 1 6.5rem`); the saved-pro card trims its side padding to 16 px so the nested panel keeps "Google Maps" on one line; container queries drop icons; names, areas and numbers wrap; the phone wraps only at its space |

## 8. Contrast (WCAG 2.2 AA)

`node docs/design/visual/css/check-app.mjs` now runs **401 checks, 401 pass, 0 fail** (was 305; 96 added for this card). Added: Google's allowed colours for `--gm-attr-text`, every text, icon, border and focus pair on these screens (light and dark), glass text on B8 and G6 over the 11 worst-case backdrops, structural rules in `pros.css` (target sizes, Google's text and logo specification, the border, solid-not-glass, the system-setting blocks), and the colour-literal audit now covers `pros.css` (0 literals). I mutated the file twice (a 32 px reviews link, weight 500 on the attribution) and the check failed both times.

Lowest results: "Google Maps" attribution 11.50 (dark, on a card) and 14.14 (light, on the panel header); third-party link on the header 4.90 light; muted rating and area text on a card 5.83 light, 7.09 dark; Remove ZIP code on strong glass over the worst backdrop 4.76 light, 4.92 dark; failed-state icon on sunken 4.66 light (3:1 needed); panel border against the card 5.83 and 5.19; ZIP field border on glass 4.48 dark (3:1 needed).

**Target sizes** (static check plus the browser run): `.btn` 48 px, `.btn--compact` 44 px, selects and inputs 48 px, `.pro__reviews`, `.gm-third a`, `.zip-line`, `.zip-card__row` and `.pro__saved` at least 44 px.

**Browser check** (Chromium, a throwaway page with every state in this spec, not committed; the sheets rendered inline): 320, 390 and 1280 px, light and dark, 100 % and 200 % text (`html { font-size: 200% }`), plus Increase Contrast, forced colors and Reduce Motion at 390 px: **0 horizontal overflow, 0 controls under 44 px, 0 clipped children inside the Google panels, 0 axe violations** (`wcag2a` to `wcag22aa`). One real bug found and fixed on the way: at 320 px and 200 % the action row and the nested panel overflowed by 31 px (grid track sized to its widest button); fixed with `minmax(0, 1fr)`, the narrower saved-card padding and the container queries.

## 9. Not verified, open

1. **The logo.** Not obtained (4.2), so not drawn, not shipped. Text attribution is what the CSS and recipes ship. The exact zip file names, whether it has a dark-surface variant, its licence text and the logo's contrast are unverified. **Vera and the owner confirm** that text-only is acceptable for test accounts and that the logo goes in before real households.
2. **"Near the data".** Panel header plus panel footer, not per card (decision 3). Confirm.
3. **Real devices.** `prefers-reduced-transparency`, iOS Safari rendering, one-hand reach, and the `:has()` and container-query rules on older iOS (`:has()` needs Safari 15.4 and container queries Safari 16; without them the logo variant keeps its default padding and the buttons keep their icons, and long words still wrap through `overflow-wrap`).
4. **Screen readers** (VoiceOver, TalkBack): not run. Axe cannot judge the announcements in Wren §13.
5. **Phone wrapping** depends on Juno splitting the display string at its first space (5.3).
6. **The note's wording** and every string are Wren's to confirm against the reconciled flow. Google's recommended review notice is covered by the last line of the honest note (ADR §5.4).
7. **Place IDs and billing** are Theo's and Quinn's live check; nothing visual depends on them.

## Sources

- Google, [Places API policies and attributions](https://developers.google.com/maps/documentation/places/web-service/policies) (read 2026-12-09, page dated 2026-11-19 UTC): attribution, logo, text, placement, review notice.
- Google, [Google Maps attribution assets](https://developers.google.com/static/maps/documentation/images/Google_Maps_Attribution_Assets.zip): the official logo files (not fetched, see 4.2).
- Heroicons v2 (MIT), `src/24/outline/`, fetched 2026-12-09 from `github.com/tailwindlabs/heroicons`.
- `docs/adr/0006-find-pros-nearby.md` §2 to §5; `docs/design/flows/find-a-pro.md`; `docs/design/visual/job-board.md`; `knowledge/ui-designer-apple-liquid-glass/docs/` (materials: no glass in the content layer; HIG control sizes and Dynamic Type).

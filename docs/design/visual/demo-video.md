# Visual spec: landing page demo video frame

Owner: Sable. Files: `docs/design/video/{video.css,frame.html,card.html,caption.html}`. Storyboard and copy: Wren, `docs/design/flows/demo-video.md` (not written when this was drafted; captions and card text below are placeholders for layout tests only). Tokens: brand primitives from `docs/hearthlist-product-document.md` Part 3, same names as `site/app/css/tokens.css` (`--hl-*`), copied into `video.css` because `tokens.css` points at absolute `/assets/fonts/` URLs that do not resolve over `file://`. Fonts: `site/assets/fonts` (Inter, DM Serif Display) by relative path; no network at render time. All pages are static: no animation, no scripts beyond reading the query string, text set with `textContent`.

Render: Playwright chromium, viewport 1280x720, `deviceScaleFactor: 1`, `await page.evaluate(() => document.fonts.ready)` before the screenshot. Verified with all eight sample URLs below (fonts report loaded: Inter, DM Serif Display).

## 1. Geometry (pixels in the 1280x720 frame, origin top-left)

| Element | x | y | w | h | Notes |
|---|---|---|---|---|---|
| Frame / every page | 0 | 0 | 1280 | 720 | |
| Safe area | 64 | 64 | 1152 | 592 | Keep all text inside. Frame content that must not be cropped stays inside it. |
| **App slot (screen)** | **876** | **40** | **296** | **640** | 390x844 clip scaled by 0.759 (`scale=296:640`; aspect 0.4625 vs 0.4621, under 0.1% stretch). Screen corner radius 34. |
| Device edge | 866 | 30 | 316 | 660 | 10 px bezel in Dark Blue, 2 px hairline `rgb(255 255 255 / .28)`, radius 44, soft shadow. Plain rounded rectangle: no notch, camera or buttons, no Apple art. |
| **Caption band (with phone)** | **64** | **456** | **676** | **152** | Opaque Dark Blue panel, radius 16, 6 px sage-to-honey accent on its left edge. Text box inside: x 102 to 704 (left padding 38, right 32), vertically centered. |
| Caption band, wide (`?wide=1`) | 64 | 456 | 1152 | 152 | For shots without the phone. |
| Wordmark | 64 | 64 | 160 | 36 | "Hearthlist", DM Serif Display 36 px, white. |
| "Demo data" label | 64 | 644 | about 121 | 32 | Bottom-left, inside the safe area, bottom edge 676. |
| Warm hairline | 0 | 714 | 1280 | 6 | Brand gradient (decorative). Not inside the safe area. |

Slot placeholder: `frame.html` fills the slot with Light Gray and a hint. `frame.html?slot=clear` leaves the screen area transparent over the Dark Blue device fill, which is the right base to overlay the clip on (`ffmpeg overlay=876:40`).

## 2. Pages

### frame.html
Background `.bg` (Dark Blue to Deep Navy 135 degrees, soft Hearth Teal wash top right, soft Sage wash bottom left, warm gradient hairline at the bottom). Query: `?text=` previews a caption, `?slot=clear`, `?wide=1`, `?demo=0` (preview only; the final video always shows the label). With no `text` the band renders empty, which is the layout used for shots with no caption.

### card.html
Query: `title`, `sub`, `kicker`, `variant=open|chapter|close`, `cta` (close only), `demo=1`. Missing params remove their element.

| Variant | Layout | Use |
|---|---|---|
| `open` | Left aligned at x=64, vertically centered; wordmark top-left; kicker (Honey, Inter 600 20 px, uppercase, 0.12em tracking), title (DM Serif Display 76/1.08, max 1000 px wide), sub (Inter 400 30/1.4, Light Gray) | First card |
| `chapter` | Same, no wordmark. Kicker is optional ("Chapter 2" or omit) | Between scenes |
| `close` | Centered; wordmark centered at top; CTA wording shown as plain text in a white rounded plate (Dark Blue on White, Inter 600 26). Default CTA text: "Join the founding households" (the landing page button wording). Not a link and not a control. | Last card |

Title up to about 28 characters per line at 76 px, two lines max (balanced wrapping); sub one line, about 60 characters. `demo=1` adds the label (use it on the opening card and the poster; chapter and closing cards may omit it, the label is persistent on frame shots).

### caption.html
Transparent 1280x720. Query: `text`, `wide=1`. Renders only the band at the frame's band rectangle, including its opaque panel, so the PNG sits at 0:0 over any frame. Empty text renders a fully transparent image (checked: alpha 0 everywhere in the sample). Screenshot with `omitBackground: true`. Caption type: Inter 600 32/1.3, white. Capacity: two lines, about 70 characters in the narrow band (72 characters verified to fit; 125 does not). The page sets `body[data-overflow="true"]` when text does not fit: the render script must fail on that rather than ship a clipped caption (text is clipped, not ellipsized, so overflow is only detectable by this flag).

Example render script flow: `goto(.../caption.html?text=...)`, `fonts.ready`, assert `document.body.dataset.overflow === 'false'`, `screenshot({ omitBackground: true })`.

## 3. Assembly notes (ffmpeg)

- `ffmpeg -filters` lists `drawtext`, and a test with the default font exited 0, so drawtext exists here. Still prefer PNG captions: they use the real Inter from `site/assets/fonts` (drawtext would need a TTF/OTF path and gives different kerning) and wrap identically to this spec. I did not test drawtext with Inter. Also available: `overlay`, `scale`, `xfade` (ffmpeg 6.1.1).
- Clip into slot: `[clip]scale=296:640,format=yuva420p[app];[frame][app]overlay=876:40`, then overlay the caption PNG at `0:0` (enable by time with `enable='between(t,a,b)'`).
- Corner rounding: the screen radius is 34 px. A square-cornered clip overlaid at 876:40 pokes past the rounded screen at the four corners. Either record the clip with rounded corners, or apply a rounded alpha mask to the scaled clip (for example `geq` on the alpha plane, radius 34 at 296x640) before `overlay`. Open item for the assembler.
- Card to scene cross-fade: `xfade=transition=fade:duration=0.3`. Cards are otherwise static. No other transitions, zoom, pan or parallax.

## 4. Poster (1280x720)

The poster is `card.html?variant=open&demo=1` with the storyboard's opening title, sub and the kicker "Hearthlist" (example render: `card.html?variant=open&kicker=Hearthlist&title=The%20house%2C%20shared%20fairly&sub=A%20quick%20look%20at%20the%20household%20job%20board&demo=1`). No play glyph is drawn: the browser's `<video>` control supplies one, and a baked-in one would double up and could clash with it. Title and sub are final copy from Wren, not mine. Save as JPEG or WebP under 150 KB for the page (smooth gradient: use quality 85 and check for banding). Alt text belongs on the page, not the image: "Demo video: [title]. Demo data shown." The poster carries the "Demo data" label.

## 5. Contrast (WCAG 2.2 AA; measured)

Text colors against the worst-case pixel behind them (backgrounds rendered with the text hidden, minimum ratio over every pixel in the text box; rendered gradient, not an estimate):

| Text | Foreground | Background | Ratio | Needs |
|---|---|---|---|---|
| Caption | White | Dark Blue `#0F1E33` (opaque panel) | 16.75:1 | 4.5 |
| Opening title (76 px) | White | worst gradient pixel | 11.87:1 | 3 (large) |
| Opening sub (30 px) | Light Gray | worst gradient pixel | 12.66:1 | 4.5 |
| Kicker (20 px, 600) | Honey | worst gradient pixel | 9.36:1 | 4.5 |
| Wordmark (36 px) | White | worst gradient pixel | 15.80:1 | 3 |
| Closing title | White | worst gradient pixel | 10.40:1 | 3 |
| CTA plate text | Dark Blue | White | 16.75:1 | 4.5 |
| "Demo data" label (14 px, 600) | Honey | Dark Blue chip | 10.28:1 | 4.5 |

Captions never sit on the busy clip or gradient, only on the opaque panel, so contrast does not depend on the clip. The Honey on the label is on a solid chip, not on the gradient. Not covered: contrast inside the app clip itself (the app's own screens, checked by their own specs).

## 6. Motion, reduced motion, and accessibility

- Motion: cards cross-fade 300 ms (`xfade`); nothing else moves, no looping animation. The pages themselves are static, so `prefers-reduced-motion` has no effect on rendering. For the page's player: no autoplay with sound, controls visible, so the viewer can pause (WCAG 2.2.2).
- Captions are burned in for the sighted layout only as a convenience; the page still needs a real WebVTT track and a transcript (captions are not a substitute for accessible text, WCAG 1.2.2). Hand to Juno / Wren: `<track kind="captions">` from the same caption text.
- The "Demo data" label is persistent on frame shots and satisfies the content-integrity rule that mockups and sample data are labelled. Do not put real-looking names, counts or ratings in the clip as if real.
- Caption type 32 px at 1280 wide is about 2.5 percent of frame width, readable when the video is shown at 640 px wide (16 px equivalent).

## 7. Not done / open

- Rounded-corner masking of the clip (section 3) is a decision for the assembler.
- Card and caption text are placeholders; Wren's storyboard sets the words.
- Dark-only look chosen so the light app screen stands out; if the owner wants the light hero gradient look instead, only `.bg` and text colors change.

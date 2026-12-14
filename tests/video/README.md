# Demo video scripts (card V3, Quinn)

Records and assembles the landing-page tour (`demo.mp4`, `poster.jpg`, `chapters.vtt`, `contact.png`). Spec: `docs/design/flows/demo-video.md` (Wren), `docs/design/visual/demo-video.md` (Sable), `docs/decisions.md` D37. All data is invented; dummy keys only; the Places mock serves its `demo` fixture set (3 "Example Plumbing" businesses, no rating, no review count).

## Re-run (about 5 minutes)

```
export QA_SCRATCH=<scratch dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers
node tests/local/run.mjs main                 # shell 1: mocks + netlify dev on :8888 (needs dl.deno.land); leave running
node tests/video/assets.mjs  $QA_SCRATCH/demo-video   # captions, cards, phone frames, screen mask (Sable's pages, local files)
node tests/video/record.mjs  $QA_SCRATCH/demo-video   # Jessica's phone, one continuous recording; Ryan acts over HTTP, off camera
node tests/video/assemble.mjs $QA_SCRATCH/demo-video  # ffmpeg: demo.mp4, poster.jpg, chapters.vtt, contact.png (about 95 s)
node tests/video/verify.mjs  $QA_SCRATCH/demo-video   # file checks + boundaries.png (start/end frame of every phone shot)
# then stop shell 1 (Ctrl-C). Use a fresh runner for each record run? Not needed: users are unique per run.
```

`storyboard.mjs` holds the shots, durations and captions (change wording there and in the storyboard together). Edit nothing under `docs/design/video/`; re-run `assets.mjs` after Sable changes it.

## How it works
- **record.mjs**: Chromium 390x844, `isMobile`, light mode, reduced motion off, `serviceWorkers: block`, `bypassCSP` (only so the recorder can inject its own CSS). Frames come from the CDP screencast (JPEG, 390x844 CSS px; Chromium delivers CSS-pixel frames whatever the device scale factor) with exact timestamps. The tap ring (`docs/design/video/tap-ring.css`) and a blur over the invite **Link** value are injected into the recorded context only. The clock is fixed with `clock.setFixedTime` to 9:41 a.m. New York time on the day of the run (the photo captions use the mock server's real date, so a different date would contradict them). Each shot is padded to its storyboard length, and at the start and end of every shot the DOM text is scanned for `localhost`, `@`, `example.com`, tokens, keys, `undefined`, `error`, and for the Link blur; any hit fails the run. Results go in `marks.json` (`domScan`).
- **assemble.mjs**: phone clip scaled to 296x640 with rounded corners (r 34) at x=876,y=40 over `frames/chapter-N.png`; caption PNG at 0:0; fridge stills and cards full frame. Shots keep their storyboard length (a shot recorded long is sped up at most 1.5x, a short one holds its last frame). Every boundary with a card or a still is a 300 ms `xfade`; inside a chapter, cuts and caption changes are hard. No audio. Final encode: x264 high, yuv420p, 30 fps, CRF 24 (`DEMO_CRF`), `+faststart`.
- `DEMO_SKEW_MS` nudges the shot marks against the clip if a boundary looks early or late.

## Known limits
- The clip is 390x844 pixels scaled down to 296x640, not a 2x capture.
- The app's own toasts, fade-ins and sheet slides are part of the recording (that is the app animating).
- Chromium only; this is not evidence of iOS Safari behaviour.

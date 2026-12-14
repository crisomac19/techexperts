# Demo video: "See Hearthlist in action" (card V1)

Owner: Wren (flow and copy). Visual finish: Sable. Script and recording: Quinn. Page wiring: Juno.
Source of truth for what the app does: the code in `site/app/` as of 2026-12-14 (files named per shot). Brand voice: `docs/hearthlist-product-document.md` and the `hearthlist-product` skill. Rules followed: `docs/decisions.md` D24, D30 (2), D31 (4, 5), D33 (5); `content-integrity`; WCAG 2.2 (1.2.1, 2.2.2, 2.3.1).

## 1. Goal and audience

Jessica, on the landing page, not ready to sign up, with the sound off. In about 90 seconds she should see that Hearthlist gives a household one shared list, lets each person take a job, shows proof with a photo, and helps look up local businesses when a job is too big. She should never feel blamed, and she should never be told something exists that doesn't.

Entry point: `site/index.html`, section `#demo` ("See Hearthlist in action"), under the hero's "See How It Works" button and the final CTA's secondary button (both link to `#demo`). Exit point: the link under the video, "Seen enough? Start your free trial →" (already on the page, `/app/signup/`).

## 2. Honesty check: can each chapter be shown with what is live?

The app today is the v2 job board plus Find pros nearby (ADR 0005, ADR 0006), open to test accounts only. No Home Profile, no timeline, no photo-first "Snap-to-Task", no AI, no booking, no quotes, no payments.

| Chip on the page | Can it be shown honestly? | Evidence in the code | Verdict |
|---|---|---|---|
| The problem | Yes. No app screen; two labelled illustrations and captions. | n/a | Keep label. |
| Home setup | **No, not as named.** "Home setup" promises the Home Profile (year built, systems, seasonal timeline). Nothing like it exists: `grep` for year built, timeline, seasonal in `site/app` finds only a hint string in `pros-copy.mjs`. What exists is creating a household and inviting someone (`pages/start.mjs`, `components/invite-sheet.mjs`, `pages/household.mjs`). | Closest honest replacement: **Household setup**. **The chip label must change.** |
| Sharing and claiming jobs | Yes. Add a job, give it to someone, claim one, see who has what (`components/job-form.mjs`, `job-card.mjs`, `job-actions.mjs`). | Keep label. |
| Snap-to-Task | **No, not as named.** Snap-to-Task means photograph a problem and the app creates the task (and, per the product document, keeps a photo history and offers an assessment). Today a photo is an optional "before" photo on a job you already typed a title for, and a required "after" photo to finish (`job-form.mjs`, `photo-picker.mjs`, `job-actions.mjs` `markDone`). No camera-first creation, no AI, no history view. | Closest honest replacement: **Photos as proof** (before photo, after photo, someone else checks). **The chip label must change.** |
| Finding a pro | Yes, as "Find pros nearby": from a job, search Google Places by trade and the household ZIP, call, text or open the website, save one pro on the job (`pages/pros.mjs`, `components/pro-parts.mjs`, `lib/pros-copy.mjs`). It does **not** book or quote. | Keep label ("Finding", never "Booking": the product document's "Booking a pro" must not be used). |

Not shown on purpose: reminders and push (needs a Home Screen install, OneSignal and a real device; test accounts only, D33 (5); the permission prompt can't be filmed repeatably), sign-up and log-in (email confirmation), fair-share counts, Account.

Because the app is not open to real households yet (D30 (2): "No feature is called live for real households"), the video never says "live", "now available" or "join thousands". The opening card says "test version", and a "Demo data" label stays on screen the whole time.

## 3. Frame and look (for Sable and Quinn)

- Output: 1280x720, 16:9, 30 fps, H.264 MP4 plus WebM, **no audio track**. Target length **89 s**.
- Background: Deep Navy `#1E3A5F` to Hearth Teal `#2A6F7F`, 135 degrees (the same gradient as today's placeholder). Text is white Inter. Title-card headlines use DM Serif Display. Tokens only, no new colours.
- App shown at phone size: record the viewport at **390x844** (CSS px), light mode, then place it scaled to **80 %** (312x675) in a rounded frame (6 px `#0F1E33` bezel, 40 px outer radius), horizontally centred, top at y = 22. No browser chrome, no address bar, no status bar.
- Left column (x 56 to 452, centred vertically): the caption, Inter 600, 32/1.3 px, white, left-aligned, at most 3 lines (every caption below is 53 characters or fewer, so it sets in 2 lines).
- Right column (x 828 to 1224): the five chapters as a quiet list, Inter 500 16 px. The current one is white, 600 weight, with a filled dot; the others are white at 70 % opacity with an empty dot. Check every pair at 4.5:1 or better. (Status is carried by weight and dot, not colour alone.)
- **"Demo data" label**, on every frame including title cards: bottom-right, x = 1224 right edge, y = 680, pill, Inter 600 14 px, white on `rgba(15,30,51,.7)`, padding 6x12. The text is exactly `Demo data`.
- Title cards (no phone): chapter number chip ("2 of 5"), the chapter name in DM Serif Display 64 px, centred, 2 s each. The Hearthlist mark sits top-left at 32 px.
- Motion: 300 ms cross-fade between shots; no zooms, no flashes, nothing that flashes more than 3 times a second (WCAG 2.3.1). Taps are shown by a 28 px ring (white, 60 % opacity) that fades in 150 ms and out in 300 ms. The ring is added by the recording script's overlay (`aria-hidden`), never by app code.
- Legibility note: the app text is 16 px, so it sets at about 13 px inside the frame, and about 9 px when the page shows the video at its 900 px maximum. The captions carry the story; the phone is there to show real screens. Record at 2x (2560x1440 working size) and downscale, so text stays crisp.

## 4. Demo data

| Thing | Value | Why |
|---|---|---|
| Household name | `Demo House` | Obviously not a real household. |
| Person 1 (the phone you see) | `Jessica` (jessica@example.test) | First name only. It is the product document's avatar name, so the story reads naturally; the "Demo data" label makes clear it isn't a customer. |
| Person 2 | `Ryan` (ryan@example.test) | Same. Ryan is the partner who travels, so he joins from another device and is never on screen as the main phone. |
| ZIP code | `12345` | The app's own example ("like 12345"). Not a real home. |
| Jobs and rooms | "Replace HVAC filter" (no room, from the empty board's idea chip); "Clean the gutters", room Outside, category Gutters (added by Ryan); "Fix the leaky kitchen tap", room Kitchen (added by Jessica); "Drip under the bathroom sink", room Bathroom, category Plumbing (added by Ryan) | Plain home jobs, all invented. No dates, so no "Urgent" or "Soon" bands appear, and no numbers. |
| Photos | Two simple illustrations made for the video: a tap with a drip (before) and the same tap dry (after). No people, no house numbers, no real home. | Content-integrity: nothing that reads as a real customer's photo. The app re-encodes and strips location data anyway. |
| Pros | `Example Plumbing 1` to `Example Plumbing 3`, phones `(415) 555-0101` and so on (555-01xx numbers are reserved for fiction), websites on `example.test`. All from the Places mock (`tests/mocks/google-places.mjs`, `DEV_GOOGLE_PLACES_URL`). | Obviously fictional; no real business can reach the frame. |
| **Ratings** | **None may show.** The mock's fixtures all carry ratings and review counts (4.7 and 213, and so on). Those are invented numbers, and rule 1 of `content-integrity` bans invented ratings. The cards must show the app's own "No Google rating yet." instead. | See Needs: Quinn, a `demo` fixture set without `rating` or `userRatingCount`. |
| Clock | Fixed to a Saturday, 9:41 a.m. (Playwright `page.clock`) | The board's "Updated 9:41 AM" line would otherwise show the recording time. |
| Invite link | The sheet shows a link with the recording server's host (`localhost`). **Mask the Link value** (blur a strip over it) in S2.4, or serve the recording from a neutral demo host. The Code line stays visible. | Don't show a dev host. |

Google attribution: wherever the app shows Google data (the results panel head and foot, and the saved-pro panel), the app's own "Google Maps" mark is visible. Nothing crops or covers it. The captions and the transcript say these are demo listings, so the mark is not read as a claim that Google returned these made-up businesses.

No "vetted", "verified", "trusted", "top-rated", "licensed", no counts of households, no savings, no stats, anywhere in captions or cards.

## 5. Storyboard

Times are on-screen times after editing. Typing and waiting are sped up or cut so each shot fits. Total **89 s**. "J" is Jessica's phone (the recorded one). "R" is Ryan's phone in a second browser context, **never recorded**; its steps happen between J's shots and are trimmed out.

### Timeline at a glance

| Start | End | Shot | What |
|---|---|---|---|
| 0:00 | 0:04 | O1 | Opening card |
| 0:04 | 0:06 | 1.0 | Title card: The problem |
| 0:06 | 0:10 | 1.1 | Illustration: notes on a fridge |
| 0:10 | 0:14 | 1.2 | Same notes, question marks |
| 0:14 | 0:16 | 2.0 | Title card: Household setup |
| 0:16 | 0:19 | 2.1 | Set up screen |
| 0:19 | 0:24 | 2.2 | Start a household form |
| 0:24 | 0:27 | 2.3 | Empty board |
| 0:27 | 0:30 | 2.4 | Invite sheet |
| 0:30 | 0:32 | 3.0 | Title card: Sharing and claiming jobs |
| 0:32 | 0:35 | 3.1 | Members list |
| 0:35 | 0:41 | 3.2 | Add a job, give it to Ryan |
| 0:41 | 0:45 | 3.3 | Refresh, claim the gutters |
| 0:45 | 0:48 | 3.4 | Board shows who has what |
| 0:48 | 0:50 | 4.0 | Title card: Photos as proof |
| 0:50 | 0:56 | 4.1 | Add a job with a before photo |
| 0:56 | 1:01 | 4.2 | Mark done with an after photo |
| 1:01 | 1:04 | 4.3 | Job detail with both photos |
| 1:04 | 1:06 | 5.0 | Title card: Finding a pro |
| 1:06 | 1:10 | 5.1 | Mark Needs a pro |
| 1:10 | 1:14 | 5.2 | ZIP code, search |
| 1:14 | 1:20 | 5.3 | Results |
| 1:20 | 1:24 | 5.4 | Save a pro to the job |
| 1:24 | 1:29 | C1 | Closing card |

### Before recording (off camera, once)

1. Mock stack up as in `tests/mocks/README.md` (Supabase 54321, Places 54333 with the `demo` fixture set, storage). Seed two confirmed accounts, Jessica and Ryan, each with `given_name` set so the name field pre-fills. Neither is in a household.
2. J logged in as Jessica (session seeded, no sign-in on camera). R logged in as Ryan in a separate context.
3. Clock fixed (9:41 a.m. Saturday). Light mode. Viewport 390x844, `deviceScaleFactor` 2, `reducedMotion: "no-preference"`.
4. Photos ready: `demo/tap-before.jpg`, `demo/tap-after.jpg`.
5. The recorded page is one continuous recording of J, cut into shots in post. Order matters because state carries from shot to shot.

### O1 Opening card (0:00 to 0:04, 4 s)

- Screen: card only.
- Text: headline **Every home has a list.** Under it, 22 px: **A quick tour of Hearthlist, in its test version.**
- No caption, no phone.

### Chapter 1: The problem (0:04 to 0:14)

**1.0 (2 s)** Title card: chip "1 of 5", headline **The problem**.

**1.1 (4 s)** Illustration, full frame, no phone. A flat fridge door with five hand-written sticky notes: "faucet?", "gutters", "filter", "call someone", "ask someone" (no names). A small corner tag reads `Illustration` (content-integrity rule 6). Notes drop in one after another, 200 ms apart (slow, no flashing).
Caption: **Most of the list lives in one person's head.**

**1.2 (4 s)** Same fridge. A teal question mark settles on each note.
Caption: **Then Sunday night asks, "Who was doing that?"**

### Chapter 2: Household setup (0:14 to 0:30)

**2.0 (2 s)** Title card: chip "2 of 5", headline **Household setup**.

**2.1 (3 s)** J, URL `/app/start/` (`pages/start.mjs`).
- Screen: heading "Let's set up your home", lede "One shared job list for the people who live there.", two cards: "Start a household", "Join a household".
- Taps: hold 1.5 s, then `getByRole('button', { name: /Start a household/ })` click.
- Caption: **Start a household for the people who live there.**

**2.2 (5 s)** J, same URL, view "Start a household".
- Typing: `getByLabel('Household name')` fill `Demo House` (45 ms per character). `getByLabel('What should we call you?')` clear, fill `Jessica`. Click `getByRole('button', { name: 'Create household' })`.
- Caption: **Name your household and add your name.**

**2.3 (3 s)** J, redirected to `/app/` (`pages/board.mjs`).
- Screen: toast "Household created.", heading "Jobs", empty card "Nothing on the list yet." with "Every home has a list. Add the first thing on your mind. It only needs a name.", the "Add job" button and three idea chips (Replace HVAC filter, Test smoke alarms, Clean gutters). Hold.
- Caption: **Your list starts empty. Add the first thing.**

**2.4 (3 s)** J.
- Taps: tab bar link "Household" (`getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Household' })`, URL `/app/household/`; shows "Demo House", Members with "Jessica (you)", "It's just you for now. Invite someone you live with and the list is shared."). Click `getByRole('button', { name: 'Invite someone' })`. The sheet "Invite someone" opens: "Send this link, or share the code. It works for 7 days and for one person." Hold 1.5 s on the sheet, with the Link value masked.
- Read the code from `[data-testid="invite-code"]` before closing (R needs it). Then click "Close".
- Caption: **Share a link or code by text, chat or in person.**

*Off camera, R:* `/app/start/`, click "Join a household", fill "Invite link or code" with the code, fill "What should we call you?" `Ryan`, click "Join household". Lands on the board.

### Chapter 3: Sharing and claiming jobs (0:30 to 0:48)

**3.0 (2 s)** Title card: chip "3 of 5", headline **Sharing and claiming jobs**.

**3.1 (3 s)** J, `/app/household/` (reload it).
- Screen: Members now lists "Jessica (you)" and "Ryan". Hold 3 s.
- Caption: **Ryan joins with the code. Now the list is shared.**

**3.2 (6 s)** J.
- Taps: tab bar link "Jobs" (`/app/`, board still empty). Click the idea chip `getByRole('button', { name: 'Replace HVAC filter' })`; the sheet "Add a job" opens with the title filled. In "Who's on it?" click the radio `getByRole('radio', { name: 'Ryan' })`; the line "It will show on Ryan's list." appears. Click `getByRole('button', { name: 'Save' })` (sheet footer). Toast "Added: Replace HVAC filter."
- Caption: **Give a job to Ryan, or leave it open to anyone.**

*Off camera, R:* "Add job"; title "Clean the gutters"; open "More details"; Room `Outside`; Category "Gutters"; leave "Who's on it?" on "Open to anyone"; "Save".

**3.3 (4 s)** J, `/app/`.
- Taps: click `getByRole('button', { name: 'Refresh' })`. The board now shows two cards under "Everything else · 2": "Replace HVAC filter" (Ryan) and "Clean the gutters" (Outside, "Nobody yet"). Click `getByRole('button', { name: 'Claim: Clean the gutters' })`. Toast "On your list: Clean the gutters."
- Caption: **Ryan added the gutters. Jessica claims them.**

**3.4 (3 s)** J. Hold on the board: Replace HVAC filter (Ryan), Clean the gutters (You). Nothing else is tapped.
- Caption: **Each job shows who has it, so nobody has to ask.**

### Chapter 4: Photos as proof (0:48 to 1:04)

**4.0 (2 s)** Title card: chip "4 of 5", headline **Photos as proof**.

**4.1 (6 s)** J, `/app/`.
- Taps: click `getByRole('button', { name: 'Add job' })` (the floating button above the tab bar). Fill `getByLabel('What needs doing?')` with `Fix the leaky kitchen tap`. Click radio "Me". `getByLabel('Choose photo').setInputFiles('demo/tap-before.jpg')`; the preview shows "Ready to add." Click the summary "More details", fill `getByLabel('Room')` with `Kitchen`. Click "Save". Toast "Added: Fix the leaky kitchen tap."
- Caption: **Add a photo of the problem. It's optional.**

**4.2 (5 s)** J, `/app/`.
- Taps: click `getByRole('button', { name: 'Mark done: Fix the leaky kitchen tap' })`. The sheet "Mark done" opens: "After photo (required)", "A photo lets everyone see it's done, so nobody has to ask." `getByLabel('Choose photo').setInputFiles('demo/tap-after.jpg')`; "Ready to add." In the sheet footer click "Mark done". Toast "Fix the leaky kitchen tap: done. That's one less thing."
- If the one-time tip ("Tip: a clear photo of the finished job is all anyone needs.") shows, leave it; it is real copy. Clear `localStorage` key `hl.ui.doneTip` beforehand so it shows once.
- Caption: **Finish with a photo, so nobody has to ask.**

**4.3 (3 s)** J.
- Taps: filter button "Done" (`getByRole('radio', { name: 'Done' })`), then the card link "Fix the leaky kitchen tap". The job page shows "Done by Jessica.", "Someone else in the household can check this off.", and Photos: After and Before side by side. Hold the last 2 s.
- Caption: **Someone else in the household checks it off.**

*Off camera, R, during the Ch5 title card:* "Add job"; title "Drip under the bathroom sink"; "More details"; Room `Bathroom`; Category "Plumbing"; "Save".

### Chapter 5: Finding a pro (1:04 to 1:24)

**5.0 (2 s)** Title card: chip "5 of 5", headline **Finding a pro**.

**5.1 (4 s)** J.
- Taps: tab "Jobs", click Refresh, click the card link "Drip under the bathroom sink" (`/app/job/?id=...`). Click `getByRole('button', { name: 'More' })` in the navigation bar, then `getByRole('button', { name: 'Needs a pro' })`. The sheet "Needs a pro" shows: "Mark this job as Needs a pro, then look up local businesses on Google. You choose who to call. Hearthlist doesn't book anyone for you." Hold 2 s.
- Caption: **Too big for the weekend? Mark it Needs a pro.**

**5.2 (4 s)** J.
- Taps: click `getByRole('button', { name: 'Mark and find pros' })`. URL `/app/job/pros/?id=...` ("Find pros"). The ZIP card shows "Where should we look?" and "Add the ZIP code for your home. Hearthlist uses it to search Google for businesses near you. It never asks for your street address or your location." Fill `getByLabel('ZIP code')` with `12345`. Click "Save ZIP code and search". Toast "ZIP code saved."; "Finding pros near 12345…" with skeleton cards.
- Caption: **Add your ZIP code. No street address needed.**

**5.3 (6 s)** J, same page.
- Screen: "Results for plumber near 12345". First 2 s on the top of the page so Hearthlist's own note is readable: "These are Google listings. Hearthlist hasn't checked these businesses and can't vouch for them." (with the licensing and reviews lines). Then a smooth scroll (about 1 s) so the Google panel with the "Google Maps" mark and the first two or three "Example Plumbing" cards (phone, Call, Text, Website, "Save to this job") are in view. "No Google rating yet." on each card (see section 4, Ratings). Hold 3 s.
- Caption: **Searches use Google listings. You pick who to call.**

**5.4 (4 s)** J.
- Taps: click `getByRole('button', { name: 'Save to this job: Example Plumbing 1' })`. The page returns to the job; toast "Saved to this job."; the "Saved pro" card shows with "From Google. Hearthlist hasn't checked this business." and the Google Maps mark; the board mark "Pro saved" is not shown. Hold 2 s.
- Caption: **Save one to the job and call them yourself.**

### C1 Closing card (1:24 to 1:29, 5 s)

- Headline (DM Serif Display 56 px): **Stop carrying the list alone.** (This is the page's own closing headline, `site/index.html` final CTA.)
- Under it, a pill-shaped line, Inter 600 24 px, **Start your free trial**. It is plain text in the video (a video can't be clicked), so it carries no arrow or button look; the page's link under the video does the clicking.
- Wording check: the page uses "Start Your Free Trial" (title case) on the hero and final buttons and "Start your free trial →" under the video (`site/index.html` lines 77, 546, 556). The card uses the sentence-case form of the same words. If the owner changes the trial wording on the page, change this card.
- Nothing else: no price, no "30 days", no "no credit card" (the page owns those claims).

## 6. Captions, in one list (all 53 characters or fewer)

| Shot | Caption |
|---|---|
| 1.1 | Most of the list lives in one person's head. |
| 1.2 | Then Sunday night asks, "Who was doing that?" |
| 2.1 | Start a household for the people who live there. |
| 2.2 | Name your household and add your name. |
| 2.3 | Your list starts empty. Add the first thing. |
| 2.4 | Share a link or code by text, chat or in person. |
| 3.1 | Ryan joins with the code. Now the list is shared. |
| 3.2 | Give a job to Ryan, or leave it open to anyone. |
| 3.3 | Ryan added the gutters. Jessica claims them. |
| 3.4 | Each job shows who has it, so nobody has to ask. |
| 4.1 | Add a photo of the problem. It's optional. |
| 4.2 | Finish with a photo, so nobody has to ask. |
| 4.3 | Someone else in the household checks it off. |
| 5.1 | Too big for the weekend? Mark it Needs a pro. |
| 5.2 | Add your ZIP code. No street address needed. |
| 5.3 | Searches use Google listings. You pick who to call. |
| 5.4 | Save one to the job and call them yourself. |

Title cards: "The problem", "Household setup", "Sharing and claiming jobs", "Photos as proof", "Finding a pro". Opening: "Every home has a list." / "A quick tour of Hearthlist, in its test version." Closing: "Stop carrying the list alone." / "Start your free trial".

Each caption is on screen for the whole shot except the first 0.3 s (fade in) and the last 0.2 s (fade out). Nobody should need more than 3 seconds to read one; the shortest shot with a caption is 3 s and its caption is 45 characters.

## 7. Transcript (text alternative for video-only, WCAG 1.2.1)

Put this under the video in a `<details>` whose `<summary>` reads **Read the tour as text**. Keep it as real headings and paragraphs, not a `<pre>`.

> **Hearthlist tour, about 1 minute 30 seconds. There is no sound. Captions appear on the screen, and this text says the same things. Every name, job, photo and business in the video is made up. A "Demo data" label stays in the corner the whole time.**
>
> **Opening (0:00).** A card reads "Every home has a list." and "A quick tour of Hearthlist, in its test version."
>
> **The problem (0:04).** An illustration of a fridge door with five handwritten sticky notes: "faucet?", "gutters", "filter", "call someone" and "ask someone". The caption says, "Most of the list lives in one person's head." Then a question mark appears on each note and the caption says, "Then Sunday night asks, 'Who was doing that?'"
>
> **Household setup (0:14).** A phone shows Hearthlist's set-up screen, "Let's set up your home", with two choices: Start a household and Join a household. Jessica, the made-up person using the phone, chooses Start a household. She types "Demo House" as the household name and "Jessica" as her name, then selects Create household. The Jobs screen says "Household created." and "Nothing on the list yet", with a button called Add job and three ideas to start: Replace HVAC filter, Test smoke alarms and Clean gutters. She opens the Household tab and selects Invite someone. A panel shows a link and a short code, and says it works for 7 days and for one person. The caption says, "Share a link or code by text, chat or in person."
>
> **Sharing and claiming jobs (0:30).** Ryan, the second made-up person, uses the code on his own phone, which we don't see. Jessica's Household tab now lists "Jessica (you)" and "Ryan". She goes back to Jobs and taps the idea "Replace HVAC filter". In "Who's on it?" she picks Ryan, and the screen says "It will show on Ryan's list." She saves, and a message says "Added: Replace HVAC filter." Ryan then adds "Clean the gutters", in the room "Outside", and leaves it open to anyone. Jessica refreshes the list, sees both jobs, and selects Claim on the gutters. A message says "On your list: Clean the gutters." The list shows who has each job: Ryan has the filter, Jessica has the gutters.
>
> **Photos as proof (0:48).** Jessica adds a job called "Fix the leaky kitchen tap", gives it to herself, adds a photo of a dripping tap (an illustration made for this video), and sets the room to Kitchen. The caption says a photo is optional. On the list she selects Mark done. The app asks for an after photo, which is required, and says "A photo lets everyone see it's done, so nobody has to ask." She adds a photo of the dry tap and confirms. A message says "Fix the leaky kitchen tap: done. That's one less thing." She opens the finished job. It says "Done by Jessica." and "Someone else in the household can check this off." The before and after photos sit side by side.
>
> **Finding a pro (1:04).** A job called "Drip under the bathroom sink" is too big for the weekend. Jessica opens More, chooses Needs a pro, and reads: "Mark this job as Needs a pro, then look up local businesses on Google. You choose who to call. Hearthlist doesn't book anyone for you." She selects Mark and find pros. The app asks, "Where should we look?" and she types the made-up ZIP code 12345. The app searches. A note says: "These are Google listings. Hearthlist hasn't checked these businesses and can't vouch for them." Below it is a panel marked "Google Maps" with made-up businesses named "Example Plumbing 1" and so on, each with a made-up phone number and buttons to call, text or visit a website, and a button called "Save to this job". None shows a rating. The caption says, "Searches use Google listings. You pick who to call." Jessica saves the first one. Back on the job, a "Saved pro" card says, "From Google. Hearthlist hasn't checked this business." Hearthlist does not book anyone.
>
> **Closing (1:24).** A card reads "Stop carrying the list alone." and "Start your free trial."

## 8. Chapter start times and the player

WebVTT chapters track, `demo-chapters.vtt` (served next to the video; `<track kind="chapters" srclang="en" label="Chapters" default src="…/demo-chapters.vtt">`):

```
WEBVTT

00:00.000 --> 00:14.000
The problem

00:14.000 --> 00:30.000
Household setup

00:30.000 --> 00:48.000
Sharing and claiming jobs

00:48.000 --> 01:04.000
Photos as proof

01:04.000 --> 01:29.000
Finding a pro
```

The first chapter starts at 0:00 so the opening card belongs to it; the closing card belongs to the last chapter. If the cut changes length, shift these with the shots (the table in section 5).

Chip labels on the page (`site/index.html` lines 540 to 544): **The problem · Household setup · Sharing and claiming jobs · Photos as proof · Finding a pro.** Two of the five change, for the reasons in section 2. Suggested page behaviour for Juno: make the chips real `<button type="button">` elements that set `video.currentTime` to the start time and then focus the video (each with a visible focus ring and at least 44 px tall), so they work without a pointing device. If the video fails to load, they stay in the page as a plain list.

Section intro (replaces "A short tour is on the way…"): "A short tour of Hearthlist in its test version, with made-up people and jobs. It shows how a household sets up Hearthlist, shares its list and looks for a pro."

**`aria-label` for the `<video>`** (also use as `title`):

`Hearthlist tour, about 1 minute 30 seconds. No sound: captions appear on the screen, and a text version follows below the video.`

Player settings: `controls`, `preload="metadata"`, `playsinline`, `muted` not needed (no audio track), **no autoplay, no loop** (WCAG 2.2.2: the viewer starts and stops it). Poster: the frame at 0:44 (the job board with two cards on the phone, no caption), with `poster` alt covered by the `aria-label`. Remove the old disabled "Tour coming soon" button and its `aria-label`.

## 9. Player states

| State | What the viewer sees |
|---|---|
| Loading | The poster with the native play control. The video loads on Play (`preload="metadata"`). |
| Video can't load (offline, blocked) | The `<video>` fallback text: "The tour can't load right now. Read it as text below, or start your free trial." The transcript `<details>` still works; the CTA link still shows. |
| No JavaScript | The `<video>` and the transcript work. The chips stay a plain list. |
| Reduced motion | Nothing autoplays. Cross-fades are 300 ms and there is no zoom or parallax, so no change is needed. |
| Sound off (the usual case) | Burned-in captions plus the transcript. |
| If sound is added later | Needs a visible pause control (the native controls cover it), no music that plays on its own (WCAG 1.4.2), and a decision from Wren. |

## 10. Accessibility notes

- 1.2.1 Audio-only and Video-only (A): the transcript in section 7 is the alternative. There is no audio track, so 1.2.2 (captions) and 1.2.5 (audio description) don't apply, but the burned-in captions and the transcript cover the same ground for people who can't see the screen.
- 1.4.3: caption and card text on the gradient is white on `#1E3A5F` to `#2A6F7F`. Sable checks every frame, including the lightest part of the gradient behind the left column, at 4.5:1 or better.
- 2.2.2: no autoplay, native pause. 2.3.1: no flashing (cross-fades only; the taps ring is a slow fade).
- 2.5.8 and focus: the chips are at least 44 px high; focus order is the video, then the chips, then the transcript `<summary>`, then the CTA link.
- The transcript's headings follow the chapters, so a screen-reader user can jump chapter by chapter.
- Captions are not read aloud twice: the burned-in text is part of the video and is not duplicated as DOM text. The transcript is the text version.

## 11. Open questions

1. **Names.** Jessica and Ryan are the product document's avatar names. If the owner would rather the video not echo the avatar, swap in two other first names; nothing else changes. Default: keep them, with the "Demo data" label.
2. **Trial wording.** The page says "30-day free trial" and "No credit card". The app is test-accounts-only and the plans are still proposals. The video repeats only "Start your free trial", the page's own link text. The owner decides whether the page keeps promising a trial before launch.
3. **Real Google data.** The video uses mock listings. Showing real listings would need real keys and a legal review (D31 (4)), and would show real business names. Default: mock only.
4. **Length.** 89 s. The two chapters that carry the most steps (3 and 5) can be tightened by 3 to 4 s each if the owner wants 75 s.

## Handoff
Status: done
Changed: docs/design/flows/demo-video.md (new). No other files.
Verified: read docs/decisions.md, the product document's demo section and CTAs, `site/index.html` `#demo` and CTA wording (lines 77, 530 to 546, 556), and the app code for every shot: `site/app/js/pages/{start,board,household,job,pros}.mjs`, `components/{job-form,job-card,job-actions,invite-sheet,photo-picker,pro-parts}.mjs`, `lib/{copy,pros-copy}.mjs`, plus `tests/mocks/{README.md,google-places.mjs}`. Every on-screen string and control name in section 5 was taken from that code. I did not run the app or any Playwright script, so selectors are from the source and need Quinn's first run to confirm (especially the sheet footer "Save" and the filter radios). No test was run.
Needs: qa-engineer → (1) add a `demo` fixture set to the Places mock with 3 businesses named "Example Plumbing 1" to "3", 555-01xx phones, no `rating` and no `userRatingCount` (every current set carries invented ratings, which content-integrity bans on screen); (2) script and record the video per section 5 (one continuous J recording, R off camera, fixed clock, tap ring overlay, a neutral host or a mask over the invite Link line, the two illustration photos); (3) confirm that `notifyAfter` for the "assigned" job (shot 3.2) shows nothing on screen in the mock stack.
Needs: ui-designer-apple-liquid-glass → title cards, the fridge illustrations (shots 1.1 and 1.2, tagged "Illustration"), the phone frame, caption and chapter-list styling and the "Demo data" pill per section 3, with a contrast check for every frame; also the two tap photos (dripping and dry tap).
Needs: mobile-pwa-expert → in `site/index.html` `#demo`: replace the disabled "Tour coming soon" button with the `<video>` (aria-label and settings in section 8), add the chapters track, add the transcript `<details>` with "Read the tour as text", change chip labels "Home setup" to "Household setup" and "Snap-to-Task" to "Photos as proof", make the chips seek buttons, and replace the intro sentence. Keep the link "Seen enough? Start your free trial →".
Needs: orchestrator → owner decision on the two chip renames (section 2), and keep the product document in sync: its demo section (around lines 1000 to 1016) still lists "Home setup", "Snap-to-Task" and "Booking a pro", a 2 to 3 minute length, real-couple actors and a kitchen thumbnail, which this card replaces (owner's card instruction wins).
Risks / open questions: the video shows features that are open to test accounts only (job board, Find pros nearby); the "test version" opening card and the "Demo data" label are how it stays honest, and the owner should be comfortable with that next to the page's trial CTA (section 11, Q2). Mock businesses appear beside the "Google Maps" mark; the captions and transcript say they are made up. App text is about 9 px at the page's 900 px video width; the captions carry the story.

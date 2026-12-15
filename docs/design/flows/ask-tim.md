# Flow spec: Ask Tim (home-repair helper)

Owner: Wren (UX). Status: draft for review, 2026-12-15, card T2; aligned with ADR 0008 on card T15. Source of the request: the owner, 2026-12-15, recorded as `docs/decisions.md` D38 ("let the team decide" where it goes). Design only: nothing here is built. Sable draws it, Juno builds it in `site/app/`, Rafa builds the function, Tim (`home-repair-expert`) owns what the AI says, Vera reviews, Quinn tests.
Format: `ux-flows` skill. Builds on `docs/design/flows/job-board.md` (B1 board, B4 job detail, More sheet, §14 accessibility, §12 copy), `docs/design/flows/find-a-pro.md` (B11, the Needs a pro sheet B8) and `docs/design/flows/app-shell.md`.
Sources: the repo files above; `knowledge/ux-designer-apple-hig/docs/` (HIG notes fetched 2026-12-07; I did not re-fetch any Apple page today); `.claude/skills/home-repair-guidance` and `knowledge/home-repair-expert/examples/01-dripping-tap.md` for the shape of Tim's answers (plain text, safety first, stop points, a search phrase for videos; the contract is now ADR 0008). Not read by me: YouTube's terms, Anthropic's terms (YouTube matters less now: D39 (1) means search links only, no API).

**Marks.** `[Q#]` is an open question for the owner (section 14). Ids `T1` to `T6` are screens. Copy ids `TM-nn` are in section 9. "Level" means how Tim rates a question: `diy`, `diy_careful`, `pro` or `emergency` (section 5).

**Aligned with ADR 0008 and D39 (card T15, 2026-12-15).** v1 has no structured fields (`safety_notes`, `call_pro`, `job_title_suggestion`, `category_key`) and no video rows: the cards use fixed copy driven by the level, plus one "Search YouTube for: …" link. Limits are D39's. The switch is `askTimEnabled`. Tim uses the existing key. The stream order is level, emergency, text, search phrase, done or error, and an emergency line can arrive with any error. Section 12 and the copy deck (section 9) hold the details; copy ids changed, retired and new are listed in the Handoff.

## 0. What is Jessica trying to get done right now?

It is 11 p.m. The tap under the kitchen sink is dripping, her partner is away, and she is thinking the thing she says out loud: "I don't even know if this is a DIY thing." She wants three answers, in this order: **is it safe for me to touch?**, **what do I do first?**, and **if not, who do I call?** She has one hand free. She does not want a lecture, a wall of text, a stranger's opinion about her marriage, or to feel like a bad adult for asking.

So Ask Tim must: answer the safety question before any step; keep steps short and numbered; say "this one is for a pro" kindly and once; and make the step from "call a pro" to "here are local businesses" one tap.

## 1. Decisions at a glance

| # | Decision | Why |
|---|---|---|
| 1 | **Primary entry: an "Ask Tim" row on the job page (B4)**, under the job's actions, with one button. It opens Tim already knowing the job's title, room and category. | The question starts while she is looking at the job ("can I fix this?"). It is visible without a tap, needs no new tab, and gives "call a pro" a real place to land (this job's Needs a pro flow) |
| 2 | **Secondary entry: an "Ask Tim" button in the Jobs board's navigation bar** (trailing, icon and words), for a question that isn't tied to a job. | One tap from the home screen for everyone, from the first day. Not a second floating button, so **Add job** stays the board's one primary action |
| 3 | **Not in the job's More sheet.** I recommend against the owner's "probably More" idea (details in 2.1). | More is for actions that change the job (Edit, Needs a pro, Remove). Tim is a headline feature, and HIG says not to bury one in an overflow. More is also missing for people with no allowed action, and the board has no More at all |
| 4 | **Not a fourth tab, not a floating button.** Revisit the tab when real use shows people come back to Tim (2.2, 2.4). | Tab bars are for destinations that stay; the kill switch would remove a tab (HIG: never hide a tab); the planned final bar has no free slot |
| 5 | **Tim is a pushed page, `/app/tim/`** (with `?job=<uuid>` for a job's chat), not a sheet. The tab bar is hidden while it is open. | It is a scrolling conversation with a composer and the on-screen keyboard. Same reasoning as Find pros (B11): sheets are brief; this isn't. Hiding the tab bar avoids three bars at once (header, composer, tab bar) over a keyboard, as iOS does in a message thread |
| 6 | **One chat per job, plus one general chat.** Kept only for the open session. **Nothing is stored on the server.** Limits (D39): **600 characters** a question, **10 questions** a chat, 10 an hour and 30 a day per person, 60 a day per household. | Section 7 |
| 7 | **Safety comes before steps, and a "pro" or "emergency" answer has no DIY steps.** The page shows a calm card, with fixed words chosen by the level, and one button to the existing Needs a pro and Find pros nearby flow. | `home-repair-guidance` stop rules; the owner's brief |
| 8 | **Everything Tim says is labelled as an AI suggestion**, with the disclaimer always visible under the composer. | `content-integrity` rule 7; the owner's disclaimer line |
| 9 | **Videos are one link, never embeds, never thumbnails.** A single **Search YouTube for: …** row (D39 (1)); no video titles or channels. | The CSP allows no third-party images or frames; the browser builds the link from a checked phrase, so Tim never writes a link (`home-repair-guidance`) |
| 10 | **Tim never changes the job by himself.** Marking a job Needs a pro, adding a job, copying steps: always her tap. | Fairness and confirmation of AI output (`content-integrity` rule 7) |
| 11 | **The feature can be switched off (`askTimEnabled` in the public config, off by default). Off means hidden**: no row, no button; the direct address shows one calm page. | Kill switch, section 8 |

## 2. Placement: the options I weighed

Context: the app has **three tabs** (Jobs, Household, Account), a labelled **Add job** button above the tab bar, a job page whose navigation bar holds **More** (Edit job, Needs a pro, Remove from board), and on wide screens the same centred column about 40rem wide (`--measure-page`) with the same bottom tab bar. There is no sidebar or split view anywhere. The landing page's "Ask Hearthlist" is a floating launcher; the app has none.

### 2.1 (a) "Ask Tim" in the job's More sheet (the owner's guess)

| For | Against |
|---|---|
| Free: one more line in a list that already exists. Context (title, room, category) is natural | **Buried.** Two taps, no label on the job page, and it sits among Edit and Remove. HIG (tab bars, discoverability): don't hide a headline feature in an overflow |
| Matches "extra option in More" as the owner pictured it | **Not always there.** More only appears when someone has an allowed action (`hasMore`). A person looking at a Done job, or a job she can't edit, would have no Tim |
| | **Wrong kind of item.** The other three change the job. Tim doesn't. Mixing them blurs the sheet's meaning |
| | **No way in without a job.** The board has no More |

Verdict: not recommended. If the owner still wants it, it is one added line (`Ask Tim`, opens the same page) and one extra test; it is not in this spec's primary or secondary slot, because the brief limits us to one primary and at most one secondary.

### 2.2 (c) A standalone entry: a fourth tab, or a button on the board

**Fourth tab.** For: always one tap, easy to find. Against: (1) the kill switch would remove a tab, and HIG says never hide or disable tab buttons; the bar would jump under people's thumbs. (2) The planned final bar (`job-board.md` §3.2: Home, Jobs, Add, Pros, Profile) has no slot for it, so we would build a tab we later demote. (3) A tab invites context-free questions, which get weaker answers and have no job to escalate to. (4) We don't yet know whether people will use it; a tab is the most expensive place to be wrong. Not now.

**A button on the Jobs board.** For: visible on the home screen, works with no job. Against, as a floating button: it would fight **Add job** (HIG: one primary action per screen). So I chose the quieter form: a **navigation bar button**, the same place iOS puts a screen's secondary action. That is the secondary entry.

### 2.3 (b) A visible button on the job page: the primary entry

The row sits below the action buttons and above Details (the reading order is: what is it, who has it, what can I do, can I fix it, the facts). It is a secondary-style button, so the job page keeps one primary action (Claim, Mark done, or Find pros nearby). It shows on jobs that are Open, In progress, Reopened or Needs a pro. It is hidden on Done, Checked and removed jobs, where there is nothing left to fix.

### 2.4 (d) A floating button like the landing page chat

Rejected. The landing page has no other primary action; the app does (**Add job**, bottom right, above the tab bar). A second floating circle would compete with it, cover content and the focused element (WCAG 2.4.11), and on a desktop column float in empty space.

### 2.5 Phone and desktop

| | Phone (about 390 px) | Desktop (wide window) |
|---|---|---|
| Primary | The row on the job page | The same row (the app is one centred column; no layout change) |
| Secondary | **Ask Tim** in the Jobs navigation bar, 44 px tall, icon and words | The same |
| The Tim page | Full screen, composer pinned at the bottom above the safe area, tab bar hidden | The same column at 40rem, composer pinned to the bottom of the window. No side panel and no split view in this version: the app has no wide layout yet, and inventing one for one feature would be the odd one out. Revisit when the app gets a wide layout |
| Send | **Send** button; on a touch screen, Return makes a new line | **Send** button; **Enter** sends and **Shift+Enter** makes a new line (same as the landing chat). The choice follows `(pointer: coarse)` |
| Leave | **Back** link in the page header; swipe back works as in Safari | Back link, and the browser's Back |

Later ideas, not in this version: a link from Find pros ("Not sure you need a pro? Ask Tim"); a photo of the problem (needs privacy and cost design); saving Tim's steps into the job's notes.

## 3. Entry points

| # | Where | Who sees it | What it does |
|---|---|---|---|
| E1 | **B4 job page**, the Ask Tim row, on Open, In progress, Reopened and Needs a pro jobs | Any member of the household | Opens `/app/tim/?job=<uuid>` |
| E2 | **B1 Jobs board**, trailing button in the navigation bar | Any member, also on a household with no jobs yet | Opens `/app/tim/` (general chat) |
| E3 | **From Tim to existing flows** (section 6): Find pros nearby, the Needs a pro sheet, the Add job sheet | Any member | Existing screens, nothing new on the server |

Not entry points: the tab bar, More, the Household and Account screens, notifications, the landing page. Nothing on the landing page or in the chat helper mentions Tim until it is live and the owner says so (`hearthlist-product`: update the product document, the page and `system-prompt.mjs` together).

A signed-in person with no household is sent to `/app/start/` like every other app page. Tim is not for her: the function answers 403 `no_household` (ADR 0008 section 3), shown as TM-63 if she ever gets that far.

## 4. Screens and states

| Id | Screen | Empty | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|---|
| T0a | Ask Tim row (on B4) | n/a (hidden when the feature is off or the job is done) | Part of B4's skeleton | n/a | Shown; the page opens offline (T1 offline) | Not a member: B4's lines | Opens T1 |
| T0b | Ask Tim button (on B1) | n/a | Hidden until the feature flag is known | n/a | Shown, from the last known flag | n/a | Opens T1 |
| T1 | Ask Tim page, job chat | Greeting, context chip, ideas, composer | Skeleton chip while the job loads; then thinking | Section 4.2 and 12.3 | Read-only chat, Send dimmed | S8; job removed | Answer, with steps and cards |
| T1g | Ask Tim page, general chat | Greeting, ideas, composer | Thinking | As T1 | As T1 | S8 | As T1 |
| T2 | Feature off (direct address) | n/a | n/a | n/a | n/a | n/a | One calm page, Back to jobs |
| T3 | Escalation card inside an answer | n/a | Busy on its button | Per target screen | Button dimmed with reason | Per target screen | Opens B8, B2 or B11 |
| T4 | Search link inside an answer | Nothing unless `diy` or `diy_careful` with a phrase | n/a | n/a | Not dimmed (5.6) | n/a | Opens YouTube in a new tab |
| T5 | New chat (clear) | n/a | n/a | n/a | Works | n/a | Chat cleared with Undo toast |
| T6 | Thread full | n/a | n/a | n/a | n/a | n/a | New chat |

### 4.1 T1 layout at 390 px

Empty, job chat:

```
+--------------------------------------+
| < Drip under kitchen sink            |  back link, 44 px
| Ask Tim                         (h1) |
| About: Drip under kitchen sink ·     |  context chip (not a button)
|   Kitchen · Slow leak or drip        |
+--------------------------------------+
| Hi, I'm Tim, an AI helper for home   |
| repairs. Tell me what's going on     |
| with this job and I'll suggest where |
| to start.                            |
|                                      |
| Tim sees this job's title, room and  |
| category, plus what you type. Not    |
| your photos, notes or address. Your  |
| question is sent to an AI service to |
| get an answer. Chats aren't saved to |
| your account.                        |
|                                      |
| Ideas to start                       |
| [ How do I fix this?             ]   |
| [ Can I do this myself?          ]   |
| [ What will I need?              ]   |
+--------------------------------------+
| [ Describe what's happening  ][Send] |  composer, pinned
| Tim is an AI helper, not a licensed  |
| pro. Follow local codes, and when in |
| doubt, call a pro.                   |
+--------------------------------------+
```

General chat (no context chip): the greeting reads "Hi, I'm Tim, an AI helper for home repairs. What's going on at home?", the privacy line reads "Tim sees only what you type. Your question is sent to an AI service to get an answer. Chats aren't saved to your account.", and the ideas are different (TM-12).

A DIY answer with steps, after one question and one reply (job chat, level `diy_careful`):

```
+--------------------------------------+
| < Drip under kitchen sink  [New chat]|
| Ask Tim                         (h1) |
| About: Drip under kitchen sink ...   |
+--------------------------------------+
|                      You: It's a    |
|                  single handle tap  |
|                                      |
| Tim · AI helper    [DIY, with care]  |  chip (TM-71)
| Good news: a drip is usually a worn  |
| part and a common DIY fix.           |
| +----------------------------------+ |
| | Before you start                 | |  fixed card (TM-32)
| | Switch off the water, power or   | |
| | gas this repair touches before   | |
| | you begin. If you're unsure at   | |
| | any step, stop and call a pro.   | |
| +----------------------------------+ |
| You'll need: an adjustable wrench... |
| 1. Close the shutoff valves...       |
| 2. Plug the drain with a rag...      |
| 3. ...                               |
| Stop and call a licensed plumber if  |
| the valves won't close or ...        |
|                                      |
| Want to see it done?                 |  only diy and diy_careful
| [ Search YouTube for: replace ... ↗] |  one row, always last
| Hearthlist hasn't reviewed what      |
| you'll find, so check ...            |
|                                      |
| [Copy]       Not working out? Find   |
|              pros nearby             |
+--------------------------------------+
| [ Describe what's happening  ][Send] |
| Tim is an AI helper, not a licensed  |
| pro. Follow local codes ...          |
+--------------------------------------+
```

A "call a pro" answer (level `pro`):

```
| Tim · AI helper     [Best left to a pro]|  chip (TM-72)
| A gas water heater mixes gas, hot    |  Tim's text: the reason, in his words
| water and venting. ...               |
| Until someone comes: ...             |
| +----------------------------------+ |
| | This one is best left to a pro.  | |  fixed card (TM-30)
| | A pro is the safer choice for    | |
| | this one. Hearthlist can't book  | |
| | anyone. You can look up local    | |
| | businesses on Google and call    | |
| | them yourself.                   | |
| | [        Find pros nearby       ]| |  primary in the card
| +----------------------------------+ |
```

An emergency answer (level `emergency`) puts a card first: **Make it safe first.** "If this is an emergency, call 911 or your gas or electric company first." Then the server's emergency message, then **Call 911** (touch screens only; hidden on a desktop, where it can't dial), then Tim's safe actions, then the pro card as above. The same card shows above any error when the server attaches the message (5.4).

### 4.2 States of the Ask Tim page

Every row maps to a state the function or the browser can produce; the codes are in section 12.3.

| State | What she sees | Notes |
|---|---|---|
| **Empty** | Greeting, privacy line, "Ideas to start" chips, composer | The chips are example questions, labelled as ideas. They send at once when tapped (section 6.1) |
| **Loading the job** | Skeleton where the context chip goes; the composer is dimmed for the moment | If the job can't load: "Couldn't load this job. Check your connection and try again." with **Try again** (B4's wording). The general chat has no such step |
| **Typing** | The composer grows to four lines, then scrolls. The counter appears from 480 characters: "{n} left". Send is enabled when there is text and it is within 600 characters | Draft kept if she leaves and comes back in the same session |
| **Too long** | Counter turns to the error style with an icon and the words "{n} over". Message "That's a bit long. Keep it to 600 characters or fewer." Send dims (`aria-disabled`) | The text is never cut off silently, even when pasted |
| **Thinking** | Her message appears at once. Below it Tim's bubble shows "Tim is thinking…" (three dots, static under reduced motion). **Send** becomes **Stop** | Usually under 2 seconds before text starts |
| **Streaming** | Tim's text grows paragraph by paragraph. The page scrolls only if she is already at the bottom. **Stop** stays | Under reduced motion, whole paragraphs and steps appear as each one is complete, not word by word |
| **Answer, DIY** (`diy`, `diy_careful`) | Text with numbered steps, the "Before you start" card for `diy_careful`, one search link, **Copy**, a quiet **Find pros nearby** link | Section 5 |
| **Answer, call a pro** (`pro`) | A calm card with fixed words and one primary button; Tim's reason is in his text. No DIY steps | |
| **Answer, emergency** (`emergency`) | The "Make it safe first" card first (fixed line, the server's message, Call 911), then the pro card | |
| **Question from Tim** | Tim asks one or two short questions (his rule). It is a normal bubble; she types the answer | No special UI: no quick-reply buttons in v1 |
| **Stopped** | Partial text stays, then the line "Answer stopped." No cards or search link for a stopped answer except the quiet Find pros link | She tapped **Stop** |
| **Cut off** | Partial text stays, then "Tim's answer was cut off. Try again." with **Try again** (asks the same question again and replaces the partial text) | Stream error `upstream_timeout`, no last line, `done` with `truncated: true`, or the 58-second wait (TM-53) |
| **Couldn't answer** | "Tim couldn't answer. Check your connection and try again." **Try again** | Network error or stream error `upstream_error` (TM-52) |
| **Server problem** | "Something went wrong on our side. Try again in a little while." **Try again** | Stream error `server_error`, 403 other, 405, 500 (TM-55) |
| **Declined** (the model refuses) | "Tim can't help with that one. Try asking it a different way." | Never shows the raw refusal (TM-59, stream error `declined`) |
| **Off topic** | Tim says so himself in a normal answer ("That's outside what I can help with here. I'm best with things around the house.") | Content is Tim's |
| **Offline** | The shared offline banner: "You're offline. Tim needs a connection to answer." The chat so far stays readable. The composer keeps what she typed. **Send** is dimmed (`aria-disabled`) with "Back online to send." under it | The page itself opens offline from the app shell; there is nothing to fetch, so nothing breaks |
| **Rate-limited** | In Tim's place: "That's a lot of questions for now. Try again in about {time}." `{time}` as `find-a-pro.md` §12.5 (a minute, n minutes, n hours). Her draft stays, **Send** stays enabled, and pressing it early shows the same line | 10 an hour and 30 a day per person, 60 a day per household (D39); one line for all three (12.3) |
| **Paused** (kill switch flipped while the page is open) | "Ask Tim is taking a break. Try again later." (TM-57; also when the function says it is not set up) The chat stays readable, the composer is replaced by **Back to the job** (or **Back to jobs**) | |
| **Off** (feature off at the start) | T2: see 4.3 | |
| **Session ended** | The existing S8 log-in screen; after logging in she is brought back here. The chat is still there (it lives in this browser tab's session storage; only **Log out** clears it) | |
| **Job removed, or not a member** | B4's line "This job was removed." with **Back to jobs** | |
| **Job already done** | The chat stays usable. The context chip says the job is done. The escalation buttons are not shown (nothing to find a pro for) | Rare: a partner finished it while she was typing |
| **Thread full** | After the tenth question: "This chat is getting long. Start a new chat to keep going." **New chat** | Keeps cost and the AI's focus bounded |
| **No household** | "You'll need a household to use Tim. Set one up and come back." with **Set up your household** | 403 `no_household`; the page normally never gets here, because it sends her to `/app/start/` first (TM-63) |
| **Didn't go through** | "That didn't go through. Try again, or start a new chat." **Try again**, **New chat** | A 400 other than a full thread (TM-64) |
| **Emergency with an error** | The **Make it safe first** card, then the error line | Any error can carry the emergency message, including 429, 403 and 503 (5.4, 12.3) |

### 4.3 T2 The feature is off

When the kill switch is off:
- The Ask Tim row (T0a) and the board button (T0b) are **not rendered at all**. There is no "coming soon", no disabled button, no greyed row (the job page and the board look exactly as they did before Tim existed).
- If someone opens `/app/tim/` directly (a bookmark, an old tab), she sees one page: heading "Ask Tim isn't available right now." Body "Nothing you did caused this. Try again later." Button **Back to jobs**. The tab bar shows on this page.
- The app learns whether Tim is on from `askTimEnabled` in the public config, once per page load, before drawing the entries. If it can't ask (offline), it uses the last answer it got; if it has never had one, the entries stay hidden. Any chat already in session storage is kept but unreachable until the feature is back (it is cleared on log out).
- "Not set up yet" (no AI key configured) and "switched off" look the same to her (T2 and the Paused state). The function answers both with 503 `unavailable` (section 12).

## 5. What an answer looks like

### 5.1 What Tim sends (text) and what the page adds (cards)

Tim's text is **plain text**, per `home-repair-guidance`: a short reassurance, the hazard first, at most two clarifying questions, a "You'll need:" line, numbered steps, a "Stop and call a licensed ... if ..." line and a next step. The page turns it into screens with one small, safe renderer and a few cards. In v1 **the cards use fixed copy, driven only by the level** that arrives first (ADR 0008). There are no structured fields: no `safety_notes`, `call_pro`, `job_title_suggestion` or `category_key`, and no video rows. Anything Tim wants to say about a hazard or a reason is in his text.

| Part | How it is shown | Where it comes from |
|---|---|---|
| Paragraphs | Normal text, 16 px, 1.6 line height | Tim's text, split on blank lines |
| Numbered steps | A real ordered list, one action per line, 8 px gap | Lines that start `1. `, `2. ` and so on |
| Hyphen lists | A real unordered list | Lines that start `- ` |
| Anything else | Plain text. No Markdown, no HTML, **no links made from Tim's words** | Always |
| Level chip | See 5.6 | The `level` line |
| **Before you start** card (`diy_careful`) | A bordered note above the text: info colour, an icon and the words, never alarm red. Fixed words (TM-32) | The level |
| **Pro** card (`pro`, `emergency`) | See 5.3. Fixed words (TM-30) | The level |
| **Make it safe first** card (`emergency`, or any emergency message) | See 5.4 | The `emergency` line, or the level |
| **Search link** (`diy`, `diy_careful`) | See 5.5 | The `video_search` line, after the text |
| **Copy** | Copies Tim's plain text. Toast "Copied." | The page |
| **Find pros nearby** quiet link, on every DIY answer | One line at the foot of the answer | The page (works even if the rest never arrives) |

Rules the page enforces whatever Tim writes:
1. **Safety before steps.** The level (and the emergency card, if any) is shown before the first step. The `level` line is first in the stream, so this costs no wait; if it hasn't arrived after 2 seconds, the page shows the text as it is with the quiet **Find pros nearby** link.
2. **A `pro` or `emergency` answer shows no numbered DIY steps from Tim.** Tim's own words come from his prompt; the page also doesn't expand anything. (Tim owns this rule in the prompt, and Quinn tests the page with a deliberately bad answer.)
3. **No dollar figures from the page.** Tim's prompt says none unless sourced and dated (`home-repair-guidance`).
4. **Never "vetted", "trusted", "licensed", "recommended" or a business name about the pros on Find pros.** The card's words are fixed (TM-30).
5. **The page never lowers a level.** If the level is missing, it shows as `pro`, as the server says.

### 5.2 The four levels

| Level | Meaning | The page shows |
|---|---|---|
| `diy` | Common, low-risk fix | Text, the search link, Copy, quiet **Find pros nearby** |
| `diy_careful` | DIY is fine with precautions (water off, breaker off, ventilate, gloves) | Plus the **Before you start** card (fixed words, TM-32) above the text |
| `pro` | Too complex or risky (stop rules table) | Text with no DIY steps, then the **Pro** card (fixed words, TM-30) with the primary **Find pros nearby** (or **Add job and find pros**). No search link |
| `emergency` | Gas smell, CO, sparks or burning smell, active flooding near electrics, structural danger | **Make it safe first** card first (5.4), then Tim's safe actions, then the Pro card. No search link |

When the person says she is unsure ("I'm not comfortable doing this"), Tim agrees with no pressure, and the page shows the Pro card (the person's call is right).

**When Tim didn't rate the answer (fallback to `pro`).** If the server could not read Tim's level, it sends `pro` with `"fallback":true` on the `level` line (the field I need from Rafa, see Handoff). The answer text may then contain DIY-looking steps, and "best left to a pro" above them would contradict itself. So, for this case only: (1) the Pro card keeps its fixed heading and body (TM-30), and **TM-75** is added as one more fixed line directly under the heading, before the buttons: "Tim didn't rate this answer, so we're playing it safe. Check with a pro before you start."; (2) the level chip is **not shown**, because its hidden prefix "Tim's rating:" (TM-74) would be untrue; (3) no search link, as for any `pro`; (4) the polite status says TM-75 instead of "Tim says this one is best left to a pro." The page treats a missing `fallback` as false, and never decides this from the text or from the level alone (a real `pro` has no TM-75). Same for a level line the server could not read at all (unknown value).

### 5.3 The Pro card (T3)

| Where | Heading | Body | Button |
|---|---|---|---|
| Job chat, no pro saved, job not yet marked | This one is best left to a pro. | A pro is the safer choice for this one. Hearthlist can't book anyone. You can look up local businesses on Google and call them yourself. | **Find pros nearby** (opens the existing Needs a pro sheet B8 over this page; its primary **Mark and find pros** marks the job and opens B11) |
| Job chat, job already Needs a pro | same | same | **Find pros nearby** (opens B11 at once) |
| Job chat, a pro is already saved | This job already has a pro saved. | Call them from the job. | **Back to the job** |
| General chat | same heading | same body | **Add job and find pros** (opens the Add job sheet B2 filled in, section 6.3) |

The card's body never says the businesses are checked. The "Hearthlist doesn't check them" line is on B11 where the results are (`find-a-pro.md` §6.1), and I don't repeat it here.

### 5.4 The emergency card

Heading **Make it safe first.** First the fixed line: "If this is an emergency, call 911 or your gas or electric company first." (the line already used on the Add job sheet and B11). Under it, **the server's emergency message**, shown as plain text exactly as sent (it is Tim's fixed text, ADR 0008 section 5). Then a **Call 911** link (`tel:911`) on touch screens only. On a desktop the link would do nothing, so it isn't there; the sentence is. The page never dials by itself.

When it shows: the server sent an `emergency` line, or the level is `emergency`, or a JSON error (including a 429, a 403 `no_household` and a 503) carries an emergency message. It comes **first, above any error line and any text**, and an error never hides it. The fixed line is always shown, even if the message is missing; Tim should check that his message does not repeat it (Handoff). The owner kept the **Call 911** link, touch screens only (D39 (6); Q3 answered); Vera reviews it before release.

### 5.5 The search link (D39 (1): one link, no video rows)

D39 replaces the 1 to 3 video rows of my first draft with **one** row. Tim suggests a short phrase through the one tool; the server checks it and sends it as a `video_search` line; **the browser builds the link**: `https://www.youtube.com/results?search_query=` plus the phrase through `encodeURIComponent`. No YouTube API, no key, no titles, no channels, no thumbnails, no embeds.

| Case | What she sees |
|---|---|
| `diy` or `diy_careful`, with a `video_search` line | Heading TM-41 "Want to see it done?", then one row **Search YouTube for: {query}**, then the caution line TM-45 |
| No `video_search` line | Nothing. No empty heading |
| `pro` and `emergency` | Never. A video isn't the answer to a pro job. If the server sends a line anyway, the page ignores it |

Rules: the row is one link, at least 44 px tall, opens in a new tab with `rel="noopener noreferrer"`, and its accessible name is TM-44 ("Search YouTube for {query}, opens in a new tab"). The query shows at most two lines; the full phrase is in the accessible name. The page shows the phrase as plain text (never as HTML), and the link's address is always the YouTube results address above, never one the model wrote. The row is **not dimmed offline** (5.6). If the link fails, YouTube shows its own page; the app can't know.

### 5.6 Level chip, and answers to Sable's four questions

**Level chip (approved, with changed words).** Sable's section 5.2 proposes a chip next to "Tim · AI helper". I approve it, because a `diy` answer has no card, so the chip is the only cue of Tim's rating before the first sentence, and a screen-reader user hears it first. I changed three of the four words, because "Fine to try" and "Try with care" read as a promise that it is safe, and Tim is an AI helper, not a licensed pro (`content-integrity` rule 7). The chip says how Tim rates the job; it never says it is safe.

| Level | Sable's word | Approved word | Id |
|---|---|---|---|
| `diy` | Fine to try | **Usually a DIY job** | TM-70 |
| `diy_careful` | Try with care | **DIY, with care** | TM-71 |
| `pro` | Best for a pro | **Best left to a pro** (matches the Pro card's heading) | TM-72 |
| `emergency` | Safety first | **Safety first** (unchanged) | TM-73 |

Rules: a visually hidden prefix "Tim's rating:" (TM-74) comes before the words. The chip shows only once the `level` line has arrived, never on a stopped or errored answer that has no level, and never on the user's own messages. When the server falls back to `pro` because the level was missing or unreadable (`"fallback":true`), there is **no chip** and the Pro card carries TM-75 (see 5.2). Text and icon, never colour alone.

**(2) Videos.** Yes: D39 (1) replaces my section 5.5 video rows with the single "Search YouTube for: {query}" row. Titles, channels, "{Channel} · YouTube" and the per-video link names are retired (TM-40, TM-42, TM-43).

**(3) Bubble for her messages only.** Yes, acceptable. Her message is a right-aligned bubble; Tim's answer is a plain block across the full width, under the "Tim · AI helper" label. Steps need the full width on a 390 px phone. The speakers still differ by position, shape and label, not colour alone, and the hidden headings "You asked" and "Tim answered" stay (TM-26). In forced-colours mode her bubble keeps a real border, as Sable specified.

**(4) Search link offline.** Not dimmed. A dimmed link looks broken and, as `aria-disabled`, a screen-reader user hears "dimmed" with no way to learn why. The offline banner already says Tim needs a connection, and the link is a plain address that she can still tap once she is back online. Only **Send** is dimmed offline (TM-51).

## 6. Steps and flows

### 6.1 Ask from a job

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | B4 | **Ask Tim** (the row) | `/app/tim/?job=<uuid>`. Focus on the h1. Title "Ask Tim – Hearthlist". If a chat for this job exists in the session, it is restored |
| 2 | T1 empty | Taps an idea chip, or types and taps **Send** | The question appears. "Tim is thinking…". The chips go; focus moves to the composer |
| 3 | T1 | Waits | Streaming: the level first, then the text, then the search link after it. A polite status says "Tim has answered." |
| 4 | T1 | Replies to a question from Tim, or asks another | Steps 2 and 3 again. Up to ten questions in a chat |
| 5 | T1, in a `pro` answer | **Find pros nearby** | B8 opens over the page (or B11 if the job is already Needs a pro). Then `find-a-pro.md` takes over. Back from B11 goes to the job; opening Ask Tim again shows the chat |
| 6 | T1 | **Back** | B4, focus on the Ask Tim button |

### 6.2 Ask without a job

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | B1 | **Ask Tim** (navigation bar) | `/app/tim/`. Focus on the h1 |
| 2 | T1g | A question | As 6.1 |
| 3 | T1g, in a `pro` answer | **Add job and find pros** | See 6.3 |

### 6.3 From a general chat to a job and a pro (no new server work, three existing screens)

1. **B2 Add job** opens over the page, **title filled in** with the first words of her question (v1 has no title from Tim, ADR 0008), trimmed to the title limit, and **no category chosen** (she picks one, or leaves it). Room, due date and the rest are empty. A small line under the title says "Started from your question. Change it if it's not right." (TM-38). She taps **Save**.
2. The job is created. B8 (Needs a pro) opens at once with its normal text and **Mark and find pros**. She taps it.
3. B11 Find pros opens (ZIP once, then results).

That is one Save and one tap more than from a job. I prefer chaining the existing sheets over a new "needs a pro" switch on the Add job sheet, which stays an open owner question from the pros spec (`find-a-pro.md` Q3, default no). Juno chains the sheets; the server needs nothing new.

### 6.4 New chat

**New chat** (a quiet text button in the navigation bar, shown once there is at least one message) clears this thread at once, with no alert (HIG: don't confirm a common action). A toast "Chat cleared." offers **Undo** for 8 seconds. Focus goes to the composer.

## 7. Scope: threads, history, length

| Question | Decision | Reason |
|---|---|---|
| One job's thread or a general chat? | **Both.** A job chat per job (context from the job), and one general chat. They are separate; the context chip tells her which one she is in | The job chat gives better answers and a real place to escalate. The general chat covers "the garbage disposal is stuck" before there is a job |
| Switching | To ask something unrelated from a job chat, go back and use the board's **Ask Tim**. No in-page switch | One less control; the secondary entry already exists |
| History | **Not stored on the server in this version.** Kept only for the open session, in the browser tab's session storage, one thread per job and one general thread. It is cleared on **Log out**, when the tab or app is closed, and by **New chat**. It survives going to Find pros and back | Privacy first; Jessica may describe her home. Matches the owner's brief |
| What the AI is sent | The job's title, room and category label; the questions and answers so far in this chat (the whole thread, within the server's size cap); what she types | Nothing else: not notes, photos, ZIP, address, names or household details |
| What the AI is never sent | Photos, notes, other jobs, household or member names, the ZIP | `privacy` skill |
| Maximum question length | **600 characters** (D39). Counter from 480. Over the limit: Send is dimmed, nothing is cut | A repair question fits in a few sentences; the landing chat's 2000 is for chat in general. Fixed by D39; the page and the function keep the same number, pinned by a test |
| Maximum chat length | **10 questions** per thread (D39), then "start a new chat". Per person: 10 an hour and 30 a day; per household: 60 a day (the server counts; the page shows TM-56) | Cost and focus |
| Shared with the household? | **No.** A chat is private to the person's own browser session; Tim never writes to the job. **Copy** puts the steps on her clipboard so she can text them | No hidden "who asked what" for a partner to read; no blame. A "save to the job's notes" idea is a later design (notes are editable only by the creator and the assignee) |
| Photos | Not in this version | EXIF and cost need their own design |

## 8. Kill switch and "not live" honesty

- One switch, `ASK_TIM_ENABLED`, **off by default** (only the exact value "true" turns it on). The page learns it from `askTimEnabled` in the public config, once per page load. Off means **hidden** (4.3), never disabled.
- While the owner hasn't published the Terms and Privacy Policy that cover Tim sending text to an AI service, Tim is for test accounts only, as with Find pros nearby (D31) (D39 (3)).
- Anywhere the product says what is live (the product document, `hearthlist-product`, the landing page, `netlify/lib/system-prompt.mjs`), Tim stays "planned" or absent until it is live and QA-passed (D30). The orchestrator syncs them together.
- Tim's persona never claims to be human, licensed or insured, never names a business or brand, and never calls anyone vetted or trusted (`content-integrity`). The label "AI helper" is on the greeting, on every answer and in the disclaimer.

## 9. Copy deck (every string)

Sentence case, "job" never "task", "pro" never "contractor", no "oops", no blame, a next step on every error. The brand voice is a neighbour who has fixed a few things around the house.

### 9.1 Entry points

| Id | Element | Text |
|---|---|---|
| TM-01 | Job page row, text | Not sure how to fix it? |
| TM-02 | Job page row, button | Ask Tim |
| TM-03 | Job page row, accessible name | Ask Tim about: {job title} |
| TM-04 | Board navigation bar button | Ask Tim |
| TM-05 | Board button, accessible name | Ask Tim, a home repair helper |

### 9.2 The page

| Id | Element | Text |
|---|---|---|
| TM-10 | h1, document title | Ask Tim · Ask Tim – Hearthlist |
| TM-11 | Back link | {job title} (job chat) · Jobs (general chat) |
| TM-12 | Greeting, job chat | Hi, I'm Tim, an AI helper for home repairs. Tell me what's going on with this job and I'll suggest where to start. |
| TM-13 | Greeting, general | Hi, I'm Tim, an AI helper for home repairs. What's going on at home? |
| TM-14 | Privacy line, job chat | Tim sees this job's title, room and category, plus what you type. Not your photos, notes or address. Your question is sent to an AI service to get an answer. Chats aren't saved to your account. |
| TM-15 | Privacy line, general | Tim sees only what you type. Your question is sent to an AI service to get an answer. Chats aren't saved to your account. |
| TM-16 | Context chip (hidden prefix) | About this job: {title} · {room} · {category} (room left out if empty) |
| TM-17 | Ideas heading | Ideas to start |
| TM-18 | Ideas, job chat | How do I fix this? · Can I do this myself? · What will I need? |
| TM-19 | Ideas, general | How do I stop a dripping faucet? · Why does my toilet keep running? · Is it safe to fix an outlet myself? |
| TM-20 | Composer, accessible name · placeholder | Your question for Tim · Describe what's happening |
| TM-21 | Buttons | Send · Stop |
| TM-22 | Disclaimer (always under the composer) | Tim is an AI helper, not a licensed pro. Follow local codes, and when in doubt, call a pro. |
| TM-23 | Counter | {n} left · {n} over |
| TM-24 | Too long | That's a bit long. Keep it to 600 characters or fewer. |
| TM-25 | Answer label | Tim · AI helper |
| TM-26 | Her message label (hidden) | You asked |
| TM-27 | Thinking | Tim is thinking… |
| TM-28 | Done (status, not shown) | Tim has answered. |
| TM-29 | Quiet foot link, DIY answer | Not working out? Find pros nearby · (general chat) Not working out? Add job and find pros |
| TM-30 | Pro card | This one is best left to a pro. · A pro is the safer choice for this one. · Hearthlist can't book anyone. You can look up local businesses on Google and call them yourself. · Find pros nearby · Add job and find pros |
| TM-31 | Pro card, pro already saved | This job already has a pro saved. · Call them from the job. · Back to the job |
| TM-32 | Safety card, careful | Before you start · Switch off the water, power or gas this repair touches before you begin. If you're unsure at any step, stop and call a pro. |
| TM-33 | Emergency card | Make it safe first. · If this is an emergency, call 911 or your gas or electric company first. · {the server's emergency message, plain text, shown under that line} · Call 911 |
| TM-34 | Copy | Copy · toast: Copied. |
| TM-35 | New chat | New chat · toast: Chat cleared. · Undo |
| TM-36 | Thread full | This chat is getting long. Start a new chat to keep going. · New chat (also the server's 400 `thread_full`) |
| TM-37 | Job done notice, in the chip | This job is done. |
| TM-38 | Suggested job line (on B2) | Started from your question. Change it if it's not right. |

### 9.3 The search link (D39: one link, no video rows)

| Id | Element | Text |
|---|---|---|
| TM-40 | Retired (was "Videos to watch"). Do not reuse | |
| TM-41 | Heading, above the search row | Want to see it done? |
| TM-42 | Retired (was the row sub-line). Do not reuse | |
| TM-43 | Retired (was the video link name). Do not reuse | |
| TM-44 | The search row | Search YouTube for: {query} · accessible name: Search YouTube for {query}, opens in a new tab |
| TM-45 | Caution under the row | Hearthlist hasn't reviewed what you'll find, so check that a video matches your problem, and don't skip the safety steps. |

### 9.4 States and errors

| Id | Situation | Text |
|---|---|---|
| TM-50 | Offline banner | You're offline. Tim needs a connection to answer. |
| TM-51 | Send dimmed, under the button | Back online to send. |
| TM-52 | Couldn't answer | Tim couldn't answer. Check your connection and try again. · Try again (also a network error) |
| TM-53 | Cut off | Tim's answer was cut off. Try again. · Try again (also a stream with no last line, and `done` with `truncated: true`) |
| TM-54 | Stopped | Answer stopped. |
| TM-55 | Server problem | Something went wrong on our side. Try again in a little while. · Try again (also `server_error`, 403 other than no household, 405 and 500) |
| TM-56 | Rate-limited | That's a lot of questions for now. Try again in about {time}. (also the household limit; no time: TM-67) |
| TM-57 | Paused | Ask Tim is taking a break. Try again later. · Back to the job · Back to jobs (also used when the function says it is not set up) |
| TM-58 | Feature off (T2) | Ask Tim isn't available right now. · Nothing you did caused this. Try again later. · Back to jobs |
| TM-59 | Declined | Tim can't help with that one. Try asking it a different way. |
| TM-60 | Job couldn't load | Couldn't load this job. Check your connection and try again. · Try again |
| TM-61 | Job removed | This job was removed. · Back to jobs |
| TM-62 | Session ended | The existing S8 wording (`auth.md` §8) |
| TM-63 | No household (403 `no_household`) | You'll need a household to use Tim. Set one up and come back. · Set up your household (goes to `/app/start/`) |
| TM-64 | Other 400 | That didn't go through. Try again, or start a new chat. · Try again · New chat |
| TM-67 | Rate-limited, no time given | That's a lot of questions for now. Try again in a little while. |

### 9.5 Level chip (optional, approved with changed words; see 5.6)

| Id | Level | Words | Hidden prefix |
|---|---|---|---|
| TM-70 | `diy` | Usually a DIY job | TM-74 |
| TM-71 | `diy_careful` | DIY, with care | TM-74 |
| TM-72 | `pro` | Best left to a pro | TM-74 |
| TM-73 | `emergency` | Safety first | TM-74 |
| TM-74 | Hidden prefix, read before the chip | Tim's rating: |
| TM-75 | Fallback line, inside the Pro card under the TM-30 heading, only when the `level` line has `fallback: true` (no chip then) | Tim didn't rate this answer, so we're playing it safe. Check with a pro before you start. |

## 10. Accessibility (WCAG 2.2 AA)

**Focus and order**
- Arriving on the page: focus on the h1 (`tabindex="-1"`), never on the composer. Autofocusing the field opens the phone keyboard and hides the context (the same rule as `auth.md`). Tab order: skip link, back link, **New chat** (if shown), h1, the ideas, the conversation (links and buttons inside answers in reading order), the composer, **Send** or **Stop**.
- Tapping an idea sends it; the chips disappear, so focus moves to the composer. When **Send** turns into **Stop** while it has focus, focus moves to **Stop**; when the answer finishes and **Stop** has focus, focus moves to the composer.
- Back returns focus to the **Ask Tim** button that opened the page. Opening B8 over the page returns focus to its opener when closed. **Mark and find pros** moves focus to B11's h1 (the same as `find-a-pro.md` §13).
- **Undo** (new chat) is reachable by keyboard for its 8 seconds and the timer pauses on hover and focus (WCAG 2.2.1).

**Live regions, not a flood**
- The streaming text is **not** a live region. The conversation is a labelled group (`role="log"` with `aria-live="off"`, name "Conversation with Tim") so a screen reader doesn't read every word as it arrives.
- A separate, visually hidden `role="status"` (polite) says "Tim is thinking…" once when she sends, then "Tim has answered." when the whole answer is in. For `pro` it says "Tim says this one is best left to a pro."
- The emergency card is announced once with `role="alert"` ("Make it safe first. If this is an emergency, call 911 or your gas or electric company first." and then the server's message). When it comes with an error, the card is announced first and the error line second; there is one alert at a time.
- Errors use `role="alert"` once, next to the message, and focus stays where it was.
- Each message is an `article` with a hidden heading: "You asked" or "Tim answered". Steps are a real `<ol>`, lists real lists, so a screen reader can jump by list.
- Auto-scroll happens only if she was already at the bottom, so a person reading an earlier step is not pulled away. There is no smooth scrolling under reduced motion.

**Pausing and stopping** (WCAG 2.2.2): **Stop** ends a streaming answer at any time. Under `prefers-reduced-motion`, the answer appears in whole paragraphs, the dots are static and no transitions run.

**Targets and text**: every control is at least 44 by 44 px (chips, Send, Stop, Copy, New chat, back link, the search link, every card button). The text uses rem units and reflows at 320 px and 200% text: chips wrap, **Send** goes under the field, cards are one column. Nothing relies on colour alone: cards have an icon and a heading, counter errors have an icon and words.

**No drag, no swipe-only gesture**: everything is a button or link. Selecting text and **Copy** both work for people who can't long-press.

**Labels**: the composer's accessible name is "Your question for Tim" and a visible placeholder; there is no separate visible label, as in the landing page chat, to save one line on a phone with the keyboard open. (A deliberate choice; Quinn checks it with a screen reader.)

**External links** (the search link, Call 911): the icon and words "opens in a new tab" are part of the accessible name; the visible text is contained in it (WCAG 2.5.3).

**Focus not obscured** (WCAG 2.4.11): the composer is pinned, so the conversation has `padding-bottom` and `scroll-padding-bottom` for it and the keyboard (use the visual viewport on phones). Safe-area padding on the composer.

**Other**: `lang="en"`; text is real text (selectable); the AI's words are never turned into links; contrast checked on the glass surfaces at their worst background by Sable.

## 11. Fairness, privacy and integrity

- **Fairness.** Every member sees the same entries and gets the same answers; nobody is "the one who asks". Tim never says which partner should do what, takes no side if she mentions her partner, and makes no changes to the job. Marking Needs a pro is the existing "any member" action, by her tap. A chat is private to the person's own session, so a question is never turned into evidence about who didn't fix the tap.
- **Privacy.** The server stores nothing of a chat; no logs of question text (IDs and event names only); no analytics with text (`privacy` skill, rules 4 and 5). The privacy line says plainly that the question goes to an AI service. Photos, notes, ZIP and names never leave the household. Tim never asks for an address or full name. Chats sit in session storage in the browser; Log out clears them. Shared-phone worry: the chat is gone when the tab or app is closed.
- **Integrity.** AI output is labelled as AI at every answer. No invented videos: the only video link is a YouTube search that the browser builds from a phrase the server checked. No statistics or prices from the page. No "vetted", "trusted", "licensed" or "recommended" about any business, and no mention of Tim on the landing page or in the chat helper until it is live. The disclaimer is always visible. Escalation says Hearthlist doesn't book anyone.

## 12. What the function and the page agree on (ADR 0008, D39)

This section follows `docs/adr/0008-ask-tim.md` (Theo, status proposed) and `docs/decisions.md` D39. Where this file and the ADR differ, the ADR wins; tell me and I will fix the file.

### 12.1 The contract the screens use

| Need | What the screens use |
|---|---|
| Auth | `POST /api/tim`, signed-in people only. A 401 sends her to the log-in screen (S8) |
| Switch | `askTimEnabled` in `GET /api/public-config`, read once per page load. Off unless the owner sets it to on. No separate call for Tim, and no separate AI key (Tim uses the existing `ANTHROPIC_API_KEY`) |
| Request | `job_id` (optional) and the messages. The page never sends the job's title, room or category: the server reads them itself, as the caller, so only a member gets them |
| Limits (D39) | 600 characters per question; 10 questions per chat; 10 an hour and 30 a day per person; 60 a day per household. The page keeps the first two as constants pinned to the function by a test; it does not fetch them. The other three are the server's, and the page only shows the 429 line |
| Household | A person with no household can't use Tim (403 `no_household`). The page already sends her to `/app/start/` before she reaches Tim, so this answer is a backstop (TM-63) |
| Stream order | Lines of JSON, in this order: `level` (always first when there is text), `emergency` (only when the server's safety check matched), `text` lines, `video_search` (at most once, after the text, only for `diy` and `diy_careful`), then `done` or `error` |
| Levels | `diy`, `diy_careful`, `pro`, `emergency`. The page never lowers one. A missing level shows as `pro` (the server's rule) |
| No structured fields in v1 | None of `safety_notes`, `call_pro`, `job_title_suggestion`, `category_key`, and no video title, channel or link rows. Cards use fixed copy driven by the level (5.1). The one link is "Search YouTube for: {phrase}", built in the browser from the `video_search` line |
| Logs | No question or answer text, no job title |
| Stream limits | The page gives up at 58 seconds with no last line and shows TM-53 |
| Test | A deliberately bad answer (steps at a `pro` level; Markdown; a pasted link) must still render safely as plain text |

### 12.2 Order of what she sees

1. She sends. "Tim is thinking…". The page holds Tim's text until the `level` line arrives, or for at most 2 seconds, then shows the text as it is with the quiet **Find pros nearby** link.
2. `level`: the chip (5.6) and, for `diy_careful`, the **Before you start** card, then for `pro` the **Pro** card is queued below the text.
3. `emergency`: the **Make it safe first** card goes first, above everything, and is announced once (10).
4. `text` lines grow the answer.
5. `video_search`: the search row appears after the text, with its heading and caution line.
6. `done`: "Tim has answered." If `truncated` is true, the answer stays and TM-53 shows under it. `error`: see 12.3.

### 12.3 What each answer or error shows

An `emergency` line can arrive with any answer **or any error, including a 429**, because the server's safety check runs first and the same message is attached to JSON errors. Whenever there is an emergency message, the **Make it safe first** card shows (5.4) **above** the error line below. The card never waits for the error to clear, and an error never hides it.

| What comes back | State | Copy id |
|---|---|---|
| Stream `error` `declined` | Declined | TM-59 |
| Stream `error` `upstream_error` | Couldn't answer, **Try again** | TM-52 |
| Stream `error` `upstream_timeout` | Cut off, **Try again** | TM-53 |
| Stream `error` `server_error` | Server problem, **Try again** | TM-55 |
| No `done` or `error` line, or the 58-second wait, or `done` with `truncated: true` | Cut off, **Try again** | TM-53 |
| 400 `thread_full` | Thread full, **New chat** | TM-36 |
| 400, any other (the page checks length first, so this is rare) | Didn't go through | TM-64 |
| 401 | Session ended, S8 | TM-62 |
| 403 `no_household` | No household, button to set one up | TM-63 |
| 403, any other | Server problem | TM-55 |
| 404 `not_found` | Job removed or not hers | TM-61 |
| 405 and 500 | Server problem | TM-55 |
| 429 `rate_limited` | Rate-limited, with `{time}` from `retry_after_seconds`; if the body has none, TM-67 | TM-56, TM-67 |
| 503 `unavailable` (with or without `reason`) | Paused | TM-57 |
| Network error before any line | Couldn't answer | TM-52 |

She never sees a status number, a code word or `reason`. "Not set up" and "switched off" are the same screen (TM-57 and T2).

The 429 line does not say which limit she hit (hour, day or household), because the server gives one code. The words work for all three: "That's a lot of questions for now."

## 13. What each agent gets from this

- **Juno (`mobile-pwa-expert`)**: the routes `/app/tim/` and `/app/tim/?job=`; the job-page row (E1) and the board button (E2); the renderer (paragraphs, ordered lists, hyphen lists, nothing else, no links from model text); the NDJSON reader and the error map (12.3); the fixed-copy cards by level (5.1); the one search link built in the browser (5.5); the emergency card on any error (5.4); the level chip (5.6); session-storage threads keyed by job; chaining B2, B8 and B11 (6.3); the flag from `askTimEnabled` (4.3); the tab bar hidden on the Tim page and shown on T2. Reuse the pinned-footer and banner components.
- **Sable (`ui-designer-apple-liquid-glass`)**: `docs/design/visual/ask-tim.md` is drawn; it follows this file (chip words TM-70 to TM-73, one search row, no dimmed search link, an emergency card with a fixed line and a message).
- **Rafa (`api-integration-expert`)**: `docs/api/tim.md` per ADR 0008. Please state the 429 body (`retry_after_seconds`?) and the `emergency` field on JSON errors.
- **Tim (`home-repair-expert`)**: `tim-prompt.mjs` produces the `LEVEL:` first line with the four levels, states the hazard first, gives no DIY steps for `pro` and `emergency`, asks at most two questions and no personal details, gives no prices, never claims to be human or licensed, never names a business or brand, never takes a side between partners, and writes the "Stop and call" and "Needs a pro" lines as in the dripping-tap example. Tim's text now carries the reason for a pro (the card has no reason field).
- **Theo (`software-architect`)**: ADR 0008 is the contract; this file follows it.
- **Vera (`security-expert`)**: review before anything ships: user text sent to Claude, a job title inside the prompt (prompt injection), the search link (built in the browser from a validated phrase), chats in session storage, rate limits and spend, no logging of text.
- **Quinn (`qa-engineer`)**: scenarios in section 15.
- **Orchestrator**: keep Tim off the landing page, product document, `system-prompt.mjs` and the chat helper until live; sync them together when it is.
- **Ada (`data-auth-engineer`)**: the counting RPC `ask_tim_begin` (ADR 0008 section 3). Nothing else.

## 14. Open questions for the owner

Q1 and Q2 from the first draft are **answered by D39** (3) and (6): Ask Tim is for test accounts only, the same gate as Find pros nearby (D31), until the Terms and Privacy Policy say questions go to an AI service; and Tim uses the existing `ANTHROPIC_API_KEY`, with no separate key (the owner may set a monthly spend limit in the Anthropic Console). Nothing is blocking.

One small choice was left; the owner has answered it:

| # | Question | Default |
|---|---|---|
| Q3 | Keep the **Call 911** link on touch screens in an emergency answer (5.4)? | **Answered (D39 (6), owner, 2026-12-15): keep it, phones only.** Vera reviews it before release |

Decisions I made that you may overrule: **no Ask Tim item in More** (2.1; one line to add if you want it), **no fourth tab for now** (2.2), and **Call 911** link on touch screens in an emergency answer (5.4; kept by the owner, Q3).

## 15. Scenarios for Quinn

1. Job page, Open job: the Ask Tim row shows below the actions; Done, Checked and removed jobs show none.
2. Ask Tim from the job: the chip shows title, room and category; the tab bar is hidden; focus is on the h1; Back returns focus to the row's button.
3. Idea chip sends at once and disappears; focus is on the composer.
4. A 601-character paste: counter says "1 over", Send is dimmed, nothing is cut; at 600 it sends.
5. Streaming: a screen reader hears "Tim is thinking…" and "Tim has answered." only, not each word; **Stop** keeps the partial text and shows "Answer stopped."
6. `diy_careful`: the **Before you start** card (fixed words, TM-32) is above the first step. `pro`: no numbered steps, the card's **Find pros nearby** opens B8 for an unmarked job, B11 for a Needs a pro job.
7. General chat `pro` answer: **Add job and find pros** opens B2 with the title started from her question (TM-38) and no category; Save, then B8, then B11.
8. `emergency`: the card comes first and is announced once; **Call 911** shows on a phone and not on a desktop.
9. Search link: one row "Search YouTube for: {query}" under the heading TM-41, only for `diy` and `diy_careful`; the link goes to `https://www.youtube.com/results?search_query=` and nowhere else; it opens in a new tab with the name TM-44; no video titles, channels or thumbnails ever show.
10. Offline: the chat stays readable; the draft stays; Send is dimmed with "Back online to send."; back online it works.
11. Rate-limited, paused, off (also `not_configured`, which looks the same as paused): the three lines in 9.4; with the switch off the row and button are not in the page, and `/app/tim/` shows T2.
12. Reload keeps the chat; Log out clears it; **New chat** clears it, and **Undo** brings it back within 8 seconds.
13. 320 px and 200% text: nothing clipped; composer and cards usable; reduced motion shows whole paragraphs and static dots.
14. A bad answer (steps inside a `pro` level, Markdown, a pasted link, HTML) renders as plain text with no active link.
15. Two members, one job: each has their own chat; neither sees the other's; no History line is added to the job.
16. Stream order: with a mocked stream `level`, `text`, `video_search`, `done`, the card or chip for the level shows before the first sentence; a stream whose `level` arrives late (over 2 seconds) shows the text with the quiet **Find pros nearby** link; a missing `done` and `error` shows TM-53.
17. Emergency on errors: an `emergency` message in the stream, and in a 429, a 403 `no_household` and a 503 body, each shows "Make it safe first" with Call 911 (touch screens) above the error line; the 429 still shows TM-56.
18. Error map: each code in 12.3 shows its own line (TM-52, TM-53, TM-55, TM-56, TM-57, TM-59, TM-61, TM-63, TM-64, TM-36) and nothing else; no raw code or status is ever on screen.
19. No household: a 403 `no_household` shows TM-63 with **Set up your household** (to `/app/start/`); a person with no household who opens `/app/tim/` is sent to `/app/start/` first.
20. Limits: the 11th question is never sent (the page shows TM-36 after the 10th answer); a 600-character question sends, 601 does not; a 429 shows the time from `retry_after_seconds`, or TM-67 when there is none.
21. Search link: shows only for `diy` and `diy_careful`; a phrase with a quote or `<` is built into the URL safely (`encodeURIComponent`) and shown as text; no link for `pro` or `emergency`; offline the link is not dimmed.
22. Level chip: the four words (TM-70 to TM-73) with their hidden prefix (TM-74); no chip while streaming before the level, none on a stopped or errored answer with no level.
23. Fallback: a stream `{"type":"level","level":"pro","fallback":true}` followed by numbered steps shows the Pro card with TM-75 under its heading, no chip and no search link; the same stream without `fallback` shows no TM-75 and the chip "Best left to a pro".

## Handoff
Status: done
Changed: docs/design/flows/ask-tim.md (only this file; no commits)
Verified: read `docs/adr/0008-ask-tim.md` and `docs/decisions.md` D39, Sable's `docs/design/visual/ask-tim.md` (sections 1, 5.2, 6, 7), and the HIG notes in `knowledge/ux-designer-apple-hig/`; checked that every copy id used in sections 4 to 15 is defined in section 9 and that no section asks for `safety_notes`, `call_pro`, `job_title_suggestion`, `category_key` or video rows in v1 (a text search of this file; they remain only where I say they are not used). No code run (design only). I did not read `docs/api/tim.md` or `docs/api/ask-tim-notes.md`, so the exact JSON body of a 429 (does it carry `retry_after_seconds`?) and of the `emergency` field on errors comes from ADR 0008 only. I did not re-fetch Apple's pages.

Copy ids for Juno and Quinn (section 9 has the full text):
- Changed text: TM-30 (Pro card: Tim's reason removed, fixed body), TM-32 (Before you start: fixed body added), TM-33 (Make it safe first: fixed line, then the server's emergency message as plain text, then Call 911), TM-38 (suggested-job line now says "Started from your question"), TM-41 (heading of the one search row; the "Videos to watch" variant is gone), TM-44 (the one "Search YouTube for: {query}" row), TM-45 (one caution line, search wording only), TM-52 (now `upstream_error`), TM-53 (now `upstream_timeout`, a stream with no last line, and `done` with `truncated: true`), TM-55 (now also `server_error`, 403 other than `no_household`, 405 and 500), TM-56 (also the household limit), TM-57 (also `not_configured`), TM-36 (also the server's 400 `thread_full`).
- Retired, do not reuse: TM-40 ("Videos to watch"), TM-42 (row sub-line), TM-43 (video link name).
- New: TM-63 (no household), TM-64 (other 400), TM-67 (429 with no time), TM-70 to TM-73 (level chip words), TM-74 (chip hidden prefix), TM-75 (fallback line when Tim's level was missing; T22).
- Unchanged: TM-01 to TM-29, TM-31, TM-34, TM-35, TM-37, TM-50, TM-51, TM-54, TM-58 to TM-62.
Answers to the coordinator's four questions: section 5.6. (1) Chip: keep it, with three of Sable's four words reworded (TM-70 to TM-73). (2) Yes: D39 (1) replaces section 5.5's video rows with the one search row. (3) Yes: her bubble, Tim's plain full-width blocks. (4) No: the search link is not dimmed offline.
Needs: mobile-pwa-expert → build to this file: fixed-copy cards by level, one search link built in the browser (`https://www.youtube.com/results?search_query=` plus `encodeURIComponent(query)`), the error map in 12.3, the emergency card on any error (including 429 and 403), the level chip (5.6), the new copy ids
Needs: qa-engineer → scenarios 9, 11 and 16 to 22 in section 15 (changed or new); copy-id coverage for the ids listed above
Needs: ui-designer-apple-liquid-glass → Sable's section 6 and 5.2 follow this file: chip words TM-70 to TM-73; the emergency card holds a fixed line plus a server message (a taller body); no video-row title or channel styles; no dimmed state on the search link (the `[data-offline]` look is not used there)
Needs: home-repair-expert → check that the emergency message in `EMERGENCY_BACKSTOP` does not repeat the fixed line "If this is an emergency, call 911 or your gas or electric company first." in the same words, because the card shows both (5.4); and that `LEVEL:` fallback `pro` reads right next to a DIY-sounding answer
Needs: api-integration-expert → in `docs/api/tim.md`, state whether a 429 body carries `retry_after_seconds` and the exact shape of `emergency` on JSON errors; the page's TM-56 and TM-67 depend on it
Needs: orchestrator → Q1, Q2 and Q3 are all answered (D39 (3) and (6)); no owner question is open in this file
Needs: api-integration-expert → T22: add `"fallback":true` to the `level` line when the server fell back to `pro` (missing or unreadable header); omit it otherwise; document it in `docs/api/tim.md` (it currently has no marker)
Risks / open questions: (a) the emergency card shows two sentences about 911 if Tim's fixed message also says it (5.4); (b) the `pro` fallback when the `LEVEL:` header is missing shows the Pro card over a DIY-sounding answer, which the eval must keep rare; (c) with no structured fields, the general-chat job title is the first words of her question, which may be long: Juno trims it to the Add job sheet's title limit and she can edit it; (d) the 429 time is only as good as `retry_after_seconds`; (e) the **Call 911** link and the session-storage chats still need Vera's yes; (f) not read by me: YouTube's terms, Anthropic's terms
# Flow spec: Ask Tim (home-repair helper)

Owner: Wren (UX). Status: draft for review, 2026-12-15, card T2. Source of the request: the owner, 2026-12-15, recorded as `docs/decisions.md` D38 ("let the team decide" where it goes). Design only: nothing here is built. Sable draws it, Juno builds it in `site/app/`, Rafa builds the function, Tim (`home-repair-expert`) owns what the AI says, Vera reviews, Quinn tests.
Format: `ux-flows` skill. Builds on `docs/design/flows/job-board.md` (B1 board, B4 job detail, More sheet, §14 accessibility, §12 copy), `docs/design/flows/find-a-pro.md` (B11, the Needs a pro sheet B8) and `docs/design/flows/app-shell.md`.
Sources: the repo files above; `knowledge/ux-designer-apple-hig/docs/` (HIG notes fetched 2026-12-07; I did not re-fetch any Apple page today); `.claude/skills/home-repair-guidance` and `knowledge/home-repair-expert/examples/01-dripping-tap.md` for the shape of Tim's answers (plain text, safety first, stop points, a search phrase for videos). Not read by me: YouTube's terms, Anthropic's terms. Both are flagged in section 13.

**Marks.** `[Q#]` is an open question for the owner (section 14). Ids `T1` to `T6` are screens. Copy ids `TM-nn` are in section 9. "Level" means how Tim rates a question: `diy`, `diy_careful`, `pro` or `emergency` (section 5).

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
| 6 | **One chat per job, plus one general chat.** Kept only for the open session. **Nothing is stored on the server.** Questions are limited to **600 characters**. | Section 7 |
| 7 | **Safety comes before steps, and a "pro" or "emergency" answer has no DIY steps.** The page shows a calm card with one button to the existing Needs a pro and Find pros nearby flow. | `home-repair-guidance` stop rules; the owner's brief |
| 8 | **Everything Tim says is labelled as an AI suggestion**, with the disclaimer always visible under the composer. | `content-integrity` rule 7; the owner's disclaimer line |
| 9 | **Videos are links, never embeds, never thumbnails.** One to three rows (title and channel), plus a **Search YouTube for: …** link. Until Rafa's approach is decided, only the search link shows. | The CSP allows no third-party images or frames; Tim must never write a video link from memory (`home-repair-guidance`) |
| 10 | **Tim never changes the job by himself.** Marking a job Needs a pro, adding a job, copying steps: always her tap. | Fairness and confirmation of AI output (`content-integrity` rule 7) |
| 11 | **The feature can be switched off. Off means hidden**: no row, no button; the direct address shows one calm page. | Kill switch, section 8 |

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

A signed-in person with no household is sent to `/app/start/` like every other app page.

## 4. Screens and states

| Id | Screen | Empty | Loading | Error | Offline | Permission denied | Success |
|---|---|---|---|---|---|---|---|
| T0a | Ask Tim row (on B4) | n/a (hidden when the feature is off or the job is done) | Part of B4's skeleton | n/a | Shown; the page opens offline (T1 offline) | Not a member: B4's lines | Opens T1 |
| T0b | Ask Tim button (on B1) | n/a | Hidden until the feature flag is known | n/a | Shown, from the last known flag | n/a | Opens T1 |
| T1 | Ask Tim page, job chat | Greeting, context chip, ideas, composer | Skeleton chip while the job loads; then thinking | Section 4.2 | Read-only chat, Send dimmed | S8; job removed | Answer, with steps and cards |
| T1g | Ask Tim page, general chat | Greeting, ideas, composer | Thinking | As T1 | As T1 | S8 | As T1 |
| T2 | Feature off (direct address) | n/a | n/a | n/a | n/a | n/a | One calm page, Back to jobs |
| T3 | Escalation card inside an answer | n/a | Busy on its button | Per target screen | Button dimmed with reason | Per target screen | Opens B8, B2 or B11 |
| T4 | Video list inside an answer | Only the search link | n/a | n/a | Links dimmed with reason | n/a | Opens YouTube in a new tab |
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
| Tim · AI helper                      |
| Good news: a drip is usually a worn  |
| part and a common DIY fix.           |
| +----------------------------------+ |
| | Before you start                 | |  safety card (level diy_careful)
| | Turn the water off first, at the | |
| | shutoff valves under the sink.   | |
| +----------------------------------+ |
| You'll need: an adjustable wrench... |
| 1. Close the shutoff valves...       |
| 2. Plug the drain with a rag...      |
| 3. ...                               |
| Stop and call a licensed plumber if  |
| the valves won't close or ...        |
|                                      |
| Videos to watch                      |
| [ Title of a video                 ] |  0 to 3 rows
|   Channel name · YouTube ↗           |
| [ Search YouTube for: replace ... ↗] |  always last
| Tim found these on YouTube. ...      |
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
| Tim · AI helper                      |
| This one is best left to a pro.      |
| +----------------------------------+ |
| | A gas water heater mixes gas,    | |  reason is Tim's sentence
| | hot water and venting. ...       | |
| | Until someone comes: ...         | |
| |                                  | |
| | Hearthlist can't book anyone.    | |
| | You can look up local businesses | |
| | on Google and call them yourself.| |
| | [        Find pros nearby       ]| |  primary in the card
| +----------------------------------+ |
```

An emergency answer (level `emergency`) puts a card first: **Make it safe first.** "If this is an emergency, call 911 or your gas or electric company first." Then Tim's short safe actions, then **Call 911** (touch screens only; hidden on a desktop, where it can't dial), then the pro card as above.

### 4.2 States of the Ask Tim page

Every row maps to a state the function or the browser can produce; Rafa's codes are in section 12.

| State | What she sees | Notes |
|---|---|---|
| **Empty** | Greeting, privacy line, "Ideas to start" chips, composer | The chips are example questions, labelled as ideas. They send at once when tapped (section 6.1) |
| **Loading the job** | Skeleton where the context chip goes; the composer is dimmed for the moment | If the job can't load: "Couldn't load this job. Check your connection and try again." with **Try again** (B4's wording). The general chat has no such step |
| **Typing** | The composer grows to four lines, then scrolls. The counter appears from 480 characters: "{n} left". Send is enabled when there is text and it is within 600 characters | Draft kept if she leaves and comes back in the same session |
| **Too long** | Counter turns to the error style with an icon and the words "{n} over". Message "That's a bit long. Keep it to 600 characters or fewer." Send dims (`aria-disabled`) | The text is never cut off silently, even when pasted |
| **Thinking** | Her message appears at once. Below it Tim's bubble shows "Tim is thinking…" (three dots, static under reduced motion). **Send** becomes **Stop** | Usually under 2 seconds before text starts |
| **Streaming** | Tim's text grows paragraph by paragraph. The page scrolls only if she is already at the bottom. **Stop** stays | Under reduced motion, whole paragraphs and steps appear as each one is complete, not word by word |
| **Answer, DIY** (`diy`, `diy_careful`) | Text with numbered steps, the "Before you start" card for `diy_careful`, videos, **Copy**, a quiet **Find pros nearby** link | Section 5 |
| **Answer, call a pro** (`pro`) | A calm card with the reason and one primary button. No DIY steps | |
| **Answer, emergency** (`emergency`) | The "Make it safe first" card first, then the pro card | |
| **Question from Tim** | Tim asks one or two short questions (his rule). It is a normal bubble; she types the answer | No special UI: no quick-reply buttons in v1 |
| **Stopped** | Partial text stays, then the line "Answer stopped." No cards or videos for a stopped answer except the quiet Find pros link | She tapped **Stop** |
| **Cut off** | Partial text stays, then "Tim's answer was cut off. Try again." with **Try again** (asks the same question again and replaces the partial text) | Network dropped, or the 60-second limit |
| **Couldn't answer** | "Tim couldn't answer. Check your connection and try again." **Try again** | Network error or an upstream failure |
| **Server problem** | "Something went wrong on our side. Try again in a little while." **Try again** | |
| **Declined** (the model refuses) | "Tim can't help with that one. Try asking it a different way." | Never shows the raw refusal |
| **Off topic** | Tim says so himself in a normal answer ("That's outside what I can help with here. I'm best with things around the house.") | Content is Tim's |
| **Offline** | The shared offline banner: "You're offline. Tim needs a connection to answer." The chat so far stays readable. The composer keeps what she typed. **Send** is dimmed (`aria-disabled`) with "Back online to send." under it | The page itself opens offline from the app shell; there is nothing to fetch, so nothing breaks |
| **Rate-limited** | In Tim's place: "That's a lot of questions for now. Try again in about {time}." `{time}` as `find-a-pro.md` §12.5 (a minute, n minutes, n hours). Her draft stays, **Send** stays enabled, and pressing it early shows the same line | Limits are Rafa's (section 12) |
| **Paused** (kill switch flipped while the page is open) | "Ask Tim is taking a break. Try again later." The chat stays readable, the composer is replaced by **Back to the job** (or **Back to jobs**) | |
| **Off** (feature off at the start) | T2: see 4.3 | |
| **Session ended** | The existing S8 log-in screen; after logging in she is brought back here. The chat is still there (it lives in this browser tab's session storage; only **Log out** clears it) | |
| **Job removed, or not a member** | B4's line "This job was removed." with **Back to jobs** | |
| **Job already done** | The chat stays usable. The context chip says the job is done. The escalation buttons are not shown (nothing to find a pro for) | Rare: a partner finished it while she was typing |
| **Thread full** | After the tenth question: "This chat is getting long. Start a new chat to keep going." **New chat** | Keeps cost and the AI's focus bounded |

### 4.3 T2 The feature is off

When the kill switch is off:
- The Ask Tim row (T0a) and the board button (T0b) are **not rendered at all**. There is no "coming soon", no disabled button, no greyed row (the job page and the board look exactly as they did before Tim existed).
- If someone opens `/app/tim/` directly (a bookmark, an old tab), she sees one page: heading "Ask Tim isn't available right now." Body "Nothing you did caused this. Try again later." Button **Back to jobs**. The tab bar shows on this page.
- The app learns whether Tim is on once per visit, before drawing the entries. If it can't ask (offline), it uses the last answer it got; if it has never had one, the entries stay hidden. Any chat already in session storage is kept but unreachable until the feature is back (it is cleared on log out).
- "Not set up yet" (no AI key configured) and "switched off" look the same to her (T2 and the Paused state). I'd like the function to answer both with one code (section 12).

## 5. What an answer looks like

### 5.1 What Tim sends (text) and what the page adds (cards)

Tim's text is **plain text**, per `home-repair-guidance`: a short reassurance, the hazard first, at most two clarifying questions, a "You'll need:" line, numbered steps, a "Stop and call a licensed ... if ..." line, a next step, and a video search phrase. The page turns it into screens with one small, safe renderer and a few cards driven by data that arrives separately (section 12):

| Part | How it is shown | Where it comes from |
|---|---|---|
| Paragraphs | Normal text, 16 px, 1.6 line height | Tim's text, split on blank lines |
| Numbered steps | A real ordered list, one action per line, 8 px gap | Lines that start `1. `, `2. ` and so on |
| Hyphen lists | A real unordered list | Lines that start `- ` |
| Anything else | Plain text. No Markdown, no HTML, **no links made from Tim's words** | Always |
| **Before you start** card (`diy_careful`) | A bordered note above the text: info colour, an icon and the words, never alarm red | The `safety_notes` the function sends first |
| **Pro** card (`pro`, `emergency`) | See 5.3 | `level` and `call_pro` the function sends first |
| **Make it safe first** card (`emergency`) | See 5.4 | `level` |
| **Videos** | See 5.5 | `videos` and `search_query`, sent after the text |
| **Copy** | Copies Tim's plain text. Toast "Copied." | The page |
| **Find pros nearby** quiet link, on every DIY answer | One line at the foot of the answer | The page (works even if the extra data never arrives) |

Rules the page enforces whatever Tim writes:
1. **Safety before steps.** The level and any safety notes are shown before the first step. If the function can't send them first, the page holds the steps behind "Tim is thinking…" until they arrive or until 2 seconds pass, then shows the text as it is with the quiet **Find pros nearby** link.
2. **A `pro` or `emergency` answer shows no numbered DIY steps from Tim.** Tim's own words come from his prompt; the page also doesn't expand anything. (Tim owns this rule in the prompt, and Quinn tests the page with a deliberately bad answer.)
3. **No dollar figures from the page.** Tim's prompt says none unless sourced and dated (`home-repair-guidance`).
4. **Never "vetted", "trusted", "licensed", "recommended" or a business name about the pros on Find pros.** The card's words are fixed (TM-30).

### 5.2 The four levels

| Level | Meaning | The page shows |
|---|---|---|
| `diy` | Common, low-risk fix | Text, videos, Copy, quiet **Find pros nearby** |
| `diy_careful` | DIY is fine with precautions (water off, breaker off, ventilate, gloves) | Plus the **Before you start** card above the text |
| `pro` | Too complex or risky (stop rules table) | Text with no DIY steps, then the **Pro** card with the primary **Find pros nearby** (or **Add job and find pros**) |
| `emergency` | Gas smell, CO, sparks or burning smell, active flooding near electrics, structural danger | **Make it safe first** card first, then Tim's safe actions, then the Pro card |

When the person says she is unsure ("I'm not comfortable doing this"), Tim agrees with no pressure, and the page shows the Pro card (the person's call is right).

### 5.3 The Pro card (T3)

| Where | Heading | Body | Button |
|---|---|---|---|
| Job chat, no pro saved, job not yet marked | This one is best left to a pro. | {Tim's one-sentence reason}. Hearthlist can't book anyone. You can look up local businesses on Google and call them yourself. | **Find pros nearby** (opens the existing Needs a pro sheet B8 over this page; its primary **Mark and find pros** marks the job and opens B11) |
| Job chat, job already Needs a pro | same | same | **Find pros nearby** (opens B11 at once) |
| Job chat, a pro is already saved | This job already has a pro saved. | Call them from the job. | **Back to the job** |
| General chat | same heading | same body | **Add job and find pros** (opens the Add job sheet B2 filled in, section 6.3) |

The card's body never says the businesses are checked. The "Hearthlist doesn't check them" line is on B11 where the results are (`find-a-pro.md` §6.1), and I don't repeat it here.

### 5.4 The emergency card

Heading **Make it safe first.** Body: "If this is an emergency, call 911 or your gas or electric company first." (the line already used on the Add job sheet and B11). A **Call 911** link (`tel:911`) shows on touch screens only. On a desktop the link would do nothing, so it isn't there; the sentence is. The page never dials by itself. Whether to keep the **Call 911** link is the owner's call; the default is to keep it (section 14, risks).

### 5.5 Videos (T4)

Rafa is deciding the approach (search links, a YouTube API, or Claude web search). The page is designed for the richest case and works for the poorest.

| Case | What she sees |
|---|---|
| 1 to 3 videos | Heading "Videos to watch". Each row: the title as a link, then "{Channel} · YouTube". Then the fallback row **Search YouTube for: {query}**. Then the line "Tim found these on YouTube. Hearthlist hasn't reviewed them, so check that a video matches your problem, and don't skip the safety steps." |
| 0 videos, but a search phrase | Heading "Want to see it done?". The single row **Search YouTube for: {query}**. The same caution line |
| No phrase either | Nothing. No empty heading |
| `pro` and `emergency` levels | No videos. A video isn't the answer to a pro job |

Rules: each row is one link, at least 44 px tall, opens in a new tab with `rel="noopener noreferrer"`, and its accessible name includes "opens YouTube in a new tab". No thumbnails, no embedded player, no autoplay, no rating, no view count, no "recommended" or "best" (the CSP allows no third-party images or frames, and we haven't checked these videos). The search query shows at most two lines; the full phrase is in the accessible name. Rafa's function must only send links to YouTube hosts, in a fixed address form, and the page re-checks that before showing a link (section 12). If a link fails, YouTube shows its own page; the app can't know.

## 6. Steps and flows

### 6.1 Ask from a job

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | B4 | **Ask Tim** (the row) | `/app/tim/?job=<uuid>`. Focus on the h1. Title "Ask Tim – Hearthlist". If a chat for this job exists in the session, it is restored |
| 2 | T1 empty | Taps an idea chip, or types and taps **Send** | The question appears. "Tim is thinking…". The chips go; focus moves to the composer |
| 3 | T1 | Waits | Streaming, then the answer, then the data after it (videos). A polite status says "Tim has answered." |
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

1. **B2 Add job** opens over the page, **title filled in** (Tim's suggested short title, or the first words of her question if there isn't one) and **category suggested** when Tim gave one. Room, due date and the rest are empty. A small line under the title says "Suggested by Tim. Change it if it's not right." (AI suggestions are confirmed by the person.) She taps **Save**.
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
| What the AI is sent | The job's title, room and category label; the questions and answers so far in this chat (most recent turns only; Rafa sets the cap); what she types | Nothing else: not notes, photos, ZIP, address, names or household details |
| What the AI is never sent | Photos, notes, other jobs, household or member names, the ZIP | `privacy` skill |
| Maximum question length | **600 characters.** Counter from 480. Over the limit: Send is dimmed, nothing is cut | A repair question fits in a few sentences; the landing chat's 2000 is for chat in general. Rafa may trim the limit; the page reads it from the function |
| Maximum chat length | **10 questions** per thread, then "start a new chat" | Cost and focus |
| Shared with the household? | **No.** A chat is private to the person's own browser session; Tim never writes to the job. **Copy** puts the steps on her clipboard so she can text them | No hidden "who asked what" for a partner to read; no blame. A "save to the job's notes" idea is a later design (notes are editable only by the creator and the assignee) |
| Photos | Not in this version | EXIF and cost need their own design |

## 8. Kill switch and "not live" honesty

- One switch (Rafa names it, for example `ASK_TIM_ENABLED`), off by default, like the chat helper's. Off means **hidden** (4.3), never disabled.
- While the owner hasn't published the Terms and Privacy Policy that cover Tim sending text to an AI service, Tim is for test accounts only, as with Find pros nearby (D31) (`[Q1]`).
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
| TM-30 | Pro card | This one is best left to a pro. · {Tim's reason} · Hearthlist can't book anyone. You can look up local businesses on Google and call them yourself. · Find pros nearby · Add job and find pros |
| TM-31 | Pro card, pro already saved | This job already has a pro saved. · Call them from the job. · Back to the job |
| TM-32 | Safety card, careful | Before you start |
| TM-33 | Emergency card | Make it safe first. · If this is an emergency, call 911 or your gas or electric company first. · Call 911 |
| TM-34 | Copy | Copy · toast: Copied. |
| TM-35 | New chat | New chat · toast: Chat cleared. · Undo |
| TM-36 | Thread full | This chat is getting long. Start a new chat to keep going. · New chat |
| TM-37 | Job done notice, in the chip | This job is done. |
| TM-38 | Suggested job line (on B2) | Suggested by Tim. Change it if it's not right. |

### 9.3 Videos

| Id | Element | Text |
|---|---|---|
| TM-40 | Heading, with videos | Videos to watch |
| TM-41 | Heading, search only | Want to see it done? |
| TM-42 | Row sub-line | {Channel} · YouTube |
| TM-43 | Link name | {Title}, by {Channel}, opens YouTube in a new tab |
| TM-44 | Fallback row | Search YouTube for: {query} · (name) Search YouTube for {query}, opens in a new tab |
| TM-45 | Caution | Tim found these on YouTube. Hearthlist hasn't reviewed them, so check that a video matches your problem, and don't skip the safety steps. (If the videos are only a search: "Hearthlist hasn't reviewed what you'll find, so check that a video matches your problem, and don't skip the safety steps.") |

### 9.4 States and errors

| Id | Situation | Text |
|---|---|---|
| TM-50 | Offline banner | You're offline. Tim needs a connection to answer. |
| TM-51 | Send dimmed, under the button | Back online to send. |
| TM-52 | Couldn't answer | Tim couldn't answer. Check your connection and try again. · Try again |
| TM-53 | Cut off | Tim's answer was cut off. Try again. · Try again |
| TM-54 | Stopped | Answer stopped. |
| TM-55 | Server problem | Something went wrong on our side. Try again in a little while. · Try again |
| TM-56 | Rate-limited | That's a lot of questions for now. Try again in about {time}. |
| TM-57 | Paused | Ask Tim is taking a break. Try again later. · Back to the job · Back to jobs |
| TM-58 | Feature off (T2) | Ask Tim isn't available right now. · Nothing you did caused this. Try again later. · Back to jobs |
| TM-59 | Declined | Tim can't help with that one. Try asking it a different way. |
| TM-60 | Job couldn't load | Couldn't load this job. Check your connection and try again. · Try again |
| TM-61 | Job removed | This job was removed. · Back to jobs |
| TM-62 | Session ended | The existing S8 wording (`auth.md` §8) |

## 10. Accessibility (WCAG 2.2 AA)

**Focus and order**
- Arriving on the page: focus on the h1 (`tabindex="-1"`), never on the composer. Autofocusing the field opens the phone keyboard and hides the context (the same rule as `auth.md`). Tab order: skip link, back link, **New chat** (if shown), h1, the ideas, the conversation (links and buttons inside answers in reading order), the composer, **Send** or **Stop**.
- Tapping an idea sends it; the chips disappear, so focus moves to the composer. When **Send** turns into **Stop** while it has focus, focus moves to **Stop**; when the answer finishes and **Stop** has focus, focus moves to the composer.
- Back returns focus to the **Ask Tim** button that opened the page. Opening B8 over the page returns focus to its opener when closed. **Mark and find pros** moves focus to B11's h1 (the same as `find-a-pro.md` §13).
- **Undo** (new chat) is reachable by keyboard for its 8 seconds and the timer pauses on hover and focus (WCAG 2.2.1).

**Live regions, not a flood**
- The streaming text is **not** a live region. The conversation is a labelled group (`role="log"` with `aria-live="off"`, name "Conversation with Tim") so a screen reader doesn't read every word as it arrives.
- A separate, visually hidden `role="status"` (polite) says "Tim is thinking…" once when she sends, then "Tim has answered." when the whole answer is in. For `pro` it says "Tim says this one is best left to a pro."
- The emergency card is announced once with `role="alert"` ("Make it safe first. If this is an emergency, call 911 or your gas or electric company first.").
- Errors use `role="alert"` once, next to the message, and focus stays where it was.
- Each message is an `article` with a hidden heading: "You asked" or "Tim answered". Steps are a real `<ol>`, lists real lists, so a screen reader can jump by list.
- Auto-scroll happens only if she was already at the bottom, so a person reading an earlier step is not pulled away. There is no smooth scrolling under reduced motion.

**Pausing and stopping** (WCAG 2.2.2): **Stop** ends a streaming answer at any time. Under `prefers-reduced-motion`, the answer appears in whole paragraphs, the dots are static and no transitions run.

**Targets and text**: every control is at least 44 by 44 px (chips, Send, Stop, Copy, New chat, back link, every video row, every card button). The text uses rem units and reflows at 320 px and 200% text: chips wrap, **Send** goes under the field, cards are one column. Nothing relies on colour alone: cards have an icon and a heading, counter errors have an icon and words.

**No drag, no swipe-only gesture**: everything is a button or link. Selecting text and **Copy** both work for people who can't long-press.

**Labels**: the composer's accessible name is "Your question for Tim" and a visible placeholder; there is no separate visible label, as in the landing page chat, to save one line on a phone with the keyboard open. (A deliberate choice; Quinn checks it with a screen reader.)

**External links** (video rows, search link, Call 911): the icon and words "opens in a new tab" are part of the accessible name; the visible text is contained in it (WCAG 2.5.3).

**Focus not obscured** (WCAG 2.4.11): the composer is pinned, so the conversation has `padding-bottom` and `scroll-padding-bottom` for it and the keyboard (use the visual viewport on phones). Safe-area padding on the composer.

**Other**: `lang="en"`; text is real text (selectable); the AI's words are never turned into links; contrast checked on the glass surfaces at their worst background by Sable.

## 11. Fairness, privacy and integrity

- **Fairness.** Every member sees the same entries and gets the same answers; nobody is "the one who asks". Tim never says which partner should do what, takes no side if she mentions her partner, and makes no changes to the job. Marking Needs a pro is the existing "any member" action, by her tap. A chat is private to the person's own session, so a question is never turned into evidence about who didn't fix the tap.
- **Privacy.** The server stores nothing of a chat; no logs of question text (IDs and event names only); no analytics with text (`privacy` skill, rules 4 and 5). The privacy line says plainly that the question goes to an AI service. Photos, notes, ZIP and names never leave the household. Tim never asks for an address or full name. Chats sit in session storage in the browser; Log out clears them. Shared-phone worry: the chat is gone when the tab or app is closed.
- **Integrity.** AI output is labelled as AI at every answer. No invented videos: only what the function returns after checking, or a search phrase. No statistics or prices from the page. No "vetted", "trusted", "licensed" or "recommended" about any business, and no mention of Tim on the landing page or in the chat helper until it is live. The disclaimer is always visible. Escalation says Hearthlist doesn't book anyone.

## 12. What the function and the page must agree on (for Rafa and Juno, Theo to confirm)

I only say what the screens need; the owners decide the shape.

| Need | What the screens need |
|---|---|
| Auth | A signed-in person only (`requireUser`); never public, unlike `/api/chat` (D18) |
| Answer stream | Text arrives in order, the safety level first, then text, then videos last. Plain text (`home-repair-guidance`), no Markdown |
| Data before the text | `level` (`diy`, `diy_careful`, `pro`, `emergency`); `safety_notes` (0 to 3 short lines); `call_pro` (a one-sentence reason and a trade key from `find-a-pro.md` §6.2, so the Find pros trade starts right); `job_title_suggestion` and `category_key` (general chat only, for B2) |
| Data after the text | `videos` (0 to 3 of `title`, `channel`, `url`) and `search_query` (a short phrase). Links must be YouTube addresses in one fixed form, checked on the server, and checked again on the page |
| Context | The job's title, room and category label; Rafa decides whether the server reads them itself by job id (as the caller, so only a member gets them) or the page sends them. I prefer the server reading them |
| Limits the page reads | Max question length (600); max questions per chat (10); the page reads the numbers from the function instead of hard-coding them where it can |
| Codes the page maps | `unauthorized` (S8), `forbidden`/`not_found` (job lines), `bad_input` (too long), `rate_limited` with `retry_after_seconds`, `unavailable` and a distinct not-set-up answer (same screen), `declined`, `server_error`, `upstream_timeout` |
| Rate limits | Suggested starting point for Rafa and Vera to set: 10 questions an hour and 40 a day per person, 100 a day per household; every one a billed AI call. Copy follows whatever is set |
| Spend | A separate, spend-limited AI key for Tim, like the chat helper's (`[Q2]`) |
| Kill switch | One setting; the page learns it once per visit (a small answer from the function), not from the public config |
| Logs | No question or answer text, no job title |
| Stream limits | Synchronous 60 s limit: if the answer can't finish, the page shows "cut off" (TM-53) |
| Test | A deliberately bad answer (steps in a `pro` level; a link to another site) must still render safely |

## 13. What each agent gets from this

- **Juno (`mobile-pwa-expert`)**: the routes `/app/tim/` and `/app/tim/?job=`; the job-page row (E1) and the board button (E2); the renderer (paragraphs, ordered lists, hyphen lists, nothing else, no links from model text); session-storage threads keyed by job; chaining B2, B8 and B11 (6.3); the flag handling (4.3); the tab bar hidden on the Tim page and shown on T2. Reuse the pinned-footer and banner components.
- **Sable (`ui-designer-apple-liquid-glass`)**: `docs/design/visual/ask-tim.md`: message layout (no coloured speech bubbles needed; plain blocks with a label), Tim's label and the AI cue, the info-coloured **Before you start** and **Make it safe first** cards (never alarm red for `pro`), the video rows without thumbnails, the pinned composer with the Stop state, the navigation-bar button, the job-page row, dark mode, contrast on glass at worst case.
- **Rafa (`api-integration-expert`)**: section 12. Decide the video approach. If it is the YouTube API, read its terms (display, branding, caching and storing of titles and channel names) first; I haven't read them. A search-link-only first version is a safe start and the page already supports it.
- **Tim (`home-repair-expert`)**: `tim-prompt.mjs` must produce the four levels, state the hazard first, give no DIY steps for `pro` and `emergency`, ask at most two questions and no personal details, give no prices, never claim to be human or licensed, never name a business or brand, never take a side between partners, and write the "Stop and call" and "Needs a pro" lines as in the dripping-tap example.
- **Theo (`software-architect`)**: an ADR for the function, the data flow (user text to an AI service, nothing stored), the limits and the kill switch.
- **Vera (`security-expert`)**: review before anything ships: user text sent to Claude, a job title inside the prompt (prompt injection), model-supplied links, chats in session storage, rate limits and spend, no logging of text.
- **Quinn (`qa-engineer`)**: scenarios in section 15.
- **Orchestrator**: keep Tim off the landing page, product document, `system-prompt.mjs` and the chat helper until live; sync them together when it is.
- **Ada (`data-auth-engineer`)**: nothing, unless rate limits are counted in the database as the pros ones are.

## 14. Open questions for the owner

Two, with defaults I'd build with.

| # | Question | Default |
|---|---|---|
| Q1 | May Ask Tim stay **test accounts only** until the Terms of Use and Privacy Policy say that people's questions are sent to an AI service? (Same gate as Find pros nearby, D31.) | Yes |
| Q2 | What is the **monthly spend limit** for Tim's own AI key? Each question costs money, and the page's limits (section 12) only slow it down. | A separate key with a small cap you choose. I've not guessed a number |

Decisions I made that you may overrule: **no Ask Tim item in More** (2.1; one line to add if you want it), **no fourth tab for now** (2.2), and **Call 911** link on touch screens in an emergency answer (5.4).

## 15. Scenarios for Quinn

1. Job page, Open job: the Ask Tim row shows below the actions; Done, Checked and removed jobs show none.
2. Ask Tim from the job: the chip shows title, room and category; the tab bar is hidden; focus is on the h1; Back returns focus to the row's button.
3. Idea chip sends at once and disappears; focus is on the composer.
4. A 601-character paste: counter says "1 over", Send is dimmed, nothing is cut; at 600 it sends.
5. Streaming: a screen reader hears "Tim is thinking…" and "Tim has answered." only, not each word; **Stop** keeps the partial text and shows "Answer stopped."
6. `diy_careful`: the **Before you start** card is above the first step. `pro`: no numbered steps, the card's **Find pros nearby** opens B8 for an unmarked job, B11 for a Needs a pro job.
7. General chat `pro` answer: **Add job and find pros** opens B2 with the suggested title and the "Suggested by Tim" line; Save, then B8, then B11.
8. `emergency`: the card comes first and is announced once; **Call 911** shows on a phone and not on a desktop.
9. Videos: 3 rows plus the search row; 0 rows shows only the search row; a link to another host never renders; every link opens in a new tab with the right name.
10. Offline: the chat stays readable; the draft stays; Send is dimmed with "Back online to send."; back online it works.
11. Rate-limited, paused, off: the three lines in 9.4; with the switch off the row and button are not in the page, and `/app/tim/` shows T2.
12. Reload keeps the chat; Log out clears it; **New chat** clears it, and **Undo** brings it back within 8 seconds.
13. 320 px and 200% text: nothing clipped; composer and cards usable; reduced motion shows whole paragraphs and static dots.
14. A bad answer (steps inside a `pro` level, Markdown, a pasted link, HTML) renders as plain text with no active link.
15. Two members, one job: each has their own chat; neither sees the other's; no History line is added to the job.

## Handoff
Status: done
Changed: docs/design/flows/ask-tim.md
Verified: read `docs/decisions.md` (D18, D30, D31, D33, D38), the job board, find-a-pro, app-shell and notifications flow specs, `site/app` (tab bar, More sheet code in `job-actions.mjs`, `.fab`, wide-screen CSS), the landing chat widget and `netlify/functions/chat.mjs`, `home-repair-guidance` and the dripping-tap example; checked every state, route and copy rule against them. No code run (design only). I did not re-fetch Apple's pages, and I did not read YouTube's or Anthropic's terms.
Needs: api-integration-expert → function contract for Ask Tim (section 12): auth, stream order with level first, limits, codes including a distinct not-set-up answer, kill switch and how the page learns it, video approach with YouTube host checks; read YouTube's terms if the API is chosen
Needs: software-architect → ADR for Ask Tim (data flow, nothing stored, limits, kill switch, where the job context is read)
Needs: home-repair-expert → `tim-prompt.mjs` in step with sections 5 and 13 (four levels, no DIY steps for `pro` and `emergency`, no prices, no side-taking, plain text)
Needs: ui-designer-apple-liquid-glass → `docs/design/visual/ask-tim.md` (page, composer, cards, video rows, navigation-bar button, job-page row)
Needs: mobile-pwa-expert → build after Rafa's contract and Sable's spec: routes, entries, renderer, session-storage threads, B2, B8 and B11 chaining
Needs: security-expert → review before build is merged (prompt injection via job title, model-supplied links, session-storage chats, rate limits and spend, no text in logs)
Needs: qa-engineer → scenarios in section 15
Needs: orchestrator → keep Tim off the landing page, product document and `system-prompt.mjs` until live; ask the owner Q1 and Q2
Risks / open questions: Q1 (test accounts only until the policy covers it) and Q2 (spend cap); my placement departs from the owner's "More" guess (2.1) and hides the tab bar on the Tim page (a deliberate departure from keeping it visible, for the keyboard and composer); the "level first" stream order depends on Rafa and Tim being able to send it before the text (the page has a 2-second fallback); the **Call 911** link and the session-storage chats need Vera's yes

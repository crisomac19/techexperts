# Flow spec: Agent Console (Agents, chat, proposals, diff, Approve)

Owner: Wren (UX). Status: draft for review, 2026-12-08, card W0-W of the v1 plan. Design only: nothing here is built, and the console is not live (`CONSOLE_ENABLED` stays unset until Vera lifts her veto, D13).
Format: `ux-flows` skill. Builds on `docs/design/flows/auth.md` §11 (log in, two-step verification, Approve code dialog C5, session end, S9). Behaviour comes from `docs/04-agent-console.md` §2, §3, §5, §6, §8. Decisions: D6, D13, D16, D20, D23, D24, D28 in `docs/decisions.md`. Sable draws it, Ines builds it.

Addresses: `<console-host>` is the console's own site. The only person who sees these screens is the owner. Nothing on the main site links here (A13).

## 1. Goal

The owner, on a laptop or on her iPhone in Safari, can:
1. See every agent, what model it runs on, how it behaves and what it reads.
2. Ask an agent to look at something or propose a change, and watch the answer arrive.
3. Read exactly what a proposal would change, line by line, with the plus and minus written out.
4. Approve (with a fresh 6-digit code) or reject, and know afterwards what happened and what comes next.

Nothing an agent says changes the site. Only Approve does, and Approve commits straight to `main` (D6) and Netlify rebuilds both sites without a second click (D23). So every screen here is built to make a careful read easy and a careless tap hard.

Words: **Log in**, **Log out**, **Approve**, **Reject**, **proposal**, **agent**. "Two-step verification" and "6-digit code" (never "MFA", "TOTP", "AAL"). Plain words, no blame, a next step on every error.

## 2. Where these screens sit

| Address | Screen | Notes |
|---|---|---|
| `https://<console-host>/` | The console page. Shell, then C3 or C4 (auth.md §11), then the Agents list | Before the server says 200 it holds no agent names, prompts or paths (A12, A14). Everything below renders only after that |
| `/#/agents` | A1 Agents list | The home screen of the console. Default |
| `/#/agents/<role-name>` | A2 Chat with one agent | `<role-name>` is the agent's file name, for example `ux-designer-apple-hig`. It is a name, not a path |
| `/#/proposals` | P1 Proposals list | |
| `/#/proposals/<id>` | P2 Diff and decision | `<id>` is the server's UUID |

Hash routes only: the server has one console page and no extra paths to guess. The Back button works. A route the owner can't use (unknown agent name, unknown id) shows the not-found state in 8.2, not S9, because she is already inside. S9 is only for the server's 403 or 404 on the whole console (auth.md §11.9).

Nothing in this spec adds a link from the app or the landing page to the console, an email, a push or a deep link (A13). The owner reaches it by bookmark (auth.md §11.1).

## 3. Screen inventory and states

Every screen lists empty, loading, error, offline, denied and success. "n/a" says why. The console has no service worker and no offline mode: offline it keeps what is on screen and sends nothing (auth.md §11.3).

| Screen | Empty | Loading | Error | Offline | Denied | Success |
|---|---|---|---|---|---|---|
| A1 Agents | "No agents found" (4.1) | Skeleton cards, "Loading agents…" | "Couldn't load the agents." | Banner; the list on screen stays; Try again explains | 401 goes to C1 "session ended". 403 or 404 goes to S9 | The list |
| A2 Chat | Hint and three starters (5.1) | Skeleton header while the agent loads; streaming states in 5.3 | Per cause (5.7) | Banner; the draft stays; Send explains | As A1 | A finished reply and, if the agent proposed, a proposal card |
| P1 Proposals | "Nothing waiting" (6.1) | Skeleton rows | "Couldn't load proposals." | Banner; the list on screen stays | As A1 | The list |
| P2 Diff | n/a: a proposal always has at least one file | Skeleton header and "Loading the proposal…" | "Couldn't load this proposal." | Banner; Approve and Reject say "You're offline" and send nothing | As A1 | Decision made: approved (7.5), rejected (7.6) |
| C5 Approve dialog | See auth.md §11.7 | | | | | |

## 4. A1 Agents list

### 4.1 Content and layout at 390 px

```
+--------------------------------------+  390 px, 16 px side padding
| Hearthlist · Console       [ Log out ]|  header: wordmark, Log out (44 px)
| Logged in as {email}                 |  text, wraps, never truncated
+--------------------------------------+
| Agents | Proposals (2)               |  nav, two links, 44 px, aria-current
+--------------------------------------+
| Two-step verification was changed on |  banner (only when the server says so)
| this account on {date}. If that      |  copy: auth.md 11.7
| wasn't you, log out and check the    |
| account in Supabase.      [ Got it ] |
+--------------------------------------+
| Agents                          (h1) |
| 13 agents. Each reads its own        |
| instructions and files from this     |
| deploy of the console.               |
|                                      |
| +----------------------------------+ |
| | Wren                        (h2) | |  persona name
| | ux-designer-apple-hig            | |  role name, monospace, wraps
| | Model: claude-sonnet-5-5         | |  mapped ID
| |        (sonnet)                  | |  alias as written in the agent file
| | Gentle, observant, practical;    | |  personality, one line
| | designs for a tired parent at    | |
| | 11 p.m.                          | |
| | > Knowledge (7 files)            | |  disclosure button, 44 px
| | > Show prompt                    | |  disclosure button, 44 px
| | [   Chat with Wren            ]  | |  the card's one primary action
| +----------------------------------+ |
| ... next card ...                    |
+--------------------------------------+
```

Wide screens (768 px and up): two panes for Agents and chat only (accepted deviation, `docs/design/visual/console.md`; Proposals and the diff stay one column). Left, the list (360 px). Right, the chat or diff. At 1024 px the diff view adds a right column for Approve and Reject (7.2). The list never shows horizontal scroll at 320 px or at 200 % text.

### 4.2 What each card shows (from `04-agent-console.md` §3)

| Element | Source | Rules |
|---|---|---|
| Persona name (h2) | The first name in `docs/agent-brains.md` ("Wren") | If it can't be found, the h2 is the role name and the line under it is omitted. Never blank |
| Role name | The agent file's `name` | Monospace. Wraps at any character (`overflow-wrap: anywhere`) |
| Model | The agent's `model` mapped to a full ID: `opus` is `claude-opus-5-5`, `sonnet` is `claude-sonnet-5-5`, `haiku` is `claude-haiku-5-5`, `fable` is `claude-fable-5-2`; a full ID is used as is; `inherit` or missing is `claude-opus-5-5` | Show the ID first, then the alias in brackets as written: "claude-sonnet-5-5 (sonnet)". For `inherit` or missing: "claude-opus-5-5 (default)". Never show only the alias |
| Personality | The Personality cell of `docs/agent-brains.md` for that agent, one line | If missing, fall back to the first sentence of the agent file's `description`. Plain text |
| Knowledge | The files under `knowledge/<role-name>/`, relative to that folder | Disclosure "Knowledge (7 files)". Opens a plain list of paths, one per line, sorted, `docs/` before `examples/`. Not links. Zero files: "No knowledge files." |
| Show prompt | The body of `.claude/agents/<role-name>.md` (the agent's instructions) | See 4.3 |
| Chat with {persona} | Navigates to A2 | The only button styled as primary on the card |

All agent text is data. It is written to the page with `textContent` only, never as HTML, and links in it are never made clickable (04 §3).

### 4.3 Show prompt

A disclosure button with `aria-expanded`, label **Show prompt** (open: **Hide prompt**), 44 px high, placed under Knowledge. It opens in place, under the button:

```
| v Hide prompt                        |
| Instructions for Wren                |  h3
| From .claude/agents/ux-designer-     |
| apple-hig.md, as of this deploy.     |
| Read-only.                           |
| Wren also gets these skills and      |
| knowledge files when it answers:     |
| apple-hig, ux-flows, ...             |  skills list, plain text
| +----------------------------------+ |
| | You are Wren, Hearthlist's UX    | |  scrolling text region
| | designer. ...                    | |  tabindex 0, labelled
| +----------------------------------+ |
| Fields such as tools and hooks       |
| belong to Claude Code and don't      |
| apply here.                          |
```

- The text region: monospace 14 px, `white-space: pre-wrap`, `overflow-wrap: anywhere`, max height 60 % of the screen, scrolls vertically, `role="region"`, `aria-label="Instructions for Wren"`, `tabindex="0"`. No horizontal scroll.
- Read-only. There is no edit control: changing an agent is a proposal (and `.claude/**` is never writable from the console, 04 §7.2).
- Several disclosures can be open at once. Opening one never moves focus.
- Loading the prompt text is part of the list payload; if it was cut for size: "This prompt is long, so only the start is shown." and the same note appears once.

### 4.4 States

| State | What she sees | Copy |
|---|---|---|
| Loading | Header and nav as normal. Three skeleton cards (name, line, line, button). `aria-busy="true"` on the list | Status (polite): "Loading agents…" |
| Empty (zero agents) | h1 stays | Title "No agents found". Body "This deploy of the console has no agent files in .claude/agents. Redeploy the console site, then reload." Button **Reload** |
| Error | A card in place of the list, `role="alert"` once | "Couldn't load the agents. Try again in a moment." Button **Try again**. (The list no longer comes from GitHub, so there is no GitHub wait message here.) |
| Offline | Banner at the top (11.8 order, 9.2). List stays | "You're offline. Connect to carry on." **Try again** and **Reload** do nothing but say so |
| Denied | Identical to the server's answer. 401: C1 in "session ended" mode. 403 or 404: S9 | auth.md §11.8, §11.9 |
| Success | The cards | "13 agents." (singular "1 agent."). No "updated" time: the list changes only when the console redeploys |
| Older than the repo | The agent files are bundled with the console's own deploy (`docs/api/console.md` §9). A change to `.claude/**`, `knowledge/**`, `CLAUDE.md` or `docs/agent-brains.md` reaches the console only when the console site redeploys | One calm line under the intro: "A change to an agent's files shows here after the console is redeployed." No Reload list button |

### 4.5 Steps

| # | User action | System response |
|---|---|---|
| 1 | Opens the bookmark, logs in, enters the code | A1. Focus on the h1 (auth.md §11.10 rule: focus the h1 on every screen change) |
| 2 | Taps **Knowledge** or **Show prompt** | Expands in place. `aria-expanded` flips. No announcement beyond that |
| 3 | Taps **Chat with {persona}** | A2 for that agent, composer empty, focus on the h1 |
| 4 | Taps **Proposals** in the nav | P1 |

## 5. A2 Chat with an agent

### 5.1 Layout at 390 px

```
+--------------------------------------+
| (header and nav as A1)               |
+--------------------------------------+
| < Agents                             |  back link, 44 px
| Chat with Wren                  (h1) |
| claude-sonnet-5-5                    |  model, small
| Chats aren't saved. Reloading clears |
| them.                    [ New chat ]|
+--------------------------------------+
| (conversation region)                |
| You                                  |  visible speaker label
| Review the install card copy.        |
|                                      |
| Wren                                 |
| Read docs/design/flows/app-shell.md  |  tool line: icon + text
| I'd change two things. First ...     |  reply, plain text
|                                      |
| +----------------------------------+ |
| | Proposal ready                   | |  card, only if the agent proposed
| | Tighten install card copy        | |
| | 2 files · +9 -4                  | |
| | [ Review proposal ]              | |
| +----------------------------------+ |
|                      [ Jump to latest]|  only when scrolled up
+--------------------------------------+
| Message to Wren                      |  visible label
| [                                  ] |  textarea, 16 px, 3 rows, grows
| [                         Send     ] |  44 px; becomes Stop while streaming
| Nothing changes until you approve.   |  one calm line
+--------------------------------------+  composer docked above the keyboard
```

On phones the label, the box and Send/Stop sit side by side (accepted deviation) to keep the conversation visible; at 320 px or 200 % text they wrap to stacked, the label stays visible and every target stays 44 px. The composer is docked to the bottom with `env(safe-area-inset-bottom)` and follows the on-screen keyboard through `visualViewport`. The conversation region has `scroll-padding-bottom` equal to the composer's height, so a focused element is never hidden behind it (WCAG 2.4.11).

Every message has a visible speaker label ("You", "Wren") so who spoke never rests on alignment or colour.

Agent replies are plain text. Line breaks are kept. Triple-backtick blocks show as monospace blocks (simple client-side parse, `textContent`). No HTML, no markdown links, no images. A URL in a reply stays as text.

### 5.2 Empty state (first view)

Body: "Ask Wren to look at something, or to propose a change. Nothing changes on the site until you approve it."
Three starter buttons (they fill the box, they never send): **What are you responsible for?** · **What would you check before the next release?** · **Summarise what changed in docs/ recently.** Starters are generic on purpose and never name a file the owner hasn't mentioned.

### 5.3 Sending and streaming

| # | User action | System response |
|---|---|---|
| 1 | Types a message. Enter adds a new line on a phone. On a keyboard, Ctrl or Cmd plus Enter sends | The draft is kept in this tab's `sessionStorage` per agent (auth.md §11.8, Q16). Empty box: **Send** is available but says "Write a message first." |
| 2 | Taps **Send** | The message appears under "You". The box clears. **Send** is replaced, in the same spot, by **Stop**, and focus moves to **Stop**. Status (polite, once): "Wren is writing." |
| 3 | Text arrives | Appended to Wren's message as it streams. The conversation region is **not** a live region while streaming, so a screen reader isn't read every word. If she is at the bottom it follows the text; if she has scrolled up it stays and **Jump to latest** appears. No smooth scroll under reduced motion |
| 3b | Wren reads a file or lists a folder | A tool line appears: "Read docs/decisions.md" or "Looked in docs/design/". Three or more in a row fold into "Looked at 5 files" with a disclosure |
| 4 | The reply finishes | **Stop** becomes **Send** and focus returns to the box. Status (polite, once): "Wren replied." If the reply was longer than a screen, **Jump to latest** is not shown (she is at the end) |
| 5 | The agent proposed a change | A "Proposal ready" card (title, file count, +added -removed) with **Review proposal** (to P2). Status adds "Wren sent a proposal." The Proposals link count goes up |

The streaming indicator is words, not an animation: "Wren is writing…" under the last line, with a spinner that stops under reduced motion.

### 5.4 Stop

- **Stop** is available from the first moment of step 2 and works immediately: it ends the stream.
- What stays: the text received so far, with a line under it: "Stopped. This reply is unfinished." and the buttons **Continue** (sends "Please continue.") and **Ask something else**.
- Nothing is lost and nothing is committed by stopping. If a proposal was already created before she stopped, its card stays.
- Escape does not stop (it is too easy to hit). The button is the only control.

### 5.5 The long-run state (background jobs, 04 §8)

When a turn needs many steps, the server answers "continuing in the background" and the page polls every 3 seconds. Wren's message becomes a status card:

```
| Wren                                 |
| +----------------------------------+ |
| | Still working. This can take a   | |
| | few minutes. You can leave this  | |
| | page open, or come back later.   | |
| |                                  | |
| | Reading docs/design/flows/auth.md| |  newest steps, text list
| | Drafting a proposal              | |
| |                                  | |
| | Started 4:12 p.m.                | |  a time, not a ticking clock
| |            [ Stop watching ]     | |
| +----------------------------------+ |
```

| Situation | What she sees | Copy |
|---|---|---|
| Running | The card above. Step lines are added as the server reports them. Polite status announces only the first line "Wren is working on it." and the finish, not each step | "Still working. This can take a few minutes. You can leave this page open, or come back later." |
| No first event within 10 s | The card turns into an error, and the page quietly asks the server whether the session is still valid (a 401, 403 or 404 there decides which screen she gets next) | "The run didn't start. Nothing was changed." Button **Try again** |
| Finished | The card is replaced by Wren's reply in the normal style. Status: "Wren finished." | none |
| Paused at the 12-minute budget (`resumable`) | The card keeps the steps so far | "Wren paused after 12 minutes of work. Nothing was changed. Pick up where it left off?" Button **Continue** |
| Job error | The card, with the reason in plain words | "Wren's run stopped. {plain reason}. Nothing was changed." Button **Try again** |
| She leaves and comes back (same tab) | The page resumes polling from the stored job id (`sessionStorage`) | Status line "Picked up where it left off." |
| Closed tab | The job may still finish on the server. The reply is not stored for her, but a proposal it made is in P1 | On her next visit, if a proposal exists: the Proposals count shows it |

**Stop in this state is "Stop watching"**, because `04-agent-console.md` §8 gives the owner no way to cancel a background run. The card says so: after the button, "Wren may still finish in the background. A proposal would show up under Proposals." If Ines adds a cancel endpoint, the label becomes **Stop** and the line goes. This is open question Q1 below.

The Netlify Free plan limit that a sync turn lasts 60 s is invisible to her: she sees either a normal reply or this card.

### 5.6 New chat

**New chat** (button under the title) clears this agent's conversation on screen. If there is a conversation, an action sheet first: title **Start a new chat?**, body "This clears the conversation on this screen. Chats aren't saved.", buttons **Start new chat** and **Cancel**. Escape or swipe down means Cancel. An unsent draft is kept.

### 5.7 Errors and other states

| Where | Cause | Copy | Next step |
|---|---|---|---|
| Reply | 429 with a wait ("busy") | "Wren is busy. Try again in a few seconds." | **Try again** re-sends the same message |
| Reply | Too many messages in a minute (20 per minute) | "That's a lot of messages in a minute. Wait a moment, then send again." | Draft kept, **Send** works after the wait |
| Reply | 429 with no wait given (the monthly Claude spend limit) | "The monthly Claude spend limit may have been reached. Check the Claude Console." | No retry loop. Plain text, no link |
| Reply | The model declined (`refusal`) | "Wren didn't answer that one. Try asking it a different way." | Draft restored |
| Reply | Cut at the length limit (`max_tokens`) | "This reply was cut short." | Button **Continue** |
| Reply | The stream dropped mid-way | "The connection dropped. The reply above is unfinished." | **Try again** re-sends from the last message |
| Reply | Server error | "Couldn't get a reply. Nothing was changed. Try again in a moment." | **Try again** |
| Reply | Offline | Banner "You're offline. Connect to carry on." Send does nothing and says so. Nothing is sent | Draft kept |
| Reply | 401 | C1 "session ended", draft kept (auth.md §11.8) | |
| Reply | 403 or 404 | S9. Nothing typed is sent | |
| Proposal tool | The server refused the proposal (path or content rule) | Wren's reply says so in its own words, and a tool line reads "A proposal was refused: {plain reason}." | Ask Wren to try again |
| Unknown agent in the address | The role name isn't in the list | Title "That agent isn't here", body "It may have been renamed or removed.", button **Back to Agents** | |

Errors under the composer use an icon and text, `role="alert"` once. The draft is never cleared by an error.

### 5.8 Focus, announcements, keyboard (A2)

- Focus order (visual order equals DOM order): Skip link, **Log out**, nav links, **< Agents**, h1, **New chat**, conversation region (each tool-line disclosure, each proposal card button), **Jump to latest** (when present), message box, **Send** or **Stop**.
- On arrival: focus the h1 (`tabindex="-1"`). No autofocus in the box (it opens the keyboard and hides the conversation on a phone).
- The conversation region: `role="region"`, `aria-label="Conversation with Wren"`, not live. One separate `role="status"` region (polite) says "Wren is writing.", "Wren replied.", "Wren sent a proposal.", "Wren finished.". It never announces tokens.
- **Send** and **Stop** are the same button element so focus isn't lost when the label changes (`aria-label` updates).
- Targets: 44 px minimum for every control. The box text is 16 px or more so Safari doesn't zoom.
- Reflow at 320 px and 200 % text: the composer grows up to 6 lines then scrolls inside itself.

## 6. P1 Proposals list

### 6.1 Layout and states

```
+--------------------------------------+
| (header and nav as A1)               |
+--------------------------------------+
| Proposals                       (h1) |
| Changes agents have suggested.       |
| Nothing is changed until you approve.|
|                                      |
| Waiting for you (2)             (h2) |
| +----------------------------------+ |
| | Tighten install card copy        | |  title, link to P2
| | Wren · Today 4:12 p.m.           | |
| | 2 files · +9 -4                  | |
| | (!) Waiting for you              | |  status: icon + text
| +----------------------------------+ |
| Earlier (3)                     (h2) |
| +----------------------------------+ |
| | Add quotes screen                | |
| | Juno · Yesterday 9:40 a.m.       | |
| | 4 files · +120 -2                | |
| | (ok) Approved                    | |
| +----------------------------------+ |
```

Rows are one tappable link each (44 px minimum, whole row). The Earlier group lists whatever the server returns, at most the 50 newest, any status.

| Status | Chip text | Icon | Meaning |
|---|---|---|---|
| pending | Waiting for you | clock | She can read and decide |
| approving | Approving… | spinner (static under reduced motion) | The commit is in progress |
| approved | Approved | check | Committed to main |
| rejected | Rejected | cross | She rejected it |
| stale | Out of date | refresh arrows | `main` changed first |
| failed | Couldn't commit | warning triangle | Not committed |
| expired | Expired | clock with line | Older than 24 hours |

Chips are always text plus icon, never colour alone.

| State | What she sees | Copy |
|---|---|---|
| Empty | h1, then a calm card | Title "Nothing waiting". Body "When an agent suggests a change, it shows up here. Nothing changes until you approve it." Button **Go to Agents** |
| Loading | Three skeleton rows | Status: "Loading proposals…" |
| Error | Card in place of the list | "Couldn't load proposals. Try again in a moment." Button **Try again** |
| Offline | Banner; the list on screen stays | "You're offline. Connect to carry on." |
| Denied | As A1 | |
| Success | The groups | "2 waiting." |
| New proposal while she is here | The list isn't re-ordered under her thumb. A small banner appears at the top of the list | Polite status: "1 new proposal." Button **Show it** |

The proposals list refreshes when she opens the screen and when she taps **Reload list** (proposals only; the Agents list has none). It does not poll on its own, so nothing moves while she reads.

## 7. P2 Diff and decision

### 7.1 Layout at 390 px

```
+--------------------------------------+
| (header and nav as A1)               |
+--------------------------------------+
| < Proposals                          |
| Tighten install card copy       (h1) |  from the agent: untrusted text
| Wren · Today 4:12 p.m.               |
| 2 files · 9 lines added, 4 removed   |
| [ Jump to Approve and Reject ]       |  skip link, visible on focus
|                                      |
| Summary                         (h2) |
| {the agent's summary, plain text}    |
| > Details                            |  disclosure
|   Based on main 3f9a2c1              |
|   Checksum 9be41d07a2c3              |  first 12 characters of the hash
|                                      |
| Files (2)                       (h2) |
| docs/design/flows/app-shell.md  (h3) |  path, monospace, wraps
| Changed · 6 added, 2 removed         |
| +----------------------------------+ |
| |   Install Hearthlist             | |  unchanged line, no marker
| | - Open it like any other app.    | |  removed line
| | + Open it full screen, with its  | |  added line
| | +   own icon.                    | |
| | > Show 24 unchanged lines        | |  button, 44 px
| |   Not now                        | |
| +----------------------------------+ |
| docs/design/flows/auth.md       (h3) |
| New file · 3 added                   |
| ...                                  |
+--------------------------------------+
| 2 files go to main when you approve. |  sticky action bar
| [   Reject   ] [      Approve      ] |  Reject secondary, Approve primary
+--------------------------------------+  safe-area padded
```

### 7.2 The diff itself

| Rule | Detail |
|---|---|
| Format | A unified diff per file, computed in the browser from the proposal's `before` and `content` text only (04 §6.2, §6.3). One section per file, sorted by path as stored |
| Marking | Each changed line starts with a **visible marker character** in its own narrow column: `+` for added, `-` for removed, a blank for unchanged. Colour tint is only decoration on top. Every changed line also carries a visually hidden label, "Added:" or "Removed:", before its text, so a screen reader says what the sighted reader sees. The marker column is `aria-hidden`; the hidden label is not |
| File headings | h3 with the path. Under it a plain-words badge: **New file**, **Changed** or **Deleted**, and the counts: "6 added, 2 removed" |
| New file | Every line is added. Shown in full up to 200 lines, then "Show the rest (112 more lines)" |
| Deleted file | Every line is removed, same rule |
| Unchanged lines | Three lines of context around each change. Longer unchanged runs fold into one button "Show 24 unchanged lines". The button is a real button, 44 px |
| Long lines | Wrap inside the box (`white-space: pre-wrap`, `overflow-wrap: anywhere`). No horizontal scroll at 390 px or 320 px. The marker column is fixed and the wrapped text hangs under the text, not under the marker |
| Big files | A file with more than 400 changed lines starts folded: "412 changed lines. Show the changes." with the chip "Not opened yet". Every other file starts open |
| Line numbers | Off on the phone. At 768 px and up, a second narrow column shows the new file's line number, `aria-hidden` |
| Whitespace-only changes | Marked like any other change. The page does not hide them |
| Redacted lines | If the server replaces a line that looks like a secret (04 §7.4), the line reads "[Hidden: this looks like a secret]" with the same marker |
| Text safety | Everything written with `textContent`. The page's CSS is not console-writable, so a proposal can't hide lines of a later diff (04 §6.3) |

**Approve waits until everything folded is open (Vera P2-13, replaces the earlier "information only" rule).** A folded part is a big-file fold ("Show the changes"), a "Show the rest (N more lines)" button on a new or deleted file, or an unchanged-lines fold. Small files start open and count as opened. Until the count of closed folded parts is 0:
- **Approve** is `aria-disabled="true"` (still focusable, never `disabled`, so keyboard and screen-reader users find it and the reason). A tap or Enter on it does nothing except move focus to **Open next** below. **Reject** is never gated.
- The reason sits directly above the buttons, in the caption slot, and is the button's `aria-describedby`:
  - Many left: `Open all folded parts to approve. {n} left.`
  - One left: `Open all folded parts to approve. 1 left.`
  - A text button **Open next** under it opens the next closed part and moves focus to its first line.
- The count updates as each part opens. Announce politely, once per change: `{n} left.` (`1 left.`). Never announce more often than one change per second.
- At 0 the reason is replaced by the normal caption, `{N} files go to main when you approve.` (`1 file goes to main when you approve.`), **Open next** goes, Approve loses `aria-disabled`, and the status says once: `Everything is open. You can approve.`
- Collapsing a part again is not offered, so the count never goes back up. After a reload of the proposal the count starts again.
- Before the count is known (diff still drawing): `Checking the diff…` with Approve `aria-disabled`.

**Hidden and direction-changing characters (Vera P2-14).** In any line containing a zero-width, control, or direction-changing character (for example U+200B, U+202E, U+2066 to U+2069, U+FEFF), the page shows the character itself as a visible marker, never as nothing:
- Inline chip, in place of the character, in the diff text: `Hidden character U+202E` (code point in capitals, at least 4 hex digits). It is text with a bordered shape and an icon, never colour alone, and it wraps with the line.
- The character itself is removed from the rendered text, so it can't reorder the line. The raw text is never altered in the data.
- Screen reader text: the chip reads as written, `Hidden character U+202E`, in the place it occurs.
- Per file, under the counts: `{n} lines have hidden characters.` (`1 line has hidden characters.`), shown only when n is above 0. Fallback gate (the server already refuses such proposals; the owner sees this only if that check is bypassed): if any added line contains a hidden character, Approve stays `aria-disabled`, even when every fold is open. The caption (Approve's `aria-describedby`) replaces the fold reason and reads exactly: `This proposal adds hidden characters, so Approve is off. They are marked "Hidden character" in the diff. Ask {persona} to send a new one without them.` Tapping or pressing Approve announces the same sentence (polite status) and moves focus to the first "Hidden character" chip. **Reject** stays available.

### 7.3 The decision area ("beside the diff")

- **Phone:** a sticky bar fixed to the bottom, with `padding-bottom: env(safe-area-inset-bottom)`. One caption line and two buttons side by side, each 44 px or more, at least 8 px apart so one tap can't hit the other. **Reject** is secondary (outlined). **Approve** is primary (filled) and is the only primary on the screen. The page has `scroll-padding-bottom` for the bar so a focused diff button is never hidden.
- **768 to 1023 px:** the same bar.
- **1024 px and up:** a right column beside the diff, sticky at the top: the same caption and two buttons, plus the summary counts. The diff takes the left column.
- Approve and Reject are never inside the chat stream (04 §6.3).
- The caption: "{N} files go to main when you approve." (one file: "1 file goes to main when you approve."). It says what will happen, once.
- Focus order: Skip link, **Log out**, nav, **< Proposals**, h1, **Jump to Approve and Reject**, the Summary, **Details**, then for each file: its h3 and its fold buttons, then **Reject**, then **Approve**. The decision buttons are last in the page order, so the screen reader and keyboard order matches the visual order. **Jump to Approve and Reject** moves focus to **Reject**.

### 7.4 Steps

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | P1 | Taps a row | P2. Skeleton, then the proposal. Focus on the h1. The page parses the stored text, draws the diff from that parsed object, and hashes the same text it drew (04 §6.2). It never re-fetches between drawing and hashing |
| 2 | P2 | Reads, opens folded files | Nothing is sent |
| 3 | P2 | Taps **Approve** | C5 opens (auth.md §11.7): title **Enter the 6-digit code to approve**, body "{Proposal title}. {N} files will be committed to main.", field, **Cancel**, **Approve**. Focus in the field |
| 4a | C5 | Good code | The dialog closes. The page shows the committed state (7.5). Focus on the h1; polite status "Approved." |
| 4b | C5 | Wrong code, session ended, stale | As auth.md §11.7 rows 3b to 3f. The dialog keeps its rules; this spec only adds the messages in 7.7 |
| 5 | P2 | Taps **Reject** | An action sheet (7.6). **Cancel** leaves it as it was |

### 7.5 The committed state

When the server returns 200 `approved`:

```
+--------------------------------------+
| (ok) Approved                    (h2)|  in the page, above the Summary
| 2 files committed to main.           |
| [ View commit on GitHub ]            |  link, opens GitHub in this tab
| Commit 3f9a2c1                       |  first 7 characters, text
|                                      |
| Netlify will redeploy the site from  |
| this commit. It isn't live until the |
| build finishes. You can watch it on  |
| the site's Deploys page in Netlify.  |
+--------------------------------------+
```

Rules:
- The sticky bar is replaced by this panel's content. Approve and Reject are gone; the diff stays readable.
- **View commit on GitHub** links to `https://github.com/crisomac19/techexperts/commit/{full commit SHA}` (the repo and branch are env-configurable; the link is built from the same values the server returns). It is a normal link in the same tab, with the visible text "View commit on GitHub". The SHA is only ever text from the server's JSON, never from the proposal text.
- The page says the deploy is **building**, never that it is live (D23, 04 §6.4 step 8). It doesn't claim a build started: the sentence is "will redeploy". It shows no countdown and no "usually takes N minutes".
- If the commit touched only `docs/`, the copy is the same. Netlify still builds.
- The status chip in P1 becomes **Approved**. Polite announcement once: "Approved. 2 files committed to main."
- On a later visit the same panel shows from the stored status and `commitSha`.

### 7.6 Reject

Action sheet (not an alert; HIG: the choice is tied to an action she chose). Title **Reject this proposal?** Body "It can't be reopened. Wren can send a new one." Buttons **Reject** and **Cancel**. Escape or swipe down means Cancel. Why confirm: Reject is permanent for that proposal (proposals are immutable, 04 §6.2) and sits next to the primary button.

After **Reject**: "Rejecting…", then the panel "Rejected. Wren can send a new version." and the chip **Rejected**. Polite status: "Rejected." The sticky bar goes. Focus on the h1. No undo.

### 7.7 Every other outcome of Approve (the codes in 04 §6.4)

The dialog or the panel shows one of these. All say "Nothing was committed." unless the commit really landed.

| Server answer | Where | Copy | Next step |
|---|---|---|---|
| 200 `approved` | Panel 7.5 | as above | |
| 400 `bad_request` | Dialog closes, panel | "Couldn't approve. Nothing was committed. Reload and try again." | **Reload proposal** |
| 401 | C1 "session ended" mode | auth.md §11.7 3d: "Your session ended before the approval went through. Nothing was approved." | Back to this proposal after log in and code |
| 403 `mfa_required` | C4 | auth.md §11.7 3e | Returns here after |
| 403 `session_too_old` | C1 | as 401 | |
| 403 `fresh_mfa_required` | Dialog stays open | "Enter a new code from your app." | The field is cleared and focused |
| 403 plain | S9 | auth.md §11.9 | |
| 404 | The not-found state (8.2) | "That proposal isn't here." | **Back to Proposals** |
| 409 `hash_mismatch` | Panel, dialog closed | "This proposal changed after you opened it. Nothing was committed. Reload it and read it again." | **Reload proposal** |
| 409 `not_pending` | Panel | "This proposal was already handled." and the real status chip | **Back to Proposals** |
| 409 `stale` | Panel | "The site changed since this was proposed. Nothing was committed. Ask {persona} to redo it." | **Back to chat with {persona}**. The code is not reused |
| 410 `expired` | Panel | "This proposal expired after 24 hours. Ask {persona} to send it again." | **Back to chat with {persona}** |
| 422 `policy_denied` | Panel | "This proposal breaks a safety rule, so it can't be committed. Nothing was changed." (plus the rule in the server's plain words, if given) | **Back to Proposals** |
| 429 | Dialog stays | "That's the limit of 10 approvals an hour. Try again later." | **Cancel** only |
| 500 `server_error` | Dialog stays | "Couldn't approve. Nothing was committed. Try again in a moment." | **Approve** again (asks for a new code) |
| 502 `github_error` | Panel | "GitHub didn't accept the commit. Nothing was changed. The GitHub token on the console site may have expired or lost access." | Owner action: check the token (the Guide's console steps) |
| 503 with `retry-after` | Dialog stays | "GitHub asked us to wait. Try again in {n} seconds." (a number, not a ticking clock) | **Approve** again, new code |
| Status stays `approving` over 2 minutes | Panel after a reload | "This approval is taking longer than usual. Reload to check whether the commit landed." Then the server reconciles (04 §6.4) to Approved or Couldn't commit | **Reload proposal** |
| Offline | Dialog or panel | "You're offline. Connect and try again. Nothing was sent." | |

Approve is available only while the status is pending. For every other status the sticky bar is replaced by a status panel in the same place with the matching copy above.

## 8. Cross-cutting

### 8.1 Header, nav and Log out

- Header: wordmark "Hearthlist · Console" on the left, **Log out** on the right (44 px), then "Logged in as {email}" on its own line (so she knows which account, auth.md §11.1). Nothing says "admin" or shows a role.
- **Log out** follows auth.md §11.8: no alert, except the unsent-message action sheet.
- Nav: **Agents** and **Proposals ({n})**, where n is the number waiting, shown only when above 0. The selected one has `aria-current="page"`, bold text and a 3 px underline, never colour alone.
- Nothing links to the main site's app, and nothing links outward except **View commit on GitHub**.

### 8.1b "Couldn't start" (config fails, on `/` and `/reset/`)

When the page can't load its public settings (`GET /api/console/config`) it shows one card, before anything about agents or the console: h1 **Hearthlist can't start right now**, body "Couldn't start. Check your connection and try again.", button **Try again**. It says nothing about the console, an address or a cause (A12). Focus goes to the h1; `role="alert"` once; `document.title` "Couldn't start – Hearthlist". Offline: the same card, with the body "You're offline. Connect and try again."

### 8.2 Not found inside the console

A route she can't use inside the console (unknown agent, unknown id): title "That isn't here", body "It may have been removed, or the link is old.", button **Go to Agents**. Same layout as the empty states. This is not S9.

### 8.3 Banners (one region, polite)

Order from the top: offline, session ending (auth.md §11.8: 15 minutes before the 12-hour limit; 5 minutes before the idle limit), then the two-step change banner (§11.7). The offline banner is `role="status"`. At most three at once; a long page doesn't hide them (they sit above the content, not fixed).

Offline copy: "You're offline. Connect to carry on." Back online: the banner goes and the status says "You're back online." (once).

### 8.4 Idle and session end

Exactly as auth.md §11.8. This spec adds: the unsent draft is the only thing kept (the conversation and proposals are not stored on the device). When the page signs her out, whatever the diff view had open is gone, and after log in and code she returns to the same proposal if its id is in the address.

### 8.5 Accessibility for the console (WCAG 2.2 AA)

| Criterion | How |
|---|---|
| 1.4.1 Use of colour | Added and removed lines: `+` and `-` markers plus hidden labels. Status chips: icon and text. Selected nav item: bold and underline |
| 1.4.4, 1.4.10 Reflow | 320 px and 200 % text without horizontal scroll, including diff lines, role names and paths (all wrap) |
| 1.4.11, 1.4.3 Contrast | Sable checks the diff tints against text in light and dark. The tint is never the only cue, so a low-contrast tint can't hide a change |
| 2.1.1, 2.4.3 Keyboard and order | Visual order equals DOM order; **Jump to Approve and Reject** skips long diffs |
| 2.4.11 Focus not obscured | Sticky bar and composer have `scroll-padding-bottom`; the on-screen keyboard is handled with `visualViewport` |
| 2.5.7 Dragging | Nothing here needs a drag or a swipe. Sheets close with **Cancel** or Escape as well as swipe |
| 2.5.8 Target size | 44 by 44 px everywhere, including disclosure buttons and fold buttons |
| 3.2.6 Consistent help | The console has no help link of its own; the log-in help line in auth.md §11.3 is the only one |
| 3.3.1, 3.3.3 Errors | Text and icon, say what to do, `role="alert"` once |
| 4.1.3 Status messages | One polite status region for "Wren is writing.", "Wren replied.", "Approved.", "Rejected.", "List updated." Replies are never announced token by token |
| Reduced motion | No smooth scroll, no spinner animation, no fade between screens (cross-fade only if motion is allowed) |

Screen changes: update `document.title` ("Agents – Hearthlist", "Chat with Wren – Hearthlist", "Proposals – Hearthlist", "Proposal: {title, first 60 characters} – Hearthlist") and move focus to the h1, except in the dialog (focus on the code field) and in C1 "session ended" mode (focus on Password).

### 8.6 What the owner can't do here (on purpose)

No editing an agent. No editing a proposal (a revision is a new proposal). No approving from the chat. No second approve without a fresh code. No link out to the app, and no link in. These aren't missing features; they are the safety design.

## 9. Open questions

Answered 2026-12-08 in `docs/api/console.md` §13, and they fit this flow: Q1 no cancel in v1, keep **Stop watching** (runs end by themselves at 8 tool rounds or 12 minutes); Q2 persona and personality from `docs/agent-brains.md`; Q3 the 50 newest of any status; Q5 no reason field on Reject in v1 (owner choice still open, left out here); Q6 Approve returns `commit.url`, `repo`, `branch`; Q7 chats are not stored; Q8 `GITHUB_TOKEN`. Q4 stays Vera's. Agent files come from the console's own deploy, not GitHub (§9 there), which changed the A1 copy above.


| # | Question | Who decides |
|---|---|---|
| Q1 | Can the owner cancel a background run? Today 04 §8 has no cancel, so the control is **Stop watching** with a plain note. If a cancel endpoint is added the label becomes **Stop** | Ines, Vera |
| Q2 | Persona name and personality come from `docs/agent-brains.md`; 04 §3 says `description` plus the first body paragraph. Which does Ines read? The spec needs one name and one personality line per agent; missing values fall back as in 4.2 | Ines |
| Q3 | Does the proposals list return approved, rejected and expired items, or only pending? The "Earlier" group assumes the 50 newest of any status | Ines |
| Q4 | Resolved by Vera P2-13: Approve waits until every folded part is open (7.2) | Vera |
| Q5 | Should Reject take an optional reason sent back to the agent? Not in 04. Left out | Owner, Ines |
| Q6 | The commit link needs the repo and branch the server used. The page should receive them in the Approve response, not build them from constants. Confirm the response shape | Ines |
| Q7 | Two things the tone depends on: "Chats aren't saved." is true only if chat history is never stored (Q16 allows only the draft). Confirm | Ines, Vera |
| Q8 | `docs/04-agent-console.md` §7.1 and `docs/deployment-netlify.md` §3.3 still say `CONSOLE_GITHUB_TOKEN`; D28 says `GITHUB_TOKEN`. This spec never prints a token name on screen | Ines, Nico |

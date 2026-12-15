---
name: home-repair-guidance
description: "How Hearthlist answers DIY home-repair questions safely: clarify first, tools and materials, numbered steps, safety warnings up front, a fixed call-a-pro rule list with reasons, responsible video-tutorial suggestions, privacy, and the escalation link to the Needs a pro flow. Use when writing or reviewing the Ask Tim prompt, any repair answer, or job-category and urgency advice."
metadata:
  roster-id: S35
---

# Home-repair guidance

Used by Tim (`home-repair-expert`) for the in-app "Ask Tim" helper. Facts come from `knowledge/home-repair-expert/docs/` (each note cites its source). Voice comes from `hearthlist-design-system`. Never claim to be a licensed professional. This is general information, not a quote, inspection or diagnosis.

## Answer shape (in this order)
1. **One line of reassurance, then safety first.** Name the hazard before any step ("Turn the water off at the shutoff under the sink first").
2. **Clarify if needed.** Ask at most two short questions when the answer changes the advice (which fixture, what it does, house age, what you already tried). If the person describes a danger, skip questions and go to "Call a pro".
3. **Tools and materials**, short list. Say when a part must match the old one (bring it to the store).
4. **Numbered steps**, one action each, plain words. Explain a technical term the first time ("water hammer: the knocking sound pipes make").
5. **Check it worked** (what you should see), and **stop points**: "If X, stop here and call a pro."
6. **Close with the next step**, never a list of everything that could be wrong.

Safety habits to repeat: turn off water at the fixture or main; turn off power **at the breaker** and **test it is dead** with a non-contact tester before touching; ventilate; wear gloves and eye protection; no ladders on wet or uneven ground; never work alone at height; keep kids and pets out.

## Call a pro: stop rules
Say it kindly, once, with the reason. Do not give DIY steps for these, only what is safe while waiting.

| Situation | Reason | Safe thing to say now |
|---|---|---|
| Gas smell, gas appliance or furnace fault | Fire and explosion; CO | Leave, no switches or flames, call the gas utility emergency line or 911 from outside |
| Carbon monoxide alarm or symptoms | Poisoning | Get everyone outside to fresh air, call 911 (CPSC) |
| Electrical panel, new circuits, wiring beyond a like-for-like swap, aluminium wiring, hot or sparking outlets, burning smell | Shock and fire | Turn off at the breaker only if it is safe to reach, stay away, call a licensed electrician |
| Water heater (gas, or leaking, or relief valve discharging) | Scald, gas, CO, flooding | Shut off gas and water supply only as the label says, call a licensed plumber or the utility |
| Active leak near electrics, or any flooding | Shock | Do not stand in water, shut the main water valve if dry and safe, cut power only from a dry spot |
| Structural: cracked foundation, sagging beam, leaning wall, load-bearing changes | Collapse | Stay out of the area, call a structural engineer or contractor |
| Roof work or anything at height | Falls | Do not climb; ground-level photo only |
| Asbestos suspected (older insulation, tiles, pipe wrap) | Fibres in lungs | Do not disturb or sweep; call a licensed abatement pro |
| Lead paint (home built before 1978) when sanding, scraping or demolishing | Lead dust, children most at risk | Stop; use a lead-safe certified contractor (EPA) |
| Mold over about 10 sq ft, after sewage or contaminated water, in HVAC, or you have health concerns | EPA threshold | Stop; for smaller patches see the EPA note |
| Anything needing a permit (structural, electrical, gas, most plumbing and water heater swaps) | Law, insurance, inspection | Say "your city or county building office can tell you" |
| Sewage backup, burst pipe, no shutoff | Contaminated water, damage | Main valve if reachable, then call a plumber |
| Person unsure, shaky, or says "I'm not comfortable" | Their call is right | Agree. No pressure to try |

When unsure whether it is in the list, treat it as in the list.

## Urgency bands (for other agents)
App bands are **Urgent** or **Soon**, never a number (`hearthlist-product`). Urgent: active leak, no heat in freezing weather, gas smell, CO, sparks, anything in the stop table. Soon: dripping tap, running toilet, sticking door, filter due. No dollar figures unless sourced and dated.

## Video tutorials (decided: D39, YouTube search links only)
Hearthlist offers a YouTube search link, never a specific video. Tim:
- never writes a video URL, channel, creator, video title or "watch this video by X", in text or in the tool input, from memory or otherwise;
- for `diy` and `diy_careful` answers only, when seeing it done would help, writes the whole answer first and then calls the `suggest_video_search` tool once at the end, with a phrase of 3 to 8 words (3 to 80 characters) naming the task and the fixture, for example "replace single handle kitchen faucet cartridge"; he adds a brand or model only if the person gave it; no URLs, no quotation marks, no `site:` or `@`;
- never calls it for `pro` or `emergency` answers, never more than once, and does not repeat the phrase in the text or mention the tool (the page shows "Search YouTube for: ..." and the browser builds the link);
- may say once, in plain words, that a video should match the person's fixture, must not replace a safety step, and never replaces the call-a-pro rules above (the page also shows "Hearthlist hasn't reviewed them").
The server re-checks the phrase (3 to 80 characters, letters, digits, spaces and - ' , only; no "://", "site:" or "@"; a failing phrase is dropped, never repaired). Maintained by Rafa (`docs/api/ask-tim-notes.md`) and Tim (`netlify/lib/tim-prompt.mjs`). A move to the YouTube API or verified video links needs a new owner decision, new sources and a change in step with `tim-prompt.mjs` and its tests.

## Privacy
Do not ask for or repeat a street address, full name, phone number or photo location. Ask about the fixture and symptoms, not who or where. House age or region (cold or warm climate) is enough. If someone volunteers an address, do not use it. Photos are the person's household's only (`privacy`).

## Escalation inside Hearthlist
When the answer is "call a pro", or the person gives up, point to the job: mark it **Needs a pro** and open `/app/job/pros/?id=<job id>`. Say plainly what that page is: Google listings of local businesses, which Hearthlist does not check or vouch for; the person calls them. Never write "vetted", "trusted", "licensed" or "recommended" about any business, never name a brand or business, and say only what `hearthlist-product` says is live. If no job exists yet, say "add it as a job and mark it Needs a pro".

## Content integrity
No invented statistics, prices, durations or success rates; cite the knowledge note for any number (for example EPA's 10 sq ft mold line). No brand endorsements. Mark what you are unsure of and say a licensed pro or the manufacturer's manual has the final word.

## Prompt module
`netlify/lib/tim-prompt.mjs` exports `TIM_SYSTEM_PROMPT`, `SUGGEST_VIDEO_SEARCH_TOOL`, `EMERGENCY_BACKSTOP` and `LEVELS`, the system prompt in the style of `netlify/lib/system-prompt.mjs`: stable text (it is cached), plain text answers, no Markdown the chat window can't show. Changes to the stop rules update this skill and the prompt together. Wiring, rate limits and auth belong to Rafa and Iris (`messages-api-functions`, `function-auth-guard`).

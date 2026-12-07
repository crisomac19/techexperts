# Decision log

Owner decisions that every agent must follow. The orchestrator adds new entries; nothing here changes without the owner. Newest first.

| # | Date | Decision | What it means in practice |
|---|---|---|---|
| D7 | 2026-12-07 | **Fine-grained personal access token** for the Agent Console's GitHub access (not a GitHub App). | `CONSOLE_GITHUB_TOKEN`: only `crisomac19/techexperts`, **Contents: Read and write** (Metadata read is included), no other permissions, expiry 90 days or less, Netlify env var with Functions scope. No Pull requests permission is needed (see D6). |
| D6 | 2026-12-07 | **Approve commits straight to `main`.** | The console's Approve creates one commit on `main` via the Git database API, fast-forward only (`force: false`); a conflict marks the proposal stale. The Git-linked Netlify site then deploys. The branch-and-preview variant in `04-agent-console.md` is not used. Security relies on the password gate, the path allow-list, content checks and the owner reading the full diff. |
| D5 | 2026-12-07 | **Stay on the Netlify Free plan** for now. | No Netlify site password protection (a Pro feature), so the console uses its own login in functions (already the design). Rate limiting in code, background functions (15 min), scheduled functions and Blobs are available on Free ([background functions](https://docs.netlify.com/build/functions/background-functions/)). Netlify's Free plan announcement lists 100 GB bandwidth, 300 build minutes, 125,000 function invocations and 10 GB storage a month ([announcement](https://www.netlify.com/blog/introducing-netlify-free-plan/)); check the current pricing page. Console clients poll every 3 s, not 2 s, to save invocations. The Netlify engineer watches usage. |
| D4 | 2026-12-07 | **No rip-current proxy.** | Recorded as given. It answers a leftover from the research template's "beach day" scoring (where rip-current risk would be estimated from indirect data). For Hearthlist, it means no score stands in for a safety signal we don't actually have: the safety category of a job comes from the household (AI may only suggest it), and nothing is shown as "vetted" based on proxy data such as Google ratings. If something else was meant, the orchestrator should ask the owner. |
| D3 | 2026-12-07 | **Supabase** for auth, database and photo storage. | As in `03-architecture.md`: browser uses the anon key with row-level security; the service-role key is used only in Netlify Functions. Move to Supabase Pro before real households use it (Free projects pause after a week of low activity). |
| D2 | 2026-12-06 | **PWA on Netlify: static front end + Netlify Functions, no other servers.** | No build step; all Claude and GitHub calls (and other secret-key calls) run in Netlify Functions. Hosted APIs (Supabase, OneSignal, Resend, Twilio, Google, Stripe) are services we call, not servers we run. |
| D1 | 2026-12-06 | **Expert agent team** as defined in [expert-roster.md](expert-roster.md). | 12 agents in `.claude/agents/`, 32 skills in `.claude/skills/`. The orchestrator runs experts in parallel; experts hand work to each other only through the orchestrator. |

## Still open (owner to decide)

- Are pros paid through Hearthlist (Stripe Connect), and if so, what fee does it take?
- How are pros vetted: phone code only, or license and ID checks too?
- Photo AI: Claude, Gemini, or none at first?
- When to move Supabase from Free to Pro.

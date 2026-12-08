# 0004 Agent Console v1 runtime: bundled agent files, Blobs compare-and-set, NDJSON chat with resumable runs, sweep instead of a schedule

Status: proposed
Review state: security-reviewed (v1-review-console §9); awaiting owner acceptance. Only the owner accepts.
Date: 2026-12-08. Written during review card P7 to record the decisions agent-console-engineer (Ines) and security-expert (Vera) made while the console was built. The details live in [docs/04-agent-console.md](../04-agent-console.md) and [docs/api/console.md](../api/console.md); this ADR records the reasons and costs in one place.
Deciders: owner (to accept), software-architect (author). Decisions by agent-console-engineer; rulings by security-expert ([v1-review-console.md](../security/v1-review-console.md), P2).

Numbers in brackets point to the decision log (D…) and the security reviews (A…, P…). Where this ADR and `04` or `docs/api/console.md` disagree on a detail, the API note wins and this ADR is fixed.

## Context

- The console is its own Netlify site, functions in `netlify/functions-console/`, Free plan (D5, D16). Every console function except `GET /api/console/config` is wrapped in `requireConsoleAdmin` (D13, D22; test T-GUARD-1).
- Netlify limits: synchronous and streaming functions 60 s, background 15 min with an empty 202, scheduled 30 s and no user; Blobs are eventually consistent by default, with `consistency: "strong"` and conditional writes (`onlyIfNew`, `onlyIfMatch`) ([knowledge note 03](../../knowledge/software-architect/docs/03-netlify-building-blocks.md)).
- Approve commits straight to `main`, fast-forward only, and every push to `main` builds and publishes both sites (D6, D23).
- GitHub's REST API allows 5,000 requests per hour per token, plus secondary limits. One agents page read through the contents API would cost about 130 requests (13 agents, their skills and knowledge) (`docs/api/console.md` §9).
- Chats are not stored server-side unless a run is handed off (Wren Q7, `docs/api/console.md` §3).

## Decision

1. **Agent files come from the console deploy bundle.** We will read `.claude/agents/**`, `.claude/skills/**`, `knowledge/**`, `docs/agent-brains.md` and `CLAUDE.md` from the files bundled with the console functions (`included_files` in `console-site/netlify.toml`), cached per function instance. Repository reads during a chat (`read_file`, `list_files`, the before-text of a proposal) still use the GitHub contents API at the turn's `baseSha`, so a proposal always diffs against what is really on `main`. The console site has no `ignore` build rule, so every push to `main` redeploys it and the bundle catches up.
2. **Proposals are immutable, and status changes are compare-and-set.** We will write the canonical proposal text once (`p/{id}`, `onlyIfNew`) and change its status only with `onlyIfMatch` on the etag just read (`s/{id}`). An empty etag, or a write that returns no etag, counts as a failure (Vera P2-2). This stops a double click or two tabs from committing one proposal twice. The real guard on `main` is still GitHub's fast-forward-only ref update (`force: false`, D6): a moved branch makes the proposal stale.
3. **Chat streams NDJSON, and long work moves to a background run.** We will answer `POST /api/console/chat` with `application/x-ndjson` (one JSON event per line) from a streaming function inside the 60 s limit. When a turn needs more time, the stream ends with a `handoff` event. The page then starts `POST /api/console/run` (background, 15 min, budget 12 min) with `resumeFrom` and polls `GET /api/console/jobs/:id` every 3 s or slower (D5). Both paths share one event vocabulary.
4. **A handoff keeps a resume state for 24 hours.** We will store the conversation needed to continue (`{id}/state` in the `console-jobs` store: owner id, agent, `baseSha`, messages, rounds) for at most 24 h, readable only by the same user id. It is the only server-side copy of a chat. Paused runs (`resumable: true`) use the same state.
5. **No scheduled clean-up.** We will delete expired job events and resume states when they are read, and with a bounded sweep (at most 20 deletions, at most 2 s of waiting) at the start of every authenticated console request (Vera P2-8). A scheduled function would run with no user, outside `requireConsoleAdmin`, and break T-GUARD-1 (Vera P2 ruling f).
6. **The console write area is narrower than `04` §7.2's left column.** We will let `netlify/lib/console/policy.mjs` allow writes only under `site/app/**` and `docs/**`, minus the never-allowed list. `tests/**` (Vera P2-1), `site/index.html` and `site/assets/**` (Vera P2 ruling c), the info pages, the sign-in page scripts (P2-3), `docs/agent-brains.md` and the product document (P2-6) are never writable from the console. `policy.mjs` is the source of truth. `04` §7.2 must be brought in line with it.

## Consequences

- Easier: the agents page costs no GitHub requests and works in the local run; the prompt an agent runs with is the one that was reviewed and deployed. Double Approve is refused in two places (Blobs, then GitHub). Chat stays inside the sync limit without losing long tasks. No unguarded function exists on the console site.
- Harder: a change to an agent, skill or knowledge file reaches the console only after the console site's next deploy. Between an Approve and that deploy, the console shows the old prompt while repository reads already see the new commit. The page should say "from this deploy" (request to Wren, `docs/api/console.md` §9).
- Risk: `onlyIfMatch` and `onlyIfNew` come from the `@netlify/blobs` 11.1.12 type definitions; their behaviour on hosted Blobs and in `netlify dev` is unverified. If they don't work, double Approve still fails at GitHub, but the proposal's status can be wrong until refreshed.
- Risk (privacy): a handed-off chat is stored for up to 24 h, so "Chats aren't saved" is true only for chats that finish inside one turn. The owner should know this (a decision-log entry is proposed below).
- Cost: clean-up depends on console traffic. With no visits, expired entries stay until the next authenticated request. That is acceptable for a one-person console; Blobs storage on Free is small but unmeasured.
- Cost: agents can no longer propose tests, the landing page or the info pages from the console. Those changes go through Claude Code with their owners.
- Harder (Vera P2-13, P2-14, [v1-review-console.md](../security/v1-review-console.md) §9.2): Approve stays disabled until the owner has opened every changed file and every collapsed or hidden part of the diff, so every changed line has been drawn; and proposals containing bidi controls (U+202A–202E, U+2066–2069) or zero-width characters (such as U+200B) are refused by `policy.mjs` on the server and marked visibly in the diff. Approving a big proposal takes more clicks; that is the point (A41).
- Risk: `included_files` placement at run time is unverified; the first deploy check must load `/api/console/agents`.

## Alternatives

- **Read agent files from GitHub at request time.** Always current, but about 130 requests per page load, a token on every view, and a GitHub mock for local runs. Rejected for v1. Reconsider if the redeploy lag causes real confusion.
- **One status object rewritten without conditions.** Simpler, but two parallel Approves could both pass the status check. Rejected.
- **Server-sent events (`text/event-stream`).** Built-in browser support, but the console needs `POST` with a bearer header, which `EventSource` can't send, so it would be parsed by hand anyway. NDJSON is simpler to parse and to test.
- **Store every chat server-side.** Allows resume after a tab closes, but keeps conversation content for every chat. Rejected: store only what a handoff needs.
- **A scheduled sweep.** Predictable clean-up, but unguarded (T-GUARD-1). Rejected.
- **Keep `04` §7.2's wider left column.** More useful to agents, but tests run with the developer's credentials (P2-1), and the landing page carries content-integrity risk with no single owner (P2 ruling c). Rejected.

## Proposed decision-log entries (the orchestrator assigns numbers)

- **Console chats handed off to a background run are kept for up to 24 hours.** Only the owner's own console can read them; nothing else about a chat is stored. Source: ADR 0004 §4; `docs/api/console.md` §3–4.
- **The console can propose changes only under `site/app/**` and `docs/**`** (minus the never-allowed list). Tests, the landing page, the info pages, the sign-in screens, `docs/agent-brains.md` and the product document change only through Claude Code. Source: ADR 0004 §6; Vera v1 review P2-1, P2-3, P2-6, ruling c.
- **Agent, skill and knowledge changes reach the console after the console site's next deploy**, which every push to `main` triggers. Source: ADR 0004 §1.

## Sources

- `docs/04-agent-console.md` §3, §6–7, §9 and its "Not yet verified" list; `docs/api/console.md` §2–4, §7, §9, §11–12 (read 2026-12-08); Vera's console review [docs/security/v1-review-console.md](../security/v1-review-console.md) (P2 findings and rulings).
- Code read 2026-12-08: `netlify/lib/console/policy.mjs`, `handlers.mjs`, `deps.mjs`, `settings.mjs`, `claude.mjs`; `console-site/netlify.toml`.
- Netlify Functions, background functions, scheduled functions and Blobs: see `knowledge/software-architect/docs/03-netlify-building-blocks.md` for the official pages.

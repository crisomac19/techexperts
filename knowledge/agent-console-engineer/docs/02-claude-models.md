# Claude models (current as of the fetch)

Source (fetched 2026-12-07): Models overview: https://platform.claude.com/docs/en/about-claude/models/overview

| | Claude Fable 5.2 | Claude Opus 5.5 | Claude Sonnet 5.5 | Claude Haiku 5.5 |
|---|---|---|---|---|
| API ID | `claude-fable-5-2` | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` |
| Use | Demanding reasoning, long-horizon agentic work | Long-running agentic coding and knowledge work | Speed plus intelligence | High-volume, latency-sensitive work (classify, extract, route) |
| Price per MTok (input / output) | $8 / $40 | $4 / $20 | $2 / $10 | from $0.10 / from $0.50 |
| Default effort | high | medium | high | medium |
| Context / max output | 1M / 128K | 1M / 128K | 1M / 128K | 1M / 128K |
| Thinking | Adaptive (always on) | Adaptive (always on) | Adaptive | Adaptive |
| Retirement | not before 2027-11-09 | not before 2027-09-22 | not before 2027-09-28 | not before 2027-10-07 |

The docs' guidance: "If you're unsure which model to use, start with Claude Opus 5.5."

## What this means for Hearthlist

- The Agent Console and the site chat use `claude-opus-5-5` (the project rule in CLAUDE.md). Keep the ID in one constant per function.
- A cheap classifier step, such as labeling a proposal's risk, could use `claude-haiku-5-5`. That's an owner decision: record it in `docs/decisions.md` before using it.
- Re-check this table when a model's retirement date gets close. Model IDs are not stable forever.

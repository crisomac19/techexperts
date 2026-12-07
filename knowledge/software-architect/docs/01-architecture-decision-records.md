# Architecture decision records (ADRs)

Source (fetched 2026-12-07): Michael Nygard, "Documenting Architecture Decisions", https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions (the article that introduced ADRs; CC0).

## What the source says

- Record "architecturally significant" decisions: "those that affect the structure, non-functional characteristics, dependencies, interfaces, or construction techniques."
- Without the rationale, a newcomer can only "blindly accept" or "blindly change" a decision. Both are risky.
- An ADR is "a short text file". "Each record describes a set of forces and a single decision in response to those forces."
- ADRs are numbered "sequentially and monotonically. Numbers will not be reused." A reversed decision is kept and marked superseded.
- Parts:
  - **Title:** a short noun phrase.
  - **Context:** the forces at play, "value-neutral", "simply describing facts".
  - **Decision:** "stated in full sentences, with active voice. 'We will …'"
  - **Status:** proposed, accepted, deprecated, or superseded (with a reference to the replacement).
  - **Consequences:** "All consequences should be listed here, not just the 'positive' ones."
- "The whole document should be one or two pages long", written "as if it is a conversation with a future developer".
- Consequences of one ADR become the context of later ones.

## What this means for Hearthlist

- ADRs live in `docs/adr/NNNN-short-title.md` (template in the `specs-and-api-notes` skill, which adds an **Alternatives** section to Nygard's parts). Owner-level decisions also go into `docs/decisions.md` via the orchestrator.
- Context must cite the constraints that bind every decision: PWA on Netlify Free, Netlify Functions as the only server code, Supabase for data and auth, no secrets in the browser (`docs/decisions.md` D1–D7).
- Status starts at `proposed`; only the owner accepts. Never edit an accepted ADR's decision; write a new one that supersedes it.
- `examples/01-adr-push-provider/` shows a full ADR and a small checker that enforces these parts.

---
name: specs-and-api-notes
description: "Templates and rules for Hearthlist written specs: API notes for every function or table another agent builds on, architecture decision records, and short design specs. Use when documenting an interface, a decision or a contract between agents."
metadata:
  roster-id: S4
---

# Specs and API notes

Build-plan rule 6: each agent writes a short API note **before** others build on its work. Write for another agent who has not seen your conversation.

## Where
- API notes: `docs/api/<area>.md` (e.g. `docs/api/notify.md`)
- Decisions: `docs/adr/NNNN-short-title.md` (numbered, never renumbered)
- Owner-level decisions also go in `docs/decisions.md` (orchestrator)

## API note template
```
# <name>  (owner: <agent>)
Path / table: POST /api/notify
Auth: Supabase session (Authorization: Bearer <access token>) | console session | none
Input: JSON schema or field table (type, required, limits)
Output: status codes and JSON shape for each
Errors: 400 … 401 … 429 … 500 … (what the caller should do)
Limits: time budget, rate limit, payload size
Side effects: rows written, messages sent, external calls
Example: one request and one response
Changed: <date> <what>
```

## ADR template
```
# NNNN Title
Status: proposed | accepted | superseded by NNNN
Context: the problem and the constraints (cite docs/decisions.md)
Decision: what we do
Consequences: what gets easier, harder, riskier
Alternatives: what we didn't pick and why
```

## Style
Short sentences, concrete values, no "TBD" without an owner and a date. Link sources. Mark anything unverified.

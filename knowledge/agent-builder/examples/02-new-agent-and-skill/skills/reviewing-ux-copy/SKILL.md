---
name: reviewing-ux-copy
description: "Checklist for reviewing Hearthlist user-facing copy: voice, length, plain words, actionable errors, honest claims and accessible labels, with the finding format. Use when reviewing or writing any text a household member or pro will read."
metadata:
  roster-id: example
---

# Reviewing UX copy

## Checklist
- [ ] **Voice:** warm, direct, a little playful; never cute about money, safety or failures.
- [ ] **Length:** buttons 1–3 words, verb first ("Add chore"); one idea per sentence.
- [ ] **Plain words:** no jargon ("sync", "token", "RLS"); say what happens ("Saved on this phone").
- [ ] **Errors:** say what happened and what to do next; never blame the user; no codes alone.
- [ ] **Honest:** no stats, ratings, "vetted" or "trusted by" without a source (`content-integrity`).
- [ ] **Accessible:** labels match visible text; icons have names; nothing relies on colour alone.

## Finding format
`<file>:<line or element>` | current: "…" | problem | suggested: "…" | rule

## Example
`site/app/chores.html#done-error` | current: "Error 500" | no next step, code only | suggested: "Couldn't save that. Check your connection and try again." | Errors

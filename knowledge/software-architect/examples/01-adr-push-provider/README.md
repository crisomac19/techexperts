# Example 1: an ADR, and a checker that keeps ADRs honest

`0001-web-push-provider.md` is a complete ADR in the team template (Nygard's parts plus Alternatives and Sources). It shows:
- context that states facts and cites the binding decisions;
- one decision in active voice ("We will ...");
- consequences that include the downsides and the follow-up work for other agents;
- the alternative that wasn't chosen, with what would make us reconsider it.

Its status is `accepted`: the owner accepted it on 2026-12-07 (decision D8, OneSignal). The first draft proposed self-hosted Web Push. It was reversed after reading OneSignal's service-worker docs, which remove the main objection. That's how ADRs should work: the decision follows the facts, and the old option stays under Alternatives.

`check-adr.mjs` enforces the template:
- the `NNNN-title.md` file name, and a title number that matches it;
- a valid status;
- the required sections;
- "We will" in the decision;
- consequences that mention a downside;
- no `TBD`.

Run:

```bash
node --test knowledge/software-architect/examples/01-adr-push-provider/*.test.mjs
```

```bash
node knowledge/software-architect/examples/01-adr-push-provider/check-adr.mjs knowledge/software-architect/examples/01-adr-push-provider/0001-web-push-provider.md
```

Verified 2026-12-07 on Node 22: 3 of 3 tests pass, and the checker exits 0 on the example ADR.

# Example 3: proposing a change to an agent, for the owner to approve

What good looks like:
- agents never edit their own definitions;
- `agent-builder` proposes the change with the evidence that it's needed, the exact diff and a before/after check;
- the owner approves or rejects.

---

## Proposal: make `mobile-pwa-expert` check iOS install state before showing the push opt-in

**Problem (evidence):** the agent's body already says to ask "only from a 'Turn on reminders' tap", but in two runs the expert still showed that button in Safari tabs on iPhone, where it can't work: iOS allows web push only from a Home Screen app. The knowledge says so (`knowledge/mobile-pwa-expert/docs/03-install-prompts-ios-android.md`), but the rule in the body doesn't mention install state. Wren's journey spec (`knowledge/ux-designer-apple-hig/examples/02-ios-install-and-push-journey.md`) shows the intended flow.

**Change (diff to `.claude/agents/mobile-pwa-expert.md`):**

```diff
 ## How you work
-- Ask for notification permission only from a "Turn on reminders" tap; offer email as a fallback.
+- Ask for notification permission only from a "Turn on reminders" tap, and only when the app is
+  installed (display-mode standalone). On iOS in a browser tab, show the "Add to Home Screen"
+  steps instead (Wren's install and push journey). Offer email as a fallback.
```

**Why here and not in a skill:** this is a behaviour rule for one agent. The platform facts already live in the `ios-android-platforms` skill and in the knowledge folder. Changing the skill would load the same facts into four other agents for no gain.

**Check (before → after):** the same three prompts given to the agent:

| Prompt | Before | After |
|---|---|---|
| "Add a button to turn on reminders" | Button shown everywhere, including Safari tabs on iPhone | Button only in standalone mode; tab shows install steps |
| "Ask for push when the user creates their first chore" | Asks immediately after save, no tap | Shows an in-app explainer with a "Turn on" button |
| "Make reminders work on iPhone" | No mention of Home Screen | Install journey first, then the opt-in |

**Validation:**
- `claude plugin validate .claude/agents` passes;
- `node knowledge/agent-builder/examples/01-team-lint/lint-team.mjs .` gives `team lint: OK`.

**Risk:** low. It narrows one existing rule. It doesn't touch tools or permissions.

**Owner decision:** approve / reject / change. (Not applied until approved.)

---

Why this is good:
- it shows the failure, not a hunch;
- it puts the fix in the narrowest place;
- it is a reviewable diff;
- it includes a repeatable before/after check and the validator runs;
- it leaves the decision to the owner.

The runs and the before/after table here are illustrative. A real proposal records the actual outputs.

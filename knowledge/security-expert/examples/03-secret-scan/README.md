# Example 3: secret scan on every proposal

OWASP Secrets Management says to detect leaks before they land, and to treat any leaked secret as compromised. The console runs `scanFiles()` on the proposed file contents:
- any finding blocks Approve;
- each finding is shown with the value **masked** (`sk-a…AA`), so the scan result doesn't leak the key a second time.

The patterns cover the keys Hearthlist actually has:
- Anthropic;
- GitHub PAT, classic and fine-grained;
- Stripe secret and webhook keys;
- Resend and Google keys;
- private key blocks;
- JWTs, which is what a Supabase service-role key looks like;
- generic `secret = "..."` assignments.

The test builds fake keys at runtime, so the test file itself doesn't contain anything that looks like a secret. It checks:
- true positives, with line numbers;
- masking;
- that `process.env.X` references don't trigger.

Run:

```bash
node --test knowledge/security-expert/examples/03-secret-scan/*.test.mjs
```

Verified 2026-12-07 on Node 22: 2 of 2 tests pass.

Limit: pattern scanning misses secrets with unknown formats. That's why the console also never reads or shows env values, and why keys stay out of the repo entirely.

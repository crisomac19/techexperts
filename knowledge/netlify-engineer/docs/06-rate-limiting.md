# Rate limiting

Source (fetched 2026-12-07): Rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/

## What the docs say

- **Code-based rules work on every plan.** For functions, put them in `config.rateLimit` (the function needs a `path`). For redirects, use `[redirects.rate_limit]` in `netlify.toml`. **Function rate limits can't be set in `netlify.toml`**, and none can go in `_redirects`.
- Fields:
  - `windowLimit`;
  - `windowSize` in seconds, maximum 180;
  - `aggregateBy: ["ip", "domain"]`;
  - `action: "rate_limit"` (the default, returns **429**) or `"rewrite"` with `to`.
- Plan limits: **Free allows 2 code-based rules per project**, Pro allows 5. Aggregating per domain only (no IP) is Enterprise-only.
- **Enforcement is not immediate.** It can take up to 10 s after the threshold before blocking starts.
- Rules are validated after each deploy, in the post-processing log. An invalid rule does **not** fail the deploy, so check the log.
- Rate limiting runs after DDoS protection, the firewall and the WAF.

## What this means for Hearthlist (Free plan: 2 rules)

1. `/api/console/login`: 10 requests per 60 s per IP and domain. This blocks password guessing.
2. `/api/chat`: 20 requests per 60 s per IP and domain. This caps Claude spend.

- Everything else, such as the console run endpoint, uses an in-code counter in Blobs keyed by session. The 2 rules are used up.
- After deploying, read the deploy log to confirm both rules were accepted.

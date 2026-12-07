# Example 1: the target `netlify.toml`, with a checker

`netlify.toml` shows the headers the app and console need (`docs/04-custom-headers.md`):
- service worker never cached;
- manifest MIME type;
- console: `no-store` and a strict CSP;
- each header set in only one matching rule.

It keeps the CLAUDE.md hosting rules: publish `site`, functions in `netlify/functions`, no build command.

`check_netlify_toml.py` turns those rules into checks:
- the build settings;
- no env vars in the TOML (functions can't read them, and they'd be committed);
- no headers Netlify ignores (`Set-Cookie`, `Location`, ...);
- required headers per path;
- a header set on `/*` is not set again on a more specific path: Netlify's headers docs don't say how two matching rules for the same header combine;
- the CSP must have `default-src 'self'` and `frame-ancestors 'none'`, with no `unsafe-inline`.

Run it against the live file before every config change:

```bash
python3 knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py netlify.toml
```

Run the tests:

```bash
cd knowledge/netlify-engineer/examples/01-headers-config-check && python3 -m unittest -v
```

Verified 2026-12-07 with Python 3: 4 of 4 tests pass, and the live root `netlify.toml` passes the checker (`OK`) since the `/app/` and `/console/` rules were added.

Camera: `/*` sends `Permissions-Policy: camera=()`. The app takes photos with `<input type="file" accept="image/*" capture>`, which opens the phone's camera as a file picker. We expect that Permissions-Policy (which governs in-page APIs such as `getUserMedia`) doesn't block it, but this is **not verified**: QA checks it on a real iPhone and Android before G2. If it is blocked, move `Permissions-Policy` from `/*` to the landing-page paths only, rather than overriding it under `/app/*`.

HSTS is left out of the target: Netlify serves HTTPS, and `includeSubDomains` on the owner's custom domain is a decision for the owner and the security expert.

Against today's root `netlify.toml`, the checker reports the `/app/` and `/console/` rules as missing. That's expected: those folders don't exist yet.

# Example 1: the target `netlify.toml`, with a checker

`netlify.toml` shows the headers the app and console need (`docs/04-custom-headers.md`):
- service worker never cached;
- manifest MIME type;
- console: `no-store` and a strict CSP;
- camera allowed only under `/app/`.

It keeps the CLAUDE.md hosting rules: publish `site`, functions in `netlify/functions`, no build command.

`check_netlify_toml.py` turns those rules into checks:
- the build settings;
- no env vars in the TOML (functions can't read them, and they'd be committed);
- no headers Netlify ignores (`Set-Cookie`, `Location`, ...);
- required headers per path;
- the CSP must have `default-src 'self'` and `frame-ancestors 'none'`, with no `unsafe-inline`.

Run it against the live file before every config change:

```bash
python3 knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py netlify.toml
```

Run the tests:

```bash
cd knowledge/netlify-engineer/examples/01-headers-config-check && python3 -m unittest -v
```

Verified 2026-12-07 with Python 3: 3 of 3 tests pass.

Against today's root `netlify.toml`, the checker reports the `/app/` and `/console/` rules as missing. That's expected: those folders don't exist yet.

# Example 1: the target `netlify.toml` files, with a checker

Two sample files, one per Netlify site (Option A): `netlify.toml` (the main site, root file) and `console-netlify.toml` (the console site's own `console-site/netlify.toml`). Together they show the headers the app and console need (`docs/04-custom-headers.md`):
- service worker never cached;
- manifest MIME type;
- main site: `no-referrer` on `/app/auth/callback/*`, `/app/reset/*` (their URLs carry a code or `token_hash`), `/app/join/` and `/app/join/*` (invite code in the fragment), and no `/console/*` rule at all;
- console site: `no-store`, `noindex`, COOP `same-origin` and a strict CSP on `/*`, `no-referrer` on `/reset/`;
- each header set in only one matching rule, with one documented exception per file: the `no-referrer` rules above, which overlap the `/*` `Referrer-Policy` on purpose.

It keeps the CLAUDE.md hosting rules: publish `site`, functions in `netlify/functions`, no build command.

`check_netlify_toml.py` turns those rules into checks:
- the build settings;
- no env vars in the TOML (functions can't read them, and they'd be committed);
- no headers Netlify ignores (`Set-Cookie`, `Location`, ...);
- required headers per path (root profile: no longer `/console/*`; it must be absent, D5; the two `no-referrer` rules are required, R1);
- placeholders: leftover `<project-ref>`, `<main-host>` or `<console-host>` print a `WARNING:` line but never fail the run (committed files keep them until the real values go in, ADR 0003);
- a header set on `/*` is not set again on a more specific path: Netlify's headers docs don't say how two matching rules for the same header combine;
- console profile: the CSP must have `default-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, no `unsafe-inline` or `unsafe-eval`, and `connect-src` with exact hosts only.

Run it against each live file before every config change (`--profile root` is the default):

```bash
python3 knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py netlify.toml
python3 knowledge/netlify-engineer/examples/01-headers-config-check/check_netlify_toml.py --profile console console-site/netlify.toml
```

Run the tests:

```bash
cd knowledge/netlify-engineer/examples/01-headers-config-check && python3 -m unittest -v
```

Verified 2026-12-09 with Python 3 (after ADR 0005): all tests pass (16, including the real-host CSP form and the join rules) and the live root `netlify.toml` prints `OK` with no placeholder warnings. Earlier, 2026-12-08: 15 of 15 tests pass; the live root `netlify.toml` prints `OK` plus placeholder warnings (it failed on the `/app/*` CSP before this change), and `console-site/netlify.toml --profile console` prints `OK` plus one warning. Earlier, 2026-12-07: 12 of 12 tests passed (one skips if the repo's root file is absent), and the live root `netlify.toml` prints `OK` after Nico removed `/console/*` and added the two `no-referrer` rules. The console profile is tested on `console-netlify.toml` (the sample of `docs/deployment-netlify.md` section 7.2); `console-site/netlify.toml` now exists and passes the console profile (2026-12-08). Mutation checks, each caught by a test: allow any overlap, drop the `/console/*` refusal, stop requiring the `/app/reset/*` rule, drop `object-src` from the console CSP check.

Camera: `/*` sends `Permissions-Policy: camera=()`. The app takes photos with `<input type="file" accept="image/*" capture>`, which opens the phone's camera as a file picker. We expect that Permissions-Policy (which governs in-page APIs such as `getUserMedia`) doesn't block it, but this is **not verified**: QA checks it on a real iPhone and Android before G2. If it is blocked, move `Permissions-Policy` from `/*` to the landing-page paths only, rather than overriding it under `/app/*`.

HSTS is left out of the target: Netlify serves HTTPS, and `includeSubDomains` on the owner's custom domain is a decision for the owner and the security expert.

Overlaps the checker accepts (root profile): the four `no-referrer` rules (`/app/auth/callback/*`, `/app/reset/*`, `/app/join/`, `/app/join/*`; the join code sits in the URL fragment, ADR 0005), and the `/app/*` Content-Security-Policy, only with one of two exact values (`APP_CSP_FORMS`): the placeholder form (`<main-host>`, `<project-ref>`; the sample `netlify.toml` here) or the real-host form (`hearthlist.netlify.app`, `nttnkhjisccuyvqohcej`; the live root file since 2026-12-09, commit 6399c38). Both pin `img-src 'self' data: blob:` (ADR 0005: no Supabase host in `img-src`; `connect-src` keeps it; a Supabase host or any other addition to `img-src` is rejected). A mixed value, a wildcard host or another project ref is rejected. The CSP repeats the `/*` worker-src so `/app/` carries the allow-list whichever rule wins. Change that CSP, or a host, and `APP_CSP_TEMPLATE` / the two host constants in the checker together.

The `no-referrer` overlap is the other place the checker accepts the same header on `/*` and a longer path. Netlify's docs don't say how the two combine; the rule is allowed only with the value `no-referrer` on exactly those paths (deployment section 7.1 item 4; if two values merge, browsers keep the last valid token). After a deploy, `curl -I` on `/app/reset/` must show the header once.

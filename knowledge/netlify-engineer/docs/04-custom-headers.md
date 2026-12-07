# Custom headers

Source (fetched 2026-12-07): Custom headers: https://docs.netlify.com/manage/routing/headers/

## What the docs say

- Two ways to set them: a `_headers` file in the publish directory, or `[[headers]]` tables in `netlify.toml` (`for = "/path/*"`, `[headers.values]`).
- **They apply only to files Netlify serves from its own store.** For proxied content, functions and edge functions, the code has to return the headers.
- Headers are global for all deploy contexts. The workaround is to copy a context-specific `_headers` file in the build command; Hearthlist has no build command, so don't use it.
- Netlify ignores attempts to set: `Accept-Ranges`, `Age`, `Allow`, `Alt-Svc`, `Connection`, `Content-Encoding`, `Content-Length`, `Content-Range`, `Date`, `Location` (use redirects), `Server`, `Set-Cookie` (may be overridden), `Trailer`, `Transfer-Encoding`, `Upgrade`.
- Paths: `*` matches anything inside a segment; `:placeholder` only at the start of a segment, and never in the same segment as `*`.
- Multi-value headers: repeat the header in `_headers`, or use a TOML multi-line string. Netlify joins them with commas.
- Basic-auth headers are a Pro and Enterprise feature.

## What this means for Hearthlist

- `netlify.toml` already sets `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` and `Permissions-Policy` for `/*`, plus immutable caching for fonts, `no-cache` on `/app/sw.js`, the manifest MIME type, and `Referrer-Policy: no-referrer` on `/app/auth/callback/*` and `/app/reset/*` (their URLs carry a code or `token_hash`; this deliberately overlaps the `/*` value). It has **no `/console/*` rule**: under Option A the console is its own Netlify site, and its `no-store`, `noindex`, COOP and strict CSP live in `console-site/netlify.toml` (see `docs/deployment-netlify.md` section 7.2).
- Add these blocks:
  - `/app/sw.js`: `Cache-Control: no-cache`, so the browser always checks for a new worker. No `Service-Worker-Allowed` header is needed: the worker sits in `/app/`, so its default scope is already `/app/`;
  - `/app/manifest.webmanifest`: `Content-Type: application/manifest+json`;
  - console site (`console-site/netlify.toml`, not the root file): a strict CSP (security-expert `docs/05`) and `Cache-Control: no-store` on `/*`.
- If photo capture ever uses `getUserMedia`, the app needs `camera=(self)`. Don't add a second `Permissions-Policy` rule on `/app/*`: these docs don't say how two matching rules for the same header combine. Instead, move the restrictive rule off `/*` onto the landing-page paths. A file input with `capture` is expected not to need it (confirm on devices).
- Function responses (`/api/*`) set `Cache-Control: no-store` and `X-Content-Type-Options` themselves.
- Example: `examples/01-headers-config-check/` checks these rules against the root `netlify.toml` (default profile) and `console-site/netlify.toml` (`--profile console`).

"""Check netlify.toml against Hearthlist's hosting rules and Netlify's documented header limits.

Usage: python3 check_netlify_toml.py path/to/netlify.toml
"""
import sys
import tomllib

# Netlify ignores these if set as custom headers (docs: Custom headers > Limitations).
IGNORED = {"accept-ranges", "age", "allow", "alt-svc", "connection", "content-encoding", "content-length",
           "content-range", "date", "location", "server", "set-cookie", "trailer", "transfer-encoding", "upgrade"}

REQUIRED = {
    "/*": {"x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin"},
    "/app/sw.js": {"cache-control": "no-cache"},
    "/app/manifest.webmanifest": {"content-type": "application/manifest+json"},
    "/console/*": {"cache-control": "no-store"},
}


def check(cfg):
    errors = []
    build = cfg.get("build", {})
    if build.get("publish") != "site":
        errors.append("build.publish must be 'site'")
    if build.get("functions") != "netlify/functions":
        errors.append("build.functions must be 'netlify/functions'")
    if build.get("command", "") != "":
        errors.append("no build command (CLAUDE.md hosting rule)")
    if "environment" in build or "context" in cfg:
        errors.append("do not put env vars in netlify.toml: functions cannot read them and they would be committed")
    rules = {}
    for h in cfg.get("headers", []):
        values = {k.lower(): v for k, v in h.get("values", {}).items()}
        for name in values:
            if name in IGNORED:
                errors.append(f"{h['for']}: Netlify ignores custom '{name}'")
        rules.setdefault(h["for"], {}).update(values)
    # Netlify's headers docs don't say how two matching rules that set the SAME header combine,
    # so a header set on "/*" must not be set again on a path "/*" also matches.
    for path, values in rules.items():
        if path == "/*":
            continue
        for name in values:
            if name in rules.get("/*", {}):
                errors.append(f"{path}: '{name}' is also set on '/*' (combination is undocumented; set it in one rule only)")
    for path, want in REQUIRED.items():
        for name, value in want.items():
            got = rules.get(path, {}).get(name)
            if got != value:
                errors.append(f"{path}: expected {name}: {value!r}, got {got!r}")
    csp = rules.get("/console/*", {}).get("content-security-policy", "")
    for directive in ("default-src 'self'", "frame-ancestors 'none'"):
        if directive not in csp:
            errors.append(f"/console/*: CSP must include {directive}")
    if "'unsafe-inline'" in csp or "'unsafe-eval'" in csp:
        errors.append("/console/*: CSP must not allow unsafe-inline or unsafe-eval")
    return errors


if __name__ == "__main__":
    with open(sys.argv[1], "rb") as f:
        problems = check(tomllib.load(f))
    print("\n".join(problems) or "OK")
    sys.exit(1 if problems else 0)

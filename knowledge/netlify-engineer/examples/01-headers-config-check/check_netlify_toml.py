"""Check netlify.toml against Hearthlist's hosting rules and Netlify's documented header limits.

Usage: python3 check_netlify_toml.py [--profile root|console] path/to/netlify.toml
(root = the main site file, the default; console = console-site/netlify.toml)
"""
import sys
import tomllib

# Netlify ignores these if set as custom headers (docs: Custom headers > Limitations).
IGNORED = {"accept-ranges", "age", "allow", "alt-svc", "connection", "content-encoding", "content-length",
           "content-range", "date", "location", "server", "set-cookie", "trailer", "transfer-encoding", "upgrade"}

# Root file: the main site (docs/deployment-netlify.md section 7.1). Under Option A the console is its own site with its own
# console-site/netlify.toml, so the root file must NOT carry a /console/* rule (review 18.5 D5).
REQUIRED = {
    "/*": {"x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin"},
    "/app/sw.js": {"cache-control": "no-cache"},
    "/app/manifest.webmanifest": {"content-type": "application/manifest+json"},
    # R1 (review 18.5): the pages whose URL carries a code or token_hash send no referrer.
    "/app/auth/callback/*": {"referrer-policy": "no-referrer"},
    "/app/reset/*": {"referrer-policy": "no-referrer"},
    # ADR 0005: the invite code sits in the URL fragment of the join page.
    "/app/join/": {"referrer-policy": "no-referrer"},
    "/app/join/*": {"referrer-policy": "no-referrer"},
}

# The only same-header overlaps with "/*" that are allowed, each with its permitted values (deployment 7.1 item 4, 7.2; Vera 17.4, 18.3).
# Netlify's docs don't say how two matching rules combine; if two values merge, browsers apply the last valid token, which is no-referrer.
# The /app/* CSP is the one other overlap: the root netlify.toml repeats the /* worker-src inside the full app CSP so /app/ carries the
# same worker allow-list whichever rule wins. Only the exact pinned value is accepted, in one of two forms: the placeholder form
# (<main-host>, <project-ref>, used by the sample file in this folder) or the real-host form (the owner's hosts, set 2026-12-09,
# commit 6399c38). A mixed value (one placeholder, one real host) is not accepted. Any edit to the CSP, or a change of host,
# must change this file too (and gets reviewed).
APP_CSP_TEMPLATE = ("default-src 'self'; script-src 'self'; worker-src https://{main}/app/sw.js https://{main}/push/onesignal/OneSignalSDKWorker.js; "
                    "connect-src 'self' https://{ref}.supabase.co; img-src 'self' data: blob:; font-src 'self'; "
                    "manifest-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
REAL_MAIN_HOST = "hearthlist.netlify.app"
REAL_PROJECT_REF = "nttnkhjisccuyvqohcej"
APP_CSP_FORMS = (
    APP_CSP_TEMPLATE.format(main="<main-host>", ref="<project-ref>"),
    APP_CSP_TEMPLATE.format(main=REAL_MAIN_HOST, ref=REAL_PROJECT_REF),
)
ALLOWED_OVERLAP = {
    "root": {("/app/auth/callback/*", "referrer-policy"): ("no-referrer",), ("/app/reset/*", "referrer-policy"): ("no-referrer",),
             ("/app/join/", "referrer-policy"): ("no-referrer",), ("/app/join/*", "referrer-policy"): ("no-referrer",),
             ("/app/*", "content-security-policy"): APP_CSP_FORMS},
    "console": {("/reset/", "referrer-policy"): ("no-referrer",)},
}

# Console file: console-site/netlify.toml (deployment 7.2). Every file no-store and noindex, strict CSP, COOP same-origin.
CONSOLE_REQUIRED = {
    "/*": {"cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "cross-origin-opener-policy": "same-origin",
           "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin"},
    "/reset/": {"referrer-policy": "no-referrer"},
}


def check_csp(csp, where):
    errors = []
    for directive in ("default-src 'self'", "script-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'self'"):
        if directive not in csp:
            errors.append(f"{where}: CSP must include {directive}")
    if "'unsafe-inline'" in csp or "'unsafe-eval'" in csp:
        errors.append(f"{where}: CSP must not allow unsafe-inline or unsafe-eval")
    connect = next((d.split()[1:] for d in csp.split(";") if d.strip().startswith("connect-src")), [])
    if any(src in ("*", "https:", "http:") or src.startswith("*.") or "://*." in src for src in connect):
        errors.append(f"{where}: connect-src must name exact hosts, never a wildcard or a bare scheme")
    return errors


PLACEHOLDERS = ("<project-ref>", "<main-host>", "<console-host>")


def placeholder_warnings(text):
    """Warnings (never failures): committed files keep placeholders until the owner's real values go in (ADR 0003). Comment lines are ignored."""
    body = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
    return [f"WARNING: placeholder {p} is still in the file; a production deploy needs the real value in a commit" for p in PLACEHOLDERS if p in body]


def check(cfg, profile="root"):
    if profile not in ("root", "console"):
        raise ValueError("profile must be 'root' or 'console'")
    errors = []
    build = cfg.get("build", {})
    if profile == "root":
        if build.get("publish") != "site":
            errors.append("build.publish must be 'site'")
        if build.get("functions") != "netlify/functions":
            errors.append("build.functions must be 'netlify/functions'")
    else:
        if build.get("publish") != "console-site":
            errors.append("build.publish must be 'console-site'")
        if build.get("functions") != "netlify/functions-console":
            errors.append("build.functions must be 'netlify/functions-console'")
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
    if profile == "root":
        for path in rules:
            if path == "/console" or path.startswith("/console/"):
                errors.append(f"{path}: console headers live in console-site/netlify.toml, not in the root file (Option A, D5)")
    # Netlify's headers docs don't say how two matching rules that set the SAME header combine,
    # so a header set on "/*" must not be set again on a path "/*" also matches, except the documented no-referrer rules.
    allowed = ALLOWED_OVERLAP[profile]
    for path, values in rules.items():
        if path == "/*":
            continue
        for name, value in values.items():
            if name in rules.get("/*", {}):
                if value in allowed.get((path, name), ()):
                    continue
                errors.append(f"{path}: '{name}' is also set on '/*' (combination is undocumented; set it in one rule only)")
    for path, want in (REQUIRED if profile == "root" else CONSOLE_REQUIRED).items():
        for name, value in want.items():
            got = rules.get(path, {}).get(name)
            if got != value:
                errors.append(f"{path}: expected {name}: {value!r}, got {got!r}")
    if profile == "console":
        errors += check_csp(rules.get("/*", {}).get("content-security-policy", ""), "/*")
    return errors


def main(argv):
    profile = "root"
    args = list(argv[1:])
    if "--profile" in args:
        i = args.index("--profile")
        profile = args[i + 1]
        del args[i:i + 2]
    with open(args[0], "rb") as f:
        raw = f.read()
    problems = check(tomllib.loads(raw.decode()), profile)
    warnings = placeholder_warnings(raw.decode())
    print("\n".join(problems + warnings + ([] if problems else ["OK"])))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

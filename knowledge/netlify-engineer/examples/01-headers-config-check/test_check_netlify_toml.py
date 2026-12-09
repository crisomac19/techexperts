import pathlib
import subprocess
import sys
import tomllib
import unittest

from check_netlify_toml import APP_CSP_FORMS, check, placeholder_warnings

HERE = pathlib.Path(__file__).parent
REPO_ROOT_TOML = HERE.parents[3] / "netlify.toml"


class CheckNetlifyToml(unittest.TestCase):
    def load(self, name="netlify.toml"):
        return tomllib.loads((HERE / name).read_text())

    def rule(self, cfg, path):
        return next(h for h in cfg["headers"] if h["for"] == path)

    def test_target_config_passes(self):
        self.assertEqual(check(self.load()), [])

    def test_console_target_config_passes(self):
        self.assertEqual(check(self.load("console-netlify.toml"), "console"), [])

    def test_build_command_and_env_in_toml_fail(self):
        cfg = self.load()
        cfg["build"]["command"] = "npm run build"
        cfg["build"]["environment"] = {"ANTHROPIC_API_KEY": "nope"}
        errors = check(cfg)
        self.assertIn("no build command (CLAUDE.md hosting rule)", errors)
        self.assertTrue(any("env vars" in e for e in errors))

    def test_ignored_header_fails(self):
        cfg = self.load()
        cfg["headers"].append({"for": "/x", "values": {"Set-Cookie": "a=b"}})
        self.assertTrue(any("ignores custom 'set-cookie'" in e for e in check(cfg)))

    def test_same_header_on_overlapping_paths_fails(self):
        cfg = self.load()
        cfg["headers"].append({"for": "/app/*", "values": {"Permissions-Policy": "camera=(self)"}})
        self.assertTrue(any("also set on '/*'" in e for e in check(cfg)))

    # --- root profile after Option A (D5) and R1 ---
    def test_root_no_longer_requires_a_console_rule_and_refuses_one(self):
        self.assertFalse(any("/console" in e for e in check(self.load())))
        cfg = self.load()
        cfg["headers"].append({"for": "/console/*", "values": {"Cache-Control": "no-store"}})
        self.assertTrue(any("console-site/netlify.toml" in e for e in check(cfg)))

    def test_root_requires_the_four_no_referrer_rules(self):
        for path in ("/app/auth/callback/*", "/app/reset/*", "/app/join/", "/app/join/*"):
            cfg = self.load()
            cfg["headers"] = [h for h in cfg["headers"] if h["for"] != path]
            self.assertTrue(any(e.startswith(f"{path}: expected referrer-policy") for e in check(cfg)), path)

    def test_root_no_referrer_overlap_is_allowed_only_with_that_value_and_path(self):
        cfg = self.load()
        for path in ("/app/reset/*", "/app/join/", "/app/join/*"):
            cfg = self.load()
            self.rule(cfg, path)["values"]["Referrer-Policy"] = "origin"
            errors = check(cfg)
            self.assertTrue(any(f"{path}: 'referrer-policy' is also set" in e for e in errors), path)
            self.assertTrue(any(f"{path}: expected referrer-policy: 'no-referrer'" in e for e in errors), path)
        cfg = self.load()
        cfg = self.load()
        cfg["headers"].append({"for": "/app/login/*", "values": {"Referrer-Policy": "no-referrer"}})
        self.assertTrue(any("/app/login/*: 'referrer-policy' is also set" in e for e in check(cfg)), "no other path gets the exception")

    # --- /app/* CSP overlap (live root file) ---
    def test_root_app_csp_overlap_is_allowed_only_with_the_exact_value(self):
        self.assertEqual(check(self.load()), [])  # fixture sets the CSP on /* and /app/*
        cfg = self.load()
        self.rule(cfg, "/app/*")["values"]["Content-Security-Policy"] += "; img-src *"
        self.assertTrue(any("/app/*: 'content-security-policy' is also set" in e for e in check(cfg)))
        cfg = self.load()
        cfg["headers"].append({"for": "/app/login/*", "values": {"Content-Security-Policy": "default-src 'self'"}})
        self.assertTrue(any("/app/login/*: 'content-security-policy' is also set" in e for e in check(cfg)), "no other path gets it")

    def test_root_app_csp_accepts_the_real_host_form_and_pins_img_src(self):
        placeholder, real = APP_CSP_FORMS  # img-src: no Supabase host (ADR 0005); connect-src keeps it
        self.assertIn("img-src 'self' data: blob:;", placeholder)
        self.assertIn("img-src 'self' data: blob:;", real)
        cfg = self.load()
        self.rule(cfg, "/app/*")["values"]["Content-Security-Policy"] = real
        self.assertEqual(check(cfg), [])
        # a mixed value, a wildcard img-src host, or a different project ref is not the pinned value
        for bad in (real.replace("hearthlist.netlify.app", "<main-host>"),
                    real.replace("img-src 'self' data: blob:", "img-src 'self' data: blob: *"),
                    real.replace("nttnkhjisccuyvqohcej", "aaaaaaaaaaaaaaaaaaaa"),
                    placeholder.replace("img-src 'self' data: blob:", "img-src 'self' data: blob: https://<project-ref>.supabase.co"),
                    placeholder.replace("img-src 'self' data: blob:", "img-src 'self' data:")):
            cfg = self.load()
            self.rule(cfg, "/app/*")["values"]["Content-Security-Policy"] = bad
            self.assertTrue(any("/app/*: 'content-security-policy' is also set" in e for e in check(cfg)), bad)

    # --- placeholder warnings (ADR 0003): a warning, never a failure ---
    def test_placeholders_warn_but_do_not_fail(self):
        text = '# <main-host> in a comment is ignored\nx = "https://<project-ref>.supabase.co https://<main-host> https://<console-host>"'
        warnings = placeholder_warnings(text)
        self.assertEqual(len(warnings), 3)
        self.assertTrue(all(w.startswith("WARNING:") for w in warnings))
        self.assertEqual(placeholder_warnings("# <project-ref> only in a comment\nx = 1"), [])
        self.assertEqual(placeholder_warnings('x = "https://abcdefghijkl.supabase.co"'), [])

    def test_cli_warns_on_placeholders_and_still_exits_zero(self):
        run = subprocess.run([sys.executable, str(HERE / "check_netlify_toml.py"), str(HERE / "netlify.toml")], capture_output=True, text=True)
        self.assertEqual(run.returncode, 0)
        lines = run.stdout.strip().splitlines()
        self.assertEqual(lines[-1], "OK")
        self.assertTrue(any("<project-ref>" in l and l.startswith("WARNING") for l in lines))
        self.assertTrue(any("<main-host>" in l and l.startswith("WARNING") for l in lines))

    # --- console profile ---
    def test_console_profile_catches_weak_files(self):
        cfg = self.load("console-netlify.toml")
        csp = self.rule(cfg, "/*")["values"]
        csp["Content-Security-Policy"] = "default-src 'self' 'unsafe-inline'; connect-src https://*.supabase.co"
        errors = check(cfg, "console")
        for needle in ("frame-ancestors", "object-src", "unsafe-inline", "connect-src must name exact hosts"):
            self.assertTrue(any(needle in e for e in errors), needle)
        cfg = self.load("console-netlify.toml")
        del self.rule(cfg, "/*")["values"]["Cache-Control"]
        cfg["build"]["publish"] = "site"
        errors = check(cfg, "console")
        self.assertTrue(any("cache-control" in e for e in errors))
        self.assertTrue(any("publish must be 'console-site'" in e for e in errors))

    def test_console_overlap_allowed_only_for_reset(self):
        cfg = self.load("console-netlify.toml")
        cfg["headers"].append({"for": "/login/", "values": {"Referrer-Policy": "no-referrer"}})
        self.assertTrue(any("/login/: 'referrer-policy' is also set" in e for e in check(cfg, "console")))

    def test_live_root_netlify_toml_passes_when_present(self):
        if not REPO_ROOT_TOML.exists():
            self.skipTest("no root netlify.toml here")
        self.assertEqual(check(tomllib.loads(REPO_ROOT_TOML.read_text())), [])

    def test_cli_profile_flag(self):
        run = lambda *a: subprocess.run([sys.executable, str(HERE / "check_netlify_toml.py"), *a], capture_output=True, text=True)
        self.assertEqual(run(str(HERE / "netlify.toml")).stdout.strip().splitlines()[-1], "OK")
        self.assertEqual(run("--profile", "console", str(HERE / "console-netlify.toml")).stdout.strip(), "OK")
        self.assertEqual(run("--profile", "console", str(HERE / "netlify.toml")).returncode, 1)


if __name__ == "__main__":
    unittest.main()

import pathlib
import tomllib
import unittest

from check_netlify_toml import check

HERE = pathlib.Path(__file__).parent


class CheckNetlifyToml(unittest.TestCase):
    def load(self):
        return tomllib.loads((HERE / "netlify.toml").read_text())

    def test_target_config_passes(self):
        self.assertEqual(check(self.load()), [])

    def test_build_command_and_env_in_toml_fail(self):
        cfg = self.load()
        cfg["build"]["command"] = "npm run build"
        cfg["build"]["environment"] = {"ANTHROPIC_API_KEY": "nope"}
        errors = check(cfg)
        self.assertIn("no build command (CLAUDE.md hosting rule)", errors)
        self.assertTrue(any("env vars" in e for e in errors))

    def test_ignored_header_and_weak_csp_fail(self):
        cfg = self.load()
        cfg["headers"].append({"for": "/x", "values": {"Set-Cookie": "a=b"}})
        for h in cfg["headers"]:
            if h["for"] == "/console/*":
                h["values"]["Content-Security-Policy"] = "default-src 'self' 'unsafe-inline'"
        errors = check(cfg)
        self.assertTrue(any("ignores custom 'set-cookie'" in e for e in errors))
        self.assertTrue(any("frame-ancestors" in e for e in errors))
        self.assertTrue(any("unsafe-inline" in e for e in errors))

    def test_same_header_on_overlapping_paths_fails(self):
        cfg = self.load()
        cfg["headers"].append({"for": "/app/*", "values": {"Permissions-Policy": "camera=(self)"}})
        self.assertTrue(any("also set on '/*'" in e for e in check(cfg)))


if __name__ == "__main__":
    unittest.main()

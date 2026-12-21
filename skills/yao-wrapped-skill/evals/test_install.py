"""Verify the portable review files in a checkout or an extracted release."""
from datetime import date
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


def load(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("href", "src"):
                self.paths.append(value)


class InstallReview(unittest.TestCase):
    def test_offline_reports(self):
        version = load("manifest.json")["version"]
        for name in ("skill-overview.html", "review-studio.html"):
            report = ROOT / "reports" / name
            page = report.read_text(encoding="utf-8")
            self.assertIn("AI 年度报告", page)
            self.assertIn(version, page)
            links = Links()
            links.feed(page)
            self.assertIn("../security/permission_policy.json", links.paths)
            for path in links.paths:
                dest = (report.parent / path.split("#")[0]).resolve()
                self.assertIn(ROOT, dest.parents)
                self.assertTrue(dest.is_file(), path)

    def test_capability_coverage(self):
        policy = load("security/permission_policy.json")
        trust = load("reports/security_trust_report.json")
        declared = {name for name in ("file_write", "subprocess", "network")
                    if any(s["uses_" + name] for s in trust["scripts"])}
        self.assertEqual(declared, {"file_write", "subprocess", "network"})
        self.assertEqual(declared, set(policy["capabilities"]))
        for name, item in policy["capabilities"].items():
            self.assertEqual(item["decision"], "approved", name)
            self.assertGreaterEqual(date.fromisoformat(item["expires_at"]), date.today(), name)
            for key in ("scope", "reason", "evidence", "reviewer"):
                self.assertTrue(item[key], name)
            for target in ("openai", "claude", "generic", "vscode"):
                self.assertTrue(item["target_enforcement"][target], name)
            for path in item["evidence"]:
                self.assertTrue((ROOT / path).is_file(), path)
        for path, digest in trust["reviewed_files"].items():
            self.assertEqual(sha256((ROOT / path).read_bytes()).hexdigest(), digest, path)


if __name__ == "__main__":
    unittest.main()

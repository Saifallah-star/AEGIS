import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from verify_website_build import verify_build  # noqa: E402


class TestVerifyWebsiteBuild(unittest.TestCase):
    def _make_valid_fixture(self, base: Path) -> tuple[Path, Path]:
        dist = base / "dist"
        mascots = dist / "mascots"
        assets = dist / "assets"
        mascots.mkdir(parents=True)
        assets.mkdir(parents=True)

        html = '<!doctype html><html><script src="/AEGIS/assets/app.js"></script></html>'
        (dist / "index.html").write_text(html, encoding="utf-8")
        (dist / "404.html").write_text(html, encoding="utf-8")
        (assets / "app.js").write_text("console.log('AEGIS showcase');", encoding="utf-8")
        (mascots / "AEGIS.png").write_bytes(b"\x89PNGfake")
        (mascots / "AEGIS_architect.png").write_bytes(b"\x89PNGarch")

        catalog = base / "catalog.json"
        catalog.write_text(
            json.dumps(
                {
                    "subagents": [
                        {"id": "architect", "mascotAsset": "docs/identity/AEGIS_architect.png"}
                    ]
                }
            ),
            encoding="utf-8",
        )
        return dist, catalog

    def test_valid_fixture_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dist, catalog = self._make_valid_fixture(Path(tmp))
            result = verify_build(dist, catalog)
            self.assertEqual(result["errors"], [])
            self.assertEqual(result["warnings"], [])
            self.assertEqual(result["checked_mascots"], 2)

    def test_missing_404_and_base_path_fail(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dist, catalog = self._make_valid_fixture(Path(tmp))
            (dist / "404.html").unlink()
            (dist / "index.html").write_text("<html>no base</html>", encoding="utf-8")
            result = verify_build(dist, catalog)
            self.assertTrue(any("404.html" in e for e in result["errors"]))
            self.assertTrue(any("/AEGIS/" in e for e in result["errors"]))

    def test_forbidden_unmerged_pr_reference_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dist, catalog = self._make_valid_fixture(Path(tmp))
            (dist / "assets" / "app.js").write_text(
                "const cmd = 'aegis-harness watch';", encoding="utf-8"
            )
            result = verify_build(dist, catalog)
            self.assertTrue(any("aegis-harness" in e for e in result["errors"]))

    def test_missing_mascot_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dist, catalog = self._make_valid_fixture(Path(tmp))
            (dist / "mascots" / "AEGIS_architect.png").unlink()
            result = verify_build(dist, catalog)
            self.assertTrue(any("AEGIS_architect.png" in e for e in result["errors"]))

    def test_oversized_mascot_emits_warning_not_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dist, catalog = self._make_valid_fixture(Path(tmp))
            result = verify_build(dist, catalog, size_warn_bytes=4)
            self.assertEqual(result["errors"], [])
            self.assertTrue(len(result["warnings"]) >= 1)

    def test_real_dist_build_passes(self) -> None:
        dist = ROOT / "website" / "dist"
        catalog = ROOT / "website" / "src" / "generated" / "catalog.json"
        if not dist.is_dir():
            self.skipTest("website/dist not built yet")
        result = verify_build(dist, catalog)
        self.assertEqual(result["errors"], [], msg="\n".join(result["errors"]))


if __name__ == "__main__":
    unittest.main()

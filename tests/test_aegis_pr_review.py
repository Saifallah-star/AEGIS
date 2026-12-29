import io
import json
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import MagicMock, patch

SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import aegis_pr_review as bot  # noqa: E402


def _mock_http_response(payload: dict | list | None) -> MagicMock:
    resp = MagicMock()
    body = json.dumps(payload).encode("utf-8") if payload is not None else b""
    resp.read.return_value = body
    resp.__enter__.return_value = resp
    resp.__exit__.return_value = False
    return resp


def _make_http_error(url: str, code: int, message: str = "error") -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url=url,
        code=code,
        msg=message,
        hdrs=None,
        fp=io.BytesIO(message.encode("utf-8")),
    )


class TestAegisPrReviewHelpers(unittest.TestCase):
    def test_is_review_command(self):
        self.assertTrue(bot.is_review_command("/aegis review"))
        self.assertTrue(bot.is_review_command("   /Aegis Review   "))
        self.assertTrue(bot.is_review_command("Thanks!\n/aegis review\nLet's see."))
        self.assertFalse(bot.is_review_command(""))
        self.assertFalse(bot.is_review_command("Please run /aegis review later"))
        self.assertFalse(bot.is_review_command("Mentioning `/aegis review` inline"))

    def test_parse_diff_valid_lines(self):
        patch_text = "\n".join(
            [
                "@@ -10,4 +20,5 @@ def foo():",
                " line_ctx = 1",
                "-line_old = 2",
                "+line_new_a = 2",
                "+line_new_b = 3",
                " line_end = 4",
                "\\ No newline at end of file",
                "@@ -50 +60 @@",
                "-old_single",
                "+new_single",
            ]
        )
        self.assertEqual(bot.parse_diff_valid_lines(patch_text), {20, 21, 22, 23, 60})
        self.assertEqual(bot.parse_diff_valid_lines(""), set())

    def test_should_skip_file(self):
        self.assertTrue(bot.should_skip_file("package-lock.json"))
        self.assertTrue(bot.should_skip_file("website/package-lock.json"))
        self.assertTrue(bot.should_skip_file("Cargo.lock"))
        self.assertTrue(bot.should_skip_file("assets/app.min.js"))
        self.assertTrue(bot.should_skip_file("docs/identity/AEGIS_guard.png"))
        self.assertTrue(bot.should_skip_file("website/dist/index.html"))
        self.assertTrue(bot.should_skip_file("website/src/data/catalog.json"))
        self.assertFalse(bot.should_skip_file("scripts/aegis_pr_review.py"))
        self.assertFalse(bot.should_skip_file(".github/workflows/aegis-review.yml"))

    def test_build_numbered_diff_and_truncation(self):
        files = [
            {
                "filename": "scripts/example.py",
                "status": "modified",
                "patch": "@@ -1,2 +1,3 @@\n a = 1\n-b = 2\n+b = 20\n+c = 3",
            },
            {
                "filename": "docs/identity/AEGIS.png",
                "status": "added",
                "patch": "@@ -0,0 +1 @@\n+binary",
            },
            {
                "filename": "scripts/large.py",
                "status": "added",
                "patch": "@@ -0,0 +1,2 @@\n+" + ("x" * 200) + "\n+y",
            },
        ]
        diff, valid_lines, skipped = bot.build_numbered_diff(files, max_chars=150)

        self.assertIn("L1:  a = 1", diff)
        self.assertIn("    -b = 2", diff)
        self.assertIn("L2: +b = 20", diff)
        self.assertIn("L3: +c = 3", diff)
        self.assertEqual(valid_lines, {"scripts/example.py": {1, 2, 3}})
        self.assertEqual(skipped, ["docs/identity/AEGIS.png", "scripts/large.py"])

    def test_format_inline_comment_body(self):
        critical = bot.format_inline_comment_body(
            {"severity": "critical", "title": "Injection risk", "body": "Avoid shell=True."}
        )
        self.assertIn("🔴 **Critical**", critical)
        self.assertIn("**Injection risk**", critical)
        self.assertNotIn("```suggestion", critical)

        warning = bot.format_inline_comment_body(
            {
                "severity": "warning",
                "title": "Check null",
                "body": "Guard against None.",
                "suggestion": "if val is not None:\n    return val",
            }
        )
        self.assertIn("🟡 **Warning**", warning)
        self.assertIn("```suggestion\nif val is not None:\n    return val\n```", warning)

        nested = bot.format_inline_comment_body(
            {
                "severity": "suggestion",
                "title": "Clarify doc",
                "body": "Update fence.",
                "suggestion": "```bash\necho hi\n```",
            }
        )
        self.assertIn("💡 **Suggestion**", nested)
        self.assertIn("````suggestion\n```bash\necho hi\n```\n````", nested)

    def test_validate_and_partition_comments(self):
        valid_map = {"a.py": {1, 2, 3, 4, 5}}
        raw = [
            {
                "path": "a.py",
                "line": 2,
                "severity": "warning",
                "title": "Single",
                "body": "Valid single-line.",
            },
            {
                "path": "a.py",
                "start_line": 3,
                "line": 5,
                "severity": "suggestion",
                "title": "Multi",
                "body": "Valid multi-line.",
            },
            {
                "path": "a.py",
                "start_line": 99,
                "line": 4,
                "severity": "warning",
                "title": "Bad start",
                "body": "Start line invalid; drop start_line.",
            },
            {
                "path": "a.py",
                "line": 42,
                "severity": "critical",
                "title": "Out of hunk",
                "body": "Should move to fallback.",
            },
            {
                "path": "missing.py",
                "line": 1,
                "severity": "warning",
                "title": "Missing file",
                "body": "Should move to fallback.",
            },
        ]
        inline, fallback = bot.validate_and_partition_comments(raw, valid_map, max_comments=2)

        self.assertEqual(len(inline), 2)
        self.assertEqual(inline[0]["line"], 2)
        self.assertNotIn("start_line", inline[0])
        self.assertEqual(inline[1]["start_line"], 3)
        self.assertEqual(inline[1]["start_side"], "RIGHT")
        self.assertEqual(inline[1]["line"], 5)
        self.assertEqual(len(fallback), 3)

        inline_more, fallback_more = bot.validate_and_partition_comments(raw, valid_map, max_comments=12)
        self.assertEqual(len(inline_more), 3)
        self.assertNotIn("start_line", inline_more[2])
        self.assertEqual(len(fallback_more), 2)

    def test_build_review_summary_hides_model_name(self):
        summary = bot.build_review_summary(
            summary="Clean change.",
            fallback_notes=[],
            skipped_files=[],
            model="gemini-3.5-flash-lite",
            inline_count=1,
        )
        self.assertIn("*Reviewed by Aegis · Comment `/aegis review` to re-run*", summary)
        self.assertNotIn("gemini-3.5-flash-lite", summary)
        self.assertNotIn("Model:", summary)


class TestAegisPrReviewClients(unittest.TestCase):
    @patch("aegis_pr_review.urllib.request.urlopen")
    def test_call_gemini_review_uses_header_and_parses_json(self, mock_urlopen):
        review_payload = {
            "summary": "Looks good overall.",
            "verdict": "APPROVE",
            "comments": [],
        }
        mock_urlopen.return_value = _mock_http_response(
            {"candidates": [{"content": {"parts": [{"text": json.dumps(review_payload)}]}}]}
        )

        result = bot.call_gemini_review(
            api_key="test-secret-key",
            model="gemini-3.5-flash-lite",
            system_instruction="sys",
            user_prompt="user",
        )

        self.assertEqual(result, review_payload)
        req = mock_urlopen.call_args.args[0]
        self.assertNotIn("test-secret-key", req.full_url)
        self.assertEqual(req.get_header("X-goog-api-key"), "test-secret-key")

    @patch("aegis_pr_review.urllib.request.urlopen")
    def test_call_gemini_review_handles_429_rate_limit(self, mock_urlopen):
        mock_urlopen.side_effect = _make_http_error(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
            429,
            "quota exceeded",
        )
        with self.assertRaises(RuntimeError) as ctx:
            bot.call_gemini_review("k", "gemini-3.5-flash-lite", "sys", "user")
        self.assertIn("429", str(ctx.exception))
        self.assertIn("rate limit", str(ctx.exception).lower())

    @patch("aegis_pr_review.urllib.request.urlopen")
    def test_post_pr_review_downgrades_approve_to_comment(self, mock_urlopen):
        mock_urlopen.return_value = _mock_http_response({"id": 1})
        bot.post_pr_review(
            repo="Saifallah-star/AEGIS",
            pr_number=7,
            token="gh-tok",
            body="Summary",
            inline_comments=[],
            verdict="APPROVE",
            commit_id="abc123",
            has_critical=False,
        )
        req = mock_urlopen.call_args.args[0]
        sent = json.loads(req.data.decode("utf-8"))
        self.assertEqual(sent["event"], "COMMENT")
        self.assertEqual(sent["commit_id"], "abc123")

    @patch("aegis_pr_review.urllib.request.urlopen")
    def test_post_pr_review_422_fallback_to_comment_then_summary_only(self, mock_urlopen):
        url = "https://api.github.com/repos/Saifallah-star/AEGIS/pulls/7/reviews"
        mock_urlopen.side_effect = [
            _make_http_error(url, 422, "Unprocessable Entity"),
            _make_http_error(url, 422, "Unprocessable Entity"),
            _mock_http_response({"id": 99}),
        ]
        inline = [{"path": "a.py", "line": 3, "side": "RIGHT", "body": "Fix me"}]
        result = bot.post_pr_review(
            repo="Saifallah-star/AEGIS",
            pr_number=7,
            token="gh-tok",
            body="Summary",
            inline_comments=inline,
            verdict="REQUEST_CHANGES",
            has_critical=True,
        )
        self.assertEqual(result, {"id": 99})
        self.assertEqual(mock_urlopen.call_count, 3)

        first = json.loads(mock_urlopen.call_args_list[0].args[0].data.decode("utf-8"))
        second = json.loads(mock_urlopen.call_args_list[1].args[0].data.decode("utf-8"))
        third = json.loads(mock_urlopen.call_args_list[2].args[0].data.decode("utf-8"))
        self.assertEqual(first["event"], "REQUEST_CHANGES")
        self.assertEqual(second["event"], "COMMENT")
        self.assertEqual(third["event"], "COMMENT")
        self.assertNotIn("comments", third)
        self.assertIn("a.py:3", third["body"])
        self.assertIn("Fix me", third["body"])


if __name__ == "__main__":
    unittest.main()
